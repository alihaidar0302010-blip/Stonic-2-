"""Update only Stonic-managed entries in the isolated Hermes MCP configuration."""
import json
import os
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, sys.argv[1])
import yaml

home = Path(sys.argv[2])
home.mkdir(parents=True, exist_ok=True)
target = home / "config.yaml"
request = json.load(sys.stdin)
config = yaml.safe_load(target.read_text(encoding="utf-8")) if target.exists() else {}
if config is None:
    config = {}
if not isinstance(config, dict):
    raise ValueError("The isolated Hermes config is not a mapping")
servers = config.get("mcp_servers") or {}
if not isinstance(servers, dict):
    raise ValueError("The isolated MCP config is not a mapping")
for key in request["previousIds"]:
    servers.pop(key, None)
for item in request["servers"]:
    key = item["id"]
    if key in servers:
        raise ValueError("An unmanaged MCP entry already uses that ID")
    entry = {"enabled": item["enabled"], "timeout": 120, "connect_timeout": 20,
             "sampling": {"enabled": False}, "elicitation": {"enabled": False}}
    if item["transport"] == "stdio":
        entry.update(command=item["command"], args=item["args"],
                     env={name: "${" + name + "}" for name in item["envNames"]})
    else:
        entry["url"] = item["url"]
        if item["transport"] == "sse":
            entry["transport"] = "sse"
    servers[key] = entry
config["mcp_servers"] = servers
serialized = yaml.safe_dump(config, allow_unicode=True, sort_keys=False)
temporary = None
try:
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=home,
                                     prefix=".stonic-mcp-", suffix=".tmp", delete=False) as f:
        temporary = f.name
        f.write(serialized)
    os.replace(temporary, target)
finally:
    if temporary and os.path.exists(temporary):
        os.unlink(temporary)
print(json.dumps({"ok": True, "managed": len(request["servers"])}))
