/* Actual seat/FOV projection and cabin occlusion, rather than distance alone. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist'), THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const paint = new Proxy({}, { get: (o, k) => o[k] || (() => {}), set: (o, k, v) => (o[k] = v, true) });
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const file of ['geographic-data.js', 'world-geographic.js', 'route-ride.js', 'urban-traffic.js', 'bus.js']) vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), scope, { filename: file });
const data = scope.window.Bus108GeographicData, world = scope.window.Bus108GeographicWorld.create(THREE, data, { ambientTraffic: false });
const traffic = scope.window.Bus108UrbanTraffic.create(THREE, data, { sampleRoute: world.sampleRoute }), ride = scope.window.Bus108Ride.create(data);
const cabin = scope.window.Bus108Model.create(THREE); cabin.group.updateMatrixWorld(true);
const camera = new THREE.PerspectiveCamera(68, 663 / 720, .035, 750); camera.position.set(-.94, 1.5, 3.43); camera.rotation.set(-.04, Math.PI / 2, 0, 'YXZ'); camera.updateMatrixWorld(true);
const vertical = new THREE.Vector3(0, 1, 0), ray = new THREE.Raycaster();
function project(vehicle, player) {
  const dx = vehicle.x - player.x, dz = vehicle.z - player.z, c = Math.cos(player.yaw), s = Math.sin(player.yaw);
  const center = new THREE.Vector3(c * dx - s * dz, vehicle.y - .28, s * dx + c * dz), yaw = vehicle.yaw - player.yaw;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, front = 0;
  for (const x of [-1, 1]) for (const y of [0, 3.0]) for (const z of [-1, 1]) {
    const point = new THREE.Vector3(x * vehicle.width / 2, y, z * vehicle.length / 2).applyAxisAngle(vertical, yaw).add(center);
    if (point.clone().applyMatrix4(camera.matrixWorldInverse).z > -.035) continue;
    point.project(camera); front++; minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x); minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
  }
  const pixelWidth = Math.max(0, Math.min(1, maxX) - Math.max(-1, minX)) * 663 / 2;
  const pixelHeight = Math.max(0, Math.min(1, maxY) - Math.max(-1, minY)) * 720 / 2;
  let unobstructedWindowRay = false;
  for (const height of [1.5, 1.9, 2.2]) for (const depth of [-5.7, -3.5, 0, 3.5, 5.7]) {
    const target = new THREE.Vector3(0, height, depth).applyAxisAngle(vertical, yaw).add(center), ndc = target.clone().project(camera);
    if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || target.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) continue;
    const direction = target.clone().sub(camera.position), distance = direction.length(); ray.set(camera.position, direction.normalize()); ray.far = distance;
    const opaque = ray.intersectObject(cabin.group, true).filter(hit => !hit.object.material.transparent);
    if (!opaque.length) unobstructedWindowRay = true;
  }
  return { id: vehicle.id, track: vehicle.track, localX: center.x, localZ: center.z, height: center.y, projected: !!front && pixelWidth >= 60 && pixelHeight >= 60, unobstructedWindowRay, pixelWidth, pixelHeight, fullFrame: !!front && pixelWidth >= 663 * .98 && pixelHeight >= 720 * .98 };
}
let visibleFrames = 0, maximumStreak = 0, streak = 0, maximumFullFrameStreak = 0, fullFrameStreak = 0, nearestOncomingPass = null;
const atEleven = [];
for (let frame = 0; frame < 300; frame++) {
  const state = ride.update(.1, {}), pose = world.sampleRoute(state.distance); traffic.update(.1, { pose, travel: state.distance, playerSpeed: state.speed });
  const snapshot = traffic.getState(), projections = snapshot.vehicles.filter(vehicle => vehicle.type === 'bus').map(vehicle => project(vehicle, pose));
  const nearbyVisible = projections.filter(vehicle => vehicle.projected && vehicle.unobstructedWindowRay && Math.abs(vehicle.localX) <= 15 && Math.abs(vehicle.height) < .5);
  if (nearbyVisible.length) { visibleFrames++; maximumStreak = Math.max(maximumStreak, ++streak); } else streak = 0;
  if (nearbyVisible.some(vehicle => vehicle.fullFrame)) maximumFullFrameStreak = Math.max(maximumFullFrameStreak, ++fullFrameStreak); else fullFrameStreak = 0;
  if (frame === 109) atEleven.push(...projections.map(p => ({ id: p.id, track: p.track, localX: +p.localX.toFixed(2), localZ: +p.localZ.toFixed(2), projected: p.projected, windowClear: p.unobstructedWindowRay, pixels: [Math.round(p.pixelWidth), Math.round(p.pixelHeight)] })));
  if (snapshot.lastBusPass && !nearestOncomingPass) nearestOncomingPass = snapshot.lastBusPass;
}
assert(nearestOncomingPass && nearestOncomingPass.second <= 30 && Math.abs(nearestOncomingPass.localX) <= 15 && nearestOncomingPass.sameGrade, 'an oncoming bus passes within 15m on the same grade during the first 30 seconds');
assert(visibleFrames >= 40, 'a nearby bus is observable for at least four seconds during the first 30 seconds');
assert(maximumStreak >= 20, 'the adjacent bus remains observable for two continuous seconds');
assert(maximumFullFrameStreak < 20, 'a bus never blocks the full window for two continuous seconds');
console.log(JSON.stringify({ result: 'PASS', camera: { eye: camera.position.toArray(), yaw: Math.PI / 2, verticalFOV: 68, aspect: 663 / 720 }, visibleSecondsWithinFirst30: visibleFrames / 10, longestContinuousVisibleSeconds: maximumStreak / 10, longestFullWindowObstructionSeconds: maximumFullFrameStreak / 10, nearestOncomingPass, busProjectionsAt11Seconds: atEleven, checks: ['actual seated-camera projection', '60px minimum bus footprint', 'unobstructed rays through cabin window', 'same-height within 15m', 'early oncoming pass', 'scenery remains open during adjacent bus pass'] }, null, 2));
traffic.dispose(); world.dispose();
