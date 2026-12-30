const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createOriginalPresence, loadNative, timerScope, SOURCE_HASHES, INVOKE_CHANNELS, HOST_CHANNELS, OVERLAY_CHANNELS, WALLPAPER_CHANNELS, EVENT_CHANNELS } = require('../desktop/original-presence.cjs');
const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:7777';
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t, options = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'stonic-presence-'));
  const handlers = new Map(), windows = [];
  class FakeWindow extends EventEmitter {
    constructor(options = {}) {
      super(); this.options = options; this.bounds = { x: options.x || 0, y: options.y || 0, width: options.width || 1000, height: options.height || 700 };
      this.destroyed = false; this.visible = options.show !== false; this.minimized = false; this.messages = [];
      this.webContents = new EventEmitter(); this.webContents.send = (channel, payload) => this.messages.push({ channel, payload });
      this.webContents.setWindowOpenHandler = handler => { this.openHandler = handler; };
      windows.push(this);
    }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return this.minimized; }
    isVisible() { return this.visible; }
    isAlwaysOnTop() { return Boolean(this.pinned); }
    getBounds() { return { ...this.bounds }; }
    getNormalBounds() { return this.getBounds(); }
    getPosition() { return [this.bounds.x, this.bounds.y]; }
    getSize() { return [this.bounds.width, this.bounds.height]; }
    getNativeWindowHandle() { const b = Buffer.alloc(8); b.writeBigUInt64LE(12345n); return b; }
    setBounds(bounds) { this.bounds = { ...bounds }; }
    setAlwaysOnTop(value) { this.pinned = value; }
    setIgnoreMouseEvents(value, forwarding) { this.ignore = value; this.forwarding = forwarding; }
    setOpacity(value) { this.opacity = value; }
    minimize() { this.minimized = true; this.emit('minimize'); }
    restore() { this.minimized = false; this.emit('restore'); }
    showInactive() { this.visible = true; }
    show() { this.visible = true; this.emit('show'); }
    hide() { this.visible = false; }
    focus() { this.focused = true; }
    moveTop() {}
    loadURL(url) { this.url = url; queueMicrotask(() => this.webContents.emit('did-finish-load')); return Promise.resolve(); }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.emit('closed'); } }
  }
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 }, workArea: { x: 0, y: 0, width: 1600, height: 960 } };
  const screen = new EventEmitter();
  Object.assign(screen, { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getDisplayMatching: () => display, getDisplayNearestPoint: () => display, getCursorScreenPoint: () => screen.cursor || { x: 1300, y: 600 } });
  const ipcMain = new EventEmitter(); ipcMain.handle = (channel, handler) => handlers.set(channel, handler); ipcMain.removeHandler = channel => handlers.delete(channel);
  const app = new EventEmitter(), powerMonitor = new EventEmitter(); powerMonitor.isOnBatteryPower = () => false;
  class Native extends EventEmitter {
    constructor() { super(); this.users = new Set(); this.acquired = []; this.attached = []; }
    static supported() { return options.supported !== false; }
    async acquire(who) { this.acquired.push(who); this.users.add(who); return options.helperAvailable !== false; }
    release(who) { this.users.delete(who); }
    async attach(handle) { this.attached.push(handle); return options.attachError ? { ok: false, error: 'fixture' } : { ok: true, mode: 'fixture' }; }
    async place() { return { ok: true }; }
    async refresh() { return { ok: true }; }
    probe() {}
    stop() { this.stopped = true; this.users.clear(); }
  }
  if (options.saved) fs.writeFileSync(path.join(data, 'desktop-presence.json'), JSON.stringify(options.saved));
  const manager = createOriginalPresence({ root, userDataDir: data, origin, electron: { app, BrowserWindow: FakeWindow, ipcMain, screen, powerMonitor }, nativeModule: { PresenceNative: Native }, initialPrefs: options.initialPrefs });
  const main = new FakeWindow(); manager.registerIpc(); manager.attachMainWindow(main);
  const event = (win, url = origin + '/') => ({ sender: win.webContents, senderFrame: { url } });
  const send = (win, channel, ...args) => ipcMain.emit(channel, event(win), ...args);
  const invoke = (win, channel, input) => handlers.get(channel)(event(win), input);
  t.after(() => { manager.close(); fs.rmSync(data, { recursive: true, force: true }); });
  return { manager, main, event, send, invoke, data, handlers, ipcMain, app, screen, powerMonitor, windows, display };
}

test('the exact original desktop and Windows helper sources remain pinned', () => {
  for (const [name, hash] of Object.entries(SOURCE_HASHES)) {
    const source = fs.readFileSync(path.join(root, 'reference/original/electron/services', name));
    assert.equal(crypto.createHash('sha256').update(source).digest('hex'), hash);
  }
});

test('disabled presence creates no companion or wallpaper and starts no helper', t => {
  const f = fixture(t); f.send(f.main, 'presence:host-ready', true); f.main.minimize();
  assert.equal(f.windows.length, 1); assert.equal(f.manager.overlay, null); assert.equal(f.manager.wallpaper, null);
  assert.deepEqual(f.manager.native.acquired, []); assert.deepEqual(f.manager.getState().prefs, { enabled: false, size: 'm', wallpaper: false });
});

test('desktop opt-in mounts the original transparent view and restores one-character visibility', async t => {
  const f = fixture(t); f.send(f.main, 'presence:host-ready', true);
  f.invoke(f.main, 'presence:go-desktop'); const overlay = f.manager.overlay;
  assert.ok(overlay.url.includes('/__original/screen?')); assert.match(overlay.url, /mode=presence/); assert.match(overlay.url, /screen=presence/);
  assert.equal(overlay.options.transparent, true); assert.equal(overlay.options.focusable, false); assert.equal(overlay.options.webPreferences.sandbox, true);
  assert.equal(overlay.options.webPreferences.preload, path.join(root, 'desktop/preload.cjs'));
  assert.equal(f.manager.overlayOnScreen, false);
  f.send(overlay, 'presence:overlay-ready'); assert.equal(f.manager.overlayOnScreen, true); assert.equal(overlay.ignore, true); assert.equal(overlay.forwarding.forward, true);
  f.send(overlay, 'presence:hit', true); assert.equal(overlay.ignore, false);
  f.send(overlay, 'presence:hit', false); assert.equal(overlay.ignore, true);
  f.main.restore(); assert.equal(f.manager.overlayOnScreen, false); assert.equal(f.manager.wantOverlay, false);
  await tick();
  // The preserved manager may reacquire while host/view readiness changes;
  // PresenceNative keeps owners in a Set and reuses its existing child.
  assert.ok(f.manager.native.acquired.length > 0);
  assert.ok(f.manager.native.acquired.every(owner => owner === 'overlay'));
  assert.equal(f.manager.native.users.size, 0);
});

test('remembered position, original sizes and monitor removal stay inside the work area', t => {
  const f = fixture(t, { saved: { enabled: true, size: 'l', wallpaper: false, position: { displayId: 1, x: 8000, y: -1000 } } });
  f.send(f.main, 'presence:host-ready', true); f.main.minimize(); f.send(f.manager.overlay, 'presence:overlay-ready');
  const overlay = f.manager.overlay; assert.deepEqual(overlay.getBounds(), { x: 1216, y: 0, width: 384, height: 492 });
  overlay.setBounds({ x: 600, y: 300, width: 384, height: 492 }); f.manager._rememberPosition();
  const saved = JSON.parse(fs.readFileSync(path.join(f.data, 'desktop-presence.json'), 'utf8')); assert.deepEqual(saved.position, { displayId: 1, x: 600, y: 300 });
  f.manager.setPrefs({ size: 's' }); assert.equal(overlay.getBounds().height, 362);
  f.display.workArea = { x: -1200, y: 0, width: 1200, height: 800 }; f.display.id = 2; f.screen.emit('display-removed');
  assert.ok(overlay.bounds.x >= -1200); assert.ok(overlay.bounds.x + overlay.bounds.width <= 0); assert.ok(overlay.bounds.y + overlay.bounds.height <= 800);
});

test('IPC rejects foreign origins and unowned windows, enforces channel roles and cleans subscriptions', t => {
  const f = fixture(t); const handler = f.handlers.get('presence:set-prefs');
  assert.throws(() => handler(f.event(f.main, 'https://untrusted.test'), { enabled: true }), /Untrusted/);
  assert.throws(() => handler({ sender: {}, senderFrame: { url: origin } }, { enabled: true }), /Untrusted/);
  f.send(f.main, 'presence:host-ready', true); f.invoke(f.main, 'presence:go-desktop'); const overlay = f.manager.overlay;
  f.send(overlay, 'presence:host-ready', false); assert.equal(f.manager.hostReady, true);
  f.send(f.main, 'presence:command', { type: 'toggle' }); assert.equal(f.main.messages.some(m => m.channel === 'presence:command'), false);
  f.send(overlay, 'presence:command', { type: 'shell' }); assert.equal(f.main.messages.some(m => m.channel === 'presence:command'), false);
  f.send(overlay, 'presence:command', { type: 'lane', lane: 'unknown' }); assert.equal(f.main.messages.some(m => m.channel === 'presence:command'), false);
  f.send(overlay, 'presence:command', { type: 'toggle' }); assert.equal(f.main.messages.at(-1).payload.type, 'toggle');
  f.manager.close(); assert.equal(f.handlers.size, 0); assert.equal(f.ipcMain.eventNames().length, 0); assert.equal(f.powerMonitor.eventNames().length, 0); assert.equal(f.screen.eventNames().length, 0); assert.equal(f.main.eventNames().length, 0); assert.equal(f.manager.timerCount(), 0);
});

test('voice snapshots and clamped frames cross only from the host into active original views', t => {
  const f = fixture(t); f.send(f.main, 'presence:host-ready', true); f.invoke(f.main, 'presence:go-desktop'); const overlay = f.manager.overlay; f.send(overlay, 'presence:overlay-ready');
  const snapshot = { name: 'Fixture', phase: 'live', lane: 'beta', action: { label: 'End', kind: 'end' } };
  f.send(f.main, 'presence:snapshot', snapshot); assert.deepEqual(overlay.messages.at(-1), { channel: 'presence:snapshot', payload: snapshot });
  f.send(f.main, 'presence:frame', { ai: 5, mic: -2, rms: '0.25' }); assert.deepEqual(overlay.messages.at(-1).payload, { ai: 1, mic: 0, rms: .25 });
  f.send(overlay, 'presence:snapshot', { name: 'wrong source' }); assert.equal(f.manager.snapshot.name, 'Fixture');
  f.send(f.main, 'presence:snapshot', { name: 'x'.repeat(100_000) }); assert.equal(f.manager.snapshot.name, 'Fixture');
});

test('dragging, busy desktop tasks, full-screen apps and Face Lock retain original safeguards', t => {
  const f = fixture(t); let busy = false; f.manager.watchScreenAgent({ getState: () => ({ phase: busy ? 'running' : 'idle' }) });
  f.send(f.main, 'presence:host-ready', true); f.invoke(f.main, 'presence:go-desktop'); const overlay = f.manager.overlay; f.send(overlay, 'presence:overlay-ready');
  f.send(overlay, 'presence:drag', 'start'); assert.ok(f.manager.drag); f.send(overlay, 'presence:drag', 'end'); assert.equal(f.manager.drag, null);
  f.manager.native.emit('screen', { fullscreen: true, covered: true }); assert.equal(f.manager.overlayOnScreen, false);
  busy = true; f.manager.native.emit('screen', { fullscreen: false, covered: false }); assert.equal(f.manager.ghost, true); assert.equal(overlay.ignore, true);
  f.send(overlay, 'presence:drag', 'start'); assert.equal(f.manager.drag, null);
  f.manager.setLocked(true); assert.equal(f.manager.wantOverlay, false); assert.equal(overlay.visible, false); assert.throws(() => f.invoke(f.main, 'presence:go-desktop'), /Unlock/);
  f.manager.setLocked(false); f.manager.goDesktop(); f.send(f.main, 'presence:host-ready', true, { locked: true }); assert.equal(f.manager.wantOverlay, false);
});

test('wallpaper requires its own opt-in, attaches behind icons, pauses when covered and closes cleanly', async t => {
  const f = fixture(t); f.send(f.main, 'presence:host-ready', true); assert.equal(f.manager.wallpaper, null);
  f.manager.setPrefs({ wallpaper: true }); await tick(); const wallpaper = f.manager.wallpaper;
  assert.ok(wallpaper); assert.match(wallpaper.url, /screen=wallpaper/); assert.equal(wallpaper.options.width, 64); assert.equal(wallpaper.options.webPreferences.backgroundThrottling, false);
  assert.equal(wallpaper.opacity, 0); assert.equal(wallpaper.ignore, true);
  f.send(wallpaper, 'presence:wallpaper-ready'); await tick(); assert.equal(f.manager.wallpaperStatus, 'on'); assert.equal(f.manager.native.attached.length, 1);
  assert.ok(wallpaper.messages.some(m => m.channel === 'presence:wallpaper-layout'));
  f.manager.native.emit('screen', { fullscreen: false, covered: true }); assert.equal(f.manager.wallpaperActive, false);
  f.manager.native.emit('screen', { fullscreen: false, covered: false }); assert.equal(f.manager.wallpaperActive, true);
  f.manager.setLocked(true); assert.equal(f.manager.wallpaperActive, false);
  f.manager.close(); assert.equal(wallpaper.destroyed, true); assert.equal(f.manager.native.stopped, true); assert.equal(f.manager.timerCount(), 0);
});

test('wallpaper errors turn its preference off and unsupported systems expose their actual capability', async t => {
  const f = fixture(t, { attachError: true }); f.manager.setPrefs({ wallpaper: true }); await tick(); f.send(f.manager.wallpaper, 'presence:wallpaper-ready'); await tick();
  assert.equal(f.manager.prefs.wallpaper, false); assert.equal(f.manager.wallpaperStatus, 'error'); assert.equal(f.manager.wallpaperError, 'attach');
  const unsupported = fixture(t, { supported: false }); unsupported.manager.setPrefs({ wallpaper: true }); assert.equal(unsupported.manager.native, null); assert.equal(unsupported.manager.getState().supported.wallpaper, false); assert.equal(unsupported.manager.prefs.wallpaper, false);
});

test('the original native helper exchanges framed requests with a fixture child and clears pending requests', async t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'stonic-presence-helper-')), timers = timerScope(), writes = [], spawned = [];
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough(); child.killed = false; child.kill = () => { child.killed = true; };
  child.stdin.on('data', chunk => writes.push(chunk.toString()));
  const native = loadNative(root, timers, { spawn(command, args, options) { spawned.push({ command, args, options }); queueMicrotask(() => child.stdout.write('{"ev":"ready"}\n')); return child; } });
  const helper = new native.PresenceNative({ dir: data }); t.after(() => { helper.users.clear(); helper.stop(); timers.dispose(); fs.rmSync(data, { recursive: true, force: true }); });
  await helper._ensure(); assert.equal(spawned.length, 1); assert.equal(spawned[0].command, 'powershell.exe'); assert.equal(spawned[0].options.windowsHide, true); assert.ok(fs.existsSync(path.join(data, 'presence-helper.ps1')));
  const buffer = Buffer.alloc(8); buffer.writeBigUInt64LE(987654321n); const attaching = helper.attach(buffer); await tick(); assert.match(writes.at(-1), /^attach r1 987654321\n$/);
  child.stdout.write('{"id":"r1","ok":true,"mode":"fixture"}\n'); assert.equal((await attaching).ok, true);
  let state; helper.on('screen', next => { state = next; }); child.stdout.write('{"ev":"screen","fullscreen":true,"covered":false}\n'); assert.deepEqual(state, { fullscreen: true, covered: false });
  const pending = helper.place(buffer); await tick(); assert.equal(helper.pending.size, 1); helper.stop(); assert.equal((await pending).error, 'stopped'); assert.equal(helper.pending.size, 0); assert.match(writes.at(-1), /^quit\n$/);
  assert.equal(native.hwndToString(buffer), '987654321'); assert.equal(native.hwndToString(Buffer.from([123, 0, 0, 0])), '123');
});

test('the sandboxed preload exposes only the agreed presence channels and keeps existing native calls', async () => {
  let desktop; const sent = [], ipcRenderer = new EventEmitter(); ipcRenderer.invoke = async (...args) => { sent.push(args); return { ok: true }; }; ipcRenderer.send = (...args) => sent.push(args);
  vm.runInNewContext(fs.readFileSync(path.join(root, 'desktop/preload.cjs'), 'utf8'), { require: () => ({ contextBridge: { exposeInMainWorld(name, value) { assert.equal(name, 'stonicDesktop'); desktop = value; } }, ipcRenderer }) });
  for (const channel of INVOKE_CHANNELS) await desktop.presence.invoke(channel, {});
  for (const channel of [...HOST_CHANNELS, ...OVERLAY_CHANNELS, ...WALLPAPER_CHANNELS]) desktop.presence.send(channel, {});
  for (const channel of EVENT_CHANNELS) { let observed; const unsubscribe = desktop.presence.on(channel, value => { observed = value; }); ipcRenderer.emit(channel, {}, 'fixture'); assert.equal(observed, 'fixture'); unsubscribe(); assert.equal(ipcRenderer.listenerCount(channel), 0); }
  await desktop.call('companion/stop'); await desktop.call('awareness/snapshot');
  await assert.rejects(desktop.presence.invoke('execute-shell'), /Unknown/); assert.throws(() => desktop.presence.send('execute-shell'), /Unknown/); await assert.rejects(desktop.call('execute-shell'), /Unknown/);
  assert.equal(sent.length, INVOKE_CHANNELS.size + HOST_CHANNELS.size + OVERLAY_CHANNELS.size + WALLPAPER_CHANNELS.size + 2);
});
