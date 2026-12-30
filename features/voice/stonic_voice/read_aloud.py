"""Read an existing chat answer with the original Stonic speaker, without a mic.

Only bounded PCM/WAV bytes are held in memory. No new model answer is requested,
and neither the input text nor generated audio is saved to disk.
"""

from __future__ import annotations

import asyncio
import io
import wave
from dataclasses import replace
from typing import Any, Awaitable, Callable

from loguru import logger

from stonic_voice.config import AUDIO_OUT_SAMPLE_RATE, Settings
from stonic_voice.tts_gemini import SpeechUnavailable, split_reply

MAX_TEXT_CHARS = 131_072
MAX_BODY_BYTES = 1024 * 1024
MAX_PCM_BYTES = 32 * 1024 * 1024
MAX_SYNTHESIS_SECS = 300.0
SPEECH_CHUNK_CHARS = 1800


class ReadAloudError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.status = status


def validate_text(text: str, gender: str | None = None) -> None:
    if not isinstance(text, str) or not text.strip():
        raise ReadAloudError("bad_request", "A nonempty text answer is required.")
    if len(text) > MAX_TEXT_CHARS:
        raise ReadAloudError("speech_text_too_long", f"Read aloud accepts up to {MAX_TEXT_CHARS} characters.", 413)
    if gender is not None and gender not in ("male", "female"):
        raise ReadAloudError("bad_request", "gender must be male or female.")


def speech_chunks(text: str, limit: int = SPEECH_CHUNK_CHARS):
    """Retain every word and the final tail; split only at word boundaries."""
    held = ""
    for word in text.split():
        if len(word) > limit:
            raise ReadAloudError("speech_word_too_long", "A word in this answer exceeds the speech chunk limit.")
        if held and len(held) + 1 + len(word) > limit:
            yield held
            held = word
        else:
            held = f"{held} {word}" if held else word
    if held:
        yield held


def prepare_speech(text: str, settings: Settings) -> list[tuple[str, str]]:
    segments, _ = split_reply(text, settings.voice.style, settings.voice.style)
    chunks = [(style, chunk) for style, spoken in segments for chunk in speech_chunks(spoken)]
    if not chunks:
        raise ReadAloudError("bad_request", "This answer contains no speakable text.")
    return chunks


class ReadAloudService:
    def __init__(
        self,
        *,
        speaker_factory: Callable[[Settings], Any],
        settings_loader: Callable[[], Settings],
        live_sessions: Callable[[], bool],
        max_pcm_bytes: int = MAX_PCM_BYTES,
        timeout_secs: float = MAX_SYNTHESIS_SECS,
        poll_secs: float = 0.1,
    ):
        self._speaker_factory = speaker_factory
        self._settings_loader = settings_loader
        self._live_sessions = live_sessions
        self._max_pcm_bytes = max_pcm_bytes
        self._timeout_secs = timeout_secs
        self._poll_secs = poll_secs
        self._lock = asyncio.Lock()
        self._jobs: set[asyncio.Task] = set()

    async def cancel_all(self) -> bool:
        jobs = list(self._jobs)
        for task in jobs:
            task.cancel()
        if jobs:
            await asyncio.gather(*jobs, return_exceptions=True)
        return bool(jobs)

    async def render(
        self,
        text: str,
        *,
        gender: str | None = None,
        is_disconnected: Callable[[], Awaitable[bool]],
    ) -> bytes:
        validate_text(text, gender)
        job = asyncio.create_task(self._render_serialized(text, gender))
        watcher = asyncio.create_task(self._watch(is_disconnected))
        self._jobs.add(job)
        try:
            done, _ = await asyncio.wait((job, watcher), timeout=self._timeout_secs, return_when=asyncio.FIRST_COMPLETED)
            if watcher in done:
                raise watcher.result()
            if job not in done:
                raise ReadAloudError("speech_timeout", "The original voice took too long to generate this answer.", 504)
            return await job
        except asyncio.CancelledError:
            if asyncio.current_task().cancelling():
                raise
            raise ReadAloudError("speech_cancelled", "Read aloud was stopped.", 409) from None
        finally:
            job.cancel()
            watcher.cancel()
            await asyncio.gather(job, watcher, return_exceptions=True)
            self._jobs.discard(job)

    async def _watch(self, is_disconnected):
        while True:
            if await is_disconnected():
                return ReadAloudError("speech_cancelled", "The read-aloud request was disconnected.", 499)
            if self._live_sessions():
                return ReadAloudError("voice_call_active", "Read aloud waits until the voice call has ended.", 409)
            await asyncio.sleep(self._poll_secs)

    async def _render_serialized(self, text: str, gender: str | None) -> bytes:
        async with self._lock:
            if self._live_sessions():
                raise ReadAloudError("voice_call_active", "Read aloud waits until the voice call has ended.", 409)
            settings = self._settings_loader()
            if gender is not None:
                settings = replace(settings, character=replace(settings.character, gender=gender))
            if not settings.is_cloud and not settings.keys.gemini:
                raise ReadAloudError("original_voice_setup_required", "Enter the Gemini speech key in Voice Settings first.", 409)
            # Validate every chunk before contacting the provider; never speak
            # only a prefix of a request rejected by the word-size limit.
            chunks = prepare_speech(text, settings)
            speaker = None
            try:
                speaker = self._speaker_factory(settings)
                await speaker.check()
                await speaker.new_reply()
                pcm = bytearray()
                for style, spoken in chunks:
                    before = len(pcm)
                    async for audio in speaker.speak(spoken, style):
                        if len(pcm) + len(audio) > self._max_pcm_bytes:
                            raise ReadAloudError("speech_audio_too_large", "The generated answer exceeds the read-aloud audio limit.", 413)
                        pcm.extend(audio)
                    if len(pcm) == before:
                        raise ReadAloudError("speech_no_audio", "The original voice returned no audio for part of this answer.", 502)
                if len(pcm) % 2:
                    raise ReadAloudError("speech_invalid_audio", "The original voice returned an incomplete PCM sample.", 502)
                output = io.BytesIO()
                with wave.open(output, "wb") as wav:
                    wav.setnchannels(1)
                    wav.setsampwidth(2)
                    wav.setframerate(AUDIO_OUT_SAMPLE_RATE)
                    wav.writeframes(pcm)
                return output.getvalue()
            except SpeechUnavailable as error:
                raise ReadAloudError(error.code, str(error)[:300], 502) from error
            except (ReadAloudError, asyncio.CancelledError):
                raise
            except Exception as error:
                raise ReadAloudError("speech_failed", f"The original voice could not generate audio ({type(error).__name__}).", 502) from error
            finally:
                if speaker is not None:
                    try:
                        await asyncio.wait_for(speaker.close(), timeout=5.0)
                    except Exception as error:
                        logger.warning(f"Read aloud speaker cleanup failed ({type(error).__name__})")
