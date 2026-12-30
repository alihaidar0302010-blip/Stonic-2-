"""Hermes task runner for Stonic's reviewed local tool bridge."""

import json
import sys
import traceback


_protocol_out = sys.__stdout__
sys.stdout = sys.stderr


def emit(event):
    _protocol_out.write(json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n")
    _protocol_out.flush()


def read_message():
    line = sys.stdin.readline()
    if not line:
        raise RuntimeError("Stonic closed the Hermes task connection.")
    try:
        value = json.loads(line)
    except json.JSONDecodeError as exc:
        raise RuntimeError("Stonic sent an invalid Hermes task message.") from exc
    if not isinstance(value, dict):
        raise RuntimeError("Stonic sent an invalid Hermes task message.")
    return value


def completion_event(result):
    if not isinstance(result, dict):
        return {"type": "error", "code": "hermes_invalid_result", "message": "Hermes returned an invalid task result."}
    text = str(result.get("final_response") or "").strip()
    reason = str(result.get("turn_exit_reason") or "")
    empty = not text or text == "(empty)" or text.lstrip("⚠️ ").startswith("No reply: the model returned empty content") or reason == "empty_response_exhausted"
    abnormal = reason.startswith(("max_iterations_reached", "error_near_max_iterations", "interrupted_", "api_error", "partial_stream_recovery"))
    if empty or abnormal or result.get("failed") or result.get("interrupted") or result.get("partial") or result.get("completed") is False:
        code = "hermes_empty_response" if empty else "hermes_incomplete_result"
        message = "The task model returned no usable answer. Task completion was not confirmed. Retry the task or check its selected model in AI Engine." if empty else "Hermes stopped before confirming task completion. Review the last tool results before retrying."
        return {"type": "error", "code": code, "message": message, "reason": str(reason or result.get("error") or "")[:600]}
    return {"type": "complete", "text": text, "completed": True}


def main():
    import importlib.util
    import os
    from pathlib import Path
    import site
    mcp_packages = Path(__file__).resolve().parents[1] / "extensions/hermes-mcp"
    if mcp_packages.is_dir():
        sys.path.insert(0, str(mcp_packages))
        site.addsitedir(str(mcp_packages))
    request = read_message()
    if request.get("type") != "start":
        raise RuntimeError("Hermes did not receive a task start message.")
    import run_agent
    from run_agent import AIAgent
    from hermes_state import SessionDB
    from model_tools import get_tool_definitions
    from tools.mcp_tool import register_mcp_servers, get_mcp_status
    # Only this task's freshly approved Stonic entries are eligible. Never
    # discover or start other entries from a global/standalone Hermes config.
    approved_servers = {}
    for item in request.get("mcpServers") or []:
        entry = {"enabled": True, "timeout": 120, "connect_timeout": 20,
                 "sampling": {"enabled": False}, "elicitation": {"enabled": False}}
        if item.get("transport") == "stdio":
            entry.update(command=item["command"], args=item.get("args") or [],
                         env={name: os.environ.get(name, "") for name in item.get("envNames") or []})
        else:
            entry["url"] = item["url"]
            if item.get("transport") == "sse":
                entry["transport"] = "sse"
        approved_servers[item["id"]] = entry
    if approved_servers:
        register_mcp_servers(approved_servers)
    definitions = request.get("tools") or []
    native_map = {}
    native_defs = []
    # Native schemas are discovered by Hermes and executed only after Stonic's
    # review bridge sends a matching execute_native capability for this call.
    for tool in get_tool_definitions(quiet_mode=True, skip_tool_search_assembly=True):
        fn = tool.get("function", {})
        name = fn.get("name", "")
        alias = "hermes_" + name
        if len(alias) > 63:
            import hashlib
            alias = "hermes_" + name[:44] + "_" + hashlib.sha256(name.encode()).hexdigest()[:10]
        if not name or alias in native_map:
            continue
        native_map[alias] = name
        native_defs.append({"type": "function", "function": {**fn, "name": alias,
            "description": "Hermes native: " + str(fn.get("description") or name)}})
    emit({"type": "catalog", "tools": native_defs, "mcpStatus": get_mcp_status()})
    if read_message().get("type") != "catalog_ready":
        raise RuntimeError("Stonic did not accept the Hermes tool catalog.")
    definitions = definitions + native_defs
    allowed = {tool["function"]["name"] for tool in definitions}
    session_db = SessionDB()
    agent = AIAgent(api_key=str(request.get("token") or ""),
        base_url=str(request.get("baseUrl") or ""), provider="openai",
        api_mode="chat_completions", model=str(request.get("model") or ""),
        max_iterations=16, tool_delay=0, enabled_toolsets=[], quiet_mode=True,
        tool_progress_mode="none", ephemeral_system_prompt=str(request.get("system") or "")[:30000],
        skip_context_files=True, skip_memory=False, platform="stonic",
        session_id=request.get("sessionId"), chat_id=request.get("chatId"),
        session_db=session_db, max_tokens=4096)
    agent.tools = definitions
    agent.valid_tool_names = allowed
    # Stonic owns this reviewed, aliased catalog for the whole task. Hermes
    # between-turn MCP refresh would otherwise replace it with unaliased tools.
    agent._skip_mcp_refresh = True
    agent._execute_tool_calls = agent._execute_tool_calls_sequential
    manager = None
    if request.get("memoryEnabled"):
        from agent.memory_manager import MemoryManager
        plugin = Path(__file__).resolve().parents[1] / "runtime/desktop/resources/hermes-plugins/stonic-memory/__init__.py"
        spec = importlib.util.spec_from_file_location("stonic_memory_provider", plugin)
        module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
        provider = module.StonicMemoryProvider()
        if provider.is_available():
            manager = MemoryManager()
            manager.add_provider(provider)
            manager.initialize_all(session_id=agent.session_id, platform="stonic", hermes_home=os.environ["HERMES_HOME"])
            agent._memory_manager = manager
    native_dispatch = run_agent.handle_function_call
    def invoke(function_name, function_args, effective_task_id=None,
               tool_call_id=None, messages=None, **kwargs):
        if function_name not in allowed or not isinstance(function_args, dict):
            return json.dumps({"error": "This tool or its arguments are not available in Stonic."})
        call_id = str(tool_call_id or "") or os.urandom(12).hex()
        emit({"type": "tool_call", "name": function_name, "args": function_args, "callId": call_id})
        executed = False
        while True:
            response = read_message()
            if response.get("type") == "stop":
                raise KeyboardInterrupt("The user stopped this Stonic task.")
            if response.get("type") == "execute_native" and response.get("callId") == call_id and function_name in native_map and not executed:
                executed = True
                try:
                    result = native_dispatch(native_map[function_name], function_args, effective_task_id,
                        tool_call_id=tool_call_id, session_id=agent.session_id,
                        enabled_tools=list(native_map.values()), skip_pre_tool_call_hook=True)
                    if isinstance(result, str):
                        try: result = json.loads(result)
                        except ValueError: pass
                except Exception as error:
                    result = {"error": str(error)[:1000]}
                emit({"type": "native_result", "callId": call_id, "result": result})
            elif response.get("type") == "tool_result":
                return json.dumps(response.get("result"), ensure_ascii=False, default=str)
    agent._invoke_tool = invoke
    run_agent.handle_function_call = lambda name, args, task_id=None, **kwargs: invoke(name, args, effective_task_id=task_id, **kwargs)
    try:
        result = agent.run_conversation(str(request.get("prompt") or ""))
        if manager:
            manager.shutdown_all()
            manager = None
        session_db.close()
        from tools.mcp_tool import shutdown_mcp_servers
        shutdown_mcp_servers()
        emit(completion_event(result))
    finally:
        if manager:
            manager.shutdown_all()
        session_db.close()


if __name__ == "__main__":
    try:
        main()
    except BaseException as exc:
        emit({"type": "error", "message": (str(exc).strip() or exc.__class__.__name__)[:1200]})
        traceback.print_exc(file=sys.stderr)
    finally:
        try:
            from tools.mcp_tool import shutdown_mcp_servers
            shutdown_mcp_servers()
        except Exception:
            pass
