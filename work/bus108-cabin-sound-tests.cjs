/* Original synthesis scheduling, gating and cleanup; not a physical speaker test. */
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const nodes = [];
class Param {
  constructor() { this.calls = []; this.value = 0; }
  setValueAtTime(...args) { this.calls.push(['set', ...args]); }
  exponentialRampToValueAtTime(...args) { this.calls.push(['exponential', ...args]); }
  linearRampToValueAtTime(...args) { this.calls.push(['linear', ...args]); }
}
class Node {
  constructor(kind) { this.kind = kind; this.frequency = new Param(); this.gain = new Param(); this.Q = new Param(); this.connections = []; nodes.push(this); }
  connect(target) { this.connections.push(target); }
  disconnect() { this.disconnected = true; }
  start(at) { this.started = at; }
  stop(at) { this.stopped = at == null ? 'immediate' : at; }
}
const audio = { state: 'running', currentTime: 10, sampleRate: 8000, destination: {}, createOscillator: () => new Node('oscillator'), createGain: () => new Node('gain'), createBufferSource: () => new Node('source'), createBiquadFilter: () => new Node('filter'), createBuffer: (channels, count) => ({ getChannelData: () => new Float32Array(count) }) };
const scope = { window: {}, console, Float32Array, Math, Number, Set };
vm.runInNewContext(fs.readFileSync(__dirname + '/bus108/dist/cabin-sounds.js', 'utf8'), scope);
let enabled = false, stopVolume = .9;
const master = {};
const sounds = scope.window.Bus108CabinSounds.create({ getAudioContext: () => audio, getDestination: () => master, getEnabled: () => enabled, getVolume: kind => kind === 'stop' ? stopVolume : .65 });
assert.equal(sounds.ringStopBell(), false); assert.equal(nodes.length, 0);
enabled = true; assert.equal(sounds.ringStopBell(), true);
const oscillators = nodes.filter(n => n.kind === 'oscillator');
assert.equal(oscillators.length, 6); assert.equal(new Set(oscillators.map(n => n.started)).size, 2);
assert(oscillators[3].started - oscillators[0].started > .28);
assert.equal(oscillators[0].frequency.calls[0][1], 659.25); assert.equal(oscillators[3].frequency.calls[0][1], 523.25);
assert(nodes.filter(n => n.kind === 'gain').every(n => n.connections[0] === master));
assert.equal(sounds.ringStopBell(), false, 'rapid repeat does not stack bells');
for (const source of oscillators) source.onended();
assert.equal(sounds.getState().active, 0); assert(nodes.every(n => n.disconnected), 'ended bell disconnects every source and gain');
audio.currentTime += 2; stopVolume = 0; assert.equal(sounds.ringStopBell(), false);
stopVolume = .9; assert.equal(sounds.playVaderBreath(), true); assert.equal(sounds.playVaderBreath(), false);
assert.equal(sounds.getState().active, 1);
assert.equal(sounds.ringStopBell(), true); sounds.stopAll('breath'); assert.equal(sounds.getState().active, 1, 'stopping a breath preserves the bell');
enabled = false; sounds.stopAll(); assert.equal(sounds.getState().active, 0);
assert.equal(sounds.playVaderBreath(), false); assert.equal(sounds.ringStopBell(), false);
assert(nodes.every(n => n.disconnected), 'mute disconnects all active nodes');
sounds.destroy(); enabled = true; audio.currentTime += 2; assert.equal(sounds.ringStopBell(), false);
const unavailable = scope.window.Bus108CabinSounds.create({ getAudioContext: () => null }); assert.equal(unavailable.ringStopBell(), false);
console.log('PASS: two-note stop bell, speaker routing, repeat gate, volume/mute, separate breathing cancellation, node cleanup and unavailable audio.');
