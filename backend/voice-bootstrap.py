"""Run the recovered voice engine with the relocated, shipped Python libraries."""
import os, sys, runpy
from pathlib import Path
root=Path(sys.argv[1]).resolve();check='--check' in sys.argv
def extended(value):
    value=str(value)
    return '\\\\?\\'+value if os.name=='nt' and os.path.isabs(value) and not value.startswith('\\\\?\\') else value
packages=root/'runtime/desktop/resources/voice-runtime/venv/Lib/site-packages'
sys.path.insert(0,extended(packages));sys.path.insert(0,extended(root/'features/voice'))
if check:
    import fastapi, pipecat, aiortc
    from stonic_voice import config
    from stonic_voice import pipeline
    print('{"event":"voice_runtime_check","ok":true}',flush=True)
else:
    runpy.run_path(extended(root/'features/voice/server.py'),run_name='__main__')
