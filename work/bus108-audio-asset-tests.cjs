/* External audio must survive route mapping and the offline release. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), os = require('node:os'), assert = require('node:assert/strict');
const { buildStandaloneHtml } = require('./build-bus108.cjs');
const base = path.join(__dirname, 'bus108/dist');
const scope = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(base, 'audio-manifest.js'), 'utf8'), scope);
const manifest = scope.window.Bus108AudioManifest;
assert.deepEqual(Array.from(manifest.stops, stop => stop.name), ['월평역', '유림공원', '다솔아파트', '충남대산학연']);
const main = fs.readFileSync(path.join(base, 'main.js'), 'utf8');
const mapper = main.slice(main.indexOf(' function geographicAudioManifest()'), main.indexOf('\n function requestAlighting'));
scope.stopNames = Array.from(manifest.stops, stop => stop.name);
vm.runInNewContext(mapper, scope);
manifest.stops[0].src = 'audio/new-station.mp3';
assert.equal(scope.geographicAudioManifest().stops[0].src, 'audio/new-station.mp3', 'current route retains its generated clip');
manifest.stops[0].text += ' WRONG';
assert.equal(scope.geographicAudioManifest().stops[0].src, null, 'a clip for a different script is not mislabelled as this route');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bus108-audio-assets-'));
try {
  const wav = Buffer.from('UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=', 'base64');
  fs.writeFileSync(path.join(dir, 'bell.wav'), wav);
  fs.writeFileSync(path.join(dir, 'audio-manifest.js'), 'window.Bus108AudioManifest=' + JSON.stringify({ stops: [], advertisements: [], notices: [], effects: { bell: { src: 'bell.wav' }, engine: 'bell.wav', meow: null } }) + ';');
  const output = buildStandaloneHtml('<html><head></head><body><script src="audio-manifest.js?v=fixture"></script></body></html>', dir).html;
  const embedded = { window: {} };
  vm.runInNewContext(output.match(/<script>\s*([\s\S]*?)<\/script>/)[1], embedded);
  for (const kind of ['bell', 'engine']) assert.equal(embedded.window.Bus108AudioManifest.effects[kind].src, 'data:audio/wav;base64,' + wav.toString('base64'), kind + ' stays available offline');
  assert(!output.includes('"src":"bell.wav"'));
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log('PASS: exact-route generated clip preservation, wrong-script rejection, object/string effect audio embedded in standalone HTML. Production recordings are checked separately by bus108-eleven-assets-tests.cjs.');
