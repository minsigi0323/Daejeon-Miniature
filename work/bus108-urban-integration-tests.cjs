/* Real Three.js city layer integration; visual output is checked in the browser. */
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = __dirname + '/bus108/dist/';
const THREE = require(base + 'vendor/three-r128.min.js');
const paint = new Proxy({}, {
  get(target, name) {
    if (name === 'measureText') return () => ({ width: 90 });
    if (/Gradient$/.test(name)) return () => ({ addColorStop() {} });
    return target[name] || (() => {});
  },
  set(target, name, value) { target[name] = value; return true; }
});
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const file of ['geographic-data.js', 'world-geographic.js', 'urban-traffic.js', 'roadworks.js', 'urban-frontage.js']) vm.runInContext(fs.readFileSync(base + file, 'utf8'), scope, { filename: file });
const data = scope.window.Bus108GeographicData, original = JSON.stringify(data);
const world = scope.window.Bus108GeographicWorld.create(THREE, data, { ambientTraffic: false });
assert.equal(world.metadata.trafficCount, 0, 'the earlier sparse traffic is disabled when the new flow is active');
const works = scope.window.Bus108Roadworks.create(THREE, data, { sampleRoute: world.sampleRoute });
const zones = works.getZones();
const frontage = scope.window.Bus108UrbanFrontage.create(THREE, data, { sampleRoute: world.sampleRoute, excludeZones: zones });
const traffic = scope.window.Bus108UrbanTraffic.create(THREE, data, { sampleRoute: world.sampleRoute, constructionZones: zones });
world.geographicRoot.add(works.group, frontage.group, traffic.group);
const scene = new THREE.Scene(); scene.add(world.group);
let triangles = 0, meshes = 0; const instancedMaterials = new Map();
scene.traverse(object => {
  if (!object.isMesh) return;
  meshes++;
  const positions = object.geometry.getAttribute('position'); assert(positions && positions.count);
  for (const value of positions.array) assert(Number.isFinite(value), 'city geometry remains finite');
  triangles += (object.geometry.index ? object.geometry.index.count : positions.count) / 3 * (object.isInstancedMesh ? object.count : 1);
  if (object.isInstancedMesh) {
    assert(object.instanceMatrix && object.instanceMatrix.count >= object.count);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!instancedMaterials.has(material)) instancedMaterials.set(material, new Set());
      instancedMaterials.get(material).add(!!object.instanceColor);
    }
  }
});
for (const flags of instancedMaterials.values()) assert.equal(flags.size, 1, 'shared r128 instance materials use one consistent instance-color layout');
assert(triangles < 400000 && meshes < 3500, 'all city layers fit the ambient scene geometry budget');
assert.equal(zones.length, 3); assert(frontage.metadata.supplementalBuildingCount > 20);
for (const building of frontage.getState().buildings) {
  const b = building.bounds;
  for (const zone of zones) {
    const z = zone.bounds;
    assert(!(b.minX <= z.maxX + 2 && b.maxX >= z.minX - 2 && -b.maxY <= z.maxZ + 2 && -b.minY >= z.minZ - 2), 'new buildings preserve every active worksite boundary');
  }
}
let initial = null;
for (let step = 0; step <= 1200; step++) {
  const travel = Math.min(2080, step * .05 * 6.1), dt = step ? .05 : 0;
  const frame = { pose: world.sampleRoute(travel), travel, playerSpeed: 6.1, paused: false, hour: 17, constructionZones: zones };
  world.update(dt, travel, 17); works.update(dt, frame); frontage.update(dt, frame); traffic.update(dt, frame);
  if (!step) initial = traffic.getState();
}
const final = traffic.getState();
assert.equal(final.vehicleCount, 56); assert(final.vehicles.filter(vehicle => /bus/.test(vehicle.type)).length >= 6);
assert(initial.nearbyVehicles >= 3 && initial.nearbyBuses >= 1, 'a seated passenger has nearby traffic from the beginning');
assert(final.vehicles.some((vehicle, index) => Math.hypot(vehicle.x - initial.vehicles[index].x, vehicle.z - initial.vehicles[index].z) > 10), 'vehicles actually traverse the street');
const stopped = JSON.stringify(traffic.getState().vehicles);
traffic.update(0, { pose: world.sampleRoute(366), travel: 366, playerSpeed: 0, paused: true, constructionZones: zones });
assert.equal(JSON.stringify(traffic.getState().vehicles), stopped, 'pausing does not advance the vehicle pool');
assert.equal(JSON.stringify(data), original, 'city interpretation layers do not rewrite public geographic source data');
traffic.dispose(); works.dispose(); frontage.dispose(); world.dispose();
console.log(JSON.stringify({ result: 'PASS', triangles, meshes, carsAndBuses: final.vehicleCount, initiallyNearbyVehicles: initial.nearbyVehicles, initiallyNearbyBuses: initial.nearbyBuses, workZones: zones.length, supplementalBuildings: frontage.metadata.supplementalBuildingCount, actualBuildingFrontages: frontage.metadata.actualFrontageCount, checks: ['one shared local coordinate system', 'legacy traffic disabled', 'r128 instance attribute compatibility', 'visible nearby vehicle population', 'traffic movement and pause', 'worksite and frontage separation', 'source immutability', 'resource disposal'], limitation: 'Canvas is stubbed; appearance and frame performance require browser verification.' }, null, 2));
