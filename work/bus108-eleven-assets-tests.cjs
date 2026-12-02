/* Production audio provenance, byte integrity and offline embedding. No writes. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { buildStandaloneHtml, localPath } = require('./build-bus108.cjs');
const dist = path.join(__dirname, 'bus108/dist');
const generated = path.join(dist, 'audio/generated');
const provenancePath = path.join(generated, 'provenance.json');
const manifestCode = fs.readFileSync(path.join(dist, 'audio-manifest.js'), 'utf8');
const scope = { window: {} };
new vm.Script(manifestCode, { filename: 'audio-manifest.js' }).runInNewContext(scope, { timeout: 1000 });
const manifest = JSON.parse(JSON.stringify(scope.window.Bus108AudioManifest));
const provenance = JSON.parse(fs.readFileSync(provenancePath, 'utf8'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const checks = [];
function pass(name) { checks.push(name); console.log('PASS', name); }
function readJson(relative) { return JSON.parse(fs.readFileSync(path.join(__dirname, relative), 'utf8')); }
function entries(value) {
  return [...(value.stops || []).map(clip => ({ group: 'speech', key: clip.id, clip })),
    ...(value.advertisements || []).map(clip => ({ group: 'speech', key: clip.id, clip })),
    ...(value.notices || []).map(clip => ({ group: 'speech', key: clip.id, clip })),
    ...Object.entries(value.effects || {}).filter(([, clip]) => clip && (typeof clip === 'string' || clip.src))
      .map(([key, clip]) => ({ group: 'effect', key, clip: typeof clip === 'string' ? { src: clip } : clip }))];
}
function walk(value, visit, location = 'root') {
  visit(value, location);
  if (Array.isArray(value)) value.forEach((item, index) => walk(item, visit, location + '[' + index + ']'));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) walk(item, visit, location + '.' + key);
}

assert.equal(manifest.audioAvailable, true, 'the production manifest must declare its available recordings');
assert(/recreation/i.test(String(manifest.sourceType)), 'generated recreations must retain an explicit source type');
assert(/실제.*녹음.*(?:아님|아닌|미사용)/.test(manifest.sourceLabel), 'the source label must distinguish these assets from actual bus recordings');
assert.equal(manifest.stops.length, 4);
assert.equal(manifest.advertisements.length, 2);
assert.equal(manifest.notices.length, 1);
const active = entries(manifest);
assert.equal(active.filter(item => item.group === 'speech').length, 7);
assert.equal(active.filter(item => item.group === 'effect').length, 11);
assert.deepEqual(active.filter(item => item.group === 'speech').map(item => item.key).sort(),
  ['ad-bookshop', 'ad-twoway', 'geo-stop-0', 'geo-stop-1', 'geo-stop-2', 'geo-stop-3', 'notice-safe-ride']);
assert.deepEqual(active.filter(item => item.group === 'effect').map(item => item.key).sort(),
  ['announcement', 'bell', 'breath', 'card', 'cloud', 'doorClose', 'doorOpen', 'engineIdle', 'engineRunning', 'meow', 'tap']);
assert.equal(new Set(active.map(item => item.clip.src)).size, 18, 'each production recording has one distinct source');
pass('The available manifest exposes the exact seven speech clips and eleven effects with recreation labels');

for (const [label, document] of [['manifest', manifest], ['provenance', provenance]]) walk(document, (value, location) => {
  if (typeof value === 'string') assert(!/awaiting[-_ ](?:exposed|generation|generated|provider|elevenlabs|tools)/i.test(value), label + ' retains a stale pending-production state at ' + location);
});
assert(!/awaiting-exposed-elevenlabs-tools|No production audio generated/i.test(manifestCode), 'manifest comments must describe the production audio now present');
pass('Runtime metadata contains no stale awaiting-generation markers');

assert(Array.isArray(provenance.assets), 'provenance.assets is required');
assert.equal(provenance.assets.length, 18);
const receipts = new Map(provenance.assets.map(asset => [asset.src, asset]));
assert.equal(receipts.size, 18, 'the provenance receipt map must not have duplicate sources');
const originals = new Map([
  ...readJson('bus108-audio-raw/tts/downloads.json').map(asset => [asset.generationId, { ...asset, sourceKey: asset.id }]),
  ...readJson('bus108-audio-raw/sfx/manifest.json').assets.map(asset => [asset.generation_id, { ...asset, sourceKey: asset.key }])
]);
const sourceBytes = new Map(), selectedIds = new Set(), processedHashes = new Set();
for (const item of active) {
  const { clip, key, group } = item;
  assert(typeof clip.src === 'string' && /^audio\/generated\/[A-Za-z0-9._-]+\.mp3$/.test(clip.src), key + ' must use a local production MP3');
  const filename = localPath(dist, clip.src, dist);
  const bytes = fs.readFileSync(filename);
  assert(bytes.length > 1000, key + ' has no usable MP3 payload');
  assert(bytes.subarray(0, 3).toString('ascii') === 'ID3' || bytes[0] === 255 && (bytes[1] & 224) === 224, key + ' is not an MP3 file');
  const digest = hash(bytes), receipt = receipts.get(clip.src);
  assert(receipt, key + ' is missing from the provenance receipt map');
  assert.equal(receipt.sha256, digest, key + ' final bytes must match the recorded SHA-256');
  if (clip.sha256) assert.equal(clip.sha256, digest, key + ' manifest SHA-256 must match its file');
  assert.equal(receipt.numericChecksPassed, true, key + ' numeric QC must have passed');
  assert(receipt.finalPcm && receipt.finalPcm.pcmDecodable && receipt.finalPcm.frames > 0 && receipt.finalPcm.durationSeconds > 0 && receipt.finalPcm.rms > 0, key + ' must have real nonempty decoded PCM');
  assert.equal(receipt.finalPcm.clippingFraction, 0, key + ' final PCM must not be clipped');
  const original = originals.get(receipt.generationId);
  assert(original, key + ' selected generation ID must exist in its original download receipt');
  const originalKey = group === 'speech' ? key : ({ card: 'cardaccepted', cloud: 'cloudchime' }[key] || key);
  assert.equal(original.sourceKey, originalKey, key + ' must map to the correct generated event or speech script');
  assert.equal(receipt.sourceSha256, original.sha256, key + ' source SHA-256 must match its original generation receipt');
  assert.equal(hash(fs.readFileSync(original.path)), original.sha256, key + ' raw source must remain unchanged');
  if (clip.generationId) assert.equal(clip.generationId, receipt.generationId, key + ' manifest generation ID differs from its receipt');
  selectedIds.add(receipt.generationId); processedHashes.add(digest); sourceBytes.set(clip.src, digest);
  if (key === 'engineIdle' || key === 'engineRunning') {
    assert.equal(clip.loop, true, key + ' must repeat');
    assert.equal(clip.loopStart, 0);
    assert(Math.abs(clip.loopEnd - receipt.finalPcm.durationSeconds) < .001, key + ' loop end must follow the decoded MP3 length');
  }
}
assert.equal(selectedIds.size, 18, 'each recording retains its own selected generation receipt');
assert.equal(processedHashes.size, 18, 'all selected production recordings must be distinct');
pass('All 18 local MP3 files match final hashes, original generation receipts and real PCM QC');

assert(Array.isArray(provenance.flows) && provenance.flows.length >= 2, 'speech and SFX flow records are required');
let flowUrls = 0;
for (const [index, flow] of provenance.flows.entries()) {
  let found = 0;
  walk(flow, value => {
    if (typeof value !== 'string' || !/^https?:/i.test(value)) return;
    const url = new URL(value);
    assert(url.protocol === 'https:' && url.hostname === 'elevenlabs.io' && /^\/app\/flows\/[A-Za-z0-9_-]+\/?$/.test(url.pathname), 'flow ' + index + ' must point to its provider flow');
    assert(!url.search && !url.hash && !url.username && !url.password, 'flow ' + index + ' must not contain a query, fragment or credentials');
    found++; flowUrls++;
  });
  assert(found > 0, 'flow ' + index + ' needs a clean review URL');
}
walk(provenance, (value, location) => {
  if (typeof value !== 'string') return;
  assert(!/oobCode|[?&](?:token|signature|x-amz-|x-goog-)/i.test(value), 'credential-bearing provenance value at ' + location);
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    assert(!url.search && !url.hash && !url.username && !url.password, 'provenance URL must be clean at ' + location);
  }
});
pass('Provider flow links are reviewable clean URLs without authentication queries or signed tokens');

const savedStandalone = process.argv[2];
const html = savedStandalone ? fs.readFileSync(path.resolve(savedStandalone), 'utf8')
  : buildStandaloneHtml(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), dist).html;
assert(!/<script\b[^>]*\bsrc\s*=/i.test(html), 'standalone must contain no external JavaScript dependency');
const manifestScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)]
  .map(match => match[1]).filter(code => /window\.Bus108AudioManifest\s*=/.test(code));
assert.equal(manifestScripts.length, 1, 'standalone must embed exactly one audio manifest');
const embeddedScope = { window: {} };
new vm.Script(manifestScripts[0], { filename: 'standalone:audio-manifest' }).runInNewContext(embeddedScope, { timeout: 1000 });
const embedded = entries(embeddedScope.window.Bus108AudioManifest);
assert.equal(embedded.length, 18);
assert.equal((html.match(/data:audio\/mpeg;base64,/g) || []).length, 18, 'standalone must embed exactly 18 production MP3 data URIs');
for (const item of active) {
  const target = embedded.find(other => other.group === item.group && other.key === item.key);
  assert(target, item.key + ' is missing from standalone');
  const match = /^data:audio\/mpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(target.clip.src);
  assert(match, item.key + ' must use an embedded MP3 data URI');
  assert.equal(hash(Buffer.from(match[1], 'base64')), sourceBytes.get(item.clip.src), item.key + ' embedded bytes differ from its verified MP3');
}
pass('Standalone embeds all 18 verified MP3 recordings byte-for-byte without external audio dependencies');
console.log(JSON.stringify({ result: 'PASS', checks: checks.length, localMp3Files: active.length,
  distinctGenerationReceipts: selectedIds.size, cleanFlowUrls: flowUrls,
  standalone: savedStandalone ? path.resolve(savedStandalone) : 'built in memory; no outputs written',
  limitation: 'Verifies bytes, provenance, numeric QC and offline embedding; no human audition or browser speaker-output claim.' }, null, 2));
