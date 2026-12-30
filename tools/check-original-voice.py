"""Offline wiring check: no microphone, Gemini requests, or real credentials."""
import asyncio
import os
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
def extended(value):
    value = str(value)
    return "\\\\?\\" + value if os.name == "nt" and not value.startswith("\\\\?\\") else value

sys.path.insert(0, extended(root / "runtime/desktop/resources/voice-runtime/venv/Lib/site-packages"))
sys.path.insert(0, extended(root / "features/voice"))
from stonic_voice import config, pipeline
from pipecat.processors.aggregators.llm_context import LLMContext
from stonic_voice.turns import sounds_finished

async def main():
    settings = config.set_app_config({
        "mode": "custom", "voice": "tts",
        "keys": {"gemini": "fixture-key-never-sent-to-google"},
        "brain": {"provider": "stonic", "model": "fixture-stonic-model"},
        "character": {"name": "Stonic", "gender": "female", "prompt": "Fixture personality."},
        "screen": {"aim": "off"}, "agent": {"tools": []},
    })
    settings.agent_limits.enabled = False
    assert config.missing_keys(settings) == []
    assert settings.voice_name == "Aoede"
    assert settings.voice_engine == "tts"
    assert settings.turn.finished_wait_secs == 0.65
    assert settings.turn.smart_turn_max_wait_secs == 1.5
    assert settings.turn.vad_confidence == 0.65
    for text in ["Haan", "نہیں", "Baat suno.", "ہاں"]:
        assert sounds_finished(text), text
    for text in ["aur", "lekin", "so I was thinking that", "wait..."]:
        assert not sounds_finished(text), text
    llm = pipeline.build_llm(settings)
    try:
        stream = await llm.get_chat_completions(LLMContext(messages=[{"role": "user", "content": "Offline fixture turn"}]))
        output = ""
        async for chunk in stream:
            if chunk.choices:
                output += chunk.choices[0].delta.content or ""
        assert output == "Original engine fixture response", repr(output)
        print("Original Pipecat brain adapter received the fixture stream.", flush=True)
    finally:
        await llm._client.close()

asyncio.run(main())
