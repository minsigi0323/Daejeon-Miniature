/* Module integration smoke checks. This does not replace browser/GPU QA. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist');
const THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const context2d = new Proxy({}, {
  get(target, key) {
    if (key in target) return target[key];
    if (key === 'measureText') return () => ({ width: 80 });
    if (/^create.*Gradient$/.test(key)) return () => ({ addColorStop() {} });
    return () => {};
  },
  set(target, key, value) { target[key] = value; return true; }
});
class Element {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.nodes = new Map(); this.attrs = {};
    this.listeners = new Map(); this.tabIndex = -1; this.textContent = ''; this.parent = null;
    const classes = new Set();
    this.classList = { add: v => classes.add(v), remove: v => classes.delete(v), contains: v => classes.has(v) };
  }
  set innerHTML(value) {
    this.markup = value;
    if (value.includes('bus-notice')) for (const name of ['bus-notice','bus-notice-title','bus-notice-body','bus-notice-icon','bus-notice-action','bus-notice-close']) this.nodes.set('.' + name, new Element('div'));
  }
  getContext() { return context2d; }
  querySelector(selector) { return this.nodes.get(selector) || null; }
  appendChild(element) { this.children.push(element); element.parent = this; return element; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name) { this.listeners.delete(name); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
}
const body = new Element('body');
const document = { body, createElement: tag => new Element(tag) };
const window = { console };
const scope = vm.createContext({ window, document, THREE, Math, Number, Object, console, Float32Array, Uint16Array });
for (const name of ['bus.js','world.js','events.js']) {
  const source = fs.readFileSync(path.join(base, name), 'utf8');
  new vm.Script(source);
  vm.runInContext(source, scope, { filename: name });
}
const bus = window.Bus108Model.create(THREE);
const world = window.Bus108World.create(THREE);
assert(bus.group.isGroup); assert(world.group.isGroup); assert.equal(typeof world.update, 'function');
assert(bus.seats.length >= 4); assert(bus.door && bus.door.isGroup); assert(bus.aisleBounds.minX < bus.aisleBounds.maxX);
assert(bus.door.userData.leaves.length >= 2);
const uniqueSeats = new Set();
for (const seat of bus.seats) {
  assert(!uniqueSeats.has(seat.id)); uniqueSeats.add(seat.id);
  assert.equal(seat.position.length, 3); assert(seat.position.every(Number.isFinite));
  assert(Number.isFinite(seat.yaw)); assert(Number.isFinite(seat.pitch));
  assert(Math.abs(seat.position[0]) < bus.bounds.width / 2);
  assert(Math.abs(seat.position[2]) < bus.bounds.length / 2);
  assert(seat.position[1] > 1 && seat.position[1] < bus.bounds.height);
}
const scene = new THREE.Scene(); scene.add(bus.group, world.group); scene.updateMatrixWorld(true);
let meshes = 0, triangles = 0, vertexPositions = 0;
scene.traverse(object => {
  assert(object.position.toArray().every(Number.isFinite)); assert(object.scale.toArray().every(Number.isFinite));
  if (!object.isMesh) return;
  meshes++;
  const attribute = object.geometry.getAttribute('position');
  assert(attribute, object.name + ' position attribute');
  for (const n of attribute.array) assert(Number.isFinite(n), 'finite mesh vertices');
  vertexPositions += attribute.count;
  triangles += (object.geometry.index ? object.geometry.index.count : attribute.count) / 3;
});
for (const position of [0, 90, 899, 900, 901, 1e9]) {
  world.update(0.016, position, 17);
  world.group.traverse(object => assert(object.position.toArray().every(Number.isFinite), 'loop update remains finite'));
}
for (const seat of bus.seats) {
  const direction = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(seat.pitch, seat.yaw, 0, 'YXZ'));
  const ray = new THREE.Raycaster(new THREE.Vector3().fromArray(seat.position), direction, 0, 0.08);
  const immediateSolids = ray.intersectObject(bus.group, true).filter(h => !h.object.material.transparent);
  assert.equal(immediateSolids.length, 0, 'seat eye is not immediately embedded in opaque geometry: ' + seat.id);
}

const visibleActors = { cat: false, letter: false, cloud: false };
const received = [], sounds = [], targets = [];
const events = window.Bus108Events.create({
  random: () => 0.5,
  onEvent(event) { received.push(event); visibleActors[event.type] = event.phase === 'start'; },
  onNoticeAction(event) { targets.push(event.type === 'cloud' ? [0, 6, -50] : bus.lookTargets[event.type]); },
  onSound(sound) { sounds.push(sound); }
});
const advance = seconds => { for (let i = 0; i < seconds * 20; i++) { events.update(0.05); world.update(0.05, i * 0.25, 17); } };
advance(20.1); assert.equal(visibleActors.cat, true); events.inspect(); assert(targets[0].every(Number.isFinite));
events.dismiss(); assert.equal(visibleActors.cat, true, 'notice close does not remove 3D actor');
advance(45); assert.equal(visibleActors.cat, false); assert.equal(visibleActors.letter, true);
events.inspect(); assert(targets[1].every(Number.isFinite));
events.trigger('cat'); assert.equal(visibleActors.letter, false); assert.equal(visibleActors.cat, true);
assert.equal(Object.values(visibleActors).filter(Boolean).length, 1, 'one incident is active at a time');
const age = events.getState().active.age;
events.setPaused(true); advance(5); assert.equal(events.getState().active.age, age);
events.setPaused(false); events.setQuiet(true); const count = sounds.length; events.trigger('letter');
assert.equal(sounds.length, count); assert.equal(events.getState().notice.visible, false); assert.equal(visibleActors.letter, true);
events.setQuiet(false); events.trigger('cloud'); events.inspect(); assert.equal(targets.at(-1)[1], 6);
events.destroy(); assert.equal(Object.values(visibleActors).filter(Boolean).length, 0);
world.dispose();
console.log(JSON.stringify({ result: 'PASS', meshes, triangles, vertexPositions, seatPresets: bus.seats.length, eventTransitions: received.length, checks: ['real Three.js model construction','finite merged geometry','valid seat eyes','loop wraparound','event-to-3D lifecycle','notice inspection targets','quiet and paused controls'], limitation: 'DOM/canvas rendering is stubbed; browser/GPU validation remains necessary.' }, null, 2));
