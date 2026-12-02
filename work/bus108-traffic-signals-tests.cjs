const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, 'bus108/dist');
const THREE = require(path.join(base, 'vendor/three-r128.min.js'));
const scope = { window: {}, console }; vm.createContext(scope);
vm.runInContext(fs.readFileSync(path.join(base, 'traffic-signals.js'), 'utf8'), scope);
const data = {
  route: { points: [[0,0],[0,100],[0,200],[0,300]], length: 300, stops: [] },
  features: {
    roads: [
      { id: 'main', points: [[0,0],[0,100],[0,200],[0,300]], width: 13, tags: { highway: 'primary', lanes: '4' } },
      { id: 'cross', points: [[-100,100],[0,100],[100,100]], width: 10, tags: { highway: 'secondary' } }
    ],
    trafficSignals: [{ id: 'actual-signal-a', point: [0,100], tags: { highway: 'traffic_signals' } },{ id: 'actual-signal-b', point: [0,108], tags: { highway: 'traffic_signals' } }]
  }
};
const people = [];
function personFactory() { const p = { group: new THREE.Group(), updates:[], update(frame) { assert.equal(typeof frame, 'object'); assert(['standing','walking'].includes(frame.pose)); p.updates.push(frame); }, dispose() { p.disposed = true; } }; people.push(p); return p; }
const original = JSON.stringify(data);
const signals = scope.window.Bus108TrafficSignals.create(THREE, data, {
  synchronised: true, phaseOffset: 0,
  sampleRoute: distance => ({ x: 3.2, z: -distance, yaw: 0, roadWidth: 13 }), createPerson: personFactory
});
assert.equal(signals.metadata.stationCount, 1, 'several mapped signal heads at one junction share one cycle');
assert.equal(signals.metadata.controlledJunctions, 1);
assert.equal(signals.metadata.vehicleHeads, 4);
assert.equal(signals.metadata.pedestrianHeads, 8);
assert.equal(signals.getState().signals[0].source, 'mapped-signal');
assert.equal(signals.metadata.crossingPedestrians, 1);
let phaseCoverage = new Set(), walkEntries = 0, crossingDuringGreen = 0;
let previousWalking = false;
for (let i = 0; i < 2300; i++) {
  signals.update(.1, 65);
  const s = signals.getState().signals[0], state = s.state;
  phaseCoverage.add(state.main + '/' + state.cross + '/' + state.pedestrian);
  assert(!(state.main === 'green' && state.cross === 'green'), 'conflicting vehicle axes cannot both be green');
  if (state.pedestrian !== 'red') assert.equal(state.main + state.cross, 'redred', 'pedestrian walk and clearance hold every vehicle red');
  if (s.pedestrians[0].walking && !previousWalking) { walkEntries++; assert.equal(state.pedestrian, 'green', 'pedestrians enter only on solid walk green'); }
  previousWalking = s.pedestrians[0].walking;
  if (s.pedestrians[0].walking) { crossingDuringGreen++; assert.equal(state.main + state.cross, 'redred', 'vehicles remain stopped throughout the entire pedestrian traverse'); }
  for (const object of signals.group.children) object.traverse(mesh => {
    if (!mesh.isInstancedMesh) return;
    const matrix = new THREE.Matrix4();
    for (let j = 0; j < mesh.count; j++) { mesh.getMatrixAt(j, matrix); assert(matrix.elements.every(Number.isFinite)); }
    if (mesh.name === 'exclusive red amber green vehicle lamps') {
      const color = new THREE.Color();
      for (let head = 0; head < mesh.count; head += 3) {
        let bright = 0;
        for (let lamp = 0; lamp < 3; lamp++) { mesh.getColorAt(head + lamp, color); if (color.getHexString() !== '203038') bright++; }
        assert.equal(bright, 1, 'every rendered vehicle head lights exactly one lamp');
      }
    }
  });
}
assert(walkEntries >= 2); assert(crossingDuringGreen > 30);
assert(people[0].updates.some(f => f.pose === 'walking' && f.speed > 0), 'walking uses the production person animation API');
assert([...phaseCoverage].some(p => p.startsWith('amber/')));
assert([...phaseCoverage].some(p => p.includes('/green/red')));
assert([...phaseCoverage].some(p => p.endsWith('/flashing')));
// Create a deterministic red snapshot at t=40: the cross direction is green.
const red = scope.window.Bus108TrafficSignals.create(THREE, data, { synchronised: true, phaseOffset: 40, sampleRoute: d => ({ x:3.2,z:-d,yaw:0,roadWidth:13 }) });
const station = red.getState().signals[0], stopLine = station.stopLineDistance;
const bus = red.getControl(stopLine - 20, 7, { vehicleLength: 10.8 });
assert.equal(bus.state, 'red'); assert(bus.mustStop);
assert.equal(bus.stopDistance, stopLine - 5.4, 'player centre stop limit accounts for bus front bumper');
const paintedLine = red.group.children[0].children.find(m => m.name === 'controlled crosswalks and exact stop lines');
const paintedMatrix = new THREE.Matrix4(); paintedLine.getMatrixAt(0, paintedMatrix);
assert(Math.abs(paintedMatrix.elements[14] - (-bus.stopDistance - 5.4)) < .00001, 'the rendered stop line and the bus front bumper use the same exact position');
assert(Math.abs(bus.distanceToStopLine - 14.6) < .0001);
assert.equal(red.getControl(bus.stopDistance, 0).speedLimit, 0, 'a red signal can demand exactly zero speed');
assert.equal(red.getControl(stopLine + 1, 7).mustStop, false, 'already-entered vehicles clear the junction');
const car = red.vehicleControl(3.2, -70, 0, 8, { vehicleLength: 4.5 });
assert.equal(car.state, 'red'); assert(car.mustStop);
assert.equal(car.distanceToStopLine, 100 - 70 - station.setback - 2.25);
const opposite = red.vehicleControl(-3.2, -130, Math.PI, 8, { vehicleLength: 4.5 });
assert.equal(opposite.state, 'red'); assert(opposite.mustStop, 'opposing main approach uses the same red state');
assert.equal(red.vehicleControl(3.2, -110, 0, 8).mustStop, false, 'cars inside the junction are never frozen by a fresh red');
assert.equal(red.vehicleControl(23, -70, 0, 8).mustStop, false, 'an unrelated parallel road is not controlled by a nearby signal');
assert.equal(red.vehicleControl(3.2, -70, 0, 8, {roadLayer:-1}).mustStop, false, 'a surface signal never stops an underground vehicle at the same map position');
assert.equal(red.vehicleControl(-30, -103, -Math.PI / 2, 8).mustStop, false, 'perpendicular green traffic is allowed');
// Verify a complete integration with acceleration, stopping and exact advance
// caps. This is the contract used by both production motion controllers.
let distance = 20, speed = 8, stopped = 0, crossed = false;
for (let i = 0; i < 1400; i++) {
  red.update(.05, distance); const c = red.getControl(distance, speed);
  const desired = Math.min(8, c.speedLimit);
  speed += Math.max(-1.2 * .05, Math.min(.72 * .05, desired - speed));
  const maxAdvance = c.mustStop ? Math.max(0, c.stopDistance - distance) : Infinity;
  distance += Math.min(Math.max(0, speed) * .05, maxAdvance);
  if (c.mustStop && maxAdvance <= .001) { speed = 0; stopped++; assert(distance <= c.stopDistance + 1e-9); }
  if (distance > 120) { crossed = true; break; }
}
assert(stopped > 50, 'bus waits through red and pedestrian clearance'); assert(crossed, 'the next green releases the waiting bus');
const mixedData = JSON.parse(JSON.stringify(data));
mixedData.route.points = [[0,0],[0,100],[0,300],[0,450]]; mixedData.route.length = 450;
mixedData.features.roads[0].points = mixedData.route.points;
mixedData.features.roads.push({ id:'unannotated-arterial-crossing',width:10,points:[[-100,300],[0,300],[100,300]],tags:{highway:'secondary'} });
const mixed = scope.window.Bus108TrafficSignals.create(THREE,mixedData,{synchronised:true});
assert.equal(mixed.metadata.mappedStations,1);
assert.equal(mixed.metadata.estimatedStations,1, 'a mapped site elsewhere does not suppress infrastructure at an unannotated major junction');
assert.equal(mixed.getState().signals.find(s=>s.source==='estimated-regulation').distance,300);
mixed.dispose();
const underpass = scope.window.Bus108TrafficSignals.create(THREE,data,{sampleRoute:d=>({x:3.2,z:-d,yaw:0,roadWidth:13,roadLayer:-1,tunnel:true})});
assert.equal(underpass.metadata.stationCount,0,'a route passing under a mapped surface junction does not gain an underground signal');
underpass.dispose();
assert.equal(JSON.stringify(data), original, 'source data remains immutable');
signals.dispose(); red.dispose(); assert(people.every(p => p.disposed));
console.log(JSON.stringify({ result:'PASS',checks: ['mapped signal deduplication','exclusive vehicle phases','exclusive pedestrian walk and clearance','pedestrian entry and complete traverse','bus and car front bumper stop lines','opposing approach direction','parallel-road exclusion','red wait and next-green release','finite rendered signal matrices','resource disposal'],walkEntries,crossingDuringGreen,phaseCoverage:[...phaseCoverage],metadata:signals.metadata }, null,2));
