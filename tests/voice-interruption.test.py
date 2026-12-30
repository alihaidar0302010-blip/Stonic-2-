"""Offline regression tests; uses the shipped Pipecat, no mic or provider calls."""

import asyncio
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, "\\\\?\\" + str(ROOT / "runtime/desktop/resources/voice-runtime/venv/Lib/site-packages"))
sys.path.insert(0, str(ROOT / "features" / "voice"))

from pipecat.audio.turn.base_turn_analyzer import BaseTurnAnalyzer, EndOfTurnState
from pipecat.audio.turn.smart_turn.base_smart_turn import SmartTurnParams
from pipecat.clocks.system_clock import SystemClock
from pipecat.frames.frames import (
    BotStartedSpeakingFrame, BotStoppedSpeakingFrame, InterimTranscriptionFrame,
    InterruptionFrame, LLMContextFrame, LLMFullResponseEndFrame,
    LLMFullResponseStartFrame, TextFrame, TranscriptionFrame,
    VADUserStartedSpeakingFrame, VADUserStoppedSpeakingFrame,
)
from pipecat.observers.base_observer import FramePushed
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.frame_processor import FrameDirection, FrameProcessorSetup
from pipecat.turns.user_turn_controller import UserTurnController
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.utils.asyncio.task_manager import TaskManager
from stonic_voice.interruption import SpeechConfirmedTurnStartStrategy, VoiceResponseObserver
from stonic_voice.turns import StonicTurnStopStrategy
from stonic_voice.tts_gemini import ReplyChunkAggregator


def final(text):
    return TranscriptionFrame(text=text, user_id="fixture", timestamp="fixture", finalized=True)


def interim(text):
    return InterimTranscriptionFrame(text=text, user_id="fixture", timestamp="fixture")


class CompleteAnalyzer(BaseTurnAnalyzer):
    """Deterministic turn verdict; turn lifecycle remains real Pipecat code."""
    @property
    def speech_triggered(self):
        return True

    @property
    def params(self):
        return SmartTurnParams(stop_secs=3)

    def append_audio(self, buffer, is_speech):
        return EndOfTurnState.INCOMPLETE

    async def analyze_end_of_turn(self):
        return EndOfTurnState.COMPLETE, None

    def clear(self):
        pass


class InterruptionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.strategy = SpeechConfirmedTurnStartStrategy()
        self.manager = TaskManager()
        self.stops = []
        self.starts = []
        self.inferences = []
        self.controller = UserTurnController(user_turn_strategies=UserTurnStrategies(
            start=[self.strategy], stop=[StonicTurnStopStrategy(turn_analyzer=CompleteAnalyzer())],
        ))
        await self.controller.setup(FrameProcessorSetup(
            clock=SystemClock(), task_manager=self.manager, pipeline_worker=None,
        ))
        self.controller.add_event_handler("on_user_turn_started", self.started)
        self.controller.add_event_handler("on_user_turn_stopped", self.stopped)
        self.controller.add_event_handler("on_user_turn_inference_triggered", self.inferred)
        self.llm, self.output, self.tts = object(), object(), object()
        self.observer = VoiceResponseObserver(self.strategy, llm=self.llm, output=self.output)

    async def asyncTearDown(self):
        await self.controller.cleanup()
        for task in list(self.manager.current_tasks()):
            await self.manager.cancel_task(task)

    async def started(self, controller, strategy, params):
        self.starts.append(params)

    async def stopped(self, controller, strategy, params):
        self.stops.append(params)

    async def inferred(self, controller, strategy, speculation):
        self.inferences.append(speculation)

    async def observe(self, source, destination, frame):
        await self.observer.on_push_frame(FramePushed(
            source=source, destination=destination, frame=frame,
            direction=FrameDirection.DOWNSTREAM, timestamp=0,
        ))

    async def request(self):
        await self.observe(object(), self.llm, LLMContextFrame(LLMContext()))
        await self.observe(self.llm, self.tts, LLMFullResponseStartFrame())

    async def wait_for_stop(self):
        for _ in range(20):
            if self.stops:
                return
            await asyncio.sleep(0.01)
        self.fail("confirmed speech did not complete its user turn")

    async def test_stop_commands_mode_keeps_room_speech_from_cutting_a_reply(self):
        self.strategy._mode = "stop-words"
        await self.request()
        await self.controller.process_frame(BotStartedSpeakingFrame())
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.25))
        await self.controller.process_frame(interim("someone talking across the room"))
        await self.controller.process_frame(final("someone talking across the room"))
        self.assertEqual(self.starts, [])
        self.assertTrue(self.strategy.response_active)
        await self.controller.process_frame(final("رک جاؤ"))
        self.assertEqual(len(self.starts), 1)

    async def test_manual_mode_cannot_be_interrupted_by_room_transcripts(self):
        self.strategy._mode = "manual"
        await self.request()
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.25))
        await self.controller.process_frame(final("stop"))
        self.assertEqual(self.starts, [])
        self.assertTrue(self.strategy.response_active)

    async def test_stop_mode_still_listens_normally_between_replies(self):
        self.strategy._mode = "stop-words"
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.25))
        await self.controller.process_frame(final("what time is it"))
        self.assertEqual(len(self.starts), 1)

    async def test_listening_vad_still_starts_immediately(self):
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        self.assertEqual(len(self.starts), 1)

    async def test_fresh_consistent_interims_interrupt_before_the_final(self):
        now = [10.0]
        self.strategy._now = lambda: now[0]
        await self.request()
        await self.controller.process_frame(BotStartedSpeakingFrame())
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.18))
        await self.controller.process_frame(interim("another question"))
        self.assertEqual(self.starts, [])
        now[0] += 0.2
        await self.controller.process_frame(interim("another question please"))
        self.assertEqual(len(self.starts), 1)
        await self.controller.process_frame(final("another question please"))
        await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.3))
        await self.wait_for_stop()
        self.assertEqual(len(self.inferences), 1)
        self.assertEqual(self.strategy._last_final, "another question please")

    async def test_repeated_interims_without_fresh_vad_cannot_interrupt(self):
        await self.request()
        for _ in range(3):
            await self.controller.process_frame(interim("a late stray interim"))
        self.assertEqual(self.starts, [])

    async def test_echo_and_previous_turn_interims_wait_for_final_confirmation(self):
        now = [10.0]
        self.strategy._now = lambda: now[0]
        self.strategy._last_final = "please explain this example"
        await self.request()
        await self.observe(self.llm, self.tts, TextFrame("Here is the next step."))
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.18))
        for text in ["this example", "the next step"]:
            await self.controller.process_frame(interim(text))
            now[0] += 0.3
            await self.controller.process_frame(interim(text))
        self.assertEqual(self.starts, [])
        await self.controller.process_frame(final("the next step"))
        self.assertEqual(len(self.starts), 1)

    async def test_unstable_interims_do_not_interrupt_and_short_stop_does(self):
        now = [10.0]
        self.strategy._now = lambda: now[0]
        await self.request()
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.18))
        await self.controller.process_frame(interim("a noisy fragment"))
        now[0] += 0.3
        await self.controller.process_frame(interim("an unrelated fragment"))
        self.assertEqual(self.starts, [])
        await self.controller.process_frame(interim("stop"))
        now[0] += 0.2
        await self.controller.process_frame(interim("stop"))
        self.assertEqual(len(self.starts), 1)

    async def test_thinking_noise_and_stray_interim_do_not_interrupt(self):
        await self.request()
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.controller.process_frame(interim("a late stray interim"))
        await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2))
        await self.controller.process_frame(final("..."))
        self.assertEqual(self.starts, [])
        self.assertTrue(self.strategy.response_active)

    async def test_stop_after_vad_stop_starts_and_completes_real_controller_turn(self):
        await self.request()
        await self.controller.process_frame(BotStartedSpeakingFrame())
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2))
        self.assertEqual(self.starts, [])
        await self.controller.process_frame(final("stop"))
        await self.wait_for_stop()
        self.assertEqual(len(self.starts), 1)
        self.assertTrue(self.starts[0].enable_interruptions)
        self.assertEqual(len(self.stops), 1)
        self.assertEqual(len(self.inferences), 1)
        self.assertFalse(self.controller._user_turn)

    async def test_stop_while_still_speaking_completes_after_vad_stop(self):
        await self.request()
        await self.controller.process_frame(BotStartedSpeakingFrame())
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.controller.process_frame(final("رک جاؤ"))
        self.assertEqual(len(self.starts), 1)
        self.assertFalse(self.stops)
        await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2))
        await self.wait_for_stop()
        self.assertEqual(len(self.stops), 1)

    async def test_late_final_fragment_cannot_interrupt_next_response(self):
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.controller.process_frame(final("please explain this example"))
        await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2))
        await self.wait_for_stop()
        self.assertTrue(self.strategy.response_active)
        await self.request()
        await self.controller.process_frame(interim("this example"))
        await self.controller.process_frame(final("this example"))
        self.assertEqual(len(self.starts), 1)

    async def test_soft_new_speech_still_works_without_vad(self):
        await self.request()
        await self.controller.process_frame(final("another question"))
        await self.wait_for_stop()
        self.assertEqual(len(self.starts), 1)
        self.assertEqual(len(self.stops), 1)

    async def test_uncorroborated_echo_is_ignored_but_user_vad_wins(self):
        await self.request()
        await self.observe(self.llm, self.tts, TextFrame("Here is the next step."))
        await self.controller.process_frame(final("the next step"))
        self.assertEqual(self.starts, [])
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.controller.process_frame(final("the next step"))
        self.assertEqual(len(self.starts), 1)

    async def test_all_sentence_chunks_drain_through_model_end_and_phrase_gaps(self):
        await self.request()
        aggregator = ReplyChunkAggregator(min_chars=45, next_min_chars=65, max_hold_secs=60)
        chunks = []
        original = "The first sentence. The second sentence is longer. The third sentence follows it. The final sentence has no punctuation"
        async for chunk in aggregator.aggregate(original):
            chunks.append(chunk.text)
        tail = await aggregator.flush()
        if tail:
            chunks.append(tail.text)
        self.assertGreaterEqual(len(chunks), 2)
        end = LLMFullResponseEndFrame()
        await self.observe(self.llm, self.tts, end)
        for chunk in chunks:
            await self.controller.process_frame(BotStartedSpeakingFrame())
            await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
            await self.controller.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2))
            await self.controller.process_frame(BotStoppedSpeakingFrame())
            self.assertTrue(self.strategy.response_active)
        self.assertEqual(self.starts, [])
        self.assertEqual(" ".join(" ".join(chunks).split()), original)
        await self.observe(self.output, object(), end)
        self.assertFalse(self.strategy.response_active)
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        self.assertEqual(len(self.starts), 1)

    async def test_old_response_end_cannot_unlock_new_response_and_tracking_is_bounded(self):
        await self.request()
        old = LLMFullResponseEndFrame()
        await self.observe(self.llm, self.tts, old)
        await self.request()
        await self.observe(self.output, object(), old)
        self.assertTrue(self.strategy.response_active)
        for _ in range(100):
            await self.request()
            await self.observe(self.llm, self.tts, LLMFullResponseEndFrame())
        self.assertLessEqual(len(self.observer._ends), 1)
        await self.observe(self.llm, self.tts, InterruptionFrame())
        self.assertFalse(self.observer._ends)

    async def test_manual_stop_returns_to_immediate_idle_listening(self):
        await self.request()
        await self.controller.process_frame(BotStartedSpeakingFrame())
        await self.observe(self.llm, self.tts, InterruptionFrame())
        await self.controller.process_frame(BotStoppedSpeakingFrame())
        self.assertFalse(self.strategy.response_active)
        await self.controller.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        self.assertEqual(len(self.starts), 1)


if __name__ == "__main__":
    unittest.main()
