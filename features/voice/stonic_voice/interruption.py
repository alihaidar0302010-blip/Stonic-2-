"""Keep brief microphone noise from discarding a reply that is still playing.

VAD remains immediate while listening. During a response, fresh VAD plus
consistent interim speech or a final transcript confirms an interruption.
A lone late interim never discards the reply.
No microphone audio or conversation text is logged or persisted here.
"""

from __future__ import annotations

import re
import time

from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    CancelFrame,
    EndFrame,
    Frame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    LLMRunFrame,
    TextFrame,
    TranscriptionFrame,
    VADUserStartedSpeakingFrame,
)
from pipecat.observers.base_observer import BaseObserver, FramePushed
from pipecat.processors.frame_processor import FrameDirection
from pipecat.turns.types import ProcessFrameResult
from pipecat.turns.user_start import BaseUserTurnStartStrategy


def _words(text: str) -> str:
    return " ".join(re.findall(r"\w+", text.casefold(), flags=re.UNICODE))

STOP_COMMANDS = {_words(text) for text in (
    "stop", "stop please", "stop stonic", "stonic stop", "wait", "pause", "cancel reply",
    "ruk", "ruko", "ruk jao", "bas", "بس", "رکو", "رک جاؤ", "رک جاو", "रुको", "रुक जाओ", "बस",
)}


class SpeechConfirmedTurnStartStrategy(BaseUserTurnStartStrategy):
    """Immediate idle turns, speech-confirmed interruptions of an active reply."""

    def __init__(self, *, now=time.monotonic, mode="speech", **kwargs):
        super().__init__(**kwargs)
        if mode not in {"speech", "stop-words", "manual"}:
            raise ValueError("Unknown interruption mode")
        self._mode = mode
        self._now = now
        self._interim_text = ""
        self._interim_since = 0.0
        self._response_pending = False
        self._bot_speaking = False
        self._user_turn = False
        self._fresh_vad = False
        self._last_final = ""
        self._turn_text = ""
        self._reply_text = ""
        self._epoch = 0
        self._awaiting_start = False

    @property
    def response_active(self) -> bool:
        return self._response_pending or self._bot_speaking

    def response_requested(self) -> None:
        self._epoch += 1
        self._awaiting_start = True
        self._response_pending = True
        self._fresh_vad = False
        self._reply_text = ""
        self._interim_text = ""

    def response_started(self) -> None:
        if not self._awaiting_start:
            self.response_requested()
        self._awaiting_start = False

    def response_finished(self, epoch: int) -> None:
        if epoch == self._epoch:
            self._response_pending = False
            self._awaiting_start = False

    def assistant_text(self, text: str) -> None:
        # Bound in-memory echo evidence even for an unusually long response.
        self._reply_text = (self._reply_text + text)[-16000:]

    async def handle_user_turn_started(self):
        self._user_turn = True
        self._turn_text = ""
        self._response_pending = False
        self._awaiting_start = False
        self._interim_text = ""

    async def handle_user_turn_stopped(self):
        self._user_turn = False
        if self._turn_text:
            self._last_final = self._turn_text
            # Arm synchronously at the turn boundary. Worker observers are
            # queued, so the context notification can arrive a little later.
            self.response_requested()
        self._fresh_vad = False
        self._interim_text = ""

    async def process_frame(self, frame: Frame) -> ProcessFrameResult:
        if isinstance(frame, BotStartedSpeakingFrame):
            self._bot_speaking = True
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self._bot_speaking = False
        elif isinstance(frame, VADUserStartedSpeakingFrame):
            self._fresh_vad = True
            self._interim_text = ""
            if not self.response_active:
                await self.trigger_user_turn_started()
                return ProcessFrameResult.STOP
            logger.debug("Voice interruption: VAD awaiting a final speech transcript")
        elif isinstance(frame, InterimTranscriptionFrame):
            # Two consistent interim updates plus fresh VAD confirm speech
            # before Google's final transcript. A lone late interim or a cough
            # still cannot discard the reply. Final transcripts remain the
            # fallback for soft speech, short commands and deliberate repeats.
            if self._user_turn or not self.response_active or not self._fresh_vad:
                return ProcessFrameResult.CONTINUE
            text = _words(frame.text)
            if self._mode == "manual" or (self._mode == "stop-words" and text not in STOP_COMMANDS):
                self._interim_text = ""
                return ProcessFrameResult.CONTINUE
            echo = len(text.split()) >= 3 and f" {text} " in f" {_words(self._reply_text)} "
            stale = bool(text) and f" {text} " in f" {self._last_final} "
            if not text or echo or stale:
                self._interim_text = ""
                return ProcessFrameResult.CONTINUE
            previous = self._interim_text
            stable = previous and (text == previous or text.startswith(previous + " "))
            if not stable:
                self._interim_text, self._interim_since = text, self._now()
            elif self._now() - self._interim_since >= 0.18 and (
                len(previous.split()) >= 2 or previous in STOP_COMMANDS
            ):
                await self.trigger_user_turn_started()
                return ProcessFrameResult.STOP
            else:
                self._interim_text = text
        elif isinstance(frame, TranscriptionFrame):
            text = _words(frame.text)
            if self._user_turn:
                if text:
                    self._turn_text = f"{self._turn_text} {text}".strip()[-16000:]
                return ProcessFrameResult.CONTINUE
            if self.response_active and (
                self._mode == "manual"
                or (self._mode == "stop-words" and (text not in STOP_COMMANDS or not self._fresh_vad))
            ):
                await self.trigger_reset_aggregation()
                return ProcessFrameResult.STOP
            # Preserve the soft-speech fallback when VAD misses real words.
            # Without new speech evidence, a repeated final is a delayed copy.
            stale = (
                self.response_active
                and not self._fresh_vad
                and f" {text} " in f" {self._last_final} "
            )
            # Only suppress a verbatim multiword echo without fresh user VAD.
            # A real VAD + final always wins, including a one-word "stop".
            echo = (
                self.response_active
                and not self._fresh_vad
                and len(text.split()) >= 3
                and f" {text} " in f" {_words(self._reply_text)} "
            )
            if not text or stale or echo:
                await self.trigger_reset_aggregation()
                logger.debug("Voice interruption: ignored empty, repeated, or uncorroborated echo transcript")
                return ProcessFrameResult.STOP
            await self.trigger_user_turn_started()
            self._turn_text = text
            return ProcessFrameResult.STOP
        return ProcessFrameResult.CONTINUE


class VoiceResponseObserver(BaseObserver):
    """Track generation through the *last played* frame, including phrase gaps.

    LLM frames originate downstream of the user aggregator. Watching their
    original source and the transport's output avoids marking a reply done
    when the model finishes writing while its TTS audio is still queued.
    """

    def __init__(self, strategy: SpeechConfirmedTurnStartStrategy, *, llm, output):
        super().__init__()
        self._strategy = strategy
        self._llm = llm
        self._output = output
        self._ends: dict[int, int] = {}

    async def on_push_frame(self, data: FramePushed) -> None:
        if data.direction != FrameDirection.DOWNSTREAM:
            return
        frame = data.frame
        strategy = self._strategy
        if data.destination is self._llm and isinstance(frame, (LLMContextFrame, LLMRunFrame)):
            strategy.response_requested()
            self._ends.clear()
        if data.source is self._llm:
            if isinstance(frame, LLMFullResponseStartFrame):
                strategy.response_started()
                self._ends.clear()
            elif isinstance(frame, LLMFullResponseEndFrame):
                self._ends[frame.id] = strategy._epoch
            elif isinstance(frame, TextFrame) and not isinstance(frame, (TranscriptionFrame, InterimTranscriptionFrame)) and not frame.skip_tts:
                strategy.assistant_text(frame.text)
        if data.source is self._output and isinstance(frame, LLMFullResponseEndFrame):
            epoch = self._ends.pop(frame.id, None)
            if epoch is not None:
                strategy.response_finished(epoch)
        if data.first_push and isinstance(frame, (CancelFrame, EndFrame, InterruptionFrame)):
            strategy._response_pending = False
            strategy._awaiting_start = False
            if not isinstance(frame, InterruptionFrame):
                strategy._bot_speaking = False
            self._ends.clear()
