/* Presentation only. Motion follows actual workspace and voice events. */
(() => {
  if (window.stonicPolish) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const controller = new AbortController();
  const observers = [];
  const activeAnimations = new Set();
  const perElement = new WeakMap();
  const attached = new WeakSet();
  const pending = new Map();
  const pulseNodes = new Set();
  const listen = (target, type, handler, options = {}) => target?.addEventListener(type, handler, { ...options, signal: controller.signal });
  let batch = 0, initialized = false, booted = false, disposed = false;
  let previousPhase = '', previousActive = false, messageCount = 0;

  function motionAllowed() {
    return !disposed && !document.hidden && !reducedMotion.matches &&
      (typeof preferences === 'undefined' || preferences.motion !== false);
  }

  function animate(element, frames, options = {}, finished) {
    if (!element?.isConnected || !motionAllowed() || !element.animate) {
      finished?.();
      return null;
    }
    perElement.get(element)?.cancel();
    const animation = element.animate(frames, { duration: 210, easing: 'cubic-bezier(.2,.75,.2,1)', ...options });
    perElement.set(element, animation);
    activeAnimations.add(animation);
    const done = () => {
      activeAnimations.delete(animation);
      if (perElement.get(element) === animation) perElement.delete(element);
      finished?.();
    };
    animation.finished.then(done, done);
    return animation;
  }

  function reveal(element, distance = 5, duration = 210, delay = 0) {
    if (!element || element.hidden || element.closest('[hidden]')) return;
    animate(element, [
      { opacity: 0, translate: `0 ${distance}px` },
      { opacity: 1, translate: '0 0' },
    ], { duration, delay });
  }

  function queue(key, action) {
    if (disposed || !motionAllowed()) return;
    pending.set(key, action);
    if (!batch) batch = requestAnimationFrame(() => {
      batch = 0;
      const work = [...pending.values()];
      pending.clear();
      if (motionAllowed()) work.forEach(run => run());
    });
  }

  function observe(element, options, handler) {
    if (!element || attached.has(element)) return;
    attached.add(element);
    const observer = new MutationObserver(handler);
    observer.observe(element, options);
    observers.push(observer);
  }

  function cancelMotion() {
    if (batch) cancelAnimationFrame(batch);
    batch = 0;
    pending.clear();
    [...activeAnimations].forEach(animation => animation.cancel());
    pulseNodes.forEach(node => node.remove());
    pulseNodes.clear();
  }

  function syncMotion() {
    document.body.classList.toggle('motion-paused', !motionAllowed());
    if (!motionAllowed()) cancelMotion();
  }

  function syncVoice(detail) {
    const state = detail || window.stonicLiveVoice?.status?.() || { active: false, phase: 'idle' };
    const allowed = ['idle', 'connecting', 'listening', 'transcribing', 'thinking', 'speaking'];
    const phase = allowed.includes(state.phase) ? state.phase : 'idle';
    const active = state.active === true;
    document.body.dataset.voicePhase = phase;
    document.body.classList.toggle('call-active', active);
    if (phase !== previousPhase || active !== previousActive) {
      const indicator = document.querySelector('#latest-avatar-label');
      if (indicator) animate(indicator, [{ opacity: .5 }, { opacity: 1 }], { duration: 180 });
      previousPhase = phase;
      previousActive = active;
    }
  }

  function wireSignal(button) {
    if (!motionAllowed()) return;
    const index = [...document.querySelectorAll('.core-node')].indexOf(button);
    const svg = document.querySelector('.core-wires svg');
    const path = svg && [...svg.querySelectorAll(':scope > path:not(.polish-wire-pulse)')][index];
    if (!path || typeof path.getTotalLength !== 'function') return;
    const length = path.getTotalLength();
    if (!(length > 0 && length < 20000)) return;
    const signal = path.cloneNode(false);
    signal.classList.add('polish-wire-pulse');
    signal.setAttribute('aria-hidden', 'true');
    signal.setAttribute('stroke-width', '2.3');
    signal.style.strokeDasharray = `${Math.max(10, length * .13)} ${length}`;
    signal.style.pointerEvents = 'none';
    signal.style.opacity = '.95';
    pulseNodes.add(signal);
    svg.append(signal);
    animate(signal, [
      { strokeDashoffset: length, opacity: .15 },
      { strokeDashoffset: length * .5, opacity: .95, offset: .45 },
      { strokeDashoffset: -length * .15, opacity: 0 },
    ], { duration: 620, easing: 'linear' }, () => {
      signal.remove();
      pulseNodes.delete(signal);
    });
  }

  function inspectSurface() {
    const dialog = document.querySelector('#workspace-dialog');
    const body = document.querySelector('#dialog-body');
    const right = document.querySelector('.right-column');
    const hub = document.querySelector('#alternate-scene');
    const transcript = document.querySelector('#transcript');
    const toast = document.querySelector('#toast');

    observe(dialog, { attributes: true, attributeFilter: ['open'] }, () => {
      if (dialog.open) queue('dialog', () => reveal(dialog, 8, 220));
    });
    observe(body, { childList: true, subtree: true }, records => {
      const contentChanged = records.some(record => record.target instanceof Element &&
        record.target.matches('#dialog-body,.feature-content,#settings-content'));
      if (dialog?.open && contentChanged) queue('dialog-content', () => {
        reveal(body.querySelector('.feature-content,#settings-content') || body, 5, 170);
      });
    });
    observe(right, { subtree: true, attributes: true, attributeFilter: ['hidden'] }, records => {
      for (const record of records) {
        if (record.target.matches('.view') && !record.target.hidden) {
          const view = record.target;
          queue('active-view', () => reveal(view, 4, 170));
        }
      }
    });
    observe(hub, { childList: true }, () => {
      queue('hub', () => reveal(hub.querySelector('.latest-hub,.hub-progress,.hub-output') || hub, 5, 220));
    });
    if (transcript && !attached.has(transcript)) messageCount = transcript.children.length;
    observe(transcript, { childList: true }, () => {
      const nextCount = transcript.children.length;
      if (nextCount > messageCount) queue('message', () => reveal(transcript.lastElementChild, 5, 190));
      messageCount = nextCount;
    });
    observe(toast, { attributes: true, attributeFilter: ['hidden'] }, () => {
      if (!toast.hidden) queue('toast', () => reveal(toast, 5, 180));
    });
  }

  function start() {
    if (disposed) return;
    if (!initialized) {
      initialized = true;
      document.body.classList.add('polished-ui');
      syncMotion();
      syncVoice();
      listen(document, 'pointerdown', event => {
        if (event.button !== 0 || !(event.target instanceof Element)) return;
        const button = event.target.closest('button');
        if (!button || button.disabled) return;
        // Opacity feedback leaves the original hex-button transforms intact.
        animate(button, [{ opacity: .74 }, { opacity: 1 }], { duration: 150 });
        if (button.matches('.core-node')) wireSignal(button);
      }, { capture: true, passive: true });
      listen(document, 'click', event => {
        if (!(event.target instanceof Element)) return;
        if (event.target.closest('#thinking-toggle')) queueMicrotask(syncMotion);
        if (event.detail === 0) {
          const button = event.target.closest('button');
          if (button && !button.disabled) {
            animate(button, [{ opacity: .74 }, { opacity: 1 }], { duration: 150 });
            if (button.matches('.core-node')) wireSignal(button);
          }
        }
      }, { capture: true });
      listen(document, 'change', event => {
        if (event.target instanceof Element && event.target.matches('#motion-switch,#motion-enabled')) queueMicrotask(syncMotion);
      }, { capture: true });
      listen(document, 'visibilitychange', syncMotion);
      listen(window, 'stonic-motion-change', syncMotion);
      listen(reducedMotion, 'change', syncMotion);
      listen(window, 'stonic-voice', event => syncVoice(event.detail));
      observe(document.body, { childList: true }, records => {
        for (const record of records) for (const element of record.addedNodes) {
          if (element instanceof Element && element.matches('.popover-menu')) reveal(element, -4, 150);
        }
      });
      listen(window, 'pagehide', event => { if (event.persisted) cancelMotion(); else destroy(); });
      listen(window, 'pageshow', syncMotion);
    }
    syncMotion();
    inspectSurface();
    if (!booted && document.body.classList.contains('latest-ui')) {
      booted = true;
      ['.left-column', '.core-nodes', '.orb-panel', '.town-panel', '.right-column'].forEach((selector, index) => {
        reveal(document.querySelector(selector), 7, 320, index * 28);
      });
    }
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    cancelMotion();
    observers.forEach(observer => observer.disconnect());
    observers.length = 0;
    controller.abort();
  }

  window.stonicPolish = Object.freeze({ refresh: start, destroy });
  listen(window, 'workspace-ready', start);
  listen(window, 'latest-ready', start);
  start();
})();
