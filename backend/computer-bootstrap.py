"""Load the recovered desktop runtime from a deep Windows project directory."""
import os
import runpy
import sys

runner = os.path.abspath(sys.argv[1])
sys.path.insert(0, os.path.dirname(runner))

def extended_path(value):
    if os.name != "nt" or not value or not os.path.isabs(value) or value.startswith("\\\\?\\"):
        return value
    if value.startswith("\\\\"):
        return "\\\\?\\UNC\\" + value[2:]
    return "\\\\?\\" + value

# Some shipped Python module names exceed MAX_PATH in this editable copy.
# Explicit extended paths let Python find them without changing OS settings.
sys.path[:] = [extended_path(value) for value in sys.path]
if "--check" in sys.argv[2:]:
    import gui_agents.s3.agents.agent_s
    import gui_agents.s3.agents.grounding
    import pyautogui
    print('{"event":"runtime_check","ok":true}', flush=True)
else:
    sys.argv = [runner]
    runpy.run_path(extended_path(runner), run_name="__main__")
