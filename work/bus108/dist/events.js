/* Small, optional incidents aboard bus 108. No location, identity or chat data. */
(function () {
  'use strict';

  const EVENTS = Object.freeze({
    cat: Object.freeze({ title: '새로운 승객이 탔어요', body: '고양이가 통로를 산책하고 있어요.', action: '고양이 보기', duration: 42, sound: 'meow', icon: 'cat' }),
    letter: Object.freeze({ title: '창문에서 톡, 소리가 났어요', body: '누군가 작은 편지를 붙여 두고 갔어요.', action: '창문 보기', duration: 46, sound: 'tap', icon: 'letter' }),
    cloud: Object.freeze({ title: '구름이 잠깐 쉬어가요', body: '창밖 구름 모양이 조금 이상해요.', action: '창밖 보기', duration: 38, sound: 'chime', icon: 'cloud' }),
    vader: Object.freeze({ title: '조금 낯익은 승객이 탔어요', body: '다스베이더도 오늘은 창밖을 보며 쉬어가려나 봐요.', action: '승객 보기', duration: 54, sound: 'vader', icon: 'vader' })
  });
  const ICONS = Object.freeze({
    cat: '<path d="M5 10V4l5 3h4l5-3v6l2 5-3 5H6l-3-5 2-5Z"/><path d="M8 12h1m6 0h1m-5 4h2m-9-2H1m3 3H1m19-3h3m-3 3h3"/>',
    letter: '<path d="M3 5h18v14H3z"/><path d="m3 6 9 7 9-7M3 18l6-6m12 6-6-6"/>',
    cloud: '<path d="M7 18H5a4 4 0 0 1 0-8h1a6 6 0 0 1 12-1 4.5 4.5 0 0 1 1 9H7Z"/><path d="M9 12h1m4 0h1m-5 3h4"/>',
    vader: '<path d="M4 20 6 9a6 6 0 0 1 12 0l2 11H4ZM7 11l4 2m6-2-4 2m-1 1-3 5h6l-3-5Z"/><path d="M6 20h12M10 17v2m4-2v2"/>'
  });
  let currentInstance = null;

  function create(options) {
    options = options || {};
    if (currentInstance) currentInstance.destroy();
    const onEvent = typeof options.onEvent === 'function' ? options.onEvent : function () {};
    const onNoticeAction = typeof options.onNoticeAction === 'function' ? options.onNoticeAction : function () {};
    const onSound = typeof options.onSound === 'function' ? options.onSound : function () {};
    const canStart = typeof options.canStart === 'function' ? options.canStart : function () { return true; };
    const random = typeof options.random === 'function' ? options.random : Math.random;
    const intro = [{ at: 20, type: 'cat', used: false }, { at: 65, type: 'letter', used: false }, { at: 120, type: 'vader', used: false }];
    let elapsed = 0, active = null, pending = null, pendingSource = null, nextRandomAt = null;
    let paused = false, quiet = false, destroyed = false, counter = 0;
    let noticeVisible = false, noticeExpiresAt = 0, lastAutomaticType = '';

    const root = document.createElement('div');
    root.id = 'event-notices';
    root.className = 'bus-event-notices';
    root.innerHTML = '<aside class="bus-notice" aria-label="버스 안 작은 소식" aria-hidden="true">' +
      '<div class="bus-notice-icon" aria-hidden="true"></div>' +
      '<div class="bus-notice-content"><span class="bus-notice-kicker">108번의 작은 소식</span>' +
      '<div class="bus-notice-live" role="status" aria-live="polite" aria-atomic="true"><p class="bus-notice-title"></p><p class="bus-notice-body"></p></div>' +
      '<button class="bus-notice-action" type="button" tabindex="-1"></button></div>' +
      '<button class="bus-notice-close" type="button" tabindex="-1" aria-label="소식 알림 닫기">×</button></aside>';
    document.body.appendChild(root);
    const card = root.querySelector('.bus-notice');
    const title = root.querySelector('.bus-notice-title');
    const body = root.querySelector('.bus-notice-body');
    const icon = root.querySelector('.bus-notice-icon');
    const action = root.querySelector('.bus-notice-action');
    const closeButton = root.querySelector('.bus-notice-close');

    function call(callback, value) {
      // A host rendering callback should not break the event scheduler or controls.
      try { callback(value); } catch (error) { if (window.console && window.console.error) window.console.error('Bus 108 event callback:', error); }
    }
    function snapshotActive() {
      return active ? { id: active.id, type: active.type, age: Math.max(0, elapsed - active.startedAt), duration: active.duration, startedAt: active.startedAt } : null;
    }
    function hideNotice() {
      noticeVisible = false;
      card.classList.remove('is-visible');
      card.setAttribute('aria-hidden', 'true');
      action.tabIndex = closeButton.tabIndex = -1;
    }
    function showNotice() {
      if (!active || quiet || destroyed) return;
      const content = EVENTS[active.type];
      title.textContent = content.title;
      body.textContent = content.body;
      action.textContent = content.action;
      icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter">' + ICONS[active.type] + '</svg>';
      noticeExpiresAt = elapsed + 12;
      noticeVisible = true;
      card.setAttribute('aria-hidden', 'false');
      action.tabIndex = closeButton.tabIndex = 0;
      card.classList.add('is-visible');
    }
    function scheduleRandom() {
      if (!intro.every(item => item.used) || nextRandomAt !== null) return;
      const r = Number(random());
      nextRandomAt = elapsed + 100 + Math.max(0, Math.min(1, Number.isFinite(r) ? r : 0.5)) * 80;
    }
    function endActive(reason) {
      if (!active) return;
      const previous = snapshotActive();
      active = null;
      hideNotice();
      call(onEvent, Object.assign({ phase: 'end', reason: reason || 'complete' }, previous));
    }
    function allowed(type) {
      try { return !!canStart(type); } catch (_) { return false; }
    }
    function queue(type, source) {
      // An intentional passenger request takes priority over later automatic incidents.
      if (pendingSource === 'manual' && source !== 'manual') return false;
      pending = type; pendingSource = source || 'automatic';
      return Object.freeze({ queued: true, type: type });
    }
    function begin(type, source) {
      if (!EVENTS[type] || destroyed) return false;
      if (active && active.type === type) { showNotice(); return active.id; }
      if (!allowed(type)) {
        const queued = queue(type, source);
        if (queued) intro.forEach(item => { if (item.type === type) item.used = true; });
        if (source === 'manual') { nextRandomAt = null; if (active) endActive('queued-manual-request'); }
        return queued;
      }
      if (active) endActive('replaced');
      intro.forEach(item => { if (item.type === type) item.used = true; });
      active = { id: 'bus108-event-' + (++counter), type: type, startedAt: elapsed, duration: EVENTS[type].duration, manual: source === 'manual' };
      if (source === 'manual' || pending === type) { pending = null; pendingSource = null; }
      if (source === 'manual') nextRandomAt = null;
      if (source === 'automatic') lastAutomaticType = type;
      showNotice();
      call(onEvent, Object.assign({ phase: 'start', source: source || 'automatic' }, snapshotActive()));
      if (!quiet) call(onSound, EVENTS[type].sound);
      return active ? active.id : false;
    }
    function inspect() {
      if (!active || destroyed) return false;
      const detail = snapshotActive();
      hideNotice();
      call(onNoticeAction, detail);
      return detail;
    }
    function update(dt) {
      if (destroyed || paused) return getState();
      dt = Number(dt);
      // Background tabs never replay an accumulated stack of alerts on return.
      elapsed += Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0;
      if (noticeVisible && elapsed >= noticeExpiresAt) hideNotice();
      if (active && elapsed - active.startedAt >= active.duration) endActive('complete');
      for (const item of intro) {
        if (pendingSource === 'manual' || active && active.manual) break;
        if (item.used || elapsed < item.at) continue;
        item.used = true;
        if (active) queue(item.type, 'automatic'); // At most one automatic event waits.
        else begin(item.type, 'automatic');
      }
      if (!active && pending) {
        const type = pending, source = pendingSource;
        if (allowed(type)) { pending = null; pendingSource = null; begin(type, source); }
      }
      if (!active && !pending) scheduleRandom();
      if (!active && nextRandomAt !== null && elapsed >= nextRandomAt) {
        const choices = Object.keys(EVENTS).filter(type => type !== lastAutomaticType);
        const r = Number(random());
        const index = Math.min(choices.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0.5) * choices.length)));
        nextRandomAt = null;
        begin(choices[index], 'automatic');
      }
      return getState();
    }
    function trigger(type) { return begin(type, 'manual'); }
    function dismiss() { if (!destroyed) hideNotice(); }
    function setPaused(value) { paused = !!value; }
    function setQuiet(value) { quiet = !!value; if (quiet) hideNotice(); }
    function getState() {
      return {
        elapsed: elapsed, paused: paused, quiet: quiet, destroyed: destroyed,
        active: snapshotActive(), notice: { visible: noticeVisible, type: active ? active.type : null },
        pending: pending, pendingSource: pendingSource, nextIn: nextRandomAt === null ? null : Math.max(0, nextRandomAt - elapsed)
      };
    }
    function destroy() {
      if (destroyed) return;
      endActive('destroyed'); destroyed = true;
      action.removeEventListener('click', inspect);
      closeButton.removeEventListener('click', dismiss);
      root.remove();
      if (currentInstance === api) currentInstance = null;
    }
    action.addEventListener('click', inspect);
    closeButton.addEventListener('click', dismiss);
    const api = Object.freeze({ update: update, trigger: trigger, dismiss: dismiss, inspect: inspect, setPaused: setPaused, setQuiet: setQuiet, getState: getState, destroy: destroy });
    currentInstance = api;
    return api;
  }

  window.Bus108Events = Object.freeze({ create: create });
})();
