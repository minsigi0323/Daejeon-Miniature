/* Actual-data geometry checks. GPU appearance is verified separately in-browser. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist');
const THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const paint = new Proxy({}, {
  get(target, key) { return key === 'measureText' ? () => ({ width: 90 }) : target[key] || (() => {}); },
  set(target, key, value) { target[key] = value; return true; }
});
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const name of ['geographic-data.js', 'world-geographic.js']) vm.runInContext(fs.readFileSync(path.join(base, name), 'utf8'), scope, { filename: name });
const data = scope.window.Bus108GeographicData;
const create = () => scope.window.Bus108GeographicWorld.create(THREE, data);
const originalData = JSON.stringify(data);
const world = create();
assert.equal(world.metadata.kind, 'geographic-corridor');
assert.equal(world.metadata.buildingCount, data.features.buildings.length, 'every supplied footprint part is represented');
assert.equal(world.metadata.roadCount, data.features.roads.length, 'every supplied road/path is represented');
assert.equal(world.metadata.stopCount, data.route.stops.length, 'all selected actual stops are represented');
assert(Math.abs(world.metadata.routeMeters - data.route.length) < .02, 'route geometry agrees with source length after coordinate rounding');
let meshes = 0, triangles = 0, roadTriangles = 0;
world.group.traverse(object => {
  assert(object.position.toArray().every(Number.isFinite));
  if (!object.isMesh) return;
  meshes++;
  const p = object.geometry.getAttribute('position');
  for (const n of p.array) assert(Number.isFinite(n), 'all actual-data mesh vertices are finite');
  triangles += (object.geometry.index ? object.geometry.index.count : p.count) / 3;
  if (object.material.color?.getHexString() === '6b706b') {
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i + 1) - p.getX(i), az = p.getZ(i + 1) - p.getZ(i);
      const bx = p.getX(i + 2) - p.getX(i), bz = p.getZ(i + 2) - p.getZ(i);
      assert(az * bx - ax * bz >= -.0001, 'road strips face upwards, including sharp joins');
      roadTriangles++;
    }
  }
});
assert(triangles < 200000, 'corridor geometry remains within the prototype triangle budget');
assert(meshes < 2000, 'chunk/material batches remain within the prototype mesh budget');
assert(roadTriangles > 1000);

let samples = 0, maximumStep = 0;
let previous = null;
for (let distance = 0; distance <= world.metadata.routeMeters; distance += 1) {
  const sample = world.sampleRoute(distance);
  assert([sample.x, sample.z, sample.yaw, sample.laneOffset, sample.lon, sample.lat].every(Number.isFinite));
  assert(sample.routeProgress >= 0 && sample.routeProgress <= 1);
  if (previous) maximumStep = Math.max(maximumStep, Math.hypot(sample.x - previous.x, sample.z - previous.z));
  previous = sample;
  world.update(.016, distance, 17); world.group.updateMatrixWorld(true);
  const anchor = new THREE.Vector3(sample.x, 0, sample.z).applyMatrix4(world.group.children[0].matrixWorld);
  assert(Math.hypot(anchor.x, anchor.z) < .001, 'inverse geographic pose keeps the bus anchor at the origin');
  samples++;
}
assert(maximumStep < 5, 'short source-link joins do not teleport the bus');
assert.equal(world.sampleRoute(-1e9).distance, 0);
assert.equal(world.sampleRoute(1e9).distance, world.metadata.routeMeters);

const stops = [];
for (const stop of data.route.stops) {
  world.update(0, stop.distance, 17);
  const sample = world.sampleRoute(stop.distance), walk = world.getWalkArea();
  assert(walk.spawn.every(Number.isFinite));
  assert(walk.spawn[0] > 1.5, 'walk spawn stays outside the right side of the bus body');
  assert(walk.spawn[0] >= walk.minX && walk.spawn[0] <= walk.maxX);
  assert(walk.spawn[2] >= walk.minZ && walk.spawn[2] <= walk.maxZ);
  for (const [x, z] of [[walk.spawn[0], walk.spawn[2]], [-1e6, 1e6], [1e6, -1e6]]) {
    const step = world.constrainWalk(x, z);
    assert(Number.isFinite(step.x) && Number.isFinite(step.z));
    assert(step.x >= walk.minX - .001 && step.x <= walk.maxX + .001);
    assert(step.z >= walk.minZ - .001 && step.z <= walk.maxZ + .001);
  }
  let visibleMeshes = 0;
  world.group.traverseVisible(object => { if (object.isMesh) visibleMeshes++; });
  stops.push({ name: stop.name, laneOffset: +sample.laneOffset.toFixed(2), walkSource: walk.source, spawn: walk.spawn.map(n => +n.toFixed(2)), visibleMeshes });
}

// The source points and rings remain immutable; an independent construction
// must not share scene objects or resources with the first construction.
assert.equal(JSON.stringify(data), originalData);
const second = create();
assert.notEqual(second.group, world.group);
assert.equal(second.metadata.buildingCount, world.metadata.buildingCount);
let disposed = 0;
world.group.traverse(object => { if (object.isMesh) object.geometry.addEventListener('dispose', () => disposed++); });
world.dispose();
assert(disposed > 0, 'disposing releases the constructed geometry');
second.update(0, 800, 21); second.dispose();
console.log(JSON.stringify({ result: 'PASS', routeMeters: +world.metadata.routeMeters.toFixed(2), buildings: world.metadata.buildingCount, roads: world.metadata.roadCount, areas: world.metadata.areaCount, meshes, triangles, roadTriangles, samples, maximumStep: +maximumStep.toFixed(3), stops, checks: ['actual dataset coverage', 'finite geography', 'road face orientation', 'inverse bus pose across complete corridor', 'route endpoint clamp', 'safe walking bounds', 'independent construction and disposal', 'geometry budget'], limitation: 'Canvas painting is stubbed; GPU appearance and actual street facade likeness require separate visual verification.' }, null, 2));
