// Hermes ke "stonic" plugin ka IPC — main process aur renderer ke darmiyan.
//
// ════════════════════════════════════════════════════════════════════════════
//  PHONE KI CHAT HAT GAYI — YE DO KAAM BACHE HAIN
// ════════════════════════════════════════════════════════════════════════════
//
//  20 Oct 2026 tak yahan phone ki chat ka poora raasta tha (phone ki baat
//  Hermes tak, Hermes ki session, phone ke liye file parhna, plugin ki halat).
//  Phone ab sirf PC ka remote hai (call + kirdar), wo sab hata diya gaya. Do
//  cheezein phone ki nahi thin, is liye bachi hain:
//
//   1. `stonic-remote:ensure` — Hermes ka setup: gateway chalana (WhatsApp,
//      cron, Agent Town), computer-use tool, memory plugin, bridge ki env.
//      Renderer login ke baad user id ke saath bhejta hai (dekho
//      HermesManager.requestStonicPlatform). Naam purana, kaam zaroori.
//
//   2. `stonic-remote:outbound` — Hermes plugin ki `activity` khabrein (tool
//      shuru/khatam) renderer tak, jahan wo Agent Town teammates aur cron ke
//      kaam ke live tool cards bante hain (src/lib/agent-activity.ts).

const { ipcMain, BrowserWindow } = require('electron');

/**
 * @param {object} deps
 * @param {() => import('../../services/stonic-bridge').StonicBridge|null} deps.getBridge
 * @param {() => any} deps.getHermesManager
 */
function registerStonicRemoteHandlers({ getBridge, getHermesManager }) {
  // ── Hermes ka setup ──────────────────────────────────────────────────────
  //
  // Ye sirf DARKHWAST daalta hai — intezaar nahi karwata. Asal kaam
  // HermesManager karta hai: jab wo tayyar ho, aur nakaam ho to dobara.
  // `pending: true` ka matlab "qatar mein hai", nakaami nahi. (Pehle ye
  // seedha await hota tha; packaged app mein Hermes ko minute lagta hai aur
  // jawab hamesha "nahi ho saka" aata, phir koshish kabhi na hoti.)
  ipcMain.handle('stonic-remote:ensure', (_event, { chatId } = {}) => {
    const bridge = getBridge();
    const hermes = getHermesManager();

    if (!bridge || !bridge.port) return { ok: false, error: 'Bridge abhi chala nahi.' };
    if (!hermes) return { ok: false, error: 'Hermes manager abhi tayyar nahi.' };

    try {
      return hermes.requestStonicPlatform({
        bridgeUrl: `http://127.0.0.1:${bridge.port}`,
        bridgeKey: bridge.key,
        chatId: chatId ? String(chatId) : '',
      });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

/**
 * Bridge ki khabrein renderer tak.
 *
 * Har khuli window ko bhejte hain, sirf main window ko nahi. Wajah: main
 * window kabhi kabhi band aur dobara ban sakti hai (macOS par dock se), aur
 * ek yaad rakhi hui purani window ka reference us waqt mara hua hota hai.
 * `getAllWindows()` hamesha wo bhejta hai jo is waqt zinda hai.
 */
function wireBridgeToRenderer(bridge) {
  bridge.onOutbound((payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('stonic-remote:outbound', payload);
    }
  });
}

module.exports = { registerStonicRemoteHandlers, wireBridgeToRenderer };
