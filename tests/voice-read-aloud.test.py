"""Offline original-speaker regression tests. No microphone or provider calls."""

import asyncio
import importlib.util
import io
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import wave

ROOT = Path(__file__).resolve().parents[1]
def extended(path):
    path = str(path)
    return "\\\\?\\" + path if os.name == "nt" and not path.startswith("\\\\?\\") else path
sys.path.insert(0, extended(ROOT / "runtime/desktop/resources/voice-runtime/venv/Lib/site-packages"))
sys.path.insert(0, extended(ROOT / "features/voice"))

import httpx
from pipecat.frames.frames import InterruptionFrame, LLMFullResponseStartFrame, LLMFullResponseEndFrame, TTSSpeakFrame
from stonic_voice.config import Settings
from stonic_voice import pipeline
from stonic_voice.read_aloud import MAX_BODY_BYTES, MAX_TEXT_CHARS, ReadAloudError, ReadAloudService, speech_chunks
from stonic_voice.tts_gemini import SpeechUnavailable


async def connected():
    return False


class SpeakerFixture:
    def __init__(self, *, gate=None, error=None, audio=b"\x01\x00\x02\x00"):
        self.calls = []
        self.closed = False
        self.started = asyncio.Event()
        self.gate = gate
        self.error = error
        self.audio = audio
        self.cancelled = False
        self.replies = 0

    async def check(self):
        pass

    async def new_reply(self):
        self.replies += 1

    async def speak(self, text, style):
        self.calls.append((text, style))
        self.started.set()
        try:
            if self.gate:
                await self.gate.wait()
            if self.error:
                raise self.error
            # Odd transport fragments are legal; their combined PCM is even.
            yield self.audio[:1]
            yield self.audio[1:]
        except asyncio.CancelledError:
            self.cancelled = True
            raise

    async def close(self):
        self.closed = True


class WorkerFixture:
    def __init__(self):
        self.frames = []

    async def queue_frame(self, frame):
        self.frames.append(frame)

    async def queue_frames(self, frames):
        self.frames.extend(frames)


class ReadAloudTests(unittest.IsolatedAsyncioTestCase):
    def settings(self):
        settings = Settings()
        settings.keys.gemini = "fixture-key-never-sent"
        settings.voice_engine = "tts"
        return settings

    def service(self, speaker, **options):
        return ReadAloudService(
            speaker_factory=lambda settings: speaker,
            settings_loader=self.settings,
            live_sessions=lambda: False,
            poll_secs=0.001,
            **options,
        )

    async def test_full_answer_over_4096_characters_has_valid_complete_wav(self):
        speaker = SpeakerFixture()
        text = " ".join(f"word{index}" for index in range(1700)) + " finalTail"
        self.assertGreater(len(text), 4096)
        audio = await self.service(speaker).render(text, is_disconnected=connected)
        self.assertEqual(" ".join(call[0] for call in speaker.calls), text)
        self.assertTrue(speaker.calls[-1][0].endswith("finalTail"))
        self.assertTrue(all(len(call[0]) <= 1800 for call in speaker.calls))
        with wave.open(io.BytesIO(audio), "rb") as wav:
            self.assertEqual((wav.getnchannels(), wav.getsampwidth(), wav.getframerate()), (1, 2, 24000))
            self.assertEqual(wav.readframes(wav.getnframes()), speaker.audio * len(speaker.calls))
        self.assertEqual(speaker.replies, 1)
        self.assertTrue(speaker.closed)

    async def test_original_style_sounds_engine_and_gender_are_preserved(self):
        speaker, captured = SpeakerFixture(), []
        settings = self.settings()
        settings.voice.style = "steady"
        service = ReadAloudService(
            speaker_factory=lambda value: captured.append(value) or speaker,
            settings_loader=lambda: settings, live_sessions=lambda: False,
        )
        await service.render("[soft and slow] Hello. [sigh] Yes.\n\nNew paragraph.", gender="female", is_disconnected=connected)
        self.assertEqual(speaker.calls, [("Hello. <sigh> Yes.", "soft and slow"), ("New paragraph.", "steady")])
        self.assertEqual(captured[0].voice_engine, "tts")
        self.assertEqual(captured[0].voice_name, settings.voice.female_voice)
        self.assertEqual(settings.character.gender, "male")

    async def test_request_and_word_limits_reject_without_speaking_a_prefix(self):
        speaker = SpeakerFixture()
        service = self.service(speaker)
        for text, code in [("x" * (MAX_TEXT_CHARS + 1), "speech_text_too_long"), ("first " + "x" * 1801, "speech_word_too_long"), ("...", "bad_request")]:
            with self.assertRaises(ReadAloudError) as raised:
                await service.render(text, is_disconnected=connected)
            self.assertEqual(raised.exception.code, code)
        self.assertFalse(speaker.calls)

    async def test_audio_limit_and_provider_failure_are_explicit_and_close(self):
        speaker = SpeakerFixture(audio=b"\x00\x00" * 5)
        with self.assertRaises(ReadAloudError) as raised:
            await self.service(speaker, max_pcm_bytes=4).render("Hello.", is_disconnected=connected)
        self.assertEqual((raised.exception.code, raised.exception.status), ("speech_audio_too_large", 413))
        self.assertTrue(speaker.closed)
        speaker = SpeakerFixture(error=SpeechUnavailable("gemini_voice_failed", "Fixture provider failure"))
        with self.assertRaises(ReadAloudError) as raised:
            await self.service(speaker).render("Hello.", is_disconnected=connected)
        self.assertEqual((raised.exception.code, raised.exception.status), ("gemini_voice_failed", 502))
        self.assertTrue(speaker.closed)

    async def test_disconnect_cancels_generation_and_closes_provider(self):
        speaker, disconnected = SpeakerFixture(gate=asyncio.Event()), False

        async def state():
            return disconnected

        service = self.service(speaker)
        task = asyncio.create_task(service.render("Hello.", is_disconnected=state))
        await speaker.started.wait()
        disconnected = True
        with self.assertRaises(ReadAloudError) as raised:
            await task
        self.assertEqual(raised.exception.code, "speech_cancelled")
        self.assertTrue(speaker.cancelled)
        self.assertTrue(speaker.closed)
        self.assertFalse(service._jobs)

    async def test_abort_and_timeout_cancel_generation_and_close_provider(self):
        speaker = SpeakerFixture(gate=asyncio.Event())
        task = asyncio.create_task(self.service(speaker).render("Hello.", is_disconnected=connected))
        await speaker.started.wait()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertTrue(speaker.closed)
        self.assertTrue(speaker.cancelled)
        speaker = SpeakerFixture(gate=asyncio.Event())
        with self.assertRaises(ReadAloudError) as raised:
            await self.service(speaker, timeout_secs=0.02).render("Hello.", is_disconnected=connected)
        self.assertEqual(raised.exception.code, "speech_timeout")
        self.assertTrue(speaker.closed)

    async def test_requests_serialize_and_manual_stop_cancels_waiters(self):
        speakers = [SpeakerFixture(gate=asyncio.Event()), SpeakerFixture()]
        made = []
        service = ReadAloudService(
            speaker_factory=lambda settings: made.append(speakers[len(made)]) or made[-1],
            settings_loader=self.settings, live_sessions=lambda: False,
        )
        first = asyncio.create_task(service.render("First.", is_disconnected=connected))
        await speakers[0].started.wait()
        second = asyncio.create_task(service.render("Second.", is_disconnected=connected))
        await asyncio.sleep(0.01)
        self.assertEqual(len(made), 1)
        self.assertTrue(await service.cancel_all())
        results = await asyncio.gather(first, second, return_exceptions=True)
        self.assertTrue(all(isinstance(result, ReadAloudError) and result.code == "speech_cancelled" for result in results))
        self.assertTrue(speakers[0].closed)
        self.assertEqual(len(made), 1)

    async def test_live_delivery_uses_existing_worker_and_stop_clears_nonagent_audio(self):
        worker = WorkerFixture()
        state = pipeline.SessionState(id=123, settings=self.settings(), worker=worker, llm=object())
        text = " ".join(f"token{index}" for index in range(1000)) + " lastTail"
        with patch.object(pipeline, "active_sessions", return_value=[state]):
            self.assertTrue(await pipeline.speak_text(text))
            self.assertIsInstance(worker.frames[0], InterruptionFrame)
            self.assertIsInstance(worker.frames[1], LLMFullResponseStartFrame)
            self.assertIsInstance(worker.frames[-1], LLMFullResponseEndFrame)
            spoken = [frame for frame in worker.frames if isinstance(frame, TTSSpeakFrame)]
            self.assertEqual(" ".join(frame.text for frame in spoken), text)
            self.assertTrue(all(not frame.append_to_context for frame in spoken))
            self.assertTrue(await pipeline.interrupt_work())
            self.assertIsInstance(worker.frames[-1], InterruptionFrame)

    async def test_live_call_starting_cancels_standalone_synthesis(self):
        active = False
        speaker = SpeakerFixture(gate=asyncio.Event())
        service = ReadAloudService(
            speaker_factory=lambda settings: speaker, settings_loader=self.settings,
            live_sessions=lambda: active, poll_secs=0.001,
        )
        task = asyncio.create_task(service.render("Hello.", is_disconnected=connected))
        await speaker.started.wait()
        active = True
        with self.assertRaises(ReadAloudError) as raised:
            await task
        self.assertEqual(raised.exception.code, "voice_call_active")
        self.assertTrue(speaker.closed)

    async def test_endpoint_auth_wav_live_marker_and_bounded_json(self):
        spec = importlib.util.spec_from_file_location("read_aloud_server_fixture", ROOT / "features" / "voice" / "server.py")
        server = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(server)
        server.TOKEN = "read-aloud-fixture-token"
        server.read_aloud_service = self.service(SpeakerFixture())
        with patch.object(server, "has_app_config", return_value=True), patch.object(pipeline, "active_sessions", return_value=[]):
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app), base_url="http://127.0.0.1") as client:
                response = await client.post("/beta/speak", json={"text": "Hello."})
                self.assertEqual(response.status_code, 401)
                headers = {"x-stonic-voice-token": server.TOKEN}
                response = await client.post("/beta/speak", json={"text": "Hello."}, headers=headers)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["content-type"], "audio/wav")
                self.assertEqual(response.content[:4], b"RIFF")
                response = await client.post("/beta/speak", json={"text": "x" * (MAX_TEXT_CHARS + 1)}, headers=headers)
                self.assertEqual((response.status_code, response.json()["code"]), (413, "speech_text_too_long"))
                response = await client.post("/beta/speak", content=b"x" * (MAX_BODY_BYTES + 1), headers=headers)
                self.assertEqual((response.status_code, response.json()["code"]), (413, "speech_body_too_large"))
                worker = WorkerFixture()
                state = pipeline.SessionState(id=124, settings=self.settings(), worker=worker, llm=object())
                with patch.object(pipeline, "active_sessions", return_value=[state]):
                    response = await client.post("/beta/speak", json={"text": "Typed answer."}, headers=headers)
                    self.assertEqual(response.json(), {"ok": True, "deliveredLive": True})
                    self.assertTrue(any(isinstance(frame, TTSSpeakFrame) for frame in worker.frames))


if __name__ == "__main__":
    unittest.main()
