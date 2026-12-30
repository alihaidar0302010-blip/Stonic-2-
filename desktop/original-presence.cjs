// The verified 3.1.19 presence implementation runs unchanged, with local dependencies.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const SOURCE_HASHES = Object.freeze({
  'desktop-presence.js': 'd5737fa75ffce580d24bd862faf8da5151fea74864c353c7aa08b5f01d9d9f40',
  'desktop-presence-native.js': '418272754d0e4ca495ca4a69ffc42e83fcbf67dde2ae868e7ebd47f10a50ed18',
});
const INVOKE_CHANNELS = new Set(['presence:get-state', 'presence:set-prefs', 'presence:go-desktop']);
const HOST_CHANNELS = new Set(['presence:host-ready', 'presence:snapshot', 'presence:frame']);
const OVERLAY_CHANNELS = new Set(['presence:overlay-ready', 'presence:hit', 'presence:drag', 'presence:command', 'presence:open-main']);
const WALLPAPER_CHANNELS = new Set(['presence:wallpaper-ready']);
const EVENT_CHANNELS = new Set(['presence:state', 'presence:snapshot', 'presence:frame', 'presence:visible', 'presence:ghost', 'presence:host-config', 'presence:command', 'presence:wallpaper-active', 'presence:wallpaper-layout', 'presence:wallpaper-focus', 'presence:wallpaper-power']);

function timerScope() {
  const timers = new Map();
  let closed = false;
  const clear = timer => { const fn = timers.get(timer); if (fn) fn(timer); timers.delete(timer); };
  return {
    setTimeout(fn, delay, ...args) {
      if (closed) return { unref() {} };
      const timer = setTimeout(() => { timers.delete(timer); if (!closed) fn(...args); }, delay);
      timers.set(timer, clearTimeout); return timer;
    },
    setInterval(fn, delay, ...args) {
      if (closed) return { unref() {} };
      const timer = setInterval(() => { if (!closed) fn(...args); }, delay);
      timers.set(timer, clearInterval); return timer;
    },
    clearTimeout: clear,
    clearInterval: clear,
    dispose() { closed = true; for (const timer of timers.keys()) clear(timer); },
    get size() { return timers.size; },
  };
}

function verifiedModule(root, name, dependencies, timers) {
  const filename = path.join(root, 'reference', 'original', 'electron', 'services', name);
  const source = fs.readFileSync(filename, 'utf8');
  if (crypto.createHash('sha256').update(source).digest('hex') !== SOURCE_HASHES[name]) {
    throw new Error('The original desktop presence source failed verification: ' + name);
  }
  const module = { exports: {} };
  const localRequire = name => {
    if (!Object.hasOwn(dependencies, name)) throw new Error('Unexpected presence dependency: ' + name);
    return dependencies[name];
  };
  const execute = vm.runInThisContext('(function(require,module,exports,__dirname,__filename,setTimeout,clearTimeout,setInterval,clearInterval){\n' + source + '\n})', { filename });
  execute(localRequire, module, module.exports, path.dirname(filename), filename, timers.setTimeout, timers.clearTimeout, timers.setInterval, timers.clearInterval);
  return module.exports;
}

function loadNative(root, timers, childProcess = require('node:child_process')) {
  const original = verifiedModule(root, 'desktop-presence-native.js', {
    child_process: childProcess, fs, path, events: require('node:events'),
  }, timers);
  class ManagedNative extends original.PresenceNative {
    stop() {
      // The original resolves pending requests; also release their timeout handles.
      for (const request of this.pending.values()) timers.clearTimeout(request.timer);
      super.stop();
    }
  }
  return { ...original, PresenceNative: ManagedNative };
}

function createOriginalPresence({ root, userDataDir, origin, preload = path.join(__dirname, 'preload.cjs'), electron = require('electron'), isLocked = () => false, initialPrefs, onPrefs = () => {}, nativeModule }) {
  const timers = timerScope(), nativeTimers = timerScope();
  const registrations = [], subscriptions = [];
  let manager, disposed = false, locked = Boolean(isLocked());
  const resolvedOrigin = () => typeof origin === 'function' ? origin() : origin;
  const from = (event, win) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return false;
    try { return new URL(event.senderFrame?.url || '').origin === resolvedOrigin(); } catch { return false; }
  };
  const allowed = (channel, event) => {
    if (!manager || disposed) return false;
    if (INVOKE_CHANNELS.has(channel)) return from(event, manager.main) || (channel !== 'presence:go-desktop' && from(event, manager.overlay));
    if (HOST_CHANNELS.has(channel)) return from(event, manager.main);
    if (OVERLAY_CHANNELS.has(channel)) return from(event, manager.overlay);
    if (WALLPAPER_CHANNELS.has(channel)) return from(event, manager.wallpaper);
    return false;
  };
  const ipc = {
    handle(channel, handler) {
      electron.ipcMain.handle(channel, (event, ...args) => {
        if (!allowed(channel, event)) throw new Error('Untrusted desktop presence request.');
        if (channel === 'presence:go-desktop' && (locked || isLocked())) throw new Error('Unlock Stonic before going to the desktop.');
        const state = handler(event, ...args);
        if (channel !== 'presence:get-state') onPrefs(manager.prefs);
        return state;
      });
      registrations.push(['handle', channel]);
    },
    on(channel, handler) {
      const listener = (event, ...args) => {
        if (!allowed(channel, event)) return;
        if (channel === 'presence:snapshot') {
          try { if (Buffer.byteLength(JSON.stringify(args[0] || null)) > 96_000) return; } catch { return; }
        }
        if (channel === 'presence:host-ready') {
          const ready = typeof args[0] === 'object' ? args[0].ready === true : args[0] === true;
          const hint = typeof args[0] === 'object' ? args[0].locked : args[1]?.locked;
          if (hint === true) manager.setLocked(true);
          args[0] = ready;
        }
        handler(event, ...args);
      };
      electron.ipcMain.on(channel, listener); registrations.push(['on', channel, listener]);
    },
  };
  const watch = emitter => new Proxy(emitter, { get(target, property) {
    if (property === 'on') return (event, listener) => {
      target.on(event, listener); subscriptions.push([target, event, listener]); return target;
    };
    const value = target[property]; return typeof value === 'function' ? value.bind(target) : value;
  } });
  class PresenceWindow extends electron.BrowserWindow {
    constructor(options) { super({ ...options, webPreferences: { ...options.webPreferences, preload, sandbox: true, contextIsolation: true, nodeIntegration: false } }); }
  }
  const native = nativeModule || loadNative(root, nativeTimers);
  const { DesktopPresence, overlayBox } = verifiedModule(root, 'desktop-presence.js', {
    electron: { ...electron, BrowserWindow: PresenceWindow, ipcMain: ipc, app: watch(electron.app), screen: watch(electron.screen), powerMonitor: watch(electron.powerMonitor) },
    fs, path, './desktop-presence-native': native,
  }, timers);
  class LocalPresence extends DesktopPresence {
    attachMainWindow(win) {
      const events = ['minimize', 'restore', 'show', 'closed'];
      const before = new Map(events.map(event => [event, new Set(win?.listeners(event) || [])]));
      super.attachMainWindow(win);
      if (!win || win.isDestroyed()) return;
      for (const event of events) for (const listener of win.listeners(event)) {
        if (!before.get(event).has(listener)) subscriptions.push([win, event, listener]);
      }
    }
    setLocked(value) {
      locked = value === true;
      if (locked) {
        this.handleLock();
        try { this.overlay?.hide(); } catch {}
      }
      this._refreshActive();
      if (!locked && this.hostReady) this._scheduleWallpaperStart();
    }
    _syncOverlay() {
      if ((locked || isLocked()) && this.wantOverlay) this.wantOverlay = false;
      super._syncOverlay();
    }
    _refreshActive() {
      super._refreshActive();
      if ((locked || isLocked()) && this.wallpaperActive) {
        this.wallpaperActive = false;
        this._sendTo(this.wallpaper, 'presence:wallpaper-active', { active: false });
        this._sendHostConfig(true);
      }
    }
    async _startWallpaper() { if (!disposed && !locked && !isLocked()) return super._startWallpaper(); }
    _save() { super._save(); onPrefs(this.prefs); }
    shutdown() { close(); }
  }
  manager = new LocalPresence({ userDataDir, isLocked: () => locked || isLocked(), loadPage(win, query) {
    const params = new URLSearchParams(query), mode = params.get('mode');
    params.set('screen', mode === 'wallpaper' ? 'wallpaper' : 'presence');
    Promise.resolve(win.loadURL(resolvedOrigin() + '/__original/screen?' + params)).catch(error => {
      console.warn('[Presence] Original presence view could not load:', error.message);
      if (mode === 'wallpaper') { manager._stopWallpaper(); manager._wallpaperFailed('page'); }
      else manager._destroyOverlay();
    });
  } });
  if (initialPrefs && !fs.existsSync(manager.file)) {
    manager.prefs = { ...manager.prefs, enabled: initialPrefs.enabled === true, size: ['s', 'm', 'l'].includes(initialPrefs.size) ? initialPrefs.size : 'm' };
    // Migrating the existing companion opt-in never enables wallpaper.
    manager._save();
  }
  function close() {
    if (disposed) return;
    disposed = true;
    const child = manager.native?.child;
    manager.native?.users?.clear();
    DesktopPresence.prototype.shutdown.call(manager);
    timers.dispose(); nativeTimers.dispose();
    if (child) { try { child.kill(); } catch {} }
    manager.native?.removeAllListeners();
    for (const [kind, channel, listener] of registrations) {
      if (kind === 'handle') electron.ipcMain.removeHandler(channel);
      else electron.ipcMain.removeListener(channel, listener);
    }
    for (const [emitter, event, listener] of subscriptions) emitter.removeListener(event, listener);
    registrations.length = 0; subscriptions.length = 0;
  }
  manager.getState = () => manager._state();
  manager.setPrefs = patch => manager._setPrefs(patch);
  manager.goDesktop = () => {
    if (locked || isLocked()) throw new Error('Unlock Stonic before going to the desktop.');
    manager._setPrefs({ enabled: true }); manager.main?.minimize(); return manager._state();
  };
  manager.close = close;
  manager.timerCount = () => timers.size + nativeTimers.size;
  manager.overlayBox = overlayBox;
  return manager;
}

module.exports = { createOriginalPresence, loadNative, timerScope, SOURCE_HASHES, INVOKE_CHANNELS, HOST_CHANNELS, OVERLAY_CHANNELS, WALLPAPER_CHANNELS, EVENT_CHANNELS };
