"""Exercise the real Pipecat TTS context machinery with offline PCM."""
import asyncio
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
def extended(path):
    path = str(path)
    return "\\\\?\\" + path if os.name == "nt" and not path.startswith("\\\\?\\") else path
sys.path.insert(0, extended(ROOT / "runtime/desktop/resources/voice-runtime/venv/Lib/site-packages"))
sys.path.insert(0, extended(ROOT / "features/voice"))

from pipecat.frames.frames import (
    EndFrame, ErrorFrame, LLMFullResponseStartFrame, LLMFullResponseEndFrame,
    TextFrame, TTSAudioRawFrame, TTSSpeakFrame, InterruptionFrame,
)
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.worker import PipelineWorker, PipelineParams
from pipecat.processors.frame_processor import FrameProcessor, FrameDirection
from pipecat.services.google.tts import GeminiTTSService
from stonic_voice.tts_gemini import GeminiDirectedTTSService

class Speaker:
    def __init__(self, delay=0):
        self.calls = []
        self.replies = 0
        self.closed = False
        self.delay = delay
        self.started = asyncio.Event()
        self.cancelled = False
    async def check(self):
        pass
    async def new_reply(self):
        self.replies += 1
    async def speak(self, text, style):
        self.calls.append((text, style))
        self.started.set()
        try:
            if self.delay:
                await asyncio.sleep(self.delay)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        yield b"\x01\x00" * 2400
    async def close(self):
        self.closed = True

class Collector(FrameProcessor):
    def __init__(self):
        super().__init__()
        self.frames = []
    async def process_frame(self, frame, direction):
        await super().process_frame(frame, direction)
        if direction == FrameDirection.DOWNSTREAM:
            self.frames.append(frame)
        await self.push_frame(frame, direction)

class GapSpeaker(Speaker):
    async def speak(self, text, style):
        self.calls.append((text, style))
        yield b"\x01\x00" * 2400
        await asyncio.sleep(0.2)
        yield b"\x02\x00" * 2400

class PipelineTtsTests(unittest.IsolatedAsyncioTestCase):
    async def run_frames(self, frames, *, speaker=None, timeout=0.5, idle_timeout=60, cancel_during_speech=False):
        speaker = speaker or Speaker()
        collector = Collector()
        service = GeminiDirectedTTSService(
            speaker=speaker, stop_frame_timeout_s=timeout, speech_idle_timeout_secs=idle_timeout,
            settings=GeminiTTSService.Settings(model="fixture-tts", voice="Aoede"),
        )
        worker = PipelineWorker(
            Pipeline([service, collector]), enable_rtvi=False, enable_turn_tracking=False,
            params=PipelineParams(audio_in_sample_rate=16000, audio_out_sample_rate=24000),
        )
        errors = []
        @worker.event_handler("on_pipeline_error")
        async def on_error(_worker, frame):
            errors.append(frame.error)
        await worker.queue_frames(frames if cancel_during_speech else [*frames, EndFrame()])
        running = asyncio.create_task(PipelineRunner(handle_sigint=False).run(worker))
        if cancel_during_speech:
            await asyncio.wait_for(speaker.started.wait(), 2)
            await worker.cancel(reason="User stopped the voice fixture.")
        await asyncio.wait_for(running, 8)
        return speaker, collector.frames, errors

    async def test_conversation_text_emits_pcm_through_real_context_queues(self):
        speaker, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("Hello. I can speak."),
            LLMFullResponseEndFrame(),
        ])
        audio = [frame for frame in frames if isinstance(frame, TTSAudioRawFrame)]
        self.assertGreater(sum(len(frame.audio) for frame in audio), 0, errors)
        self.assertEqual(errors, [])
        self.assertTrue(speaker.calls)
        self.assertTrue(speaker.closed)

    async def test_shutdown_cancels_playback_drain_while_provider_is_synthesizing(self):
        service = GeminiDirectedTTSService(
            speaker=Speaker(), stop_frame_timeout_s=1,
            settings=GeminiTTSService.Settings(model="fixture-tts", voice="Aoede"),
        )
        context_id = "cancel-pending-provider"
        service._audio_contexts[context_id] = asyncio.Queue()
        service._synthesizing_contexts.add(context_id)
        task = asyncio.create_task(service._handle_audio_context(context_id))
        await asyncio.sleep(0.01)
        task.cancel()
        done, pending = await asyncio.wait([task], timeout=0.2)
        cancelled_promptly = task in done and task.cancelled()
        # Ensure even a failing implementation leaves no suspended test task.
        service._synthesizing_contexts.clear()
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        self.assertTrue(cancelled_promptly, "A provider heartbeat must not swallow worker cancellation")

    async def test_a_gap_between_provider_chunks_does_not_drop_the_answer_tail(self):
        _, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("The whole answer."),
            LLMFullResponseEndFrame(),
        ], speaker=GapSpeaker(), timeout=0.05)
        audio = [frame for frame in frames if isinstance(frame, TTSAudioRawFrame)]
        self.assertEqual(sum(len(frame.audio) for frame in audio), 9600, errors)
        self.assertEqual(errors, [])

    async def test_stopping_a_slow_reply_cancels_synthesis_without_late_audio(self):
        speaker, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("Stop this reply."),
            LLMFullResponseEndFrame(),
        ], speaker=Speaker(delay=10), timeout=0.05, cancel_during_speech=True)
        self.assertTrue(speaker.cancelled)
        self.assertTrue(speaker.closed)
        self.assertFalse(any(isinstance(frame, TTSAudioRawFrame) for frame in frames))
        self.assertEqual(errors, [])

    async def test_a_hung_provider_still_times_out_and_cancels_its_request(self):
        speaker, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("A bounded reply."),
            LLMFullResponseEndFrame(),
        ], speaker=Speaker(delay=10), timeout=0.05, idle_timeout=0.1)
        self.assertTrue(speaker.cancelled)
        self.assertTrue(speaker.closed)
        self.assertFalse(any(isinstance(frame, TTSAudioRawFrame) for frame in frames))
        self.assertTrue(any("gemini_voice_timeout" in error for error in errors), errors)

    async def test_typed_reply_after_interrupt_emits_pcm_through_real_context_queues(self):
        speaker, frames, errors = await self.run_frames([
            InterruptionFrame(), LLMFullResponseStartFrame(),
            TTSSpeakFrame("A typed answer.", append_to_context=False),
            LLMFullResponseEndFrame(),
        ])
        audio = [frame for frame in frames if isinstance(frame, TTSAudioRawFrame)]
        self.assertGreater(sum(len(frame.audio) for frame in audio), 0, errors)
        self.assertEqual(errors, [])
        self.assertEqual(speaker.calls[0][0], "A typed answer.")

    async def test_slow_first_audio_keeps_the_actual_playback_context_alive(self):
        speaker, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("The complete delayed answer."),
            LLMFullResponseEndFrame(),
        ], speaker=Speaker(delay=0.2), timeout=0.05)
        audio = [frame for frame in frames if isinstance(frame, TTSAudioRawFrame)]
        self.assertEqual(sum(len(frame.audio) for frame in audio), 4800, errors)
        self.assertEqual(errors, [])

    async def test_event_loop_delay_does_not_expire_a_synthesizing_audio_context(self):
        import time
        class BusyLoopSpeaker(Speaker):
            async def speak(self, text, style):
                self.calls.append((text, style))
                await asyncio.sleep(0.01)
                time.sleep(0.12)  # Deliberately delay both heartbeat and drain timer.
                await asyncio.sleep(0.12)
                yield b"\x01\x00" * 2400
        speaker, frames, errors = await self.run_frames([
            LLMFullResponseStartFrame(), TextFrame("Keep the complete answer."),
            LLMFullResponseEndFrame(),
        ], speaker=BusyLoopSpeaker(), timeout=0.05)
        self.assertEqual(sum(len(frame.audio) for frame in frames if isinstance(frame, TTSAudioRawFrame)), 4800, errors)
        self.assertEqual(errors, [])

if __name__ == "__main__":
    unittest.main()
