/* Geometry/lifecycle checks for the seated visitor and station-gated incidents. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist');
const THREE = require(path.join(base, 'vendor/three-r128.min.js'));

class Element {
  constructor() { this.children = []; this.nodes = new Map(); this.attrs = {}; this.listeners = new Map(); this.parent = null; this.tabIndex = -1; const classes = new Set(); this.classList = { add: v => classes.add(v), remove: v => classes.delete(v) }; }
  set innerHTML(markup) { if (markup.includes('bus-notice')) for (const name of ['bus-notice','bus-notice-title','bus-notice-body','bus-notice-icon','bus-notice-action','bus-notice-close']) this.nodes.set('.' + name, new Element()); }
  querySelector(key) { return this.nodes.get(key); }
  appendChild(child) { this.children.push(child); child.parent = this; }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(key, fn) { this.listeners.set(key, fn); }
  removeEventListener(key) { this.listeners.delete(key); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); }
}
const scope = { window: { console }, document: { body: new Element(), createElement: () => new Element() }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const file of ['vader.js', 'events.js']) vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), scope, { filename: file });
const character = scope.window.Bus108Vader.create(THREE);
assert(character.group.isGroup); assert.equal(character.group.visible, false, 'visitor is absent before the event');
let meshes = 0, triangles = 0;
character.group.traverse(object => {
  assert.equal(object.userData.kind, 'vader', 'all raycast pieces identify the visitor');
  if (!object.isMesh) return;
  meshes++;
  const positions = object.geometry.getAttribute('position'); assert(positions);
  for (const value of positions.array) assert(Number.isFinite(value), 'finite original model vertices');
  triangles += (object.geometry.index ? object.geometry.index.count : positions.count) / 3;
});
assert(meshes < 80); assert(triangles < 2500, 'model stays within a modest geometry budget');
character.reset(); assert.equal(character.group.visible, true);
let previous = null, maximumMove = 0;
for (let step = 0; step <= 540; step++) {
  character.update(step / 10);
  const state = character.getState(), target = character.getLookTarget();
  assert(state.position.every(Number.isFinite)); assert(target.toArray().every(Number.isFinite));
  assert(state.position[0] >= -.001 && state.position[0] <= 1.69);
  assert(state.position[2] >= -4.04 && state.position[2] <= 1.64);
  if (previous) maximumMove = Math.max(maximumMove, Math.hypot(...state.position.map((n, i) => n - previous[i])));
  previous = state.position;
  const bounds = new THREE.Box3().setFromObject(character.group);
  assert(bounds.max.y < 2, 'helmet clears the 2.49m bus ceiling');
  assert(bounds.min.y >= -.012, 'boots/cape do not sink below the bus floor');
  if (step >= 30) assert(bounds.max.x < 1.28, 'inside passenger stays within the bus wall');
}
assert(maximumMove < .17, 'boarding and aisle movement are continuous');
for (const [at, expected] of [[0,'boarding'],[5,'walking-to-reader'],[9,'tapping-card'],[12,'turning'],[16,'walking-to-seat'],[20,'taking-seat'],[30,'seated']]) { character.update(at); assert.equal(character.getState().phase, expected); }
character.update(38); const exact = JSON.stringify(character.getLookTarget().toArray()); character.update(8); character.update(38); assert.equal(JSON.stringify(character.getLookTarget().toArray()), exact, 'animation depends on absolute age, not update order');
character.update(NaN); assert(character.getLookTarget().toArray().every(Number.isFinite));
let geometryDisposals = 0, materialDisposals = 0;
const seenGeo = new Set(), seenMat = new Set();
character.group.traverse(object => { if (!object.isMesh) return; if (!seenGeo.has(object.geometry)) { seenGeo.add(object.geometry); object.geometry.addEventListener('dispose', () => geometryDisposals++); } if (!seenMat.has(object.material)) { seenMat.add(object.material); object.material.addEventListener('dispose', () => materialDisposals++); } });
character.dispose(); character.dispose(); assert.equal(geometryDisposals, seenGeo.size); assert.equal(materialDisposals, seenMat.size);
assert.equal(character.group.visible, false);

let atStop = false;
const received = [], sounds = [], inspected = [];
const events = scope.window.Bus108Events.create({ canStart: type => type !== 'vader' || atStop, onEvent: e => received.push(e), onSound: kind => sounds.push(kind), onNoticeAction: e => inspected.push(e), random: () => .5 });
const advance = seconds => { for (let i = 0; i < Math.round(seconds * 4); i++) events.update(.25); };
const queued = events.trigger('vader'); assert.equal(queued.queued, true); assert.equal(events.getState().pending, 'vader'); assert.equal(events.getState().active, null);
advance(75); assert.equal(received.length, 0); assert.equal(sounds.length, 0); assert.equal(events.getState().notice.visible, false, 'manual waiting postpones automatic introductions without notices or sound');
atStop = true; events.update(.1); assert.equal(events.getState().active.type, 'vader'); assert.equal(events.getState().pending, null); assert.equal(sounds[0], 'vader');
events.inspect(); assert.equal(inspected[0].type, 'vader'); assert.equal(events.getState().notice.visible, false);
events.setPaused(true); const age = events.getState().active.age; advance(10); assert.equal(events.getState().active.age, age);
events.setPaused(false); events.setQuiet(true); events.trigger('letter'); const count = sounds.length; events.trigger('vader'); assert.equal(sounds.length, count); assert.equal(events.getState().notice.visible, false); assert.equal(events.getState().active.type, 'vader');
events.destroy();

// The automatic visitor is first eligible at 120s and waits until the bus stops.
atStop = false; received.length = sounds.length = 0;
const automatic = scope.window.Bus108Events.create({ canStart: type => type !== 'vader' || atStop, onEvent: e => received.push(e), onSound: kind => sounds.push(kind), random: () => .5 });
for (let i = 0; i < 120 * 4; i++) automatic.update(.25);
assert.equal(automatic.getState().active, null); assert.equal(automatic.getState().pending, 'vader');
const before = received.length; for (let i = 0; i < 20; i++) automatic.update(.25); assert.equal(received.length, before);
atStop = true; automatic.update(.25); assert.equal(automatic.getState().active.type, 'vader'); assert.equal(automatic.getState().active.age, 0);
automatic.destroy();

// A manual boarding request cancels an old incident and cannot be overwritten
// by either of the automatic introductions while the bus is still moving.
atStop = false; const changes = [];
const priority = scope.window.Bus108Events.create({ canStart: type => type !== 'vader' || atStop, onEvent: event => changes.push(event) });
for (let i = 0; i < 20 * 4; i++) priority.update(.25);
assert.equal(priority.getState().active.type, 'cat');
priority.trigger('vader'); assert.equal(priority.getState().active, null); assert.equal(changes.at(-1).reason, 'queued-manual-request');
for (let i = 0; i < 80 * 4; i++) priority.update(.25);
assert.equal(priority.getState().pending, 'vader'); assert.equal(priority.getState().pendingSource, 'manual'); assert.equal(priority.getState().active, null);
atStop = true; priority.update(.25); assert.equal(priority.getState().active.type, 'vader');
priority.destroy();
atStop = false;
const cancel = scope.window.Bus108Events.create({ canStart: type => type !== 'vader' || atStop });
cancel.trigger('vader'); cancel.trigger('cat'); assert.equal(cancel.getState().active.type, 'cat'); assert.equal(cancel.getState().pending, null, 'choosing a different manual incident cancels the pending visitor'); cancel.destroy();
console.log(JSON.stringify({ result:'PASS', meshes, triangles, samples:541, maximumMovementPerTenthSecond:maximumMove, checks:['recognizable finite low-poly geometry','bus ceiling/floor/wall bounds','continuous age-based boarding and seating','card-reader pose','safe disposal','manual and automatic station gating','waiting without notice spam','pause and quiet mode'], limitation:'Model silhouette and visibility still require browser/GPU verification.' }, null, 2));
