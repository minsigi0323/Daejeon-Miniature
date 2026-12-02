const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'bus108/dist/announcements.js'), 'utf8');
new vm.Script(source);
const flush = () => new Promise(resolve => setImmediate(resolve));

class Node {
  constructor() { this.connections = []; this.disconnected = false; this.gain = { value: 0, setTargetAtTime(value) { this.value = value; } }; this.frequency = { value: 0 }; }
  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.disconnected = true; }
}
class Context {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = new Node(); this.sources = []; this.filters = []; this.resumes = 0; }
  resume() { this.state = 'running'; this.resumes++; return Promise.resolve(); }
  decodeAudioData(data) { assert(data.byteLength > 0); return Promise.resolve({ duration: 4 }); }
  createBufferSource() {
    const node = new Node(); node.started = false; node.stopped = false;
    node.start = at => { node.started = true; node.at = at; };
    node.stop = () => { node.stopped = true; if (node.onended) node.onended(); };
    this.sources.push(node); return node;
  }
  createBiquadFilter() { const node = new Node(); this.filters.push(node); return node; }
  createGain() { return new Node(); }
}
class Utterance { constructor(text) { this.text = text; this.volume = 1; } }
class Speech {
  constructor(voices) { this.voices = voices || []; this.items = []; this.listeners = new Set(); this.cancels = 0; this.speaking = false; this.autoStart = true; }
  getVoices() { return this.voices; }
  addEventListener(name, callback) { if (name === 'voiceschanged') this.listeners.add(callback); }
  removeEventListener(name, callback) { this.listeners.delete(callback); }
  speak(utterance) { this.items.push(utterance); this.speaking = true; this.current = utterance; if (this.autoStart && utterance.onstart) utterance.onstart(); }
  cancel() { this.cancels++; this.speaking = false; const item = this.current; this.current = null; if (item && item.onerror) item.onerror({ error: 'canceled' }); }
  end() { this.speaking = false; const item = this.current; this.current = null; if (item && item.onend) item.onend(); }
  voicesChanged(voices) { this.voices = voices; for (const callback of [...this.listeners]) callback(); }
}
function environment(overrides = {}) {
  const context = overrides.context || new Context();
  const speech = overrides.speech || new Speech([{ name: 'Test Korean', lang: 'ko-KR', localService: true }]);
  const timers = new Map(); let timer = 0, fetches = 0;
  const manifest = overrides.manifest || {
    sourceLabel: '재현 방송 / 실제 버스 녹음 아님',
    stops: ['첫째역', '둘째역', '셋째역'].map((name, i) => ({ name, text: `이번 정류장은 ${name}입니다. 다음 정류장은 ${['둘째역', '셋째역', '첫째역'][i]}입니다.`, src: overrides.src === undefined ? null : overrides.src })),
    advertisements: [{ text: '잠깐 쉬어 가는 가상 광고입니다.', src: overrides.src === undefined ? null : overrides.src }],
    notices: [{ text: '내리실 때는 손잡이를 잡아 주세요.', src: overrides.src === undefined ? null : overrides.src }]
  };
  const captions = [], ducks = [], states = [], tones = [];
  const setTimeoutMock = callback => { const id = ++timer; timers.set(id, callback); return id; };
  const clearTimeoutMock = id => timers.delete(id);
  const window = { console, Bus108AudioManifest: manifest, speechSynthesis: speech, SpeechSynthesisUtterance: Utterance, setTimeout: setTimeoutMock, clearTimeout: clearTimeoutMock };
  vm.runInNewContext(source, { window, console, Map, Object, Math, Number, String, Promise });
  const controller = window.Bus108Announcements.create({
    getAudioContext: () => context, getDestination: () => context.destination,
    speechSynthesis: speech, SpeechSynthesisUtterance: Utterance,
    random: () => .5, setTimeout: setTimeoutMock, clearTimeout: clearTimeoutMock,
    fetch: src => { fetches++; return overrides.fetch ? overrides.fetch(src) : Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }); },
    onCaption: item => captions.push(item), onDuck: value => ducks.push(value), onState: state => states.push(state), onTone: tone => tones.push(tone)
  });
  const update = (dt = .25, index = controller.getState().index) => controller.update({ dt, stopIndex: index, stopNames: ['첫째역', '둘째역', '셋째역'] });
  const advance = (seconds, index) => { for (let i = 0; i < Math.ceil(seconds * 4); i++) update(.25, index); };
  return { controller, context, speech, captions, ducks, states, tones, timers, update, advance, get fetches() { return fetches; }, runTimers() { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } } };
}

(async () => {
  const tests = [];
  function pass(message) { tests.push(message); console.log('PASS', message); }

  {
    const e = environment(); e.advance(30);
    assert.equal(e.speech.items.length, 0); assert.equal(e.fetches, 0);
    e.controller.setEnabled(true); e.advance(4.75); assert.equal(e.speech.items.length, 0);
    e.advance(.25); assert.equal(e.speech.items.length, 1); assert.equal(e.fetches, 0);
    assert.match(e.speech.items[0].text, /이번 정류장은 첫째역/);
    assert.equal(e.controller.getState().playing, true); assert.equal(e.controller.getState().current.voiceName, 'Test Korean');
    assert.equal(e.states.at(-1).status, 'speaking'); assert.equal(e.ducks.at(-1), .3);
    assert.match(e.captions.find(c => c.active).label, /실제 버스 녹음 아님/);
    e.controller.destroy(); pass('Silent until enabled; null audio sources use the Korean voice and identify recreated audio');
  }
  {
    const e = environment(); e.speech.autoStart = false; e.controller.setEnabled(true); e.controller.playAnnouncement();
    assert.equal(e.controller.getState().playing, false, 'queued synthesis is not proof that speech started');
    e.speech.current.onstart(); assert.equal(e.controller.getState().playing, true);
    e.controller.setVolume('announcements', .21); assert.equal(e.speech.current.volume, .21);
    e.controller.setEnabled(false); assert.equal(e.speech.speaking, false); assert.equal(e.speech.cancels, 1); assert.equal(e.ducks.at(-1), 1);
    e.speech.items[0].onstart(); assert.equal(e.controller.getState().playing, false, 'late onstart cannot re-enable muted speech');
    e.controller.destroy(); pass('Playing state begins at onstart; volume and mute belong to this speech controller');
  }
  {
    const e = environment(); e.controller.setEnabled(true); e.controller.playAdvertisement();
    assert.equal(e.controller.getState().current.kind, 'advertisement');
    e.update(.25, 1); // First observation establishes current stop without a bogus change.
    e.update(.25, 2);
    assert.equal(e.controller.getState().current.kind, 'announcement'); assert.match(e.speech.current.text, /셋째역/);
    const old = e.speech.items[0]; old.onend(); assert.equal(e.controller.getState().current.kind, 'announcement', 'old advertisement completion is ignored');
    e.controller.playAdvertisement(); e.controller.playAdvertisement(); assert.equal(e.controller.getState().queuedAdvertisement, true);
    e.speech.end(); e.advance(2.5); assert.equal(e.controller.getState().current.kind, 'advertisement');
    e.controller.destroy(); pass('Stop changes preempt ads; manual ads wait behind announcements without accumulating a queue');
  }
  {
    let resolveFetch;
    const e = environment({ src: 'audio/test.mp3', fetch: () => new Promise(resolve => { resolveFetch = resolve; }) });
    e.controller.setEnabled(true); e.controller.playAnnouncement();
    assert.equal(e.fetches, 1); e.controller.setEnabled(false);
    resolveFetch({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }); await flush(); await flush();
    assert.equal(e.context.sources.length, 0); assert.equal(e.speech.items.length, 0);
    e.controller.destroy(); pass('Late fetch/decode completion cannot start audio after sound is disabled');
  }
  {
    const e = environment({ src: 'audio/test.mp3' }); e.controller.setEnabled(true); e.controller.playAnnouncement(); await flush(); await flush();
    assert.equal(e.context.sources.length, 1); assert.equal(e.context.sources[0].started, true);
    assert.equal(e.context.sources[0].at,e.context.currentTime+1,'station words leave the attention chime one second to ring');
    assert.equal(e.context.filters[0].type, 'highpass'); assert.equal(e.context.filters[0].frequency.value, 170);
    assert.equal(e.context.filters[1].type, 'lowpass'); assert.equal(e.context.filters[1].frequency.value, 4500);
    e.controller.setOnFoot(true); assert.equal(e.context.sources[0].stopped, true); assert.equal(e.controller.getState().playing, false);
    assert.equal(e.controller.playAdvertisement(), false); e.controller.setOnFoot(false); e.advance(2); await flush(); await flush();
    assert.equal(e.context.sources.length, 2); assert.equal(e.fetches, 1, 'decoded audio is cached');
    e.controller.setPaused(true); assert.equal(e.context.sources[1].stopped, true);
    const frozen = e.controller.getState().elapsed; e.advance(10); assert.equal(e.controller.getState().elapsed, frozen);
    e.controller.destroy(); pass('Recorded/generated clips receive speaker filtering, caching and immediate pause/alighting cancellation');
  }
  {
    const speech = new Speech([]), e = environment({ speech }); e.controller.setEnabled(true); e.controller.playAnnouncement();
    assert.equal(e.controller.getState().status, 'loading-voice'); assert.equal(e.controller.getState().playing, false);
    speech.voicesChanged([{ name: 'Delayed Korean', lang: 'ko-KR' }]);
    assert.equal(e.controller.getState().playing, true); assert.equal(e.controller.getVoiceStatus().name, 'Delayed Korean'); assert.equal(e.timers.size, 0);
    e.controller.destroy(); pass('Asynchronously loaded Korean voices are handled without a duplicate utterance');
  }
  {
    const speech = new Speech([{ name: 'English only', lang: 'en-US' }]), e = environment({ speech });
    e.controller.setEnabled(true); e.controller.playAnnouncement(); e.runTimers();
    assert.equal(e.controller.getState().status, 'voice-unavailable'); assert.equal(e.controller.getState().playing, false); assert.equal(speech.items.length, 0);
    assert(e.captions.some(c => c.active && /이번 정류장은/.test(c.text))); assert.equal(e.controller.getVoiceStatus().available, false);
    e.controller.destroy(); pass('Missing Korean voices are reported honestly while retaining the announcement subtitle');
  }
  {
    const speech = new Speech([]), e = environment({ speech }); e.controller.setEnabled(true); e.controller.playAnnouncement();
    e.controller.setPaused(true); speech.voicesChanged([{ name: 'Late Korean', lang: 'ko' }]); e.runTimers();
    assert.equal(speech.items.length, 0); assert.equal(e.timers.size, 0);
    e.controller.setPaused(false); e.update(5000); assert.equal(e.controller.getState().elapsed, .25, 'background gaps are capped');
    e.controller.destroy(); pass('Canceled voice discovery and large background gaps cannot replay stale announcements');
  }
  {
    const e = environment(); e.controller.setEnabled(true); e.advance(5); e.speech.end();
    e.advance(74.75); assert.equal(e.speech.items.filter(x => x.text.includes('가상 광고')).length, 0);
    e.advance(.25); assert.equal(e.controller.getState().current.kind, 'advertisement');
    const firstAdAt = e.controller.getState().elapsed; e.speech.end(); e.advance(79.75); assert.notEqual(e.controller.getState().current?.kind, 'advertisement');
    e.advance(.25); assert.equal(e.controller.getState().current.kind, 'advertisement'); assert.equal(e.controller.getState().elapsed - firstAdAt, 80);
    e.controller.setVolume('advertisement', 0); assert.equal(e.controller.playAdvertisement(), false); assert.equal(e.controller.getState().playing, false);
    assert.equal(e.controller.setVolume('missing', .5), false); assert.equal(e.controller.setVolume('notice', NaN), false);
    e.controller.destroy(); pass('Ads are spaced 65–95 seconds apart, with independent channel volume controls');
  }
  {
    const e = environment(); e.controller.setEnabled(true); e.controller.playAnnouncement();
    const orphan = e.speech.current;
    e.advance(45);
    assert.equal(e.controller.getState().current, null, 'missing onend eventually releases the broadcast state');
    assert.equal(e.speech.speaking, false, 'watchdog completion must also stop the actual utterance');
    assert.equal(e.speech.cancels, 1);
    assert.equal(e.ducks.at(-1), 1);
    e.controller.setEnabled(false);
    assert.equal(e.speech.speaking, false, 'subsequent mute cannot leave a timed-out utterance alive');
    orphan.onend(); assert.equal(e.controller.getState().enabled, false, 'late onend cannot revive a canceled job');
    e.controller.destroy(); pass('A missing speech onend is canceled by the watchdog rather than orphaned outside mute control');
  }
  {
    const e = environment({ src: 'audio/test.mp3' }); e.controller.setEnabled(true); e.controller.playAnnouncement(); await flush(); await flush();
    const sourceNode = e.context.sources[0];
    e.advance(7.75);assert(e.controller.getState().current,'the clip watchdog includes its chime lead');e.advance(.25);
    assert.equal(sourceNode.stopped, true, 'clip watchdog must stop a source that never emitted onended');
    assert.equal(sourceNode.onended, null, 'forced source stop cannot re-enter normal completion');
    assert.equal(e.controller.getState().current, null);
    e.controller.destroy(); pass('A clip with a missing onended is physically stopped and disconnected at its deadline');
  }
  {
    const e = environment(); e.controller.setEnabled(true); e.controller.playAnnouncement(); e.speech.end();
    assert.equal(e.speech.cancels, 0, 'normal utterance completion does not cancel unrelated or subsequent speech');
    e.controller.destroy(); pass('Normal speech completion does not call the watchdog cancellation path');
  }
  {
    const e = environment(); e.controller.setEnabled(true);
    for(let i=0;i<4;i++)e.controller.update({dt:.1,wallDt:1,stopIndex:0});
    assert.equal(e.speech.items.length,0);assert.equal(e.controller.getState().elapsed,4);
    e.controller.update({dt:.1,wallDt:1,stopIndex:0});assert.equal(e.speech.items.length,1);
    e.speech.end();for(let i=0;i<75;i++)e.controller.update({dt:.1,wallDt:1,stopIndex:0});
    assert.equal(e.controller.getState().current.kind,'advertisement');assert.equal(e.controller.getState().elapsed,80);
    e.controller.destroy();pass('Actual audio seconds preserve initial and advertisement timing when physics runs at one-tenth speed');
  }
  {
    const e=environment();e.controller.setEnabled(true);e.controller.update({dt:.1,wallDt:5000,stopIndex:0});
    assert.equal(e.controller.getState().elapsed,.25,'a long suspended-tab gap cannot fast-forward the audio queue');
    e.controller.setPaused(true);e.controller.update({dt:.1,wallDt:1,stopIndex:0});assert.equal(e.controller.getState().elapsed,.25);
    e.controller.destroy();pass('Wall-time scheduling still freezes during pause and rejects stale background catch-up');
  }
  {
    const e=environment({src:'audio/test.mp3'}),results=await e.controller.preload();
    assert.equal(results.length,5);assert(results.every(item=>item.available));
    assert.equal(e.context.sources.length,0);assert.equal(e.speech.items.length,0);assert.equal(e.controller.getState().enabled,false);
    assert.equal(e.controller.getState().clipAssets.ready,5);assert.equal(e.fetches,1,'shared sources preload once');
    e.controller.setEnabled(true);e.controller.playAnnouncement();await flush();await flush();
    assert.equal(e.fetches,1);assert.equal(e.controller.getState().current.source,'clip');assert.equal(e.controller.getState().lastPlaybackSource,'clip');
    e.controller.destroy();pass('Voice preload is silent, exposes real decoded readiness and shares its cache with playback');
  }
  {
    const manifest={stops:[{id:'first',text:'First',src:'first.mp3'}],advertisements:[{id:'ad',text:'Ad',src:'ad.mp3'}],notices:[]};
    const e=environment({manifest});let results=await e.controller.preload('ad');
    assert.equal(results.length,1);assert.equal(results[0].id,'ad');assert.equal(e.controller.getState().clipAssets.ready,1);
    results=await e.controller.preload('announcement');assert.equal(results.length,1);assert.equal(results[0].id,'first');assert.equal(e.controller.getState().clipAssets.ready,2);
    e.controller.destroy();pass('Individual IDs and broadcast channels can preload without fetching unrelated voices');
  }
  {
    const e=environment({src:'missing.mp3',fetch:()=>Promise.resolve({ok:false,status:404})});
    const results=await e.controller.preload();assert(results.every(item=>!item.available));
    assert.equal(e.controller.getState().clipAssets.failed,5);assert.equal(e.speech.items.length,0);
    e.controller.setEnabled(true);e.controller.playAnnouncement();await flush();await flush();
    assert.equal(e.controller.getState().current.source,'browser-speech');assert.equal(e.controller.getState().lastPlaybackSource,'browser-speech');
    assert.match(e.controller.getState().current.fallbackReason,/404/);assert.match(e.controller.getState().error,/기기 음성/);assert.equal(e.controller.getState().clipAssets.fallbackCount,1);
    assert(!e.states.some(state=>state.playing&&state.source==='clip'));
    e.controller.destroy();pass('File failures disclose the real failure and device-voice fallback rather than claim generated playback');
  }
  {
    const context=new Context();context.state='suspended';context.resume=()=>Promise.resolve();
    const e=environment({src:'test.mp3',context});e.controller.setEnabled(true);e.controller.playAnnouncement();await flush();await flush();
    assert.equal(context.sources.length,0);assert.equal(e.controller.getState().current.source,'browser-speech');
    assert.match(e.controller.getState().current.fallbackReason,/suspended/);
    e.controller.destroy();pass('A context that never resumes cannot be reported as generated audio playing');
  }
  {
    const context=new Context(),create=context.createBufferSource.bind(context);context.createBufferSource=()=>{const node=create();node.start=()=>{throw new Error('start blocked');};return node;};
    const e=environment({src:'test.mp3',context});e.controller.setEnabled(true);e.controller.playAnnouncement();await flush();await flush();
    assert(!e.states.some(state=>state.playing&&state.source==='clip'));assert.equal(e.controller.getState().current.source,'browser-speech');assert.match(e.controller.getState().current.fallbackReason,/start blocked/);
    e.controller.destroy();pass('A failed source start never emits a false generated-playback status');
  }
  console.log(JSON.stringify({ result: 'PASS', checks: tests.length, limitation: 'Speech and WebAudio are deterministic test doubles; actual speaker output requires browser QA.' }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
