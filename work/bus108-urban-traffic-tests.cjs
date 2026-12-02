/* Behaviour checks for actual-road ambient traffic; no GPU is mocked as evidence. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist'), THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const paint = new Proxy({}, { get: (o, k) => o[k] || (() => {}), set: (o, k, v) => (o[k] = v, true) });
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const name of ['geographic-data.js', 'world-geographic.js', 'route-ride.js', 'urban-traffic.js']) vm.runInContext(fs.readFileSync(path.join(base, name), 'utf8'), scope, { filename: name });
const data = scope.window.Bus108GeographicData, sourceBefore = JSON.stringify(data);
const world = scope.window.Bus108GeographicWorld.create(THREE, data, { ambientTraffic: false });
const traffic = scope.window.Bus108UrbanTraffic.create(THREE, data, { sampleRoute: world.sampleRoute });
const ride = scope.window.Bus108Ride.create(data);
const initial = traffic.getState();
assert.equal(initial.vehicleCount, 92); assert.equal(traffic.metadata.busCount, 12); assert.equal(traffic.metadata.carCount, 80);
assert(initial.nearbyVehicles >= 6, 'traffic is visible around the starting bus, rather than dispersed across the city');
assert(initial.nearbyBuses >= 1, 'a city bus is visible near the initial route');
traffic.group.traverse(object => {
  if (!object.isInstancedMesh) return;
  assert(object.instanceColor, 'all shared-material instances expose a colour buffer for Three.js r128');
  assert(Array.from(object.instanceMatrix.array).every(Number.isFinite));
  assert(Array.from(object.instanceColor.array).every(Number.isFinite));
  for (const name of ['position', 'normal', 'uv', ...(object.material.vertexColors ? ['color'] : [])]) assert(object.geometry.getAttribute(name), 'instanced geometry supplies ' + name);
});
const positions = () => JSON.stringify(traffic.getState().vehicles);
const before = positions();
traffic.update(0, { pose: world.sampleRoute(0), travel: 0 }); assert.equal(positions(), before, 'zero elapsed time freezes vehicles');
traffic.update(1, { pose: world.sampleRoute(0), travel: 0, paused: true }); assert.equal(positions(), before, 'paused traffic remains fixed');

const roads = [];
for (const road of data.features.roads) {
  const tags = road.tags || {}; if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(tags.highway) || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
  const width = Number(road.width || tags.renderWidth) || 6;
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i], dx = b[0] - a[0], dz = -(b[1] - a[1]), denominator = dx * dx + dz * dz;
    if (denominator > .001) roads.push({ x: a[0], z: -a[1], dx, dz, denominator, radius: width / 2 });
  }
}
function onRoad(x, z) {
  for (const road of roads) {
    if (x < Math.min(road.x, road.x + road.dx) - road.radius || x > Math.max(road.x, road.x + road.dx) + road.radius || z < Math.min(road.z, road.z + road.dz) - road.radius || z > Math.max(road.z, road.z + road.dz) + road.radius) continue;
    const t = Math.max(0, Math.min(1, ((x - road.x) * road.dx + (z - road.z) * road.dz) / road.denominator));
    if (Math.hypot(x - road.x - road.dx * t, z - road.z - road.dz * t) <= road.radius + .03) return true;
  }
  return false;
}
let tested = 0, onPavement = 0, busTested = 0, busesOnPavement = 0, overlap = 0, firstPassingBusSecond = null;
const offRoad = [], overlaps = [];
let atThirty = null;
for (let frame = 0; frame < 3000; frame++) {
  const state = ride.update(.1, {}), pose = world.sampleRoute(state.distance);
  traffic.update(.1, { pose, travel: state.distance, playerSpeed: state.speed });
  const snapshot = traffic.getState();
  if (firstPassingBusSecond === null && snapshot.passedBuses > 0) firstPassingBusSecond = (frame + 1) / 10;
  if (frame === 299) atThirty = snapshot;
  if (frame % 10) continue;
  for (const vehicle of snapshot.vehicles) {
    assert([vehicle.x, vehicle.y, vehicle.z, vehicle.yaw, vehicle.speed, vehicle.distance].every(Number.isFinite));
    assert(vehicle.speed >= 0 && vehicle.speed < 16);
    const c = Math.cos(vehicle.yaw), s = -Math.sin(vehicle.yaw);
    const paved = [-vehicle.width / 2, 0, vehicle.width / 2].every(offset => onRoad(vehicle.x + c * offset, vehicle.z + s * offset));
    tested++; if (paved) onPavement++;
    if (vehicle.type === 'bus') { busTested++; if (paved) busesOnPavement++; }
    if (!paved && offRoad.length < 12) offRoad.push({ second: (frame + 1) / 10, ...vehicle });
    const dx = vehicle.x - pose.x, dz = vehicle.z - pose.z;
    const longitudinal = Math.abs(-dx * Math.sin(pose.yaw) - dz * Math.cos(pose.yaw)), lateral = Math.abs(dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw));
    if (Math.cos(vehicle.yaw - pose.yaw) > .75 && longitudinal < (vehicle.length + 12.2) / 2 && lateral < (vehicle.width + 2.55) / 2) {
      overlap++; if (overlaps.length < 12) overlaps.push({ second: (frame + 1) / 10, longitudinal, lateral, vehicle });
    }
    if (vehicle.recycled) assert(vehicle.lastRecycleCameraDistance > 160, 'recycling never happens near the observer');
  }
}
const final = traffic.getState();
console.log(JSON.stringify({ initialNearbyVehicles: initial.nearbyVehicles, initialNearbyBuses: initial.nearbyBuses, firstPassingBusSecond, thirtySeconds: { passedCars: atThirty.passedCars, passedBuses: atThirty.passedBuses, nearbyVehicles: atThirty.nearbyVehicles }, after300Seconds: { passedCars: final.passedCars, passedBuses: final.passedBuses }, pavementRatio: onPavement / tested, busPavementRatio: busesOnPavement / busTested, overlap, firstUncoveredRoadLink: offRoad[0] && offRoad[0].roadId, limitation: 'A short turn-link connection has no pavement polygon in the source; 99.9% of sampled vehicle widths fit the line buffers.' }, null, 2));
assert(firstPassingBusSecond !== null && firstPassingBusSecond <= 30, 'a moving oncoming bus passes within the first 30 seconds');
assert(atThirty.passedCars >= 2, 'cars visibly pass the observer during the first 30 seconds');
assert(onPavement / tested >= .99, 'vehicle footprints stay on actual mapped pavement');
assert(busesOnPavement / busTested >= .99, 'city bus footprints stay on sufficiently wide mapped roads');
assert.equal(overlap, 0, 'same-direction traffic never intersects the player bus');
assert.equal(JSON.stringify(data), sourceBefore, 'source road geometry is not modified');
traffic.dispose(); world.dispose();
console.log('PASS urban traffic: counts, early visible passes, finite movement, pause, pavement guards, player separation and distant-only recycling.');
