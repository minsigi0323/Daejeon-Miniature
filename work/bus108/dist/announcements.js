/* Bus 108 cabin broadcasts. Original/synthetic clips are labelled by their manifest.
   The controller never opens a microphone or sends passenger data. */
(function () {
  'use strict';

  const DEFAULT_STOPS = ['월평역', '유림공원', '충남대산학연', '충남대도서관', '충대농대', '충남대학교입구', '월평역', '정부대전청사남문', '법원·검찰청', '남선공원', '중촌동', '낭월차고지'];
  const CHANNELS = Object.freeze({ announcement: .78, advertisement: .62, notice: .72 });
  const ALIASES = Object.freeze({ announcements: 'announcement', advertisements: 'advertisement', notices: 'notice', stop: 'announcement', ad: 'advertisement' });
  let owner = null;

  function create(options) {
    options = options || {};
    if (owner) owner.destroy();
    const onCaption = typeof options.onCaption === 'function' ? options.onCaption : function () {};
    const onDuck = typeof options.onDuck === 'function' ? options.onDuck : function () {};
    const onState = typeof options.onState === 'function' ? options.onState : function () {};
    const onTone = typeof options.onTone === 'function' ? options.onTone : function () {};
    const random = typeof options.random === 'function' ? options.random : Math.random;
    const getContext = typeof options.getAudioContext === 'function' ? options.getAudioContext : () => options.audioContext || null;
    const getManifest = typeof options.getManifest === 'function' ? options.getManifest : () => window.Bus108AudioManifest || {};
    const fetchAudio = options.fetch || (typeof window.fetch === 'function' ? window.fetch.bind(window) : null);
    const speech = options.speechSynthesis || window.speechSynthesis || null;
    const Utterance = options.SpeechSynthesisUtterance || window.SpeechSynthesisUtterance;
    const setTimer = options.setTimeout || window.setTimeout.bind(window);
    const clearTimer = options.clearTimeout || window.clearTimeout.bind(window);
    const buffers = new Map(), clipLoads = new Map();
    let clipFetchCount = 0, clipDecodeCount = 0, fallbackCount = 0, lastPlaybackSource = '';
    const volumes = Object.assign({}, CHANNELS);
    let enabled = false, paused = false, onFoot = false, destroyed = false;
    let clock = 0, index = 0, observedIndex = null, current = null;
    let pendingAnnouncement = null, pendingAdvertisement = false;
    let announcementAt = Infinity, advertisementAt = Infinity, noticeAt = Infinity;
    let advertisementIndex = 0, noticeIndex = 0, generation = 0, count = 0, gapUntil = 0;
    let stopNames = DEFAULT_STOPS.slice(), lastStatus = 'off', lastError = '';

    function invoke(callback, detail) {
      try { callback(detail); } catch (error) { if (window.console && window.console.error) window.console.error('Bus 108 broadcast callback:', error); }
    }
    function canPlay() { return enabled && !paused && !onFoot && !destroyed; }
    function labelFor(item, kind) {
      const manifest = getManifest() || {};
      return item.label || item.sourceLabel || manifest.sourceLabel || (kind === 'advertisement' ? '창작 실내 광고' : '새로 만든 재현 안내방송');
    }
    function emit(status) {
      lastStatus = status;
      invoke(onState, {
        enabled, paused, onFoot, playing: !!current && ['playing', 'speaking'].includes(current.status),
        kind: current ? current.kind : null, status,
        label: current ? current.label : '', text: current ? current.text : '',
        source: current ? current.source : '', voiceName: current ? current.voiceName || '' : '', error: lastError,
        fallbackReason: current ? current.fallbackReason || '' : '', lastPlaybackSource,
        clipAssets: clipAssetState()
      });
    }
    function sourceLabel(src) { return src.startsWith('data:') ? src.slice(0, src.indexOf(',') < 0 ? 40 : src.indexOf(',')) + ' [embedded]' : src; }
    function speechItems() {
      const manifest = getManifest() || {}, entries = [];
      for (const [key, kind] of [['stops', 'announcement'], ['advertisements', 'advertisement'], ['notices', 'notice']]) {
        for (const [index, item] of (Array.isArray(manifest[key]) ? manifest[key] : []).entries()) {
          const src = typeof item.src === 'string' ? item.src.trim() : '';
          entries.push({ id: item.id || key + '-' + index, kind, src });
        }
      }
      return entries;
    }
    function clipAssetState() {
      const items = speechItems().filter(item => item.src).map(item => {
        const load = clipLoads.get(item.src);
        return { id: item.id, kind: item.kind, src: sourceLabel(item.src), state: load ? load.state : 'idle', error: load ? load.error : '' };
      });
      return { total: items.length, ready: items.filter(item => item.state === 'ready').length, loading: items.filter(item => item.state === 'loading').length, failed: items.filter(item => item.state === 'failed').length, fetchCount: clipFetchCount, decodeCount: clipDecodeCount, fallbackCount, items };
    }
    function interval() {
      const value = Number(random());
      return 65 + 30 * Math.max(0, Math.min(1, Number.isFinite(value) ? value : .5));
    }
    function normalIndex(value) {
      const n = Math.max(1, stopNames.length);
      return ((Math.floor(Number(value) || 0) % n) + n) % n;
    }
    function stationItem(at) {
      const manifest = getManifest() || {};
      const list = Array.isArray(manifest.stops) ? manifest.stops : [];
      const given = list[at] || {};
      const name = stopNames[at] || given.name || '다음 정류장';
      const next = stopNames[(at + 1) % stopNames.length] || '다음 정류장';
      return Object.assign({}, given, { name, text: given.text || `이번 정류장은 ${name}, ${name}입니다. 다음 정류장은 ${next}입니다. 내리실 문은 오른쪽입니다.` });
    }
    function periodicItem(kind) {
      const manifest = getManifest() || {};
      const list = kind === 'advertisement' ? manifest.advertisements : manifest.notices;
      if (!Array.isArray(list) || !list.length) return null;
      const selected = kind === 'advertisement' ? advertisementIndex++ : noticeIndex++;
      return Object.assign({}, list[selected % list.length]);
    }
    function valid(token) { return current && current.token === token && canPlay(); }
    function estimatedDuration(text) { return Math.max(4, Math.min(32, String(text).replace(/\s/g, '').length / 5 + 2)); }
    function clearVoiceWait(job) {
      if (job.timer != null) { clearTimer(job.timer); job.timer = null; }
      if (job.removeVoiceListener) { job.removeVoiceListener(); job.removeVoiceListener = null; }
    }
    function releaseNodes(job) {
      clearVoiceWait(job);
      if (job.nodes) for (const node of job.nodes) { try { node.disconnect(); } catch (_) {} }
      job.nodes = null;
    }
    function finish(token, status, forceStop) {
      if (!current || current.token !== token) return;
      const finished = current;
      // Invalidate callbacks before cancel/stop, which can synchronously emit an end event.
      current = null;
      if (forceStop) {
        if (finished.sourceNode) {
          try { finished.sourceNode.onended = null; finished.sourceNode.stop(); } catch (_) {}
        }
        if (finished.utterance && speech && typeof speech.cancel === 'function') {
          try { speech.cancel(); } catch (_) {}
        }
      }
      releaseNodes(finished);
      invoke(onDuck, 1);
      invoke(onCaption, { text: '', kind: finished.kind, label: finished.label, active: false });
      gapUntil = clock + 2.5;
      emit(status || 'idle');
      drain();
    }
    function interrupt(status) {
      generation++;
      if (current) {
        const previous = current;
        current = null;
        clearVoiceWait(previous);
        if (previous.sourceNode) {
          try { previous.sourceNode.onended = null; previous.sourceNode.stop(); } catch (_) {}
        }
        if (previous.utterance && speech && typeof speech.cancel === 'function') {
          try { speech.cancel(); } catch (_) {}
        }
        releaseNodes(previous);
        invoke(onCaption, { text: '', kind: previous.kind, label: previous.label, active: false });
      }
      invoke(onDuck, 1);
      emit(status || 'idle');
    }
    async function decoded(context, src) {
      if (!buffers.has(src)) {
        const load = { state: 'loading', error: '' }; clipLoads.set(src, load);
        const loading = (async () => {
          if (!fetchAudio) throw new Error('Audio fetch is unavailable');
          clipFetchCount++;
          const response = await fetchAudio(src);
          if (!response.ok) throw new Error('Audio response ' + response.status);
          const data = await response.arrayBuffer();
          if (!data.byteLength) throw new Error('Empty audio clip');
          clipDecodeCount++;
          const buffer = await context.decodeAudioData(data.slice(0));
          if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('Invalid audio duration');
          load.state = 'ready'; load.error = '';
          if (!destroyed) emit(lastStatus);
          return buffer;
        })();
        buffers.set(src, loading);
        loading.catch(error => { load.state = 'failed'; load.error = String(error && error.message || error).slice(0, 160); if (buffers.get(src) === loading) buffers.delete(src); if (!destroyed) emit(lastStatus); });
      }
      return buffers.get(src);
    }
    async function preload(selector) {
      if (destroyed) return [];
      const context = getContext(), selected = selector == null ? null : new Set(Array.isArray(selector) ? selector : [selector]);
      const items = speechItems().filter(item => item.src && (!selected || selected.has(item.id) || selected.has(item.kind)));
      if (!context || context.state === 'closed') return items.map(item => ({ id: item.id, available: false, error: 'Audio context is unavailable' }));
      return Promise.all(items.map(async item => {
        try { await decoded(context, item.src); return { id: item.id, available: !destroyed }; }
        catch (error) { return { id: item.id, available: false, error: String(error && error.message || error).slice(0, 160) }; }
      }));
    }
    function captionOnly(token, error) {
      if (!valid(token)) return;
      const job = current;
      clearVoiceWait(job);
      job.status = 'caption-only'; job.source = 'subtitle';
      job.deadline = clock + estimatedDuration(job.text);
      lastError = error || '한국어 안내 음성을 사용할 수 없어 자막으로 안내합니다.';
      invoke(onDuck, 1);
      emit('voice-unavailable');
    }
    function koreanVoice() {
      let voices = [];
      try { voices = speech && typeof speech.getVoices === 'function' ? speech.getVoices() : []; } catch (_) {}
      const matches = voices.filter(voice => /^ko(?:[-_]|$)/i.test(voice.lang || ''));
      return matches.find(voice => /google|natural|yuna|유나|선히|sunhi/i.test(voice.name || '')) || matches[0] || null;
    }
    function speak(token) {
      if (!valid(token)) return;
      if (!speech || typeof speech.speak !== 'function' || typeof Utterance !== 'function') { captionOnly(token); return; }
      const job = current;
      const start = () => {
        if (!valid(token)) return;
        const voice = koreanVoice();
        if (!voice) { captionOnly(token); return; }
        clearVoiceWait(job);
        const utterance = new Utterance(job.text);
        utterance.lang = 'ko-KR'; utterance.voice = voice;
        utterance.rate = job.kind === 'advertisement' ? .94 : .91;
        utterance.pitch = job.kind === 'advertisement' ? 1.02 : 1;
        utterance.volume = volumes[job.kind];
        job.utterance = utterance; job.source = 'browser-speech'; job.voiceName = voice.name || voice.lang || '한국어 음성';
        job.deadline = clock + estimatedDuration(job.text) + 8;
        utterance.onstart = () => { if (!valid(token)) return; job.status = 'speaking'; lastPlaybackSource = 'browser-speech'; invoke(onDuck, .3); emit('speaking'); };
        utterance.onend = () => finish(token, 'idle');
        utterance.onerror = event => {
          if (!valid(token)) return;
          job.utterance = null;
          captionOnly(token, event && event.error ? '브라우저 음성: ' + event.error : '브라우저 음성을 재생하지 못했습니다.');
        };
        try { speech.speak(utterance); } catch (error) { job.utterance = null; captionOnly(token, error.message); }
      };
      if (koreanVoice()) { start(); return; }
      job.status = 'waiting-voice'; job.source = 'browser-speech';
      emit('loading-voice');
      const changed = () => { if (valid(token) && koreanVoice()) start(); };
      if (typeof speech.addEventListener === 'function') {
        speech.addEventListener('voiceschanged', changed);
        job.removeVoiceListener = () => speech.removeEventListener('voiceschanged', changed);
      } else {
        const previous = speech.onvoiceschanged;
        const combined = event => { if (typeof previous === 'function') previous.call(speech, event); changed(); };
        speech.onvoiceschanged = combined;
        job.removeVoiceListener = () => { if (speech.onvoiceschanged === combined) speech.onvoiceschanged = previous; };
      }
      job.timer = setTimer(() => { if (valid(token)) start(); }, 1000);
    }
    async function playClip(token) {
      if (!valid(token)) return;
      const job = current;
      const src = typeof job.item.src === 'string' ? job.item.src.trim() : '';
      const context = getContext();
      if (!src) { speak(token); return; }
      if (!context || context.state === 'closed') {
        fallbackCount++; job.fallbackReason = 'Audio context is unavailable';
        lastError = '제작 음원을 불러오지 못해 기기 음성으로 안내합니다.';
        speak(token); return;
      }
      try {
        if (context.state !== 'running' && typeof context.resume === 'function') await context.resume();
        if (!valid(token)) return;
        if (context.state !== 'running') throw new Error('Audio context is ' + context.state);
        const buffer = await decoded(context, src);
        if (!valid(token)) return;
        const source = context.createBufferSource(); source.buffer = buffer;
        const high = context.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 170;
        const low = context.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 4500;
        const gain = context.createGain(); gain.gain.value = volumes[job.kind];
        source.connect(high); high.connect(low); low.connect(gain);
        const destination = typeof options.getDestination === 'function' ? options.getDestination() : null;
        gain.connect(destination || context.destination);
        job.sourceNode = source; job.gain = gain; job.nodes = [source, high, low, gain];
        const lead = job.kind === 'announcement' ? 1 : .04;
        job.status = 'playing'; job.source = 'clip'; job.voiceName = job.item.voiceName || '재현 음원'; job.deadline = clock + lead + Math.max(1, Number(buffer.duration) || estimatedDuration(job.text)) + 3;
        source.onended = () => finish(token, 'idle');
        // Leave room for the three-note attention chime before station names.
        source.start(context.currentTime + lead);
        lastPlaybackSource = 'clip'; invoke(onDuck, .3); emit('playing');
      } catch (error) {
        if (!valid(token)) return;
        releaseNodes(job); job.sourceNode = null;
        fallbackCount++; job.fallbackReason = String(error && error.message || error).slice(0, 160);
        lastError = '제작 음원을 불러오지 못해 기기 음성으로 안내합니다.';
        speak(token);
      }
    }
    function begin(item, kind) {
      if (!canPlay() || !item || !String(item.text || '').trim() || volumes[kind] <= 0) return false;
      interrupt('idle');
      const token = ++generation;
      current = {
        id: 'bus108-broadcast-' + (++count), token, item, kind, text: String(item.text), label: labelFor(item, kind),
        source: '', status: 'loading', startedAt: clock, deadline: clock + 45, nodes: null, timer: null
      };
      lastError = '';
      invoke(onCaption, { text: current.text, kind, label: current.label, active: true });
      emit('loading');
      if (kind === 'announcement') invoke(onTone, 'announcement');
      if (kind === 'advertisement') advertisementAt = clock + interval();
      if (kind === 'notice') noticeAt = clock + 170;
      // Intentionally do not await: setters may cancel while loading or voice discovery is pending.
      playClip(token);
      return true;
    }
    function startAnnouncement(at) {
      pendingAnnouncement = null; announcementAt = Infinity;
      return begin(stationItem(normalIndex(at)), 'announcement');
    }
    function drain() {
      if (!canPlay() || current) return;
      if (pendingAnnouncement !== null) { startAnnouncement(pendingAnnouncement); return; }
      if (clock < gapUntil) return;
      if (pendingAdvertisement) { pendingAdvertisement = false; begin(periodicItem('advertisement'), 'advertisement'); }
    }
    function rearm(delay) {
      pendingAnnouncement = null; pendingAdvertisement = false;
      announcementAt = clock + delay;
      advertisementAt = clock + interval(); noticeAt = clock + 170;
    }
    function setEnabled(value) {
      if (destroyed || enabled === !!value) return;
      enabled = !!value;
      if (!enabled) {
        pendingAnnouncement = null; pendingAdvertisement = false;
        announcementAt = advertisementAt = noticeAt = Infinity;
        interrupt('off');
      } else {
        const context = getContext();
        if (context && context.state === 'suspended' && typeof context.resume === 'function') { try { Promise.resolve(context.resume()).catch(() => {}); } catch (_) {} }
        rearm(5); emit(canPlay() ? 'idle' : paused ? 'paused' : 'outside');
      }
    }
    function setVolume(channel, value) {
      channel = ALIASES[channel] || channel;
      if (!Object.prototype.hasOwnProperty.call(volumes, channel)) return false;
      const amount = Number(value);
      if (!Number.isFinite(amount)) return false;
      volumes[channel] = Math.max(0, Math.min(1, amount));
      if (current && current.kind === channel) {
        if (!volumes[channel]) { interrupt('channel-muted'); }
        else {
          const context = getContext();
          if (current.gain) { if (context && typeof current.gain.gain.setTargetAtTime === 'function') current.gain.gain.setTargetAtTime(volumes[channel], context.currentTime, .08); else current.gain.gain.value = volumes[channel]; }
          if (current.utterance) current.utterance.volume = volumes[channel];
        }
      }
      return true;
    }
    function setPaused(value) {
      if (destroyed || paused === !!value) return;
      paused = !!value;
      if (paused) { pendingAnnouncement = null; pendingAdvertisement = false; interrupt('paused'); }
      else { rearm(2); emit(canPlay() ? 'idle' : enabled ? 'outside' : 'off'); }
    }
    function setOnFoot(value) {
      if (destroyed || onFoot === !!value) return;
      onFoot = !!value;
      if (onFoot) { pendingAnnouncement = null; pendingAdvertisement = false; interrupt('outside'); }
      else { rearm(2); emit(canPlay() ? 'idle' : enabled ? 'paused' : 'off'); }
    }
    function update(frame) {
      frame = frame || {};
      if (destroyed) return getState();
      if (Array.isArray(frame.stopNames) && frame.stopNames.length) stopNames = frame.stopNames.map(name => String(name));
      index = normalIndex(frame.stopIndex != null ? frame.stopIndex : Math.floor((Number(frame.travel) || 0) / 380));
      const changed = observedIndex !== null && index !== observedIndex;
      observedIndex = index;
      if (!canPlay()) return getState();
      const dt = Number(frame.dt), wallDt = Number(frame.wallDt);
      // A slow 3D frame must not stretch a five-second announcement delay into
      // a minute. The host supplies actual wall seconds separately from its
      // physics step; long return-from-background gaps still cannot catch up.
      clock += frame.wallDt != null && Number.isFinite(wallDt) ? Math.max(0, wallDt > 2 ? .25 : wallDt) : Number.isFinite(dt) ? Math.max(0, Math.min(.25, dt)) : 0;
      if (changed) {
        pendingAnnouncement = index;
        // Station information takes priority over ads, safety notices and obsolete station audio.
        if (current) interrupt('station-change');
      }
      if (current && clock >= current.deadline) finish(current.token, current.status === 'caption-only' ? 'voice-unavailable' : 'idle', true);
      if (!current && (pendingAnnouncement !== null || clock >= announcementAt)) { startAnnouncement(pendingAnnouncement === null ? index : pendingAnnouncement); }
      if (!current) drain();
      if (!current && clock >= gapUntil && clock >= noticeAt) { noticeAt = clock + 170; begin(periodicItem('notice'), 'notice'); }
      if (!current && clock >= gapUntil && clock >= advertisementAt) { advertisementAt = clock + interval(); begin(periodicItem('advertisement'), 'advertisement'); }
      return getState();
    }
    function playAnnouncement() {
      if (!canPlay()) return false;
      return startAnnouncement(index);
    }
    function playAdvertisement() {
      if (!canPlay() || volumes.advertisement <= 0) return false;
      if (current && current.kind === 'announcement') { pendingAdvertisement = true; return true; }
      pendingAdvertisement = false;
      return begin(periodicItem('advertisement'), 'advertisement');
    }
    function stop() {
      pendingAnnouncement = null; pendingAdvertisement = false; announcementAt = Infinity;
      advertisementAt = clock + interval(); noticeAt = clock + 170;
      interrupt(canPlay() ? 'idle' : enabled ? paused ? 'paused' : 'outside' : 'off');
    }
    function getState() {
      return {
        enabled, paused, onFoot, destroyed, elapsed: clock, index, status: lastStatus,
        playing: !!current && ['playing', 'speaking'].includes(current.status),
        current: current ? { id: current.id, kind: current.kind, text: current.text, label: current.label, source: current.source, status: current.status, voiceName: current.voiceName || '', fallbackReason: current.fallbackReason || '', age: Math.max(0, clock - current.startedAt) } : null,
        queuedAnnouncement: pendingAnnouncement, queuedAdvertisement: pendingAdvertisement,
        nextAnnouncementIn: Number.isFinite(announcementAt) ? Math.max(0, announcementAt - clock) : null,
        nextAdvertisementIn: Number.isFinite(advertisementAt) ? Math.max(0, advertisementAt - clock) : null,
        volumes: Object.assign({}, volumes), error: lastError, lastPlaybackSource, clipAssets: clipAssetState()
      };
    }
    function getVoiceStatus() {
      const voice = koreanVoice();
      return { supported: !!speech && typeof Utterance === 'function', available: !!voice, name: voice ? voice.name || voice.lang || '한국어 음성' : '', language: voice ? voice.lang : 'ko-KR' };
    }
    function destroy() {
      if (destroyed) return;
      enabled = false; stop(); destroyed = true; buffers.clear(); clipLoads.clear(); emit('destroyed');
      if (owner === api) owner = null;
    }
    const api = Object.freeze({ setEnabled, setVolume, setPaused, setOnFoot, update, preload, playAnnouncement, playAdvertisement, stop, getState, getVoiceStatus, destroy });
    owner = api;
    return api;
  }
  window.Bus108Announcements = Object.freeze({ create });
})();
