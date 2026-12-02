/* Pedestrian source-path safety, early seated-camera visibility and ownership. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist'), THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const paint = new Proxy({}, { get: (o, k) => o[k] || (() => {}), set: (o, k, v) => (o[k] = v, true) });
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array, Map, Set };
vm.createContext(scope);
for (const file of ['geographic-data.js', 'world-geographic.js', 'route-ride.js', 'people-model.js', 'street-pedestrians.js', 'bus.js']) vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), scope, { filename: file });
const data = scope.window.Bus108GeographicData, original = JSON.stringify(data), world = scope.window.Bus108GeographicWorld.create(THREE, data, { ambientTraffic: false });
const street = scope.window.Bus108StreetPedestrians.create(THREE, data, { sampleRoute: world.sampleRoute }), ride = scope.window.Bus108Ride.create(data);
const state0 = street.getState(); assert.equal(state0.metadata.personCount, 56); assert.equal(state0.metadata.walkerCount, 44); assert.equal(state0.metadata.waitingCount, 12); assert(state0.visiblePeople >= 10);
const sources = new Map(data.features.roads.map(road => [road.id, road]));
const polygons = data.features.buildings.map(building => building.rings);
const water = data.features.areas.filter(area => area.kind === 'water' || area.tags.natural === 'water' || area.tags.waterway === 'riverbank').map(area => area.rings);
const motorRoads = data.features.roads.filter(road => !['footway', 'path', 'pedestrian', 'cycleway', 'steps'].includes(road.tags.highway) && road.tags.tunnel !== 'yes' && !(Number(road.tags.layer) < 0));
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > -p[2]) !== (b[1] > -p[2]) && p[0] < (b[0] - a[0]) * (-p[2] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside; }
  return inside;
}
const inPolygon = (p, rings) => inRing(p, rings[0]) && !rings.slice(1).some(ring => inRing(p, ring));
function distanceToPath(p, road) {
  let distance = Infinity;
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i], dx = b[0] - a[0], dz = -(b[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[2] + a[1]) * dz) / (dx * dx + dz * dz || 1)));
    distance = Math.min(distance, Math.hypot(p[0] - a[0] - dx * t, p[2] + a[1] - dz * t));
  }
  return distance;
}
const before = JSON.stringify(street.getState().actors); street.update(0, { pose: world.sampleRoute(0) }); assert.equal(JSON.stringify(street.getState().actors), before);
street.update(.1, { pose: world.sampleRoute(0), paused: true }); assert.equal(JSON.stringify(street.getState().actors), before);
const camera = new THREE.PerspectiveCamera(68, 663 / 720, .035, 750); camera.position.set(-.94, 1.5, 3.43); camera.rotation.set(-.04, Math.PI / 2, 0, 'YXZ'); camera.updateMatrixWorld(true);
const cabin = scope.window.Bus108Model.create(THREE); cabin.group.updateMatrixWorld(true); const ray = new THREE.Raycaster();
let visibleFrames = 0, maxVisiblePeople = 0, pathSamples = 0, maximumStep = 0, previous = new Map(state0.actors.map(actor => [actor.id, actor.point]));
for (let frame = 0; frame < 1800; frame++) {
  const rideState = ride.update(.1, {}), observer = world.sampleRoute(rideState.distance); street.update(.1, { pose: observer, travel: rideState.distance }); const state = street.getState();
  let frameVisible = 0;
  for (const actor of state.actors) {
    assert(actor.point.every(Number.isFinite)); const old = previous.get(actor.id); maximumStep = Math.max(maximumStep, Math.hypot(actor.point[0] - old[0], actor.point[2] - old[2])); previous.set(actor.id, actor.point);
    if (frame % 10 === 0) {
      const road = sources.get(actor.sourcePathId); assert(road && ['footway', 'path', 'pedestrian', 'cycleway'].includes(road.tags.highway)); assert.notEqual(road.tags.footway, 'crossing'); assert(road.tags.tunnel !== 'yes' && !(Number(road.tags.layer) < 0));
      assert(distanceToPath(actor.point, road) < .025, 'people remain on the original mapped path centreline');
      assert(!polygons.some(rings => inPolygon(actor.point, rings)), 'people do not walk inside buildings');
      if (road.tags.bridge !== 'yes') assert(!water.some(rings => inPolygon(actor.point, rings)), 'people do not walk on water without a mapped bridge'); pathSamples++;
      if (road.tags.footway !== 'sidewalk') {
        assert(!motorRoads.some(motor => (Number(motor.tags.layer) || 0) === (Number(road.tags.layer) || 0) && distanceToPath(actor.point, motor) < Number(motor.width || motor.tags.renderWidth || 2) / 2 - .15), 'park/generic paths do not send pedestrians into a same-level carriageway');
      }
    }
    if (frame >= 300 || !actor.visible) continue;
    const dx = actor.point[0] - observer.x, dz = actor.point[2] - observer.z, c = Math.cos(observer.yaw), s = Math.sin(observer.yaw);
    const feet = new THREE.Vector3(c * dx - s * dz, actor.point[1] - .28, s * dx + c * dz), head = feet.clone().add(new THREE.Vector3(0, 1.7, 0)), torso = feet.clone().add(new THREE.Vector3(0, 1.2, 0));
    if (torso.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) continue;
    const ndc = torso.clone().project(camera), pixelHeight = Math.abs(head.clone().project(camera).y - feet.clone().project(camera).y) * 360;
    if (Math.abs(ndc.x) > .95 || Math.abs(ndc.y) > .95 || pixelHeight < 18 || feet.length() > 65) continue;
    const direction = torso.clone().sub(camera.position), distance = direction.length(); ray.set(camera.position, direction.normalize()); ray.far = distance;
    if (!ray.intersectObject(cabin.group, true).some(hit => !hit.object.material.transparent)) frameVisible++;
  }
  if (frame < 300) { if (frameVisible) visibleFrames++; maxVisiblePeople = Math.max(maxVisiblePeople, frameVisible); }
}
assert(maximumStep < .14, 'path endpoints use continuous turnarounds rather than teleporting');
assert(visibleFrames >= 100 && maxVisiblePeople >= 2, 'nearby people are clearly present in the initial seated left-window view');
const platforms = street.getStopPlatforms(); assert.deepEqual(Array.from(platforms, platform => platform.boardingAllowed), [true, false, false, true]);
assert.equal(street.takeWaiting('45290', 3).length, 0, 'unsafe curb alignment cannot claim people for a road crossing');
assert.equal(street.takeWaiting('42680', 3).length, 0, 'a second unsafe curb remains blocked at the API boundary');
assert.equal(street.takeWaiting(0, 0).length, 0); const taken = street.takeWaiting('32770', 3); assert.equal(taken.length, 3); assert.equal(new Set(taken.map(actor => actor.id)).size, 3);
assert(street.getState().actors.filter(actor => taken.some(item => item.id === actor.id)).every(actor => actor.claimed && !actor.visible)); assert.equal(street.takeWaiting('32770', 3).length, 0);
street.returnWaiting(0, taken); assert(street.getState().actors.filter(actor => taken.some(item => item.id === actor.id)).every(actor => !actor.claimed));
assert.equal(JSON.stringify(data), original);
console.log(JSON.stringify({ result: 'PASS', people: state0.metadata.personCount, initialNearbyPeople: state0.visiblePeople, verifiedSourcePathSamples: pathSamples, maximumStep: +maximumStep.toFixed(3), visibleSecondsWithinFirst30: visibleFrames / 10, maximumPeopleVisibleInWindow: maxVisiblePeople, platforms: platforms.map(p => ({ name: p.name, pathToDoor: +p.accessDistance.toFixed(2), boardingAllowed: p.boardingAllowed })), checks: ['original walking-path alignment', 'no building/water intrusion', 'continuous turning', 'seated-camera visibility and cabin occlusion', 'zero-dt/pause freeze', 'waiting-person claim/return identity'], limitation: 'Explicit mapped sidewalks take priority where estimated road-width buffers overlap them. Two stops need curb alignment before boarding is enabled.' }, null, 2));
street.dispose(); world.dispose();
