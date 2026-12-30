"""Beta ka dimagh jo kaam bhi karta hai — Claude Agent SDK par.

Pehle Beta sirf bolta tha (dimagh = ek seedhi chat call). Ab dimagh Claude Code
wala hi engine hai (Anthropic ki `claude-agent-sdk`): wohi loop jo sochta hai,
tool chalata hai, natija dekhta hai, aur phir aage barhta hai — aur beech mein
bolta bhi rehta hai. Koi doosra agent nahi, koi hand-off nahi: jo awaaz baat
kar rahi hai wohi PowerShell chala rahi hai.

    user ka jumla ──> AgentBrain.say() ──> Claude (SDK ka apna process)
                                             │  lafz ba lafz jawab ──> awaaz
                                             │  tool call ──> pehra (safety.py) ──> chalta hai
                                             └─ natija ──> agla qadam … ──> "ho gaya"

Is file mein do cheezein hain:

    AgentBrain              SDK ke saath baat (Pipecat se azaad — akele test hota hai)
    ClaudeAgentLLMService   Pipecat ki pipeline mein us ki jagah (patla sa jor)

Teen baatein jo naap kar tay huin (12 Oct 2026, Haiku 5.5):

  - Pehla lafz ~0.9 s mein aata hai, aur tool se PEHLE model khud ek line bolta
    hai ("Checking the clock now") — wo line tool ke chalne ke dauran sunai deti hai.
  - Kaam ke dauran user kuch poochhe to wo jumla SDK ko usi waqt de diya jata
    hai; model usay agle qadam par dekhta hai, jawab deta hai, aur kaam jari
    rakhta hai. Is ke liye kaam rokna nahi parta.
  - Sirf baat (koi tool nahi) ke beech user bol pare to jawab wahin kaat diya
    jata hai (`interrupt`) — warna purana jawab poora likha jata aur naya der se aata.

Tools teen tarah ke hain:

    SDK ke apne      PowerShell, Read, Write, Edit, Glob, Grep — isi process mein chalte hain
    Stonic ke apne   recall / remember / web_search … — app ke andar chalte hain
                     (wohi code jo asal voice assistant ka hai); yahan se sirf
                     hukm jata hai (bridge.py) aur natija wapas aata hai
    Screen ke haath  screenshot, left_click, type, key … — yahin chalte hain
                     (screen.py): dimagh khud screen dekhta aur mouse / keyboard
                     chalata hai. User ne Settings mein band kiye hon to nahi milte.
"""

from __future__ import annotations

import asyncio
import os
import time
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from dataclasses import dataclass, field
from typing import Any

from loguru import logger

from stonic_voice import safety
from stonic_voice.floor import SpeakTagScrubber, open_reply, settle_reply
from stonic_voice.screen import PREFIX as SCREEN_PREFIX
from stonic_voice.screen import SERVER as SCREEN_SERVER
from stonic_voice.screen import ScreenTools, label_for

# SDK ka process is engine ka mahaul (environment) wirse mein leta hai. User ki
# machine par us ke apne Claude Code ki settings ho sakti hain (kisi aur server
# ka pata, koi aur key, Bedrock/Vertex ka raasta) — wo Stonic ke dimagh ko ghalat
# jagah bhej deti. Engine ko in mein se kisi ki zaroorat nahi; jo chahiye wo
# `AgentConfig.env` mein saaf likha jata hai.
for _name in list(os.environ):
    if _name.startswith(("ANTHROPIC_", "CLAUDE_", "CLAUDECODE")):
        os.environ.pop(_name, None)

# SDK har connect par pehle `claude -v` alag process chala kar version jaanchta
# hai — phir asli process. Hamara CLI SDK ke andar hi bundled hai (SDK pehle wohi
# chunta hai, `_find_bundled_cli`), is liye ye jaanch hamesha paas hoti hai aur
# sirf ek izafi 245 MB exe ka uthna hai: thande / antivirus wale PC par seconds.
# SDK ka apna sarkari switch; sirf engine ke apne process mein (upar wali safai ke baad).
os.environ["CLAUDE_AGENT_SDK_SKIP_VERSION_CHECK"] = "1"

from claude_agent_sdk import (  # noqa: E402
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    HookMatcher,
    PermissionResultAllow,
    PermissionResultDeny,
    ResultMessage,
    StreamEvent,
    TaskNotificationMessage,
    TaskStartedMessage,
    TaskUpdatedMessage,
    ToolResultBlock,
    UserMessage,
    create_sdk_mcp_server,
    tool,
)

MCP_SERVER = "stonic"
MCP_PREFIX = f"mcp__{MCP_SERVER}__"

# Interrupt ke baad us turn ke baqi paigham nazar-andaz hote hain jab tak us ka
# "khatam" na aaye. Wo kisi wajah se na aaye to itni der baad pehra khud hat
# jata hai — warna agla jawab bhi nigal liya jata.
DROP_FAILSAFE_SECS = 12.0

# "Pehle bolo, phir karo" — pehra, sirf hidayat nahi.
#
# Naapa hua (13 Oct 2026, Haiku 5.5, 8 hukm ek hi baat-cheet mein): prompt ki
# hidayat par model pehle do hukmon par tool se pehle bola, phir paanch dafa
# chup-chaap tool chalata raha — user ne 4+ second khamoshi suni. Har jumle ke
# saath yaad-dihani bhejne se bhi farq nahi para (2/8).
#
# Is liye ye code mein pakka hai: user ke jumle ke baad model ne abhi kuch bola
# na ho aur wo seedha tool bulaye, to wo call EK dafa lauta di jati hai is
# jawab ke saath. Model line bolta hai aur wohi call dobara karta hai. Qeemat:
# us ek dafa ~1 second; faida: user ko kabhi lambi khamoshi nahi milti, aur
# model usi baat-cheet mein ye aadat pakar leta hai.
SPEAK_FIRST = (
    "NOT RUN YET: they are listening and have heard nothing since they spoke. Say one short line out loud "
    "about what you are doing, then call this tool again with the same input."
)

# Screen ke kaam ke beech user bol para (agent_service.py `_on_context`): kaam wahin
# roka gaya aur us ka jumla naye jawab ke taur par diya gaya. Ye line dimagh ko
# batati hai ke wo kahan khara hai.
#
# Pehle ye jumla SDK ki "qatar" se jata tha (chalte jawab ke agle tool par).
# Naapa (13 Oct 2026, Haiku 5.5, screen ka kaam): user ne pehli tasveer par kaha
# "nahi, naam ye rakho" — dimagh ne purana naam hi likha aur Apply bhi daba diya
# ("as you first asked"), aur naye jumle ka zikr sirf aakhir mein kiya. Wajah do:
# qatar wala jumla "pehle chalta kaam poora karo" ke saath pohnchta hai, aur ek
# jawab ke saare kaam (click, type, Apply) us se pehle chal chuke hote hain.
CUT_IN = (
    "[They said this while you were in the middle of the job, so the job is paused right where it was. Follow what they say now: "
    "if they changed what they want, carry on from where things stand with the new instruction; if they only asked something, "
    "answer in a sentence and pick the job back up. Look at the screen again before your next action.]"
)
# "Ruk jao" ne screen ka kaam roka. Naapa: 1040 harf ki tehreer 72 par ruki, aur
# dimagh ne kaha "kuch nahi likha gaya" — use roke gaye kaam ka natija milta hi
# nahi. Ye line use sach batane deti hai.
STOPPED_MID = "[The job stopped at that moment. The action that was running may be partly done — for example, some of the text may already be typed.]"

# Shor (khansi, kursi, "hmm") ne Stonic ka jawab beech mein kaata aur us mein koi
# lafz nahi tha (agent_service.py `_answer_unheard`): user ki baat ka jawab us
# tak pohncha hi nahi. Naya jumla nahi — dimagh ke paas wo baat pehle se hai.
# Asal log (21 Oct 2026): "Hello" ke baad dimagh soch raha tha, shor aaya, jawab
# kata — aur Stonic tab tak chup raha jab tak user ne dobara nahi poochha.
UNHEARD_RETRY = "[A short noise cut in before your reply reached them — no new words. They are still waiting: reply to their last message now.]"

# Peeche chalta command khatam (SDK ke `TERMINAL_TASK_STATUSES`).
_JOB_OVER = frozenset({"completed", "failed", "stopped", "killed"})
# "Ruk jao" aaya aur peeche kaam chal rahe hain: faisla dimagh ka ke user ka
# matlab wo bhi hain ya sirf saamne wala kaam.
JOBS_RUNNING = "[Still running in the background: {jobs}. If they mean one of these, stop it with TaskStop; otherwise leave it running.]"

# Notebook (SDK ka session) ki file disk par na mile to SDK yehi kehta hai —
# process band hota hai (naapa, 14 Oct 2026, CLI 2.1.294). Is liye resume se
# pehle file dekhi jati hai (`saved_session`), aur phir bhi aaye to nayi notebook.
RESUME_MISSING = "No conversation found with session ID"


def saved_session(home: str, session_id: str) -> bool:
    """Is chat ki notebook disk par hai? (`CLAUDE_CONFIG_DIR/projects/<folder>/<id>.jsonl`)

    Folder ka naam SDK kaam ke folder (cwd) se banata hai; har folder dekh liya
    jata hai, taake us ke naam ke qaide par hum na tikein. Khali file = nahi.
    """
    if not home or not session_id:
        return False
    projects = Path(home) / "projects"
    try:
        return any(path.is_file() and path.stat().st_size > 0 for path in projects.glob(f"*/{session_id}.jsonl"))
    except OSError:
        return False

# Baat-cheet ka ehsaas (floor.py): dimagh ne tay kiya ke suni hui baat us se nahi
# thi (`<quiet:aside>`). Us jawab mein koi tool nahi chalta — kamre mein kisi ka
# "ye files delete kar do yaar" Stonic ka hukm nahi. Kaam ke beech aisi baat aaye
# to kaam jari rehta hai (`mid_job`); ye pehra sirf naye, khali turn par hai.
QUIET_TOOLS = "NOT RUN: you decided these words were not meant for you, so nothing runs. End your turn now without saying anything."
# Moqa (Floor / Awareness) aaya aur dimagh abhi uth raha hai: itni der intezar.
CUE_READY_WAIT_SECS = 15.0
# Khamoshi ka moqa (floor.py `due`): sirf bolne ya chup rehne ka faisla, kaam nahi.
CUE_TOOLS = "NOT RUN: this moment is only for a short spoken line or <quiet:rest>. Nothing runs until they speak to you."

Listener = Callable[[str, dict[str, Any]], Awaitable[None]]
AppCall = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]


@dataclass
class AppTool:
    """Stonic ka apna tool, jaisa app ne bataya (naam, kaam, arguments ka naqsha)."""

    name: str
    description: str
    schema: dict[str, Any]


@dataclass
class AgentConfig:
    model: str
    system_prompt: str
    env: dict[str, str]
    cwd: str
    effort: str = "low"
    thinking: dict[str, Any] | None = None
    builtin_tools: list[str] = field(default_factory=lambda: ["PowerShell", "Read", "Write", "Edit", "Glob", "Grep", "TaskStop"])
    app_tools: list[AppTool] = field(default_factory=list)
    max_turns: int = 40
    # Baat-cheet ka ehsaas (floor.py): dimagh `<quiet:…>` likh kar chup reh sakta hai.
    floor: bool = False
    # Beta ki "notebook" (SDK ka session, Claude Code jaisa): app har chat ko ek
    # UUID deta hai. Disk par ho to `resume` — poori pichli baat, tools samet;
    # na ho to isi naam se nayi. Khali = SDK khud naam rakhe.
    session_id: str = ""
    resume: bool = False
    # Resume nakaam ho (notebook kharab / gayab) to nayi notebook isi prompt se —
    # jis mein chat ki pichli baat likhi hai. None = `system_prompt` hi.
    fresh_system_prompt: str | None = None


# ── SDK ke process ka mahaul ─────────────────────────────────────────────────


def base_env(home: str) -> dict[str, str]:
    """Har raaste par ek jaisa hissa.

    `home` SDK ka apna ghar hai (CLAUDE_CONFIG_DIR): user ke apne Claude Code
    (~/.claude) se bilkul alag — na us ka login yahan chalta hai, na us ki
    settings, na us ki yaad.
    """
    return {
        "CLAUDE_CONFIG_DIR": home,
        "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
        # Update ki jaanch, telemetry aur error report: Stonic ke andar in ka koi kaam nahi.
        "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
        "DISABLE_AUTOUPDATER": "1",
        # Windows par Git Bash ho ya na ho, hukm PowerShell mein chalein.
        "CLAUDE_CODE_USE_POWERSHELL_TOOL": "1",
        # Hamare apne tools thore hain: un ka naqsha shuru se saamne ho. (Default
        # mein SDK unhein "talash" ke peeche rakhta hai — har pehli call par ek
        # qadam zyada, aur awaaz mein wo qadam sunai deta hai.)
        "ENABLE_TOOL_SEARCH": "false",
    }


def key_env(api_key: str) -> dict[str, str]:
    """Custom API: user ki apni Anthropic key, seedha Anthropic par."""
    return {"ANTHROPIC_API_KEY": api_key}


# OpenRouter ka Anthropic-jaisa raasta (openrouter.ai/docs, "Claude Code integration").
OPENROUTER_ANTHROPIC_URL = "https://openrouter.ai/api"


def openrouter_env(api_key: str, model: str) -> dict[str, str]:
    """Custom API, OpenRouter par Claude: request OpenRouter ke Anthropic-jaise raste se.

    OpenRouter ki hidayat: key `ANTHROPIC_AUTH_TOKEN` mein, aur `ANTHROPIC_API_KEY`
    saaf khali (warna SDK Anthropic ki key dhoondta hai). SDK ke andar ke chhote
    kaam (haiku / sonnet / opus ke naam se) bhi isi model par — OpenRouter ke naam
    "anthropic/…" hain, Anthropic ke apne naam wahan bharose se nahi chalte.
    """
    return {
        "ANTHROPIC_BASE_URL": OPENROUTER_ANTHROPIC_URL,
        "ANTHROPIC_AUTH_TOKEN": api_key,
        "ANTHROPIC_API_KEY": "",
        "ANTHROPIC_DEFAULT_HAIKU_MODEL": model,
        "ANTHROPIC_DEFAULT_SONNET_MODEL": model,
        "ANTHROPIC_DEFAULT_OPUS_MODEL": model,
        "CLAUDE_CODE_SUBAGENT_MODEL": model,
    }


def cloud_env(gateway_url: str, token: str, purpose: str) -> dict[str, str]:
    """Stonic Cloud: Claude ki request hamare gateway se guzarti hai (`/v1/messages`).

    Key gateway ke paas hai; yahan sirf user ka Stonic token jata hai. `purpose`
    se hisaab mein ye kharcha Beta ke dimagh ke naam likha jata hai.
    """
    return {
        "ANTHROPIC_BASE_URL": gateway_url,
        "ANTHROPIC_AUTH_TOKEN": token,
        "ANTHROPIC_CUSTOM_HEADERS": f"x-stonic-purpose: {purpose}",
    }


# ── Tool ka chhota sa naam, screen ke liye ───────────────────────────────────

_LABELS = {
    "recall": "Checking memory",
    "remember": "Saving to memory",
    "follow_up": "Noting a follow-up",
    "web_search": "Searching the web",
    "take_screenshot": "Looking at the screen",
    "look_at_camera": "Looking through the camera",
    "clipboard_read": "Reading the clipboard",
    "clipboard_write": "Copying to the clipboard",
    "send_notification": "Sending a notification",
    "manage_notes": "Working with notes",
    "manage_tasks": "Working with tasks",
}
_BUILTIN_LABELS = {"TaskStop": "Stopping a background job"}


_FILE_VERBS = {"Read": "Reading", "Write": "Writing", "Edit": "Editing"}


def _clip(text: Any, limit: int = 90) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def describe_tool(name: str, args: dict[str, Any]) -> str:
    """"Abhi kya ho raha hai" — ek chhoti line. Model PowerShell ke saath khud wazahat likhta hai."""
    if name in safety.SHELL_TOOLS:
        return _clip(args.get("description") or args.get("command") or "Running a command")
    if name in _FILE_VERBS:
        target = os.path.basename(str(args.get("file_path") or "")) or "a file"
        return f"{_FILE_VERBS[name]} {_clip(target, 60)}"
    if name in ("Glob", "Grep"):
        return f"Searching files for {_clip(args.get('pattern') or '', 50)}".rstrip()
    if name.startswith(SCREEN_PREFIX):
        return label_for(name, args)
    if name in _BUILTIN_LABELS:
        return _BUILTIN_LABELS[name]
    if name.startswith(MCP_PREFIX):
        short = name[len(MCP_PREFIX):]
        return _LABELS.get(short, short.replace("_", " ").capitalize())
    return name


# ── App ki chat ke liye: tool ne kya liya, kya diya ──────────────────────────
#
# App ka voice panel har qadam dikhata hai (Input / Output khol kar). Wahan sirf
# parhne ke liye — is liye lambi cheezein kaat di jati hain (poori file ki
# tehreer, bara natija) taake data channel aur chat ki file na phoolein.

TOOL_ARG_CHARS = 1500
TOOL_OUTPUT_CHARS = 6000
_ARG_ITEMS = 40
_ARG_DEPTH = 4


def tool_args(value: Any, depth: int = 0) -> Any:
    """Tool ke arguments, JSON ke qabil aur chhote."""
    if isinstance(value, str):
        return value if len(value) <= TOOL_ARG_CHARS else value[:TOOL_ARG_CHARS] + f"… [{len(value) - TOOL_ARG_CHARS} more characters]"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if depth >= _ARG_DEPTH:
        return "…"
    if isinstance(value, dict):
        return {str(key): tool_args(item, depth + 1) for key, item in list(value.items())[:_ARG_ITEMS]}
    if isinstance(value, (list, tuple)):
        return [tool_args(item, depth + 1) for item in list(value)[:_ARG_ITEMS]]
    return _clip(value, 200)


def tool_output(content: Any) -> str:
    """SDK ka tool natija (text ya blocks) — parhne wala text. Tasveer ki jagah sirf us ka zikr."""
    if content is None:
        return ""
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        parts: list[str] = []
        for block in content:
            kind = block.get("type") if isinstance(block, dict) else getattr(block, "type", "")
            if kind == "text":
                parts.append(str(block.get("text") if isinstance(block, dict) else getattr(block, "text", "")))
            elif kind == "image":
                parts.append("[image]")
        text = "\n".join(part for part in parts if part)
    else:
        text = str(content)
    text = text.strip()
    return text if len(text) <= TOOL_OUTPUT_CHARS else text[:TOOL_OUTPUT_CHARS] + f"\n… [{len(text) - TOOL_OUTPUT_CHARS} more characters]"


# ── SDK ki ghalti ko wo lafz dena jo errors.py pehchanta hai ─────────────────

_ERROR_HINTS = {
    "authentication_failed": "authentication_error invalid x-api-key",
    "billing_error": "credit balance is too low",
    "rate_limit": "rate_limit",
    "server_error": "overloaded",
    "invalid_request": "invalid_request",
}


class AgentBrain:
    """Ek baat-cheet ka dimagh. `start()` → `say()` jitni dafa chaho → `stop()`."""

    def __init__(self, config: AgentConfig, *, listener: Listener, call_app: AppCall | None = None, screen: ScreenTools | None = None) -> None:
        self._config = config
        self._listener = listener
        self._call_app = call_app
        # Screen ke haath (screen.py). None = is baat-cheet mein nahi (user ne band kiye, ya Windows nahi).
        self._screen = screen
        if screen is not None:
            screen.bind(self)
        self._client: ClaudeSDKClient | None = None
        self._reader: asyncio.Task[None] | None = None
        self._ready = asyncio.Event()
        self._closed = False
        self._consent = safety.Consent()
        self._started_at = 0.0
        # Notebook: koi jawab poora hua (ab resume ki nakaami ka sawal nahi), aur aakhri paigham.
        self._settled = False
        self._last_query = ""

        # Turn ka haal.
        self._working = False      # model kuch kar raha hai (jawab likh raha hai ya tool chala raha hai)
        self._used_tools = False   # is turn mein koi tool chala (yani "kaam", sirf baat nahi)
        self._reply_open = False   # awaaz ke liye ek jawab khula hai
        self._cut = False          # user ne is paigham ko kaat diya: us ka baqi text nahi bola jayega
        self._user_speaking = False
        self._unheard = False      # model ne kuch likha jo user ne suna nahi
        self._drop_until = 0.0     # interrupt ke baad: is waqt tak (ya "khatam" tak) sab nazar-andaz
        self._error_told = False   # is turn ki ghalti bata di gayi (ek hi dafa batani hai)
        # "Pehle bolo, phir karo" (SPEAK_FIRST).
        self._spoke = False        # user ke aakhri jumle ke baad model ne kuch bola
        self._message_seq = 0      # model ke paighamon ki ginti
        self._nudged_seq = -1      # jis paigham ke tools "pehle bolo" keh kar lautaye gaye
        self._tools: dict[str, str] = {}
        self._tool_started: dict[str, float] = {}   # tool id -> kab chala (app ki chat mein waqt)
        # Chalte paigham ke tools, tarteeb se (screen.py: "ye is jawab ka aakhri kaam hai?").
        self._message_tools: list[tuple[str, str]] = []
        self._message_done = False
        self._current_tool: str | None = None
        self._last_tool = ""       # is jawab mein aakhri chala hua tool (naam)
        # Peeche chalte command (SDK ka `run_in_background`).
        self._background_calls: set[str] = set()   # wo tool calls jo peeche gaye
        self._jobs: dict[str, str] = {}            # task id -> ek line ka bayan
        self._notice_due = False   # ek kaam khatam hua: session ab KHUD ek jawab shuru karega
        # Baat-cheet ka ehsaas (floor.py) — "ye baat mujh se hai?" Har paigham ka
        # shuru parh kar: `<quiet…` = kuch nahi bola jata.
        self._gate = "open"        # "pending" (shuru dekh rahe hain) | "open" (bolo) | "quiet" (sab nigal lo)
        self._gate_buf = ""
        # Jawab ke beech / aakhir mein bhatka `<for-me>` / `</for-me>` — na chat mein, na awaaz mein.
        self._tags = SpeakTagScrubber()
        self._awaiting = False     # user ke jumle / moqe ka faisla abhi baqi
        self._may_continue = False  # wo jumla kaam ke beech aaya: chup ke baad bhi kaam jari
        self._quiet_turn = False   # is turn ka faisla "chup": koi tool nahi, koi lafz nahi
        self._cue_turn = False     # ye turn khamoshi ka moqa hai (floor.py `due`), user ka jumla nahi
        self._held: str | None = None  # jumla jis ka faisla baqi: ijazat aur screen ka taala tab, jab baat Stonic se nikle

    # ── Zindagi ─────────────────────────────────────────────────────────────

    @property
    def working(self) -> bool:
        return self._working

    @property
    def closed(self) -> bool:
        """`stop()` ho chuka — ye dimagh ab kisi kaam ka nahi."""
        return self._closed

    @property
    def doing_work(self) -> bool:
        """Kaam chal raha hai (tool chal chuka), sirf baat nahi."""
        return self._working and self._used_tools

    @property
    def jobs(self) -> list[str]:
        """Peeche chalte kaam (un ka bayan). Khali = koi nahi."""
        return list(self._jobs.values())

    @property
    def on_screen(self) -> bool:
        """Is waqt screen ka kaam chal raha hai (aakhri chala hua tool mouse / keyboard / tasveer ka tha)?"""
        return self.doing_work and self._last_tool.startswith(SCREEN_PREFIX)

    @property
    def resuming(self) -> bool:
        """Is chat ki purani notebook khol rahe hain (pichli baat dimagh ke paas hai)."""
        return self._config.resume

    def _options(self) -> ClaudeAgentOptions:
        config = self._config
        kwargs: dict[str, Any] = dict(
            model=config.model,
            # `snapshot: False`: notebook prompt ko "pakar" kar nahi rakhti — resume par
            # bhi har dafa yehi taaza prompt jata hai (aaj ki yaadash, waqt, settings).
            # Default (True) mein CLI pehli dafa wala prompt hamesha bhejta hai —
            # naapa, 14 Oct 2026, CLI 2.1.294. Pichli baat notebook se aati hai.
            system_prompt={"type": "custom", "prompt": config.system_prompt, "snapshot": False},
            tools=list(config.builtin_tools),
            permission_mode="default",
            can_use_tool=self._can_use_tool,
            hooks={"PreToolUse": [HookMatcher(hooks=[self._pre_tool_use])]},
            # User ki apni Claude Code settings / CLAUDE.md is dimagh mein nahi aatin.
            setting_sources=[],
            include_partial_messages=True,
            cwd=config.cwd,
            effort=config.effort,
            max_turns=config.max_turns,
            env=config.env,
            # Baat-cheet SDK ki apni notebook mein (CLAUDE_CONFIG_DIR/projects,
            # sirf is PC par) — Claude Code jaisi: chat dobara khule to wahin se.
            stderr=lambda line: logger.debug(f"claude: {line.rstrip()[:400]}"),
        )
        if config.session_id:
            kwargs["resume" if config.resume else "session_id"] = config.session_id
        if config.thinking is not None:
            kwargs["thinking"] = config.thinking
        servers: dict[str, Any] = {}
        if config.app_tools and self._call_app is not None:
            servers[MCP_SERVER] = create_sdk_mcp_server(name=MCP_SERVER, version="1.0.0", tools=[self._bridge_tool(spec) for spec in config.app_tools])
        if self._screen is not None:
            servers[SCREEN_SERVER] = create_sdk_mcp_server(name=SCREEN_SERVER, version="1.0.0", tools=self._screen.sdk_tools())
        if servers:
            kwargs["mcp_servers"] = servers
        return ClaudeAgentOptions(**kwargs)

    # ── Chalte jawab ka haal (screen.py ke liye) ────────────────────────────

    def current_tool_id(self) -> str | None:
        """Wo tool jo abhi chal raha hai (pehre se guzar chuka)."""
        return self._current_tool

    def message_seq(self) -> int:
        return self._message_seq

    def later_tool_names(self, tool_id: str | None) -> list[str] | None:
        """Isi paigham mein is tool ke BAAD aane wale tools. None = abhi pata nahi (paigham aa raha hai)."""
        ids = [item[0] for item in self._message_tools]
        if not tool_id or tool_id not in ids:
            return None
        later = [name for _id, name in self._message_tools[ids.index(tool_id) + 1:]]
        # SDK tool ko us waqt bhi chala deta hai jab jawab abhi aa raha ho. Agla
        # tool nazar aa chuka ho to jawab maloom hai; warna jawab poora hone tak "pata nahi".
        return later if later or self._message_done else None

    async def start(self) -> None:
        """SDK ka process uthao (~0.5–1.5 s). Is ke baad `say()` foran chalta hai."""
        if self._closed:
            # Uthne se pehle hi band kar diya gaya (pehle se utha dimagh jo kaam na aaya): process hi mat uthao.
            self._ready.set()
            return
        started = time.perf_counter()
        try:
            client = ClaudeSDKClient(options=self._options())
            await client.connect()
        except Exception as error:  # noqa: BLE001 — jo bhi ho, user ko saaf wajah dikhni chahiye
            # Notebook disk se gayab (dekhne aur kholne ke beech mitayi gayi): nayi notebook.
            if self._resume_lost(str(error)) and await self._start_fresh(str(error)):
                self._ready.set()
                return
            logger.error(f"Agent ka dimagh uth na saka: {type(error).__name__}: {error}")
            self._ready.set()
            await self._emit("error", {"detail": f"agent_start_failed: {type(error).__name__}: {error}", "fatal": True})
            return
        if self._closed:
            await self._disconnect(client)
            return
        self._client = client
        self._reader = asyncio.create_task(self._read(client), name="stonic-agent-reader")
        self._ready.set()
        logger.info(
            f"Agent ka dimagh tayyar — {self._config.model}, {round((time.perf_counter() - started) * 1000)} ms"
            + (f", notebook {'resume' if self._config.resume else 'nayi'}" if self._config.session_id else "")
        )
        await self._tell_session()

    # ── Notebook (SDK ka session) ───────────────────────────────────────────

    async def _tell_session(self) -> None:
        """App ko batao is chat ki notebook kaunsi hai — wo chat ke saath yaad rakhti hai."""
        if self._config.session_id:
            await self._emit("session", {"id": self._config.session_id, "resumed": self._config.resume})

    async def _query(self, client: ClaudeSDKClient, text: str) -> None:
        # Aakhri paigham yaad: resume nakaam ho to nayi notebook par yehi dobara jata hai.
        self._last_query = text
        await client.query(text)

    def _resume_lost(self, detail: str) -> bool:
        """Purani notebook khul na saki (mitayi gayi / kharab) — aur abhi tak koi jawab nahi bana."""
        return self._config.resume and not self._settled and not self._closed and RESUME_MISSING in detail

    async def _start_fresh(self, detail: str) -> bool:
        """Resume nakaam: nayi notebook (chat ki pichli baat prompt mein), aur wohi paigham dobara.

        False = nayi bhi na uth saki — bulane wala asal ghalti batata hai.
        """
        config = self._config
        logger.warning(f"Agent: notebook {config.session_id} resume nahi hui ({detail[:160]}) — nayi notebook se")
        config.resume = False
        config.session_id = str(uuid.uuid4())
        if config.fresh_system_prompt:
            config.system_prompt = config.fresh_system_prompt
        old, self._client = self._client, None
        if old is not None:
            await self._disconnect(old)
        try:
            client = ClaudeSDKClient(options=self._options())
            await client.connect()
        except Exception as error:  # noqa: BLE001
            logger.error(f"Agent: nayi notebook bhi na khul saki: {type(error).__name__}: {error}")
            return False
        if self._closed:
            await self._disconnect(client)
            return True
        self._client = client
        self._reader = asyncio.create_task(self._read(client), name="stonic-agent-reader")
        await self._tell_session()
        if self._last_query:
            self._working = True
            try:
                await client.query(self._last_query)
            except Exception as error:  # noqa: BLE001
                logger.error(f"Agent: nayi notebook par paigham na gaya: {error}")
                return False
        return True

    async def stop(self, *, touch_hands: bool = True) -> None:
        """Dimagh band. `touch_hands=False`: screen ke haath (sab baat-cheeton ke
        shared) ka chalta kaam mat roko — us dimagh ke liye jis ne kabhi screen
        chalayi hi nahi (pehle se utha dimagh jo istemal na hua)."""
        self._closed = True
        self._ready.set()
        reader, self._reader = self._reader, None
        client, self._client = self._client, None
        if self._screen is not None:
            await self._screen.close(cancel_hands=touch_hands)
        if reader is not None:
            reader.cancel()
        if client is not None:
            await self._disconnect(client)

    @staticmethod
    async def _disconnect(client: ClaudeSDKClient) -> None:
        try:
            await asyncio.wait_for(client.disconnect(), timeout=5)
        except Exception as error:  # noqa: BLE001
            logger.debug(f"Agent ka process band karte hue: {error}")

    # ── User ki taraf se ────────────────────────────────────────────────────

    async def say(self, text: str, *, note: str = "", mid_job: bool = False) -> None:
        """User ka mukammal jumla. Kaam chal raha ho to model usay agle qadam par dekhta hai.

        `note`: is jumle ne screen ka chalta kaam roka hai (bulane wala pehle
        `interrupt()` kar chuka) — dimagh ko bataya jata hai ke wo kahan khara
        hai (CUT_IN ya STOPPED_MID). Baat-cheet ka ehsaas chalu ho to us ka
        "moment" note bhi isi mein aata hai.

        `mid_job`: jumla kaam ke beech aaya. Dimagh use "kisi aur se" samjhe to
        kaam jari rehta hai (sirf wo jumla nazar-andaz).
        """
        text = str(text or "").strip()
        if not text:
            return
        await self._ready.wait()
        client = self._client
        if client is None or self._closed:
            return
        query = text
        if self._unheard:
            # Model ki yaad mein wo line "kahi ja chuki" hai; user ne suni nahi.
            query = f"{query}\n\n[They were speaking over you, so they did not hear your last line.]"
            self._unheard = False
        if note:
            query = f"{query}\n\n{note}"
        await self._send_turn(client, query, line=text, mid_job=mid_job)

    async def retry(self, line: str) -> bool:
        """User ki aakhri baat (`line`) ka jawab us tak nahi pohncha — shor ne kaata, koi lafz nahi.

        Dimagh ke paas wo baat pehle se hai (notebook mein); sirf UNHEARD_RETRY
        jata hai. `line` ijazat aur screen ke taale ke liye — wohi jo `say` mein.
        False = abhi nahi (dimagh kaam mein hai ya band).
        """
        line = str(line or "").strip()
        client = self._client
        if not line or client is None or self._closed or self._working:
            return False
        self._unheard = False  # note khud batata hai ke jawab nahi pohncha
        await self._send_turn(client, UNHEARD_RETRY, line=line, mid_job=False)
        return True

    async def _send_turn(self, client: ClaudeSDKClient, query: str, *, line: str, mid_job: bool) -> None:
        """User ki taraf se ek turn dimagh ko (`say` / `retry`). `line` = user ke apne lafz."""
        if self._config.floor:
            # Ye baat Stonic se hai ya kisi aur se — dimagh ka faisla abhi aana
            # hai. Ijazat ("haan, kar do") aur screen ka taala tab, jab baat Stonic
            # se nikle: kamre mein kisi ka "haan" ya "chalo" Stonic ki ijazat nahi.
            self._awaiting = True
            self._may_continue = mid_job
            self._quiet_turn = False
            self._cue_turn = False
            self._held = line
        else:
            self._consent.user_spoke()
            if self._screen is not None:
                self._screen.user_spoke(line)
        self._spoke = False
        self._nudged_seq = -1
        self._working = True
        try:
            await self._query(client, query)
        except Exception as error:  # noqa: BLE001
            self._working = False
            await self._emit("error", {"detail": f"agent_send_failed: {type(error).__name__}: {error}", "fatal": True})

    async def cue(self, text: str) -> bool:
        """Khamoshi mein Stonic ka apna moqa (floor.py `due`): user ne kuch nahi kaha.

        Dimagh khud tay karta hai — ek chhoti pukaar, ya `<quiet:rest>`. Is turn
        mein koi tool nahi chalta (CUE_TOOLS), aur na ijazat milti hai: user bola
        hi nahi. False = abhi moqa nahi (dimagh kaam mein hai ya band).

        Dimagh abhi uth raha ho to us ka intezar (CUE_READY_WAIT_SECS): Awareness
        baat-cheet khud khol kar foran bolti hai — judna ~0.1 s, dimagh ka uthna
        0.5–1.5 s. Intezar na ho to wo pehli baat chup chaap gir jati.
        """
        text = str(text or "").strip()
        if not text:
            return False
        try:
            await asyncio.wait_for(self._ready.wait(), timeout=CUE_READY_WAIT_SECS)
        except asyncio.TimeoutError:
            logger.warning("Agent: moqa aaya magar dimagh waqt par tayyar na hua — chhor diya")
            return False
        client = self._client
        if client is None or self._closed or self._working:
            return False
        self._awaiting = True
        self._may_continue = False
        self._quiet_turn = False
        self._cue_turn = True
        self._held = None
        # "Pehle bolo" ka pehra yahan nahi: is turn mein koi tool chalta hi nahi.
        self._spoke = True
        self._nudged_seq = -1
        self._working = True
        try:
            await self._query(client, text)
        except Exception as error:  # noqa: BLE001
            self._working = False
            await self._emit("error", {"detail": f"agent_send_failed: {type(error).__name__}: {error}", "fatal": True})
            return False
        return True

    def user_speaking(self, speaking: bool) -> None:
        """User bol raha ho to model ki nayi line us ke upar nahi boli jati — aur screen ke haath thehar jate hain."""
        self._user_speaking = speaking
        if self._screen is not None:
            self._screen.user_speaking(speaking)

    async def barge_in(self) -> None:
        """User bol para. Sirf baat ho rahi thi to jawab wahin kaat do; kaam chal raha ho to chalne do."""
        if self._reply_open:
            self._cut = True
            self._unheard = True
            await self._close_reply()
        if self._working and not self._used_tools:
            await self.interrupt()

    async def interrupt(self) -> None:
        """Jo ho raha hai roko (Stop button, "ruk jao", ya baat ke beech user ka bol parna)."""
        client = self._client
        if client is None or not self._working:
            return
        if self._screen is not None:
            self._screen.stop()  # chalta click / tehreer wahin ruke, jawab ka intezar nahi
        self._drop_until = time.monotonic() + DROP_FAILSAFE_SECS
        await self._close_reply()
        try:
            await client.interrupt()
        except Exception as error:  # noqa: BLE001
            logger.debug(f"Agent interrupt: {error}")

    # ── Pehra: har tool call yahan se guzarti hai ───────────────────────────

    async def _tool_running(self, tool_id: str | None, name: str, args: dict[str, Any]) -> None:
        """Pehra guzar gaya: ye tool ab chalega. Screen ko batao."""
        self._used_tools = True
        self._current_tool = tool_id
        self._last_tool = name
        label = describe_tool(name, args)
        key = tool_id or f"{name}-{len(self._tools)}"
        self._tools[key] = label
        self._tool_started[key] = time.monotonic()
        await self._emit("tool_start", {"id": key, "tool": name, "label": label, "args": tool_args(args)})

    async def _decide(self, name: str, args: dict[str, Any], tool_id: str | None = None) -> tuple[bool, str]:
        allowed, message = await self._review(name, args)
        if allowed:
            await self._tool_running(tool_id, name, args)
        return allowed, message

    async def _review(self, name: str, args: dict[str, Any]) -> tuple[bool, str]:
        if self._quiet_turn:
            logger.info(f"Agent: {name} rad — dimagh ne baat ko apni nahi mana (chup)")
            return False, QUIET_TOOLS
        if self._cue_turn:
            logger.info(f"Agent: {name} rad — khamoshi ka moqa sirf bolne ke liye hai")
            return False, CUE_TOOLS
        verdict = safety.review_tool(name, args)
        if verdict.action == "allow":
            # Chalne wala tool, magar model ne abhi tak kuch bola nahi: pehle bole.
            # Sirf usi paigham ke tools lautaye jate hain (ek saath kai hon to sab);
            # agle paigham par tool har haal mein chalta hai — chakkar nahi banta.
            if not self._spoke and self._nudged_seq in (-1, self._message_seq):
                self._nudged_seq = self._message_seq
                logger.info(f"Agent: {name} lautaya — pehle bolna hai")
                return False, SPEAK_FIRST
            return True, ""
        if verdict.action == "deny":
            logger.warning(f"Agent: {name} rad — {verdict.reason}")
            return False, (
                f"REFUSED: {verdict.reason}. Stonic never does this from a voice request. "
                "Tell them plainly that you will not do it and why; offer a safer way if there is one."
            )
        if self._consent.allows(safety.fingerprint(name, args)):
            logger.info(f"Agent: {name} — user ki ijazat ke baad chal raha hai ({verdict.reason})")
            return True, ""
        logger.info(f"Agent: {name} ruka — pehle poochhna hai ({verdict.reason})")
        await self._emit("confirm", {"what": verdict.reason, "label": describe_tool(name, args)})
        return False, (
            f"NOT RUN YET: {verdict.reason} needs their spoken OK first. Say in one short sentence exactly what "
            "you are about to do and ask them. When they agree, call this tool again with exactly the same input; "
            "if they do not agree, leave it."
        )

    async def _pre_tool_use(self, input_data: Any, tool_use_id: str | None, _context: Any) -> dict[str, Any]:
        allowed, message = await self._decide(
            str(input_data.get("tool_name") or ""), dict(input_data.get("tool_input") or {}),
            tool_use_id or str(input_data.get("tool_use_id") or "") or None,
        )
        output: dict[str, Any] = {"hookEventName": "PreToolUse", "permissionDecision": "allow" if allowed else "deny"}
        if not allowed:
            output["permissionDecisionReason"] = message
            return {"hookSpecificOutput": output}
        name, args = str(input_data.get("tool_name") or ""), dict(input_data.get("tool_input") or {})
        call_id = tool_use_id or str(input_data.get("tool_use_id") or "")
        if name in safety.SHELL_TOOLS:
            if not args.get("run_in_background") and safety.runs_long(str(args.get("command") or "")):
                # Dimagh ne lamba command saamne chalaya: us ke natije tak wo na
                # sunta, na bolta. SDK ka apna raasta: peeche bhej do (safety.py).
                logger.info("Agent: lamba command — peeche bheja ja raha hai")
                output["updatedInput"] = {**args, "run_in_background": True}
                args = output["updatedInput"]
            if args.get("run_in_background") and call_id:
                self._background_calls.add(call_id)
        return {"hookSpecificOutput": output}

    async def _can_use_tool(self, name: str, args: dict[str, Any], context: Any) -> Any:
        # Yahan sirf wo call aati hai jis par upar wala hook faisla na de saka
        # (hook gir gaya ya der kar gaya). Wohi pehra dobara — khula kabhi nahi chhorna.
        allowed, message = await self._decide(name, dict(args or {}), getattr(context, "tool_use_id", None))
        return PermissionResultAllow() if allowed else PermissionResultDeny(message=message)

    # ── Stonic ke apne tools (app ke andar chalte hain) ─────────────────────

    def _bridge_tool(self, spec: AppTool) -> Any:
        call_app = self._call_app
        assert call_app is not None

        async def handler(args: dict[str, Any]) -> dict[str, Any]:
            try:
                result = await call_app(spec.name, dict(args or {}))
            except Exception as error:  # noqa: BLE001
                logger.warning(f"Agent: app ka tool {spec.name} gir gaya — {error}")
                result = {"ok": False, "text": f"{spec.name} did not work: {error}"}
            content: list[dict[str, Any]] = []
            image = result.get("image")
            if isinstance(image, dict) and image.get("data"):
                content.append({"type": "image", "data": str(image["data"]), "mimeType": str(image.get("mimeType") or "image/jpeg")})
            content.append({"type": "text", "text": str(result.get("text") or ("Done." if result.get("ok") else "It did not work."))})
            return {"content": content, "is_error": not result.get("ok", False)}

        return tool(spec.name, spec.description, spec.schema)(handler)

    # ── SDK se aane wale paigham ────────────────────────────────────────────

    async def _emit(self, event: str, data: dict[str, Any] | None = None) -> None:
        try:
            await self._listener(event, data or {})
        except Exception as error:  # noqa: BLE001 — sunne wale ki ghalti dimagh ko na roke
            logger.warning(f"Agent ka paigham '{event}' pohncha nahi: {error}")

    async def _close_reply(self) -> None:
        if self._reply_open:
            self._reply_open = False
            await self._emit("reply_end")

    def _dropping(self) -> bool:
        if not self._drop_until:
            return False
        if time.monotonic() > self._drop_until:
            self._drop_until = 0.0
            return False
        return True

    async def _read(self, client: ClaudeSDKClient) -> None:
        try:
            async for message in client.receive_messages():
                if client is not self._client:
                    return  # notebook badal chuki (_start_fresh): is process ki baat ab nahi suni jati
                await self._handle(message)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            if client is not self._client:
                return  # purani notebook ka process (nayi se badla ja chuka) — us ki ghalti ab kisi ki nahi
            if self._resume_lost(str(error)) and await self._start_fresh(str(error)):
                return
            if not self._closed:
                logger.error(f"Agent ka process toot gaya: {type(error).__name__}: {error}")
                self._working = False
                await self._close_reply()
                await self._emit("error", {"detail": f"agent_exited: {type(error).__name__}: {error}", "fatal": True})

    async def _handle(self, message: Any) -> None:
        if isinstance(message, ResultMessage):
            await self._on_result(message)
            return
        if isinstance(message, TaskStartedMessage):
            await self._on_job_started(message)
            return
        if isinstance(message, (TaskNotificationMessage, TaskUpdatedMessage)):
            await self._on_job_update(message)
            return
        if getattr(message, "parent_tool_use_id", None):
            return  # kisi andar ke kaam ka paigham — bola nahi jata
        if isinstance(message, StreamEvent):
            await self._on_stream(message.event)
        elif isinstance(message, AssistantMessage):
            await self._on_assistant(message)
        elif isinstance(message, UserMessage) and isinstance(message.content, list):
            for block in message.content:
                if isinstance(block, ToolResultBlock) and self._tools.pop(block.tool_use_id, None) is not None:
                    started = self._tool_started.pop(block.tool_use_id, None)
                    await self._emit("tool_end", {
                        "id": block.tool_use_id,
                        "ok": not block.is_error,
                        "output": tool_output(block.content),
                        "ms": round((time.monotonic() - started) * 1000) if started is not None else None,
                    })

    # ── Peeche chalte command ───────────────────────────────────────────────
    #
    # SDK lambe saamne wale command ko bhi "task" ginta hai; yahan sirf wo gine
    # jate hain jo waqai peeche gaye (`_background_calls`).

    async def _on_job_started(self, message: TaskStartedMessage) -> None:
        call_id = message.tool_use_id or ""
        if call_id not in self._background_calls:
            return
        self._background_calls.discard(call_id)
        self._jobs[message.task_id] = _clip(message.description or "A command", 80)
        logger.info(f"Agent: peeche kaam shuru ({len(self._jobs)} chal rahe hain)")
        await self._emit("job_start", {"id": message.task_id, "label": self._jobs[message.task_id], "running": len(self._jobs)})

    async def _on_job_update(self, message: TaskNotificationMessage | TaskUpdatedMessage) -> None:
        if isinstance(message, TaskNotificationMessage):
            status = str(message.status or "")
        else:
            status = str((message.patch or {}).get("status") or message.status or "")
        if status not in _JOB_OVER or message.task_id not in self._jobs:
            return
        label = self._jobs.pop(message.task_id)
        # Khatam (ya nakaam) hone par session khud ek jawab shuru karta hai:
        # dimagh user ko bataata hai. Roke gaye kaam par nahi.
        self._notice_due = status in ("completed", "failed")
        logger.info(f"Agent: peeche wala kaam {status} ({len(self._jobs)} baqi)")
        await self._emit("job_end", {"id": message.task_id, "label": label, "status": status, "running": len(self._jobs)})

    async def _on_stream(self, event: dict[str, Any]) -> None:
        kind = event.get("type")
        if kind == "message_start":
            if not self._working and self._notice_due:
                # Ye jawab user ke jumle ka nahi: peeche wale kaam ki khabar hai,
                # jo session ne khud shuru ki. Koi intezar mein nahi baitha, is
                # liye "pehle bolo" ka pehra yahan nahi lagta.
                self._notice_due = False
                self._spoke = True
            self._working = True
            self._cut = False
            self._message_seq += 1
            self._message_tools = []
            self._message_done = False
            # Baat-cheet ka ehsaas: har paigham ka shuru dekha jata hai (`<quiet…` = chup).
            # Is turn ka faisla pehle hi "chup" ho chuka ho to baqi paigham bhi chup.
            # "Stay quiet" band ho tab bhi shuru dekha jata hai: purani chat (jab ye chalu
            # tha) ki notebook mein `<for-me>` / `<quiet:…>` ki aadat hoti hai — tag kabhi
            # awaaz tak na jaye. Bina tag ka jawab pehle harf par hi khul jata hai (koi der nahi).
            self._gate = "quiet" if self._quiet_turn else "pending"
            self._gate_buf = ""
            self._tags.flush()
            return
        if kind == "content_block_start":
            block = event.get("content_block") or {}
            if block.get("type") == "tool_use":
                self._message_tools.append((str(block.get("id") or ""), str(block.get("name") or "")))
        elif kind == "message_stop":
            self._message_done = True
        if self._dropping():
            return
        if kind == "content_block_delta":
            delta = event.get("delta") or {}
            if delta.get("type") == "thinking_delta" and delta.get("thinking"):
                # Model ki soch: boli nahi jati, sirf app ki chat mein dikhti hai.
                await self._emit("thinking", {"text": delta["thinking"]})
                return
            if delta.get("type") != "text_delta" or not delta.get("text"):
                return
            text = delta["text"]
            if self._gate == "quiet":
                return  # dimagh ne "chup" kaha: is paigham ka koi lafz bola nahi jata
            if self._gate == "pending":
                # Jawab ka shuru dimagh ka faisla hai (`<for-me>` / `<quiet:…>`) — wo
                # tag band hone tak roka jata hai, phir hata diya jata hai. Bina tag
                # ke jawab ka pehla harf hi bata deta hai — koi der nahi.
                self._gate_buf += text
                verdict, why, text = open_reply(self._gate_buf)
                if verdict == "wait":
                    return
                self._gate_buf = ""
                if verdict == "quiet":
                    await self._floor_decided("quiet", why)
                    return
                await self._floor_decided("speak")
            await self._speak(text)
        elif kind == "content_block_start":
            # Tool ka block shuru = bolne wali line poori ho gayi: awaaz ko abhi de do,
            # taake wo tool ke chalne ke dauran sunai de.
            if (event.get("content_block") or {}).get("type") == "tool_use":
                await self._settle_gate(at_end=False)
                self._tags.flush()
                await self._close_reply()
        elif kind == "message_stop":
            await self._settle_gate(at_end=True)
            self._tags.flush()  # aakhir ka adhoora `</for-me` kabhi nahi bola jata
            await self._close_reply()

    async def _speak(self, text: str) -> None:
        text = self._tags.feed(text)
        if not text:
            return  # sirf `<for-me>` aaya, lafz abhi nahi — "pehle bolo" ka pehra abhi bhi khula
        self._spoke = True
        if self._cut or self._user_speaking:
            self._unheard = True
            return
        if not self._reply_open:
            self._reply_open = True
            await self._emit("reply_start")
        await self._emit("text", {"text": text})

    # ── Baat-cheet ka ehsaas: dimagh ka faisla (floor.py) ───────────────────

    async def _settle_gate(self, *, at_end: bool) -> None:
        """Paigham ka text khatam (tool shuru hua ya paigham band) aur faisla abhi baqi."""
        if self._gate != "pending":
            return
        buffered, self._gate_buf = self._gate_buf, ""
        # Na koi lafz na koi kaam = chup; kata hua `<quiet` = chup; adhoora tag kabhi bola nahi jata.
        verdict, why, text = settle_reply(buffered, at_end=at_end)
        await self._floor_decided(verdict, why)
        if verdict == "speak":
            await self._speak(text)

    async def _floor_decided(self, kind: str, why: str = "") -> None:
        """`kind` "speak" ya "quiet". Intezar wale jumle / moqe ka faisla app tak (agent_service → floor.py)."""
        self._gate = "quiet" if kind == "quiet" else "open"
        awaiting, self._awaiting = self._awaiting, False
        if not awaiting:
            if kind == "quiet":
                self._spoke = True
            return
        held, self._held = self._held, None
        cue = self._cue_turn
        if kind == "quiet":
            # Soch samajh kar chup — "pehle bolo" ka pehra is par nahi lagta.
            self._spoke = True
            if not self._may_continue:
                self._quiet_turn = True
            logger.info(f"Agent: chup — {'moqa chhor diya' if cue else 'ye baat Stonic se nahi thi'} ({why})")
        elif held is not None:
            # Baat Stonic se thi: ab ye user ki apni baat hai — ijazat ("haan, kar do")
            # aur screen ka taala (user ke bolne tak) wahin se khulte hain.
            self._consent.user_spoke()
            if self._screen is not None:
                self._screen.user_spoke(held)
        await self._emit("floor", {"decision": kind, "why": why, "cue": cue})

    async def _on_assistant(self, message: AssistantMessage) -> None:
        if message.error:
            text = " ".join(getattr(block, "text", "") for block in message.content if getattr(block, "text", ""))
            await self._close_reply()
            self._error_told = True
            await self._emit("error", {"detail": f"{_ERROR_HINTS.get(message.error, message.error)} — {_clip(text, 300)}", "kind": message.error})
            return

    async def _on_result(self, message: ResultMessage) -> None:
        if message.is_error:
            detail = "; ".join(message.errors or []) or str(message.result or "")
            if self._resume_lost(detail) and await self._start_fresh(detail):
                return
        self._settled = True
        sid = str(getattr(message, "session_id", "") or "")
        if sid and self._config.session_id and sid != self._config.session_id:
            # SDK ne notebook ka naam badla (fork): app ko naya naam.
            self._config.session_id = sid
            await self._tell_session()
        aborted = str(getattr(message, "terminal_reason", "") or "").startswith("aborted") or bool(self._drop_until)
        self._drop_until = 0.0
        self._working = False
        self._used_tools = False
        self._tools.clear()
        self._tool_started.clear()
        self._current_tool = None
        self._last_tool = ""
        if self._screen is not None:
            self._screen.turn_ended(aborted)
        await self._close_reply()
        if self._cue_turn and self._awaiting:
            # Moqe ka turn bina faisle ke khatam (roka gaya / ghalti): moqa band, taake agla aa sake.
            await self._floor_decided("quiet", "other")
        self._quiet_turn = False
        self._cue_turn = False
        self._gate = "open"
        self._gate_buf = ""
        usage = message.usage or {}
        logger.info(
            f"Agent: turn khatam — {message.subtype}, {message.num_turns} qadam, {message.duration_ms} ms, "
            f"in {usage.get('input_tokens')} + cache {usage.get('cache_read_input_tokens')} / out {usage.get('output_tokens')}, "
            f"${message.total_cost_usd}"
        )
        told, self._error_told = self._error_told, False
        if message.is_error and not aborted and not told:
            detail = "; ".join(message.errors or []) or str(message.result or message.subtype)
            status = getattr(message, "api_error_status", None)
            await self._emit("error", {"detail": f"{detail} (status {status})" if status else detail, "subtype": message.subtype})
        await self._emit("turn_end", {"aborted": aborted, "steps": message.num_turns, "cost_usd": message.total_cost_usd})
