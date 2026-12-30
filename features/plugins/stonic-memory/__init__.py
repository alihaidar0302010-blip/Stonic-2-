"""Stonic Memory: a Hermes MemoryProvider backed by the Stonic desktop app's Memory Core."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from typing import Any, Deque, Dict, List, Optional, Tuple

from agent.memory_provider import MemoryProvider

logger = logging.getLogger(__name__)

# ⚠ UPAR KI TARTEEB MAT BADLO. Hermes is folder ko memory provider tabhi
# maanta hai jab `__init__.py` ke PEHLE 8192 huroof mein `MemoryProvider` ya
# `register_memory_provider` likha mile (plugins/memory/__init__.py:
# `_is_memory_provider_dir`). Wo jaanch file ko Windows ki locale encoding se
# parhti hai, jahan har `═` teen huroof ginta hai. Is liye import sab se upar
# hai aur lambi tashreeh us ke BAAD: banner ke peeche chhup jata to folder
# chup-chaap nazar-andaz ho jata aur Hermes bina yaadash ke chalta rehta.
#
# ════════════════════════════════════════════════════════════════════════════
#  YE FILE KYUN BANI
# ════════════════════════════════════════════════════════════════════════════
#
# Stonic ke do dimagh hain: voice assistant (desktop app ke andar) aur Hermes
# (ye alag Python process). Pehle dono Hermes ki do chhoti files (MEMORY.md,
# USER.md) baant-te the. Ab Stonic ki apni yaadash hai, Memory Core: ek SQLite
# file jo desktop app ke `userData` folder mein rehti hai (app update usay
# nahi chherta).
#
# Ye provider Hermes ko usi yaadash se jorta hai:
#
#     Hermes ──HTTP──▶ 127.0.0.1 bridge (desktop app) ──▶ Memory Core
#
# Database ko yahan se seedha NAHI khola jata. Likhne wala ek hi rehta hai
# (desktop app), is liye do processes ke ek saath likhne ki kharabi mumkin hi
# nahi, aur database ka dhaancha badle to ye file nahi badalni parti.
#
# Hermes ki apni built-in memory (MEMORY.md / USER.md) saath chalti rehti hai.
# Ye provider us ke upar ek izaafa hai, us ka badal nahi.
#
# ════════════════════════════════════════════════════════════════════════════
#  CHAAR USOOL JIN PAR YE POORI FILE KHARI HAI
# ════════════════════════════════════════════════════════════════════════════
#
#  1. HOOK KABHI EXCEPTION NAHI PHENKTA. Har hook ka poora jism try/except
#     mein hai. `get_tool_schemas` ki exception Hermes mein provider ko us
#     agent ke liye hamesha ke liye band kar deti hai (agent_init.py), is liye
#     yahan "shayad" ki koi gunjaish nahi.
#
#  2. TURN SIRF DO JAGAH RUKTA HAI, AUR DONO KI HADD HAI. `system_prompt_block`
#     (1.5 s) aur `prefetch` (1.2 s) agent ke apne thread par chalte hain, aur
#     Hermes un par koi timeout nahi lagata. Baqi sab likhayi (turns, session
#     ka khatam hona, built-in memory ki naqal) ek qatar mein jati hai jise ek
#     background thread khali karti hai.
#
#  3. YAADASH BAND HO TO KHAMOSHI. Desktop app band ho, bridge jawab na de, ya
#     yaadash band/ruki hui ho: har hook kuch nahi karta aur Hermes pehle jaisa
#     chalta hai. Tools us surat mein saaf batate hain ke kuch parha ya likha
#     nahi gaya, taake model "nahi mila" aur "pooch hi na saka" ko ek na samjhe.
#
#  4. BAAT-CHEET KA TEXT LOG MEIN KABHI NAHI. Yahan ke log sirf ginti, halat
#     aur lambai likhte hain. Hermes ke logs saadi file mein jate hain.
#
# ════════════════════════════════════════════════════════════════════════════
#  KHUD-KAAR TRAFFIC YAHAN SE NAHI GUZARTA
# ════════════════════════════════════════════════════════════════════════════
#
# Voice ki har baat-cheet khatam hone par Hermes ko ek "Automated record"
# prompt ke taur par bheji jati hai (src/lib/voice-session-archive.ts, source
# `stonic-voice`). Wo baat-cheet desktop PEHLE HI Memory Core mein likh chuka
# hota hai. Yahan se dobara likhne ka matlab hota ke har voice baat do dafa
# yaad ho. Yehi baat "Memory note" / "Memory request" wale one-shots ki hai.
# Is liye aise turn par ye provider bilkul chup rehta hai: na turn likhta hai,
# na talash karta hai, na built-in memory ki naqal bhejta hai.

PROVIDER_NAME = "stonic-memory"

# ── Waqt ki haddein ─────────────────────────────────────────────────────────
#
# Pehli do agent ke thread par lagti hain, yani seedha user ke intezaar mein
# jurti hain. Local SQLite ka jawab milliseconds ka hota hai; ye haddein sirf
# us din ke liye hain jab desktop app atki hui ho.
CONTEXT_TIMEOUT_S = 1.5
RECALL_TIMEOUT_S = 1.2
# Tool bhi turn ke andar chalta hai (tool thread par, blocking), is liye us ki
# hadd bhi wohi hai jo sab se lambi hook ki hai: koi bhi raasta turn ko 1.5 s
# se zyada nahi rokta. Hadd guzar jaye to tool saaf kehta hai ke kaam ki
# tasdeeq nahi hui (store wohi text dobara aane par usay do dafa nahi likhta).
TOOL_TIMEOUT_S = 1.5
# Background thread ki likhayi. Ye kisi turn ko nahi rokti.
WRITE_TIMEOUT_S = 5.0

# Bridge ek dafa jawab na de to itni der tak `prefetch` aur
# `system_prompt_block` network ko haath hi nahi lagate. Is ke baghair ek atki
# hui desktop app HAR turn ko 1.2 s rokti; is ke saath sirf pehle ko.
DOWN_COOLDOWN_S = 15.0

# ── Qatar ───────────────────────────────────────────────────────────────────
#
# Chhoti jaan bujh kar hai. Ek turn = ek cheez; 64 ka matlab hai ke desktop
# app ek ghante band rahe to bhi aam baat-cheet sama jaye. Us se aage sab se
# PURANI cheez girti hai (aur gini jati hai): taaza baat purani se zyada
# qeemti hai, aur be-hadd qatar memory ka rasta hai.
MAX_QUEUE = 64
# Bridge "andar ki kharabi" (5xx) de to itni koshishon ke baad cheez chhor di
# jati hai, warna ek kharab cheez poori qatar ko hamesha ke liye rok leti.
# Bridge tak pohncha hi na ja sake to koshish jari rehti hai (qatar ki hadd
# us ko khud sambhal leti hai).
MAX_ATTEMPTS = 4
RETRY_BASE_S = 2.0
RETRY_MAX_S = 30.0
# Qatar itni der khali rahe to thread band ho jati hai; agli cheez usay
# dobara bana leti hai.
IDLE_EXIT_S = 30.0
# Session/process ke band hone par qatar ko itna waqt milta hai. Bridge band
# ho to intezaar hota hi nahi.
SHUTDOWN_FLUSH_S = 1.5

# ── Lambai ki haddein ───────────────────────────────────────────────────────
#
# Ek turn ka text: bridge khud 20,000 par kaat-ta hai aur store 8,000 par
# (kat-ne ka nishan laga kar). Yahan wohi hadd is liye hai ke ek paste ki hui
# bari file poori request ko bridge ki body ki hadd (512 KB) se bahar na le
# jaye; us surat mein poora turn rad ho jata.
MAX_TURN_CHARS = 20_000
MAX_QUERY_CHARS = 2_000
# Ek yaad ki lambai: electron/services/memory/config.js -> LIMITS.memoryMaxChars.
# Ye likhne ke andaaz ki hadd nahi, sirf hifazati fuse hai. Store us se lamba
# text RAD kar deta hai (kaat-ta nahi); `memory_remember` us se pehle hi model
# ko saaf bata deta hai ke do yaadon mein likhe.
# (scripts/test-memory-plugin.py ye number config.js se mila kar dekhta hai.)
MAX_MEMORY_CHARS = 2000
MAX_RESPONSE_BYTES = 1024 * 1024

# electron/services/memory/config.js -> AUTOMATED_PREFIXES ki hoobahoo naqal.
# Wahan badle to yahan bhi badlo (scripts/test-memory-plugin.py dono ko mila
# kar dekhta hai). In ka matn khud kabhi na badlo: voice archive aur Lens dono
# `[Automated record` par khare hain.
AUTOMATED_PREFIXES = (
    "[Automated record",
    "[Memory note via Stonic",
    "[Memory request via Stonic",
    "[MEMORY NOTE]",
    "[SYSTEM_MEMORY_INJECTION]",
)

# src/lib/voice-session-archive.ts -> SESSION_SOURCE.
VOICE_ARCHIVE_SOURCE = "stonic-voice"

# In tools ka natija user ki apni baat ya apni yaadash hai, bahar ka mawaad
# nahi. Baqi har tool (web, file, terminal, browser…) bahar se text laata hai.
_INTERNAL_TOOLS = frozenset({
    "memory", "memory_search", "memory_remember", "memory_forget", "todo", "clarify",
})


# ── Tool schemas ────────────────────────────────────────────────────────────
#
# Naam Hermes ke core tools (`memory`, `session_search`, `todo`…) se nahi
# takrate; takrane wala tool Hermes chup-chaap gira deta hai. State card ke
# qaide (electron/services/memory/context.js -> RULES.hermes) inhi naamon ka
# zikr karte hain, is liye naam badalna do jagah ka kaam hai.

MEMORY_SEARCH_SCHEMA = {
    "name": "memory_search",
    "description": (
        "Search Stonic's long-term memory of the user: facts they told you, things you noted, "
        "and past voice and chat conversations. This memory is shared with the Stonic voice "
        "assistant. Use it before you say you do not know something about the user, their "
        "people, projects, preferences or an earlier conversation. The result says FOUND, "
        "WEAK MATCH or NOTHING FOUND. If nothing is found, say you do not remember and ask; "
        "never invent a memory."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "What to look for, in the user's own words and language.",
            },
            "query_en": {
                "type": "string",
                "description": (
                    "The same query in plain English. Add it when the user's words are in "
                    "another language or script; it helps matching."
                ),
            },
        },
        "required": ["query"],
    },
}

MEMORY_REMEMBER_SCHEMA = {
    "name": "memory_remember",
    "description": (
        "Save one lasting fact to Stonic's long-term memory, shared with the Stonic voice "
        "assistant. Use it when the user states something durable about themselves, their "
        "people, their work or their preferences, or asks you to remember something. One "
        "self-contained topic per call, as long as it needs and written efficiently (at most "
        f"{MAX_MEMORY_CHARS} characters), in the "
        "user's own language. Never store passwords, one-time codes, card numbers or API keys. "
        "The result says whether it was saved; if it was not, tell the user."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {
                "type": "string",
                "description": "The fact to remember, written so it makes sense on its own.",
            },
            "about": {
                "type": "string",
                "description": (
                    "Name of the person the fact is about, when it is about someone other "
                    "than the user."
                ),
            },
            "important": {
                "type": "boolean",
                "description": (
                    "True only when the user explicitly says this must always be kept in mind. "
                    "It uses one of a small number of always-remember slots."
                ),
            },
        },
        "required": ["text"],
    },
}

MEMORY_FORGET_SCHEMA = {
    "name": "memory_forget",
    "description": (
        "Remove one thing from Stonic's long-term memory when the user asks you to forget it. "
        "Describe the memory. Only a single clear match is removed; if the match is not clear "
        "nothing is removed and you should ask the user which memory they mean."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "What to forget, in the user's own words.",
            },
        },
        "required": ["query"],
    },
}

_UNREACHABLE = (
    "Stonic memory could not be reached right now (the Stonic desktop app may be closed "
    "or restarting)."
)
_SEARCH_NOT_RUN = (
    " Nothing was searched, so this is NOT a 'nothing found' result. Tell the user their "
    "memory is unavailable right now; do not guess and do not invent a memory."
)
_NOTHING_FOUND = (
    "MEMORY SEARCH: NOTHING FOUND. You do not have this in memory. Say that you do not "
    "remember and ask them; do not guess and do not invent."
)
_AUTOMATED_TURN = (
    "This turn is an automated Stonic record. The Stonic desktop app handles Stonic memory "
    "for it, so nothing was changed here. If something still has to be kept or removed, use "
    "the built-in memory tool."
)


# ── Chhote madadgar ─────────────────────────────────────────────────────────


def _bridge() -> Optional[Tuple[str, str]]:
    """Bridge ka pata aur chaabi, dono mojood hon tabhi.

    Har call par env se parha jata hai (hermes-plugins/stonic/activity.py ka
    tareeqa). Desktop app ye dono `PUT /api/env` se likhti hai: dashboard
    process ka `os.environ` foran badal jata hai, aur gateway apne start par
    parhta hai. Yaad rakh lene se port badalne ke baad purani jagah khat-khatate.
    """
    url = (os.getenv("STONIC_BRIDGE_URL", "") or "").strip().rstrip("/")
    key = (os.getenv("STONIC_BRIDGE_KEY", "") or "").strip()
    if not url or not key:
        return None
    return url, key


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    try:
        return str(value).strip()
    except Exception:  # noqa: BLE001
        return ""


def _is_automated(text: Any) -> bool:
    return isinstance(text, str) and text.lstrip().startswith(AUTOMATED_PREFIXES)


def _session_source() -> str:
    """Is turn ki session ka `source` (misal `stonic`, `stonic-voice`, `tui`).

    Hermes isay `initialize` mein nahi deta. Wo ek ContextVar mein hota hai jo
    sirf TURN ke thread par set hota hai (tui_gateway/server.py), is liye ye
    sirf `on_turn_start` / `prefetch` / `system_prompt_block` se bulaya jata
    hai. `sync_turn` ek alag worker thread par chalta hai jahan ye khali
    milta, to wahan yaad rakhi hui value istemal hoti hai.
    """
    try:
        from gateway.session_context import get_session_env

        return _text(get_session_env("HERMES_SESSION_SOURCE", ""))
    except Exception:  # noqa: BLE001 - Hermes ke baghair (test) ya purana Hermes
        return _text(os.environ.get("HERMES_SESSION_SOURCE", ""))


def _reply(payload: Dict[str, Any]) -> str:
    """Tool ka jawab. Hermes provider ke tool se JSON string maangta hai."""
    return json.dumps(payload, ensure_ascii=False)


def _tool_error(message: str) -> str:
    """Wohi shakal jo Hermes ka apna `tool_error` banata hai: {"error": "..."}."""
    return _reply({"error": message})


def _read_outside_content(messages: Any) -> bool:
    """Kya is baat-cheet mein bahar ka mawaad parha gaya (web, file, email…)?

    Memory Core aisi session ko `external` ginta hai aur us se sirf wohi baat
    yaad banata hai jo user ne KHUD kahi. Wajah: kisi web page ki ek line
    ("ye yaad rakho ke…") assistant ke jawab ke raaste yaadash mein na utar
    jaye. Shak ho (tool chala magar naam na mila) to jawab "haan" hai: wo
    mehfooz taraf hai.
    """
    if not isinstance(messages, list):
        return False
    saw_result = False
    saw_name = False
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = msg.get("role")
        if role == "assistant":
            calls = msg.get("tool_calls")
            for call in calls if isinstance(calls, list) else []:
                if not isinstance(call, dict):
                    continue
                fn = call.get("function")
                name = fn.get("name") if isinstance(fn, dict) else call.get("name")
                if name:
                    saw_name = True
                    if name not in _INTERNAL_TOOLS:
                        return True
        elif role == "tool":
            saw_result = True
            name = msg.get("name") or msg.get("tool_name")
            if name:
                saw_name = True
                if name not in _INTERNAL_TOOLS:
                    return True
    return saw_result and not saw_name


def _turn_ref(session_id: str, ts_ms: int, user: str, reply: str) -> str:
    """Ek turn ki mustaqil pehchan.

    Qatar mein daalte waqt EK dafa banti hai aur cheez ke saath rehti hai, is
    liye dobara koshish (timeout ke baad jab pehli request asal mein pohnch
    chuki ho) wohi ref le kar jati hai aur store usay dobara nahi likhta.

    Waqt is mein jaan bujh kar shamil hai: sirf text ka hash hota to ek hi
    session mein do dafa kaha gaya "ok" / "Done." doosri dafa asli turn ho kar
    bhi "pehle se hai" samajh kar gir jata.
    """
    digest = hashlib.sha1()
    for part in (session_id, str(ts_ms), user, reply):
        digest.update(part.encode("utf-8", "replace"))
        digest.update(b"\x00")
    return digest.hexdigest()[:24]


# ── Bridge se baat ──────────────────────────────────────────────────────────
#
# Proxy ke baghair opener: `urllib` system ka proxy utha leta hai (Windows par
# registry se bhi), aur 127.0.0.1 har machine ki bypass list mein nahi hota.
# Proxy ke raaste jane wali localhost request ya to nakaam hoti ya, us se bura,
# chaabi ko machine se bahar le jati.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

# Bridge ne aakhri dafa jawab nahi diya to is waqt tak blocking hooks chup.
_down_until = 0.0


def _bridge_looks_down() -> bool:
    return time.monotonic() < _down_until


def _request(path: str, body: Optional[Dict[str, Any]], timeout: float,
             method: str = "POST") -> Tuple[str, Optional[Dict[str, Any]]]:
    """Bridge ko ek request. KABHI throw nahi karta.

    Wapas `(halat, data)`:
        ok        bridge ne JSON diya (`data` dict hai; us ka apna `ok` alag dekho)
        unset     env mein bridge ka pata/chaabi nahi
        down      pohnch hi nahi sake (app band, timeout)
        denied    chaabi rad (401/403): app ne nayi chaabi banayi, gateway abhi purani par hai
        missing   raasta hi nahi (404): purani desktop app, ya yaadash wire nahi hui
        rejected  request rad (400/413…): dobara bhejne ka koi faida nahi
        error     bridge ke andar kharabi (5xx) ya samajh na aane wala jawab
    """
    global _down_until

    target = _bridge()
    if target is None:
        return "unset", None
    url, key = target
    try:
        # `replace`: toota hua unicode (adha emoji) poore turn ko rad na karwaye.
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8", "replace")
        request = urllib.request.Request(
            f"{url}{path}",
            data=data,
            headers={
                "Authorization": f"Bearer {key}",
                "Content-Type": "application/json",
            },
            method=method,
        )
    except Exception:  # noqa: BLE001 - body JSON na ban saka, ya URL kharab
        return "rejected", None

    try:
        with _OPENER.open(request, timeout=timeout) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as err:
        _down_until = 0.0  # jawab aaya hai, yani bridge zinda hai
        code = int(getattr(err, "code", 0) or 0)
        try:
            err.close()
        except Exception:  # noqa: BLE001
            pass
        if code == 404:
            return "missing", None
        if code in (401, 403):
            return "denied", None
        if 400 <= code < 500:
            return "rejected", None
        return "error", None
    except Exception:  # noqa: BLE001 - connection refused, timeout, reset…
        _down_until = time.monotonic() + DOWN_COOLDOWN_S
        return "down", None

    _down_until = 0.0
    if len(raw) > MAX_RESPONSE_BYTES:
        return "error", None
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except Exception:  # noqa: BLE001
        return "error", None
    if not isinstance(parsed, dict):
        return "error", None
    return "ok", parsed


# ── Likhne wali qatar ───────────────────────────────────────────────────────

_DONE = "done"
_WAIT = "wait"
_DROP = "drop"


class _Job:
    __slots__ = ("path", "body", "kind", "errors")

    def __init__(self, path: str, body: Dict[str, Any], kind: str) -> None:
        self.path = path
        self.body = body
        self.kind = kind
        # Bridge ne is cheez par kitni dafa "andar ki kharabi" (5xx) di. Bridge
        # tak na pohnch pana is mein nahi ginta: wo cheez ka qasoor nahi.
        self.errors = 0


class _Writer:
    """Ek hadd-band qatar aur usay khali karne wali ek daemon thread.

    Poore process mein EK hi hai (har agent ka apna provider hota hai, magar
    sab isi qatar mein daalte hain), is liye cheezein usi tarteeb mein pohnchti
    hain jis mein aayi thin: pehle turn, phir us session ka khatam hona.

    Thread pehli cheez par banti hai, `__init__` mein nahi. Hermes har
    `GET /api/memory` par provider bana kar `is_available()` poochta hai; wahan
    thread banana har dafa ek be-kaar thread chhor deta.
    """

    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._items: Deque[_Job] = deque()
        self._thread: Optional[threading.Thread] = None
        self._inflight = False
        self._failures = 0
        self._retry_at = 0.0
        # Ginti: test aur debug ke liye. Text kabhi nahi.
        self.sent = 0
        self.dropped = 0
        self.refused = 0

    def enqueue(self, job: _Job) -> None:
        """Qatar mein daalo aur FORAN wapas. Yahan se kuch nahi rukta."""
        with self._cond:
            if len(self._items) >= MAX_QUEUE:
                self._items.popleft()
                self._count_drop("qatar bhari thi, sab se purani cheez giri")
            self._items.append(job)
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(
                    target=self._drain, name="stonic-memory", daemon=True,
                )
                self._thread.start()
            self._cond.notify_all()

    def pending(self) -> int:
        with self._cond:
            return len(self._items) + (1 if self._inflight else 0)

    def flush(self, timeout: float) -> bool:
        """Qatar khali hone ka intezaar, zyada se zyada `timeout` second.

        Bridge band ho (thread dobara koshish ke waqfe mein ho) to foran wapas:
        us surat mein intezaar sirf band hote process ko rokta.
        """
        deadline = time.monotonic() + max(0.0, timeout)
        with self._cond:
            while self._items or self._inflight:
                now = time.monotonic()
                if not self._inflight and self._retry_at > now:
                    return False
                left = deadline - now
                if left <= 0:
                    return False
                self._cond.wait(left)
            return True

    def _count_drop(self, why: str) -> None:
        # Lock ke andar se bulaya jata hai. Pehli dafa aur phir har 20vin par
        # ek line: chup-chaap girna mana hai, magar har cheez par likhna shor hai.
        self.dropped += 1
        if self.dropped == 1 or self.dropped % 20 == 0:
            logger.warning("stonic-memory: %s (ab tak %d giri)", why, self.dropped)

    def _drain(self) -> None:
        while True:
            try:
                with self._cond:
                    while not self._items:
                        self._cond.notify_all()  # flush() ko: qatar khali hai
                        if not self._cond.wait(IDLE_EXIT_S) and not self._items:
                            self._thread = None
                            return
                    job = self._items.popleft()
                    self._inflight = True

                verdict = self._send(job)

                pause = 0.0
                with self._cond:
                    self._inflight = False
                    if verdict == _WAIT:
                        self._failures += 1
                        if len(self._items) >= MAX_QUEUE:
                            # Intezaar ke dauran qatar bhar gayi: ye cheez ab
                            # sab se purani hai, yehi girti hai.
                            self._count_drop("qatar bhari thi, sab se purani cheez giri")
                        else:
                            self._items.appendleft(job)
                        pause = min(RETRY_MAX_S, RETRY_BASE_S * (2 ** min(self._failures - 1, 6)))
                        self._retry_at = time.monotonic() + pause
                    else:
                        self._failures = 0
                        self._retry_at = 0.0
                        if verdict == _DROP:
                            self._count_drop(f"{job.kind} bridge ne qubool nahi ki")
                    self._cond.notify_all()
                if pause:
                    time.sleep(pause)
            except Exception as err:  # noqa: BLE001 - thread kabhi na mare
                logger.debug("stonic-memory: qatar ki thread mein kharabi (%s)", type(err).__name__)
                with self._cond:
                    self._inflight = False
                    self._cond.notify_all()
                time.sleep(1.0)

    def _send(self, job: _Job) -> str:
        state, data = _request(job.path, job.body, WRITE_TIMEOUT_S)
        if state == "ok" and data is not None:
            if data.get("ok") is True and data.get("paused") is not True:
                self.sent += 1
                return _DONE
            # Yaadash band hai, ruki hui hai, ya is cheez ko store ne nahi
            # liya. Ye nakaami nahi, faisla hai: dobara bhejne ka faida nahi.
            self.refused += 1
            reason = _text(data.get("reason"))[:40]
            if job.kind == "remember" and reason:
                # `reason` ek chhota code hai (misal `session_limit`), text nahi.
                logger.info("stonic-memory: built-in memory ki naqal save nahi hui (%s)", reason)
            else:
                logger.debug("stonic-memory: %s nahi likhi gayi (yaadash band ya ruki hui)", job.kind)
            return _DONE
        if state in ("down", "denied"):
            return _WAIT
        if state == "error":
            job.errors += 1
            return _WAIT if job.errors < MAX_ATTEMPTS else _DROP
        return _DROP


_writer = _Writer()


# ── Provider ────────────────────────────────────────────────────────────────


class StonicMemoryProvider(MemoryProvider):
    """Hermes ka memory provider jo Stonic Memory Core se baat karta hai.

    Har agent (yani har session) ka apna instance hota hai: Hermes `register`
    ko har `load_memory_provider` par bulata hai. Is liye `__init__` mein na
    network hai na thread.
    """

    def __init__(self) -> None:
        self._session_id = ""
        self._platform = ""
        self._title = ""
        self._source = ""
        self._turn_started_ms = 0
        self._turn_automated = False
        self._lock = threading.Lock()
        # Wo sessions jin mein is instance ne turn likhe aur abhi "khatam"
        # nahi bheja.
        self._open_sessions: set = set()

    @property
    def name(self) -> str:
        return PROVIDER_NAME

    # ── Zindagi ─────────────────────────────────────────────────────────────

    def is_available(self) -> bool:
        # Network NAHI: Hermes isay agent banate waqt aur dashboard ki har
        # `GET /api/memory` par poochta hai. False ka matlab hai ke us agent ke
        # liye provider poora band (Hermes dobara nahi poochta), is liye sirf
        # wohi cheez dekhi jati hai jo desktop app ne likh di ho.
        try:
            return _bridge() is not None
        except Exception:  # noqa: BLE001
            return False

    def initialize(self, session_id: str, **kwargs) -> None:
        # kwargs ko poora yaad NAHI rakhte: `cli` platform par us mein
        # `warning_callback` jaise bound methods hote hain. Sirf teen saade label.
        try:
            self._session_id = _text(session_id)
            self._platform = _text(kwargs.get("platform"))[:40]
            self._title = _text(kwargs.get("session_title"))[:200]
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: initialize adhoora raha (%s)", type(err).__name__)

    def shutdown(self) -> None:
        # Qatar mein pari aakhri cheez ko pohnchne ka ek mauqa. Hadd ke saath:
        # ek atka hua bridge kisi session ya process ko band hone se nahi rokta.
        try:
            _writer.flush(SHUTDOWN_FLUSH_S)
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: shutdown par qatar khali nahi hui (%s)", type(err).__name__)

    # ── Turn ki pehchan ─────────────────────────────────────────────────────

    def _note_turn(self, message: Any) -> None:
        source = _session_source()
        if source:
            self._source = source
        self._turn_automated = _is_automated(message)

    def _stay_quiet(self) -> bool:
        """Ye turn (ya poori session) khud-kaar hai: desktop isay pehle likh chuka."""
        return self._turn_automated or self._source == VOICE_ARCHIVE_SOURCE

    def on_turn_start(self, turn_number: int, message: str, **kwargs) -> None:
        # Turn ke thread par, `prefetch` se theek pehle. Yahin session ka
        # source haath aata hai aur yahin se user ke jumle ka waqt milta hai.
        try:
            self._turn_started_ms = int(time.time() * 1000)
            self._note_turn(message)
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: on_turn_start nakaam (%s)", type(err).__name__)

    def on_session_switch(self, new_session_id: str, *, parent_session_id: str = "",
                          reset: bool = False, rewound: bool = False, **kwargs) -> None:
        # Hermes chalte agent ki session id badal deta hai (/new, /resume,
        # compression). `prefetch`, `on_session_end` aur tools ko id nahi
        # milti, is liye maujooda id yahan taaza rakhi jati hai. (`sync_turn`
        # ko Hermes har dafa khud deta hai.)
        try:
            fresh = _text(new_session_id)
            if fresh:
                self._session_id = fresh
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: on_session_switch nakaam (%s)", type(err).__name__)

    # ── Parhna ──────────────────────────────────────────────────────────────

    def system_prompt_block(self) -> str:
        """State card: pin ki hui baatein, profile, waade, pichli baat.

        Hermes isay session ke shuru mein EK dafa leta aur cache kar leta hai
        (resume par bhi wohi purana block aata hai). Roz badalne wali cheezein
        is liye `prefetch` se aati hain, yahan se nahi.
        """
        try:
            source = _session_source()
            if source:
                self._source = source
            if self._source == VOICE_ARCHIVE_SOURCE or _bridge_looks_down():
                return ""
            body: Dict[str, Any] = {}
            if self._session_id:
                body["session_id"] = self._session_id
            state, data = _request("/v1/memory/context", body, CONTEXT_TIMEOUT_S)
            if state != "ok" or data is None:
                return ""
            if data.get("ok") is not True or data.get("enabled") is False:
                return ""
            text = data.get("text")
            return text.strip() if isinstance(text, str) else ""
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: system_prompt_block nakaam (%s)", type(err).__name__)
            return ""

    def prefetch(self, query: str, *, session_id: str = "") -> str:
        """Is turn ke sawal se mutalliq yaadein. Kuch na mile to khali string.

        Jawab mein `<memory-context>` tag ya Hermes ka system-note nahi hota:
        wo lifafa Hermes khud charhata hai (aur pehle se laga ho to utaar kar
        warning deta hai).
        """
        try:
            asked = _text(query)
            self._note_turn(asked)
            if not asked or self._stay_quiet() or _bridge_looks_down():
                return ""
            body: Dict[str, Any] = {"query": asked[:MAX_QUERY_CHARS], "for_prompt": True}
            sid = _text(session_id) or self._session_id
            if sid:
                body["session_id"] = sid
            state, data = _request("/v1/memory/recall", body, RECALL_TIMEOUT_S)
            if state != "ok" or data is None or data.get("ok") is not True:
                return ""
            text = data.get("text")
            return text.strip() if isinstance(text, str) else ""
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: prefetch nakaam (%s)", type(err).__name__)
            return ""

    def queue_prefetch(self, query: str, *, session_id: str = "") -> None:
        # Jaan bujh kar khali. Hermes isay turn ke BAAD bulata hai taake agle
        # turn ke liye talash pehle se ho jaye; magar wo talash PICHHLE sawal
        # par hoti, aur agla sawal aam tor par kuch aur hota hai. Hamari
        # talash local hai (milliseconds), is liye `prefetch` asli sawal par
        # taaza talash karta hai. Yahan kuch karna sirf ek zaid request hota.
        return None

    # ── Likhna ──────────────────────────────────────────────────────────────

    def sync_turn(self, user_content: str, assistant_content: str, *,
                  session_id: str = "", messages: Optional[List[Dict[str, Any]]] = None) -> None:
        """Mukammal turn ko qatar mein daalna. Foran wapas.

        `messages` sirf ye dekhne ke liye chhua jata hai ke bahar ka mawaad
        parha gaya ya nahi; us ka hawala qatar mein nahi jata (poori
        baat-cheet ko memory mein latkaye rakhna be-wajah hota).
        """
        try:
            if _bridge() is None:
                return
            user = _text(user_content)
            reply = _text(assistant_content)
            if not user or not reply:
                return
            if _is_automated(user) or self._source == VOICE_ARCHIVE_SOURCE:
                return
            sid = _text(session_id) or self._session_id
            if not sid:
                return

            for label, value in (("user", user), ("assistant", reply)):
                if len(value) > MAX_TURN_CHARS:
                    logger.info(
                        "stonic-memory: %s ka text %d huroof ka tha, pehle %d bheje gaye",
                        label, len(value), MAX_TURN_CHARS,
                    )
            user = user[:MAX_TURN_CHARS]
            reply = reply[:MAX_TURN_CHARS]

            now_ms = int(time.time() * 1000)
            started = self._turn_started_ms
            # User ka jumla turn ke shuru ka hai, jawab ab ka. Shuru ka waqt
            # na mile (ya ajeeb ho) to bas itna ke tarteeb sahi rahe.
            user_ms = started if 0 < now_ms - started < 6 * 3600 * 1000 else now_ms - 1

            ref = _turn_ref(sid, user_ms, user, reply)
            body: Dict[str, Any] = {
                "session_id": sid,
                "turns": [
                    {"role": "user", "text": user, "ts": user_ms, "ref": f"{ref}:u"},
                    {"role": "assistant", "text": reply, "ts": now_ms, "ref": f"{ref}:a"},
                ],
            }
            if self._title:
                body["title"] = self._title
            if _read_outside_content(messages):
                body["external"] = True
            # Do label jo aaj bridge istemal nahi karta (sab `hermes` channel
            # mein jata hai) magar kal kaam aa sakte hain: phone (`stonic`) ko
            # desktop chat (`tui`) se alag pehchanna.
            if self._platform:
                body["platform"] = self._platform
            if self._source:
                body["source"] = self._source[:40]

            _writer.enqueue(_Job("/v1/memory/turns", body, "turns"))
            with self._lock:
                self._open_sessions.add(sid)
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: sync_turn nakaam (%s)", type(err).__name__)

    def on_session_end(self, messages: List[Dict[str, Any]]) -> None:
        """Memory Core ko batana ke baat ruk gayi, taake wo nichor nikal sake.

        Ye sirf ek ISHARA hai. Hermes isay har compression par bhi bulata hai,
        aur desktop chat band hone par aksar bulata hi nahi; is liye Memory
        Core apni khamoshi wali ghari se bhi yehi kaam karta hai. Baad mein
        naya turn aaye to session khud dobara khul jati hai.
        """
        try:
            with self._lock:
                ended = list(self._open_sessions)
                self._open_sessions.clear()
            for sid in ended:
                _writer.enqueue(_Job("/v1/memory/session-end", {"session_id": sid}, "session-end"))
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: on_session_end nakaam (%s)", type(err).__name__)

    def on_memory_write(self, action: str, target: str, content: str,
                        metadata: Optional[Dict[str, Any]] = None) -> None:
        """Hermes ki built-in `memory` tool ne kuch likha: us ki naqal Memory Core mein.

        Sirf `add` aur `replace` (naya matn). `remove` jaan bujh kar nahi:
        Hermes ki file sirf 2,200 huroof ki hai aur agent jagah banane ke
        liye purani entries hata-ta rehta hai. Usay yahan "bhool jao" samajhna
        lambi yaadash ko ek chhoti file ki tangi ki saza deta.
        """
        try:
            if action not in ("add", "replace"):
                return
            if _bridge() is None or self._stay_quiet():
                return
            text = " ".join(_text(content).split())
            if not text or _is_automated(text):
                return
            if len(text) > MAX_MEMORY_CHARS:
                # Store itni lambi yaad rad kar deta hai (kaat-ta nahi), is liye
                # bhejne ka faida nahi. Poora matn Hermes ki apni file mein
                # mehfooz hai, aur wo file Recall Agent ko poori jati hai.
                logger.info(
                    "stonic-memory: built-in memory ki entry %d huroof ki thi; Memory Core "
                    "ek yaad mein %d rakhta hai, is liye is ki naqal wahan nahi gayi",
                    len(text), MAX_MEMORY_CHARS,
                )
                return
            body: Dict[str, Any] = {"text": text}
            sid = _text((metadata or {}).get("session_id")) or self._session_id
            if sid:
                body["session_id"] = sid
            _writer.enqueue(_Job("/v1/memory/remember", body, "remember"))
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: on_memory_write nakaam (%s)", type(err).__name__)

    # ── Tools ───────────────────────────────────────────────────────────────

    def get_tool_schemas(self) -> List[Dict[str, Any]]:
        # Hermes isay `initialize` se PEHLE bulata hai, aur yahan ki exception
        # provider ko us agent ke liye band kar deti hai. Is liye sirf teen
        # tayyar dicts; koi hisaab nahi, koi network nahi.
        return [MEMORY_SEARCH_SCHEMA, MEMORY_REMEMBER_SCHEMA, MEMORY_FORGET_SCHEMA]

    def handle_tool_call(self, tool_name: str, args: Dict[str, Any], **kwargs) -> str:
        try:
            given = args if isinstance(args, dict) else {}
            if tool_name == "memory_search":
                return self._tool_search(given)
            if tool_name == "memory_remember":
                return self._tool_remember(given)
            if tool_name == "memory_forget":
                return self._tool_forget(given)
            return _tool_error(f"Unknown tool: {tool_name}")
        except Exception as err:  # noqa: BLE001
            logger.debug("stonic-memory: tool %s nakaam (%s)", tool_name, type(err).__name__)
            return _tool_error("The Stonic memory tool failed. Nothing was read or changed.")

    def _tool_search(self, args: Dict[str, Any]) -> str:
        query = _text(args.get("query"))
        if not query:
            return _tool_error("query is required")
        body: Dict[str, Any] = {"query": query[:MAX_QUERY_CHARS], "for_prompt": False}
        query_en = _text(args.get("query_en"))
        if query_en:
            body["query_en"] = query_en[:MAX_QUERY_CHARS]
        if self._session_id:
            body["session_id"] = self._session_id

        state, data = _request("/v1/memory/recall", body, TOOL_TIMEOUT_S)
        if state != "ok" or data is None:
            return _tool_error(_UNREACHABLE + _SEARCH_NOT_RUN)
        if data.get("ok") is not True:
            return _tool_error("Stonic memory is turned off right now." + _SEARCH_NOT_RUN)

        text = data.get("text")
        text = text.strip() if isinstance(text, str) else ""
        try:
            count = int(data.get("count") or 0)
        except (TypeError, ValueError):
            count = 0
        status = _text(data.get("status")) or "NONE"
        if not text:
            # Bridge NONE par bhi hidayat wala text deta hai. Phir bhi khali
            # aaye to model ko khali jawab nahi milna chahiye: khali jawab ko
            # wo apni marzi se bhar leta hai.
            status, count, text = "NONE", 0, _NOTHING_FOUND
        return _reply({"status": status, "count": count, "result": text})

    def _tool_remember(self, args: Dict[str, Any]) -> str:
        text = " ".join(_text(args.get("text")).split())
        if not text:
            return _tool_error("text is required")
        if self._stay_quiet():
            # Khud-kaar record (voice ka archive, memory note) se Memory Core
            # mein yaad nahi banti: wo baat desktop ke apne raaste se pehle hi
            # wahan hai, aur yahan se likhna usay do dafa kar deta. Model ko
            # saaf jawab milta hai aur wo Hermes ki built-in tool par chala
            # jata hai, yani bilkul wohi jo aaj hota hai.
            return _reply({"saved": False, "reason": "automated_record", "message": _AUTOMATED_TURN})
        if len(text) > MAX_MEMORY_CHARS:
            # Store itna lamba text rad kar deta hai. Yahan pehle hi rok kar
            # model ko wajah aur hal diya jata hai — kuch chup-chaap nahi kat-ta.
            return _reply({
                "saved": False,
                "reason": "too_long",
                "message": (
                    f"That is {len(text)} characters and one memory holds at most "
                    f"{MAX_MEMORY_CHARS}. Nothing was saved. Save it as two or more "
                    "memories, one topic each."
                ),
            })
        important = args.get("important")
        pin = important is True or (isinstance(important, str) and important.strip().lower() in ("true", "yes", "1"))
        body: Dict[str, Any] = {"text": text, "pin": pin}
        about = " ".join(_text(args.get("about")).split())[:80]
        if about:
            body["about"] = about
        if self._session_id:
            body["session_id"] = self._session_id

        state, data = _request("/v1/memory/remember", body, TOOL_TIMEOUT_S)
        if state != "ok" or data is None:
            return _reply({
                "saved": False,
                "reason": "unreachable",
                "message": (
                    _UNREACHABLE + " It may not have been saved. Tell the user, or use the "
                    "built-in memory tool instead."
                ),
            })
        saved = data.get("ok") is True
        message = _text(data.get("message")) or ("Saved to memory." if saved else "It was not saved.")
        out: Dict[str, Any] = {"saved": saved, "message": message}
        reason = _text(data.get("reason"))
        if reason:
            out["reason"] = reason
        return _reply(out)

    def _tool_forget(self, args: Dict[str, Any]) -> str:
        query = _text(args.get("query"))
        if not query:
            return _tool_error("query is required")
        if self._stay_quiet():
            return _reply({"forgotten": False, "reason": "automated_record", "message": _AUTOMATED_TURN})
        state, data = _request("/v1/memory/forget", {"query": query[:500]}, TOOL_TIMEOUT_S)
        if state != "ok" or data is None:
            return _reply({
                "forgotten": False,
                "reason": "unreachable",
                "message": _UNREACHABLE + " Nothing was removed. Tell the user it was not forgotten.",
            })
        forgotten = data.get("ok") is True
        message = _text(data.get("message")) or ("Forgotten." if forgotten else "Nothing was removed.")
        out: Dict[str, Any] = {"forgotten": forgotten, "message": message}
        reason = _text(data.get("reason"))
        if reason:
            out["reason"] = reason
        return _reply(out)


def register(ctx) -> None:
    """Plugin ka darwaza. Hermes isay har agent ke liye ek dafa bulata hai."""
    ctx.register_memory_provider(StonicMemoryProvider())
