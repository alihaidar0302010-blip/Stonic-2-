#!/usr/bin/env python3
"""Small adapter that invokes Hermes Agent's bundled Edge TTS provider."""
import asyncio
import json
import os
import sys
from pathlib import Path

ALLOWED_VOICES={
    "en-US-AriaNeural","en-US-JennyNeural","en-US-AndrewNeural","en-US-BrianNeural",
    "en-GB-SoniaNeural","en-GB-RyanNeural","ur-PK-UzmaNeural","ur-PK-AsadNeural",
}

def main():
    request=json.loads(sys.stdin.readline())
    text=request.get("text") if isinstance(request,dict) else None
    voice=request.get("voice") if isinstance(request,dict) else None
    output=Path(os.environ.get("STONIC_HERMES_TTS_OUTPUT","")).resolve()
    if not isinstance(text,str) or not text.strip() or len(text)>5000:
        raise ValueError("Invalid speech text.")
    if voice not in ALLOWED_VOICES:
        raise ValueError("Unsupported Hermes voice.")
    if output.suffix.lower()!=".mp3" or not output.is_absolute():
        raise ValueError("Invalid temporary audio path.")
    from tools.tts_tool import _generate_edge_tts
    asyncio.run(_generate_edge_tts(text,str(output),{"provider":"edge","edge":{"voice":voice}}))
    if not output.is_file() or output.stat().st_size<128:
        raise RuntimeError("Hermes produced no speech audio.")
    print(json.dumps({"ok":True},separators=(",",":")))

if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok":False,"error":str(exc)[:700]},separators=(",",":")))
        raise SystemExit(1)
