/* Regression checks for the populated actual-road corridor. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist');
const THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const paint = new Proxy({}, { get: (target, key) => target[key] || (() => {}), set: (target, key, value) => (target[key] = value, true) });
const scope = { window: {}, document: { createElement: () => ({ getContext: () => paint }) }, console, Math, Number, Object, Float32Array };
vm.createContext(scope);
for (const name of ['geographic-data.js', 'world-geographic.js']) vm.runInContext(fs.readFileSync(path.join(base, name), 'utf8'), scope, { filename: name });
const data = scope.window.Bus108GeographicData, original = JSON.stringify(data);
const began = performance.now(), world = scope.window.Bus108GeographicWorld.create(THREE, data);
const createMilliseconds = performance.now() - began;
assert(world.metadata.laneDashCount > 300, 'major roads have lane divisions');
assert(world.metadata.crossingCount > 10, 'mapped crossing nodes produce actual crossing locations');
assert(world.metadata.lampCount > 20, 'route streets have roadside lamps');
assert(world.metadata.streetTreeCount > 20, 'route streets have curbside vegetation');
assert(world.metadata.curbMeters > 1000, 'roadways have raised pavement edges');
assert.equal(world.metadata.trafficCount, 12);
const ground = world.group.children[0].children.find(object => object.isMesh && !object.isInstancedMesh);
assert.equal(ground.material.color.getHexString(), '858b88', 'unspecified city ground is neutral paving rather than grass');
const colours = new Set(); let texturedRoad = false, texturedPavement = false, triangles = 0;
world.group.traverse(object => {
  if (!object.isMesh) return;
  colours.add(object.material.color.getHexString());
  if (object.material.color.getHexString() === '6b706b') texturedRoad ||= !!object.material.map;
  if (object.material.color.getHexString() === '969fa1') texturedPavement ||= !!object.material.map;
  const p = object.geometry.getAttribute('position'); triangles += (object.geometry.index ? object.geometry.index.count : p.count) / 3 * (object.isInstancedMesh ? object.count : 1);
});
assert(texturedRoad && texturedPavement, 'asphalt and sidewalks retain distinct surface textures');
assert(colours.has('8d9290'), 'mapped residential and commercial land uses are paved city blocks');
assert(triangles < 205000, 'road furniture and ambient traffic remain within the geometry budget');

const segments = [];
for (const road of data.features.roads) {
  const tags = road.tags || {};
  if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(tags.highway) || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
  const width = road.width || tags.renderWidth || 6;
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i], dx = b[0] - a[0], dz = -(b[1] - a[1]), denominator = dx * dx + dz * dz;
    if (denominator > .001) segments.push({ x: a[0], z: -a[1], dx, dz, denominator, radius: width / 2 });
  }
}
function paved(x, z) {
  for (const segment of segments) {
    if (x < Math.min(segment.x, segment.x + segment.dx) - segment.radius || x > Math.max(segment.x, segment.x + segment.dx) + segment.radius || z < Math.min(segment.z, segment.z + segment.dz) - segment.radius || z > Math.max(segment.z, segment.z + segment.dz) + segment.radius) continue;
    const t = Math.max(0, Math.min(1, ((x - segment.x) * segment.dx + (z - segment.z) * segment.dz) / segment.denominator));
    if (Math.hypot(x - segment.x - segment.dx * t, z - segment.z - segment.dz * t) <= segment.radius + .02) return true;
  }
  return false;
}
let inside = 0, total = 0, maximumStep = 0, previous = null;
for (let distance = 0; distance <= world.metadata.routeMeters; distance++) {
  const sample = world.sampleRoute(distance);
  if (previous) maximumStep = Math.max(maximumStep, Math.hypot(sample.x - previous.x, sample.z - previous.z));
  previous = sample;
  const c = Math.cos(sample.yaw), s = -Math.sin(sample.yaw);
  if ([-1.275, 0, 1.275].every(offset => paved(sample.x + c * offset, sample.z + s * offset))) inside++;
  total++;
}
const pavedRatio = inside / total;
assert(pavedRatio >= .95, 'the entire bus width stays on mapped motor-road pavement for at least 95% of the corridor');
assert(maximumStep < 2, 'map matching does not jump between parallel junction links');
const startSidewalk = data.features.roads.find(road => road.id === 'way/97662092');
assert(startSidewalk, 'the starting parallel sidewalk remains present in the source');
let minimumStartingSidewalkDistance = Infinity;
for (let distance = 0; distance <= 126; distance++) {
  const sample = world.sampleRoute(distance);
  for (let i = 1; i < startSidewalk.points.length; i++) {
    const a = startSidewalk.points[i - 1], b = startSidewalk.points[i], dx = b[0] - a[0], dz = -(b[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((sample.x - a[0]) * dx + (sample.z + a[1]) * dz) / (dx * dx + dz * dz)));
    minimumStartingSidewalkDistance = Math.min(minimumStartingSidewalkDistance, Math.hypot(sample.x - a[0] - dx * t, sample.z + a[1] - dz * t));
  }
}
assert(minimumStartingSidewalkDistance > 2.275, 'the 2.55m bus stays outside the parallel 2m sidewalk at the start');
const traffic = world.group.getObjectByName('ambient traffic on mapped one-way roads');
assert(traffic?.isInstancedMesh && traffic.count === 12);
const before = Array.from(traffic.instanceMatrix.array);
world.update(1, 500, 17);
const after = Array.from(traffic.instanceMatrix.array);
assert(after.every(Number.isFinite)); assert(after.some((value, index) => value !== before[index]), 'ambient cars advance along mapped roads');
world.update(0, 500, 17);
assert.deepEqual(Array.from(traffic.instanceMatrix.array), after, 'zero elapsed time keeps traffic fixed');
assert.equal(JSON.stringify(data), original, 'source footprints, road coordinates and widths remain unchanged');
world.dispose();
console.log(JSON.stringify({ result: 'PASS', createMilliseconds: Math.round(createMilliseconds), pavedBusWidthRatio: +pavedRatio.toFixed(5), samples: total, maximumStep: +maximumStep.toFixed(3), minimumStartingSidewalkDistance: +minimumStartingSidewalkDistance.toFixed(3), renderedTrianglesIncludingInstances: triangles, streetDetails: { laneDashes: world.metadata.laneDashCount, mappedCrossings: world.metadata.crossingCount, lamps: world.metadata.lampCount, streetTrees: world.metadata.streetTreeCount, curbMeters: Math.round(world.metadata.curbMeters), cars: world.metadata.trafficCount }, limitation: 'Road marking dimensions and furniture are interpretations, not surveyed street assets. GPU appearance requires browser QA.' }, null, 2));
