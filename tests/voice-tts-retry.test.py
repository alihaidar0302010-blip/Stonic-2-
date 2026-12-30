"""Offline same-model recovery for a successful but empty speech stream."""
import asyncio
import io
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
import wave

ROOT = Path(__file__).resolve().parents[1]
def extended(path):
    value = str(path)
    return "\\\\?\\" + value if os.name == "nt" else value
sys.path.insert(0, extended(ROOT / "runtime/desktop/resources/voice-runtime/venv/Lib/site-packages"))
sys.path.insert(0, extended(ROOT / "features/voice"))
from stonic_voice.tts_gemini import SpeechLanes, SpeechUnavailable, tts_request

PCM = b"\x01\x00\x02\x00" * 40
def chunk(audio=None):
    parts = [] if audio is None else [SimpleNamespace(inline_data=SimpleNamespace(data=audio))]
    return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=parts))])

def wav_bytes(pcm=PCM, rate=24000, channels=1):
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(pcm)
    return output.getvalue()

class ProviderError(Exception):
    def __init__(self, code):
        super().__init__("Fixture provider rejected the request.")
        self.code = code

class Models:
    def __init__(self, stream=(), buffered=None, gate=None):
        self.stream = stream
        self.buffered = buffered or chunk()
        self.gate = gate
        self.started = asyncio.Event()
        self.calls = []
    async def generate_content_stream(self, **request):
        self.calls.append(("stream", request))
        async def responses():
            self.started.set()
            if self.gate is not None:
                await self.gate.wait()
            for item in self.stream:
                if isinstance(item, BaseException):
                    raise item
                yield item
        return responses()
    async def generate_content(self, **request):
        self.calls.append(("buffered", request))
        if isinstance(self.buffered, BaseException):
            raise self.buffered
        return self.buffered

class RetryTests(unittest.IsolatedAsyncioTestCase):
    def fixture(self, models):
        client = SimpleNamespace(aio=SimpleNamespace(models=models))
        lanes = SpeechLanes(keys=[("key", self.id())], models=["fixture-tts"], make_client=lambda _: client)
        request = tts_request(model="fixture-tts", voice="Aoede", text="Say the same sentence.", style="warm")
        return lanes, request
    async def collect(self, lanes, request):
        return b"".join([data async for data in lanes.synthesize(lambda _: request)])

    async def test_empty_stream_retries_the_identical_request_once_and_counts_both(self):
        models = Models(stream=[chunk()], buffered=chunk(wav_bytes()))
        lanes, request = self.fixture(models)
        self.assertEqual(await self.collect(lanes, request), PCM)
        self.assertEqual([name for name, _ in models.calls], ["stream", "buffered"])
        self.assertEqual(models.calls[0][1], models.calls[1][1])
        self.assertEqual(len(lanes.primary.budget.started), 2)

    async def test_buffered_raw_pcm_is_preserved(self):
        models = Models(buffered=chunk(PCM))
        lanes, request = self.fixture(models)
        self.assertEqual(await self.collect(lanes, request), PCM)

    async def test_a_stream_that_delivers_audio_is_never_repeated(self):
        models = Models(stream=[chunk(PCM)])
        lanes, request = self.fixture(models)
        self.assertEqual(await self.collect(lanes, request), PCM)
        self.assertEqual([name for name, _ in models.calls], ["stream"])

    async def test_a_partial_stream_failure_is_not_repeated(self):
        models = Models(stream=[chunk(PCM), RuntimeError("Fixture stream ended early")])
        lanes, request = self.fixture(models)
        received = []
        with self.assertRaises(RuntimeError):
            async for data in lanes.synthesize(lambda _: request):
                received.append(data)
        self.assertEqual(b"".join(received), PCM)
        self.assertEqual([name for name, _ in models.calls], ["stream"])

    async def test_auth_and_quota_errors_do_not_use_the_buffered_retry(self):
        for status in [401, 429]:
            models = Models(stream=[ProviderError(status)])
            lanes, request = self.fixture(models)
            # Use distinct fake budgets so the quota case is independent.
            lanes.primary.budget.started.clear()
            with self.assertRaises(SpeechUnavailable):
                await self.collect(lanes, request)
            self.assertEqual([name for name, _ in models.calls], ["stream"])

    async def test_cancelling_the_stream_never_starts_a_second_request(self):
        models = Models(gate=asyncio.Event())
        lanes, request = self.fixture(models)
        task = asyncio.create_task(self.collect(lanes, request))
        await asyncio.wait_for(models.started.wait(), 1)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual([name for name, _ in models.calls], ["stream"])

    async def test_both_empty_responses_produce_the_original_no_audio_error(self):
        models = Models()
        lanes, request = self.fixture(models)
        with self.assertRaises(SpeechUnavailable) as caught:
            await self.collect(lanes, request)
        self.assertEqual(caught.exception.code, "gemini_voice_failed")
        self.assertEqual(len(models.calls), 2)

    async def test_unexpected_wav_format_never_enters_the_pcm_pipeline(self):
        models = Models(buffered=chunk(wav_bytes(rate=16000)))
        lanes, request = self.fixture(models)
        with self.assertRaises(SpeechUnavailable):
            await self.collect(lanes, request)
        self.assertEqual(len(models.calls), 2)

if __name__ == "__main__":
    unittest.main()
