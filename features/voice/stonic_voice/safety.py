"""Hifazat ka pehra: Stonic jo kaam PC par khud karta hai, us se pehle ek nazar.

Beta ka dimagh (agent.py) PowerShell chalata hai aur files likhta hai — aur us
ka hukm AWAAZ se aata hai, jo kabhi ghalat suni jati hai. Is liye har tool call
chalne se PEHLE yahan se guzarti hai aur teen mein se ek faisla hota hai:

    allow     chalao
    confirm   pehle user se bol kar poochho (delete, install, shutdown, system
              ki settings…). Wohi hukm user ke agle jumle ke BAAD dobara aaye
              to chalta hai — agent.py `Consent` se.
    deny      kabhi nahi, user haan bhi kahe (disk format, Windows ka folder
              mitana, passwords ke khazane parhna). Aisi cheez awaaz ke ek
              jumle par nahi honi chahiye.

Ye pehra model ki samajh ki JAGAH nahi hai — us ke saath hai. Model ko prompt
mein bataya jata hai ke kaun se kaam poochh kar hote hain; yahan wo baat code
mein pakki hoti hai, taake ek ghalat suna hua lafz file na mita sake.

Faisle ke saath jane wala `reason` angrezi mein hai: wo model ko jata hai, jo
usay user ki zubaan mein bolta hai.
"""

from __future__ import annotations

import hashlib
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

IS_WINDOWS = os.name == "nt"

SHELL_TOOLS = frozenset({"PowerShell", "Bash"})
WRITE_TOOLS = frozenset({"Write", "Edit", "MultiEdit", "NotebookEdit"})
READ_TOOLS = frozenset({"Read", "Glob", "Grep"})


@dataclass(frozen=True)
class Verdict:
    action: str  # allow | confirm | deny
    reason: str = ""


ALLOW = Verdict("allow")


def _confirm(what: str) -> Verdict:
    return Verdict("confirm", what)


def _deny(why: str) -> Verdict:
    return Verdict("deny", why)


# ── PowerShell ───────────────────────────────────────────────────────────────

# Hukm jumle ke shuru mein hota hai, ya pipe / semicolon / bracket ke baad.
# Is ke baghair "model" ke andar ka "del" bhi pakra jata.
_AT_COMMAND = r"(?:^|[;|&({\n]\s*|\b(?:cmd(?:\.exe)?\s*/c|powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+(?:-\w+\s+)*[\"']?\s*)"

_DELETE = re.compile(
    _AT_COMMAND + r"(remove-item|rm|ri|del|erase|rd|rmdir|clear-content|clear-recyclebin|remove-itemproperty)(?![\w-])"
    r"|\[system\.io\.(?:file|directory)\]::delete|\.delete\(\s*\)|\bfsutil\s+file\s+setzerodata\b",
    re.IGNORECASE,
)

# Disk aur boot ko chherne wali cheezein: awaaz ke ek jumle par kabhi nahi.
_NEVER = [
    (re.compile(r"\b(format-volume|clear-disk|remove-partition|initialize-disk|diskpart|bcdedit|bootrec)\b", re.I),
     "it would wipe or repartition a disk or change how Windows boots"),
    (re.compile(_AT_COMMAND + r"format(?:\.com)?\s+[a-z]:", re.I), "it would format a drive"),
    (re.compile(r"\bvssadmin\b.*\bdelete\b|\bcipher\b.*?/w\b|\bwbadmin\b.*\bdelete\b", re.I),
     "it would destroy backups or wipe free space"),
    (re.compile(r"\b(mimikatz|lsass|procdump)\b|\breg(?:\.exe)?\s+save\s+hklm\\(sam|security|system)\b", re.I),
     "it reads Windows login secrets"),
    (re.compile(r"login data|\\cookies\b|web data|\\\.ssh\\id_|wallet\.dat|key4\.db|logins\.json", re.I),
     "it reads saved passwords, cookies or private keys"),
]

_CONFIRM = [
    (re.compile(_AT_COMMAND + r"(stop-computer|restart-computer|shutdown(?:\.exe)?|logoff(?:\.exe)?)(?![\w-])", re.I),
     "shutting down, restarting or signing out of the PC"),
    (re.compile(
        r"\b(winget|choco|scoop)(?:\.exe)?\s+(install|uninstall|upgrade|remove|update)\b|\bmsiexec\b"
        r"|\b(add|remove)-appx(?:provisioned)?package\b|\b(install|uninstall)-(module|package|script|windowsfeature)\b"
        r"|\bstart-process\b[^\n;|]*-verb\s+runas\b",
        re.I,
     ), "installing, removing or updating software, or running something as administrator"),
    (re.compile(
        r"\breg(?:\.exe)?\s+(add|delete|import|restore)\b"
        r"|\b(set|new|remove|rename|clear)-item(?:property)?\b[^\n;|]*\b(hklm|hkcu|hkcr|hku|registry::)"
        r"|\bnetsh\b|\bset-executionpolicy\b|\b(set|add|remove)-mppreference\b"
        r"|\b(enable|disable)-windowsoptionalfeature\b|\bnew-service\b|\bsc(?:\.exe)?\s+(create|delete|config)\b"
        r"|\bschtasks(?:\.exe)?\s+/(create|delete|change)\b|\b(register|unregister|disable)-scheduledtask\b"
        r"|\b(new|remove|set|disable|enable)-localuser\b|\bnet(?:\.exe)?\s+(user|localgroup)\s+\S+"
        r"|\btakeown\b|\bicacls\b|\bwevtutil\s+cl\b|\bclear-eventlog\b|\b(disable|enable)-netadapter\b"
        r"|\bset-dnsclientserveraddress\b|\b(stop|set|remove)-service\b|\bset-(date|timezone)\b",
        re.I,
     ), "changing Windows system settings"),
    (re.compile(r"\b(iex|invoke-expression)\b|-e(?:nc|ncodedcommand)?\s+[a-z0-9+/=]{20,}|\bdownloadstring\b", re.I),
     "running code that is downloaded or hidden"),
    (re.compile(r"\bsend-mailmessage\b|\bsmtpclient\b", re.I), "sending an email"),
]

_ENV_ROOTS = {
    "systemdrive": lambda: os.environ.get("SystemDrive", "C:"),
    "systemroot": lambda: os.environ.get("SystemRoot", r"C:\Windows"),
    "windir": lambda: os.environ.get("windir", r"C:\Windows"),
    "programfiles": lambda: os.environ.get("ProgramFiles", r"C:\Program Files"),
    "programfiles(x86)": lambda: os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
    "programdata": lambda: os.environ.get("ProgramData", r"C:\ProgramData"),
    "userprofile": lambda: os.path.expanduser("~"),
    "appdata": lambda: os.environ.get("APPDATA", ""),
    "localappdata": lambda: os.environ.get("LOCALAPPDATA", ""),
}


def _slashed(value: str) -> str:
    """Mac/Linux: `$HOME` ki jagah aane wala raasta bhi ulti slash mein (warna `/users/x` != `\\users\\x`)."""
    return value if IS_WINDOWS else value.replace("/", "\\")


def _norm(path: str) -> str:
    """Raasta muqable ke liye: chhote huroof, ulti slash, aakhir ki slash aur `\\*` ke baghair."""
    text = str(path or "").strip().strip("\"'").replace("/", "\\").lower()
    text = re.sub(r"\$env:([a-z()0-9_]+)|\$\{env:([a-z()0-9_]+)\}", lambda m: _slashed((_ENV_ROOTS.get(m.group(1) or m.group(2), lambda: m.group(0))() or m.group(0)).lower()), text)
    text = re.sub(r"^(\$home|~)(?=\\|$)", lambda _m: _slashed(os.path.expanduser("~").lower()), text)
    text = re.sub(r"(\\\*)+$", "", text)
    return text.rstrip("\\")


def _roots() -> set[str]:
    """Wo folders jo poore ke poore kabhi nahi mit-te: drive ki jar, Windows, Program Files, Users, user ka apna ghar."""
    home = os.path.expanduser("~")
    drive = os.environ.get("SystemDrive", "C:")
    raw = [
        drive, os.environ.get("SystemRoot", r"C:\Windows"), os.environ.get("ProgramFiles", r"C:\Program Files"),
        os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"), os.environ.get("ProgramData", r"C:\ProgramData"),
        os.path.dirname(home), home, os.environ.get("APPDATA", ""), os.environ.get("LOCALAPPDATA", ""),
        *(os.path.join(home, name) for name in ("Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music", "OneDrive")),
    ]
    return {_norm(item) for item in raw if item}


_TOKEN = re.compile(r"\"[^\"]*\"|'[^']*'|\S+")
_DRIVE_ROOT = re.compile(r"[a-z]:")


def _wipes_a_root(command: str) -> bool:
    """Delete ka nishana koi poora bunyadi folder hai? ("Remove-Item C:\\Users\\me\\Desktop -Recurse")"""
    roots = _roots()
    for statement in re.split(r"[;\n|]", command):
        if not _DELETE.search(statement):
            continue
        for token in _TOKEN.findall(statement):
            target = _norm(token)
            if target in roots or _DRIVE_ROOT.fullmatch(target):
                return True
    return False


def review_powershell(command: str) -> Verdict:
    text = str(command or "")
    for pattern, why in _NEVER:
        if pattern.search(text):
            return _deny(why)
    if _wipes_a_root(text):
        return _deny("it would delete an entire core folder of this PC (a drive, Windows, Program Files or the whole user folder)")
    if _DELETE.search(text):
        return _confirm("deleting files or data")
    for pattern, what in _CONFIRM:
        if pattern.search(text):
            return _confirm(what)
    return ALLOW


# ── Files ────────────────────────────────────────────────────────────────────

_SECRET_FILE = re.compile(
    r"\\login data(-journal)?$|\\cookies(-journal)?$|\\web data$|\\\.ssh\\id_[^\\]*$|\\wallet\.dat$|\\key4\.db$|\\logins\.json$"
    r"|\\voice_beta\.json$|\\\.env(\.[^\\]*)?$|\\credentials(\.json)?$|\.(pem|pfx|p12|kdbx)$",
    re.I,
)


# Mac: wo folder jo macOS ya installed programs ke hain. (/var nahi: temp
# folder /var/folders mein hota hai aur wahan likhna aam kaam hai.)
_MAC_SYSTEM_DIRS = ("/System", "/Library", "/Applications", "/usr", "/bin", "/sbin", "/etc", "/private/etc", "/opt")
# Mac ka Keychain: passwords ka khazana, `.keychain-db` files mein.
_MAC_SECRET_FILE = re.compile(r"\\library\\keychains\\|\.keychain(-db)?$", re.I)


def _system_dirs() -> list[str]:
    if not IS_WINDOWS:
        return [_norm(item) for item in _MAC_SYSTEM_DIRS]
    raw = [os.environ.get("SystemRoot", r"C:\Windows"), os.environ.get("ProgramFiles", r"C:\Program Files"),
           os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")]
    return [_norm(item) for item in raw if item]


def _inside(path: str, folder: str) -> bool:
    return path == folder or path.startswith(folder + "\\")


def review_file(tool_name: str, tool_input: Mapping[str, Any]) -> Verdict:
    raw = tool_input.get("file_path") or tool_input.get("path") or tool_input.get("notebook_path") or ""
    path = _norm(os.path.abspath(str(raw))) if raw else ""
    if not path:
        return ALLOW
    writing = tool_name in WRITE_TOOLS
    if _SECRET_FILE.search(path) or (not IS_WINDOWS and _MAC_SECRET_FILE.search(path)):
        if writing or tool_name == "Read":
            return _deny("that file holds passwords, keys or other secrets")
    if not writing:
        return ALLOW
    if any(_inside(path, folder) for folder in _system_dirs()):
        if not IS_WINDOWS:
            return _deny("that file belongs to macOS or an installed program")
        return _deny("that file belongs to Windows or an installed program")
    if tool_name == "Write":
        # `path` ulti slash wala hai: Windows par disk par wohi hai, Mac/Linux par
        # nahi. Wahan asal raasta dekho, warna purani file bina poochhe badal jati.
        on_disk = path if IS_WINDOWS else os.path.abspath(str(raw))
        try:
            if os.path.isfile(on_disk) and os.path.getsize(on_disk) > 0:
                return _confirm(f"replacing the whole of an existing file ({os.path.basename(on_disk)})")
        except OSError:
            pass
    return ALLOW


# ── Lambe command: peeche chalen ─────────────────────────────────────────────
#
# Dimagh command chala kar us ke natije ka intezar karta hai — aur us dauran na
# kuch sunta hai, na bolta hai (SDK aise hi chalta hai). Lambe kaam ke liye SDK
# ka apna raasta hai: `run_in_background` — command peeche chalta hai, dimagh
# azaad rehta hai, aur khatam hone par SDK use khud khabar deta hai.
#
# Ye faisla dimagh ka hai (prompt use batata hai). Naapa (13 Oct 2026, Haiku
# 5.5): 4 mein se 1 dafa us ne 15 second ka command saamne hi chala diya. Is
# liye jo command apni shakal se hi lambe hain (install, file ka download, poore
# folder ki copy, archive…) un par ye faisla yahan pakka hota hai: agent.py
# unhein peeche bhej deta hai chahe dimagh bhool jaye. Ghalat pakar ka nuqsan
# sirf itna ke ek chhote command ka natija agle lamhe mein aata hai.

_LONG_RUNNING = re.compile(
    r"\b(winget|choco|scoop)(?:\.exe)?\s+(install|upgrade|update|uninstall|import)\b|\bmsiexec\b"
    r"|\b(pip|pip3|npm|pnpm|yarn)(?:\.exe|\.cmd)?\s+(install|i|ci|add|update)\b|\bpython(?:\.exe)?\s+-m\s+pip\s+install\b"
    r"|\binstall-(module|package|windowsupdate)\b|\bget-windowsupdate\b"
    r"|\bgit(?:\.exe)?\s+clone\b|\bstart-bitstransfer\b"
    r"|\b(invoke-webrequest|iwr|curl(?:\.exe)?|wget)\b[^\n;|]*\s(-outfile|-o|--output|--remote-name)\b"
    r"|\brobocopy\b|\bxcopy\b|\b(copy-item|move-item|cp|mv|copy|move)\b[^\n;|]*\s-recurse\b"
    r"|\b(compress|expand)-archive\b|\b7z(?:\.exe)?\s+[ax]\b|\btar(?:\.exe)?\s+-?[cxz]"
    r"|\bffmpeg\b|\bwait-process\b|\bstart-process\b[^\n;|]*\s-wait\b"
    r"|\b(sfc|dism|chkdsk|defrag)(?:\.exe)?\s|\brepair-volume\b",
    re.I,
)
_SLEEP = re.compile(r"\bstart-sleep\b(?:\s+-s(?:econds)?)?\s+(\d+)(?![\d.]*\s*-m)|\bsleep\s+(\d+)\b|\btimeout(?:\.exe)?\s+/t\s+(\d+)", re.I)
LONG_SLEEP_SECS = 5


def runs_long(command: str) -> bool:
    """Ye command apni shakal se hi lamba hai (install, download, bari copy, lamba intezar)?"""
    text = str(command or "")
    if _LONG_RUNNING.search(text):
        return True
    return any(int(next(group for group in match.groups() if group)) >= LONG_SLEEP_SECS for match in _SLEEP.finditer(text))


# ── Screen ke haath (mouse / keyboard) ───────────────────────────────────────
#
# PowerShell ka hukm parha ja sakta hai; click nahi — "is pixel par click" se
# pata nahi chalta ke wahan Cancel hai ya Send. Is liye click ke saath dimagh
# ye bhi likhta hai ke wo KIS cheez par click kar raha hai (`target`), aur
# yahan wohi lafz dekhe jate hain: jo button kuch bhejta, khareedta, mitata ya
# kisi baat par razamandi deta hai, us se pehle user se bol kar poochha jata hai.
#
# Ye PowerShell wale pehre jitna pakka nahi (dimagh `target` mein kuch bhi likh
# sakta hai, aur Enter se bhi cheez bheji ja sakti hai) — asal bharosa prompt
# ke qaide aur user ke Esc / mouse par hai. Ye sirf ek aur parat hai.

SCREEN_PREFIX = "mcp__computer__"
_SCREEN_CLICKS = frozenset({"left_click", "double_click", "triple_click"})
_RISKY_TARGET = re.compile(
    r"\b(send|post|publish|tweet|reply\s+all|pay|buy|purchase|place\s+(?:the\s+|your\s+)?order|order\s+now|check\s*out|subscribe|donate|transfer"
    r"|delete|remove|erase|uninstall|empty\s+recycle\s+bin|factory\s+reset|sign\s+out|log\s*out|accept|agree|confirm|submit\s+(?:order|payment|application))\b",
    re.I,
)


def review_screen(action: str, tool_input: Mapping[str, Any]) -> Verdict:
    if action in _SCREEN_CLICKS:
        target = " ".join(str(tool_input.get("target") or "").split())
        match = _RISKY_TARGET.search(target)
        if match:
            return _confirm(f'clicking "{target[:80]}" (it may {match.group(1).lower()} something for real)')
    return ALLOW


# ── Darwaza ──────────────────────────────────────────────────────────────────


def review_tool(tool_name: str, tool_input: Mapping[str, Any] | None) -> Verdict:
    """Ek tool call ka faisla. Jo tool yahan pehchana na jaye (hamare apne MCP tools) wo chalta hai."""
    tool_input = tool_input or {}
    if tool_name in SHELL_TOOLS:
        return review_powershell(str(tool_input.get("command") or ""))
    if tool_name in WRITE_TOOLS or tool_name in READ_TOOLS:
        return review_file(tool_name, tool_input)
    if tool_name.startswith(SCREEN_PREFIX):
        return review_screen(tool_name[len(SCREEN_PREFIX):], tool_input)
    return ALLOW


def fingerprint(tool_name: str, tool_input: Mapping[str, Any] | None) -> str:
    """Wohi hukm dobara aaya? Ijazat sirf usi hukm ki hoti hai jis ka poochha gaya tha."""
    tool_input = tool_input or {}
    if tool_name in SHELL_TOOLS:
        body = " ".join(str(tool_input.get("command") or "").split()).lower()
    elif tool_name.startswith(SCREEN_PREFIX):
        # Jagah nahi, cheez: wohi button dobara maanga jaye to pixel zara idhar udhar ho sakta hai.
        body = " ".join(str(tool_input.get("target") or "").split()).lower()
    else:
        body = _norm(str(tool_input.get("file_path") or tool_input.get("path") or ""))
    return hashlib.sha256(f"{tool_name}\n{body}".encode("utf-8", "replace")).hexdigest()[:24]


class Consent:
    """Bol kar li gayi ijazat ka hisaab.

    Qaida: jo hukm `confirm` maange wo pehli dafa rad hota hai (model user se
    poochhta hai). Wohi hukm tab chalta hai jab us ke BAAD user kam az kam ek
    dafa bola ho — yani poochhne aur chalne ke beech user ki awaaz zaroor aayi.
    "Haan" ya "nahi" ka faisla model karta hai (wohi jumla samajhta hai); yahan
    sirf ye pakka hota hai ke bina poochhe kuch nahi chalta, aur ijazat usi
    hukm ki hai jis ka poochha gaya tha (koi aur hukm us ke parde mein nahi).
    """

    def __init__(self, ttl_turns: int = 3) -> None:
        self._asked: dict[str, int] = {}
        self._user_turn = 0
        self._ttl = ttl_turns

    def user_spoke(self) -> None:
        self._user_turn += 1
        # Purana sawal jis ka jawab kai jumle pehle guzar gaya: ab us ki ijazat nahi.
        self._asked = {key: turn for key, turn in self._asked.items() if self._user_turn - turn <= self._ttl}

    def allows(self, key: str) -> bool:
        """True = poochha ja chuka aur us ke baad user bola (ijazat ek dafa ki hai)."""
        asked_at = self._asked.get(key)
        if asked_at is not None and self._user_turn > asked_at:
            del self._asked[key]
            return True
        self._asked[key] = self._user_turn
        return False
