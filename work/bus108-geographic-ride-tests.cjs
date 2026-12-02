/* Independent source-coordinate and route playback regression checks. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const base = path.join(__dirname, 'bus108/dist');
const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'realcity-data/route/route108-selected.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(base, 'data/geographic-data.json'), 'utf8'));
const scope = { window: {} };
vm.createContext(scope);
vm.runInContext(fs.readFileSync(path.join(base, 'geographic-data.js'), 'utf8'), scope, { filename: 'geographic-data.js' });
vm.runInContext(fs.readFileSync(path.join(base, 'route-ride.js'), 'utf8'), scope, { filename: 'route-ride.js' });
const create = () => scope.window.Bus108Ride.create(data);
const clone = value => JSON.parse(JSON.stringify(value));
const results = [];
let maxCoordinateRoundError = 0;

function test(name, run) {
  try { run(); results.push({ name, result: 'PASS' }); }
  catch (error) { results.push({ name, result: 'FAIL', message: error.message }); }
}

function stableState(state) {
  return clone(Object.fromEntries(['distance', 'speed', 'phase', 'nextStopIndex', 'remainingToStop', 'dwell', 'fade', 'requested', 'lap'].map(k => [k, state[k]])));
}

function bounds(state) {
  for (const k of ['distance', 'speed', 'length', 'dwell', 'fade']) assert(Number.isFinite(state[k]), 'finite ' + k);
  assert(state.distance >= -1e-9 && state.distance <= state.length + 1e-6, 'distance remains within measured extract');
  assert(state.speed >= -1e-9 && state.speed <= 8.3 + 1e-9, 'speed stays between 0 and 8.3m/s');
  assert(state.dwell >= 0 && state.dwell <= 7, 'dwell remains between 0 and 7 seconds');
  assert(state.fade >= 0 && state.fade <= 1, 'transition opacity remains bounded');
}

function until(ride, predicate, dt = 0.05, maxSeconds = 500) {
  for (let elapsed = 0; elapsed <= maxSeconds; elapsed += dt) {
    const state = ride.update(dt, {}); bounds(state);
    if (predicate(state)) return state;
  }
  assert.fail('Expected playback state was not reached within ' + maxSeconds + ' seconds');
}

test('Browser snapshot and downloadable JSON are identical', () => {
  assert.deepEqual(clone(scope.window.Bus108GeographicData), data);
});

test('Origin and all route coordinates agree with acquired official extract within 1mm', () => {
  assert.deepEqual(data.origin, original.originWgs84);
  assert.equal(data.route.points.length, original.pointsMeters.length);
  for (let i = 0; i < data.route.points.length; i++) {
    const actual = data.route.points[i], expected = original.pointsMeters[i];
    const error = Math.hypot(actual[0] - expected[0], actual[1] - expected[1]);
    maxCoordinateRoundError = Math.max(maxCoordinateRoundError, error);
    assert(error < 0.001, 'route point ' + i + ' rounding error is below 1mm');
  }
  assert.equal(data.route.length, original.length);
  assert(Math.abs(create().getState().length - 2084.0787414480615) < 0.01, 'measured route length remains 2084.08m');
});

test('Four stop names, IDs, order, route distances and source locations are preserved', () => {
  assert.equal(data.route.stops.length, 4);
  assert.deepEqual(data.route.stops.map(s => s.name), ['월평역', '유림공원', '다솔아파트', '충남대산학연']);
  for (let i = 0; i < original.stops.length; i++) {
    const actual = data.route.stops[i], expected = original.stops[i];
    assert.equal(actual.id, expected.id);
    assert.equal(actual.distance, expected.distance);
    assert(Math.hypot(actual.point[0] - expected.pointMeters[0], actual.point[1] - expected.pointMeters[1]) < 0.001);
    assert(Math.hypot(actual.routePoint[0] - expected.routePointMeters[0], actual.routePoint[1] - expected.routePointMeters[1]) < 0.001);
  }
});

test('One complete extract visits exactly the four stops, stops at each position and dwells', () => {
  const ride = create(), arrivals = [];
  let previousDistance = 0, stoppedSamples = 0;
  for (let i = 0; i < 12000; i++) {
    const state = ride.update(0.05, {}); bounds(state);
    assert(state.distance + 1e-8 >= previousDistance, 'no backwards movement before the segment transition');
    previousDistance = state.distance;
    if (state.justArrived) {
      arrivals.push(state.currentStop.name);
      assert.equal(state.distance, state.currentStop.distance);
      assert.equal(state.speed, 0);
      assert.equal(state.phase, 'stopped');
      assert(state.dwell >= 6.94 && state.dwell <= 7);
    }
    if (state.phase === 'stopped') {
      stoppedSamples++;
      assert.equal(state.speed, 0);
      assert.equal(state.distance, state.currentStop.distance);
    }
    if (state.phase === 'returning') {
      assert.deepEqual(arrivals, data.route.stops.map(s => s.name));
      assert.equal(state.distance, state.length);
      assert(stoppedSamples >= 4 * 139, 'each stop dwells for about seven seconds');
      return;
    }
  }
  assert.fail('did not reach the end of the acquired extract');
});

test('Pause freezes movement, station dwell and the return transition', () => {
  for (const phase of ['moving', 'stopped', 'returning']) {
    const ride = create();
    if (phase === 'moving') ride.update(1, {});
    else until(ride, s => s.phase === phase);
    const before = stableState(ride.getState());
    for (let i = 0; i < 200; i++) assert.deepEqual(stableState(ride.update(0.05, { paused: true })), before);
  }
});

test('Walking freezes bus position and dwell until reboarding', () => {
  const ride = create();
  ride.seekStop(1);
  const before = stableState(ride.getState());
  for (let i = 0; i < 300; i++) assert.deepEqual(stableState(ride.update(0.05, { onFoot: true })), before);
  ride.resume();
  assert.equal(ride.getState().requested, false);
  assert.equal(ride.getState().dwell, 2.5);
  until(ride, s => s.phase === 'moving', 0.05, 3);
  assert(ride.update(1, {}).distance > before.distance, 'bus resumes after reboarding and closing doors');
});

test('Alighting requests can be cancelled and trigger only when the next stop is reached', () => {
  const ride = create();
  assert.equal(ride.requestStop().requested, true);
  assert.equal(ride.requestStop().requested, false);
  const first = until(ride, s => s.justArrived);
  assert.equal(first.currentStop.name, '월평역');
  assert.equal(first.shouldAlight, false, 'cancelled request does not disembark');
  until(ride, s => s.phase === 'moving', 0.05, 10);
  ride.requestStop();
  const before = stableState(ride.getState());
  assert.deepEqual(stableState(ride.update(1, { paused: true })), before, 'pause preserves a pending request');
  const next = until(ride, s => s.shouldAlight);
  assert.equal(next.currentStop.name, '유림공원');
  assert.equal(next.distance, data.route.stops[1].distance);
  assert.equal(next.requested, false);
  assert.equal(next.phase, 'stopped');
  assert.equal(next.speed, 0);
  assert.equal(ride.update(0.05, { onFoot: true }).shouldAlight, false, 'alighting signal is a single pulse');
});

test('Seeking all four stations remains in bounds and allows the following stop to be reached', () => {
  for (let i = 0; i < 4; i++) {
    const ride = create(), state = ride.seekStop(i); bounds(state);
    assert.equal(state.distance, data.route.stops[i].distance);
    assert.equal(state.currentStop.index, i);
    assert.equal(state.phase, 'stopped');
    assert.equal(state.speed, 0);
    if (i < 3) {
      const next = until(ride, s => s.justArrived);
      assert.equal(next.currentStop.index, i + 1);
    }
    const before = stableState(ride.getState());
    assert.deepEqual(stableState(ride.seekStop(-1)), before);
    assert.deepEqual(stableState(ride.seekStop(999)), before);
  }
});

test('Invalid timesteps freeze and a long background frame advances at most one simulated second', () => {
  const ride = create(); ride.update(1, {});
  const before = stableState(ride.getState());
  for (const dt of [0, -1, NaN, Infinity, -Infinity]) assert.deepEqual(stableState(ride.update(dt, {})), before);
  const reference = create(); reference.update(1, {}); reference.update(1, {});
  assert.deepEqual(stableState(ride.update(3600, {})), stableState(reference.getState()));
});

test('Different frame durations preserve station order and produce a similar full-trip duration', () => {
  const timings = [];
  for (const dt of [1 / 60, 0.05, 0.07, 0.13, 1]) {
    const ride = create(), arrivals = [];
    for (let i = 1; i <= 100000; i++) {
      const state = ride.update(dt, {}); bounds(state);
      if (state.justArrived) arrivals.push(state.currentStop.name);
      if (state.justRestarted) {
        assert.deepEqual(arrivals, data.route.stops.map(s => s.name));
        timings.push(i * dt);
        break;
      }
    }
  }
  assert.equal(timings.length, 5);
  assert(Math.max(...timings) - Math.min(...timings) < 2, 'complete ride time differs by less than two seconds');
});

test('Restart happens only while the transition is fully opaque', () => {
  for (const dt of [1 / 60, 0.05, 0.07, 0.13, 1]) {
    const ride = create();
    const reset = until(ride, s => s.justRestarted, dt, 400);
    assert.equal(reset.distance, 0);
    assert.equal(reset.speed, 0);
    assert.equal(reset.nextStopIndex, 0);
    assert.equal(reset.phase, 'returning');
    assert(reset.fade >= 0.999999, 'dt=' + dt + ' reset frame opacity=' + reset.fade + ', expected fully opaque');
  }
});

test('A 90-degree corner on a 300m route slows below 4m/s, then accelerates and stops normally', () => {
  const fixture = { route: {
    points: [[0, 0], [150, 0], [150, 150]],
    stops: [{ id: 'fixture-stop', name: '검증 정류장', distance: 280 }]
  } };
  for (const dt of [0.05, 0.13]) {
    const ride = scope.window.Bus108Ride.create(fixture);
    let approachCruise = 0, cornerSamples = 0, cornerMaximum = 0, departureCruise = 0, arrived = false;
    for (let elapsed = 0; elapsed < 120; elapsed += dt) {
      const state = ride.update(dt, {}); bounds(state);
      if (state.distance >= 75 && state.distance <= 100) approachCruise = Math.max(approachCruise, state.speed);
      if (state.distance >= 140 && state.distance <= 160) {
        cornerSamples++;
        cornerMaximum = Math.max(cornerMaximum, state.speed);
      }
      if (state.distance >= 190 && state.distance <= 225) departureCruise = Math.max(departureCruise, state.speed);
      if (state.justArrived) {
        assert.equal(state.currentStop.id, 'fixture-stop');
        assert.equal(state.distance, 280);
        assert.equal(state.speed, 0);
        assert.equal(state.phase, 'stopped');
        assert(state.dwell > 6.8 && state.dwell <= 7, 'station dwell still begins normally after the turn');
        arrived = true;
        break;
      }
    }
    assert(approachCruise > 6, 'bus reaches cruising speed on the straight approach');
    assert(cornerSamples > 5, 'multiple samples cover the corner itself');
    assert(cornerMaximum <= 4, 'dt=' + dt + ' corner maximum speed=' + cornerMaximum);
    assert(departureCruise > 6, 'bus accelerates again on the straight after the corner');
    assert(arrived, 'bus reaches the station after the corner');
  }
});

test('Twenty repeated rides remain bounded and preserve all four stops each lap', () => {
  const ride = create(); let resets = 0, arrivals = [];
  for (let i = 0; i < 140000; i++) {
    const state = ride.update(0.1, {}); bounds(state);
    if (state.justArrived) arrivals.push(state.currentStop.name);
    if (state.justRestarted) {
      resets++;
      assert.equal(state.lap, resets);
      assert.equal(state.distance, 0);
      assert.deepEqual(arrivals, data.route.stops.map(s => s.name));
      arrivals = [];
      if (resets === 20) return;
    }
  }
  assert.fail('twenty complete rides did not finish');
});

test('A temporary roadwork limit slows the bus smoothly and releases without interrupting stations', () => {
  const ride = create(); let limitedSamples = 0, slowed = false, accelerated = false;
  for (let i = 0; i < 16000; i++) {
    const before = ride.getState();
    const inWork = before.distance >= 150 && before.distance <= 350;
    const state = ride.update(.05, { speedLimit: inWork ? 4.5 : 8.3 });
    bounds(state);
    assert(Math.abs(state.speed - before.speed) <= 1.2 * .05 + .00001 || state.justArrived, 'speed changes retain acceleration/deceleration bounds');
    if (state.distance >= 220 && state.distance <= 345) { assert(state.speed <= 4.51); limitedSamples++; slowed = true; }
    if (state.distance > 420 && state.distance < 520 && state.speed > 6) accelerated = true;
    if (state.justArrived && state.currentStop.name === data.route.stops[1].name) {
      assert(slowed && accelerated && limitedSamples > 20); return;
    }
  }
  assert.fail('construction speed limit interrupted the route');
});

const failed = results.filter(r => r.result === 'FAIL');
console.log(JSON.stringify({ result: failed.length ? 'FAIL' : 'PASS', tests: results.length,
  passed: results.length - failed.length, failed: failed.length,
  originalRouteLengthMeters: original.length, maximumCoordinateRoundErrorMeters: maxCoordinateRoundError,
  results, limitation: 'Logic/data checks only; rendering, visible transition and physical audio need browser verification.' }, null, 2));
process.exitCode = failed.length ? 1 : 0;
