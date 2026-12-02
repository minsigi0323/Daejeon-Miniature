/* Original synthesized cabin sounds; no bus or film recording is embedded. */
(function (global) {
  'use strict';
  function create(options) {
    options = options || {};
    const jobs = new Set();
    let lastBell = -Infinity, destroyed = false;
    const volume = kind => Math.max(0, Math.min(1, Number(options.getVolume ? options.getVolume(kind) : 1) || 0));
    function context() {
      if (destroyed || options.getEnabled && !options.getEnabled()) return null;
      const value = options.getAudioContext && options.getAudioContext();
      return value && value.state !== 'closed' ? value : null;
    }
    function job(c, kind) {
      const value = { kind, sources: [], nodes: [], remaining: 0, done: false };
      value.finish = () => { if (value.done) return; value.done = true; for (const node of value.nodes) { try { node.disconnect(); } catch (_) {} } jobs.delete(value); };
      value.add = (source, nodes) => { value.sources.push(source); value.nodes.push(...nodes); value.remaining++; source.onended = () => { if (--value.remaining <= 0) value.finish(); }; };
      value.destination = options.getDestination && options.getDestination() || c.destination;
      jobs.add(value); return value;
    }
    function ringStopBell() {
      const c = context(); if (!c || volume('stop') === 0 || c.currentTime - lastBell < .75) return false;
      lastBell = c.currentTime;
      const sound = job(c, 'stop'), now = c.currentTime + .012;
      // A short electric two-note doorbell with decaying resonant partials.
      for (const [frequency, offset, duration] of [[659.25, 0, .48], [523.25, .29, .7]]) {
        for (const [partial, amplitude] of [[1, .54], [2, .105], [3, .035]]) {
          const oscillator = c.createOscillator(), envelope = c.createGain();
          oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(frequency * partial, now + offset);
          envelope.gain.setValueAtTime(.0001, now + offset);
          envelope.gain.exponentialRampToValueAtTime(amplitude * volume('stop') + .0001, now + offset + .006);
          envelope.gain.exponentialRampToValueAtTime(.0001, now + offset + duration);
          oscillator.connect(envelope); envelope.connect(sound.destination);
          sound.add(oscillator, [oscillator, envelope]); oscillator.start(now + offset); oscillator.stop(now + offset + duration + .03);
        }
      }
      return true;
    }
    function playVaderBreath() {
      const c = context(); if (!c || volume('event') === 0 || [...jobs].some(value => value.kind === 'breath')) return false;
      const sound = job(c, 'breath'), now = c.currentTime, duration = 1.65;
      const buffer = c.createBuffer(1, Math.floor(c.sampleRate * duration), c.sampleRate), samples = buffer.getChannelData(0);
      let previous = 0;
      for (let i = 0; i < samples.length; i++) { previous = previous * .72 + (Math.random() * 2 - 1) * .28; samples[i] = previous; }
      const source = c.createBufferSource(), filter = c.createBiquadFilter(), envelope = c.createGain(); source.buffer = buffer;
      filter.type = 'bandpass'; filter.frequency.setValueAtTime(510, now); filter.frequency.linearRampToValueAtTime(820, now + .65); filter.frequency.linearRampToValueAtTime(390, now + duration); filter.Q.value = 2.4;
      envelope.gain.setValueAtTime(.0001, now); envelope.gain.linearRampToValueAtTime(.19 * volume('event'), now + .4); envelope.gain.linearRampToValueAtTime(.025 * volume('event'), now + .85); envelope.gain.linearRampToValueAtTime(.15 * volume('event'), now + 1.12); envelope.gain.linearRampToValueAtTime(.0001, now + duration);
      source.connect(filter); filter.connect(envelope); envelope.connect(sound.destination);
      sound.add(source, [source, filter, envelope]); source.start(now); source.stop(now + duration + .03); return true;
    }
    function stopAll(kind) {
      for (const sound of [...jobs]) {
        if (kind && sound.kind !== kind) continue;
        for (const source of sound.sources) { try { source.onended = null; source.stop(); } catch (_) {} }
        sound.finish();
      }
    }
    return { ringStopBell, playVaderBreath, stopAll, getState: () => ({ active: jobs.size, destroyed }), destroy() { stopAll(); destroyed = true; } };
  }
  global.Bus108CabinSounds = { create };
})(window);
