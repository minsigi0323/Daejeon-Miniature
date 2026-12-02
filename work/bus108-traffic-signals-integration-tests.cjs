/* Production full-route initialization and the actual main frame loop. The
 * shared harness stubs DOM painting / GPU / audio output, not vehicle motion. */
const assert = require('node:assert/strict');
const { createHarness } = require('./bus108-people-integration-tests.cjs');
const h = createHarness({ fullRoute: true });
const { signals, ride, world } = h.controllers;
assert(signals && signals.metadata.stationCount > 0, 'actual full-route initialization constructs mapped signal controllers');
const signalStates = signals.getState().signals;
assert(signalStates.some(s => s.source === 'mapped-signal'), 'actual downloaded map signal nodes drive the production controller');
const stops = ride.getState().stops;
let choice = null;
for (let signalIndex = 0; signalIndex < signalStates.length; signalIndex++) {
  const s = signalStates[signalIndex], stopDistance = s.stopLineDistance - 5.4;
  const before = stops.filter(stop => stop.distance <= stopDistance - 80).at(-1);
  if (!before || stopDistance - before.distance > 750) continue;
  if (stops.some(stop => stop.distance > before.distance + .01 && stop.distance < stopDistance + 5)) continue;
  const a = world.sampleRoute(s.stopLineDistance - 7), b = world.sampleRoute(s.stopLineDistance);
  const turn = Math.abs(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)));
  if (turn > .05) continue;
  choice = { signalIndex, signal: s, before, stopDistance }; break;
}
assert(choice, 'at least one actual controlled approach can be checked between successive stops');
h.click('board-quiet'); h.selectStop(choice.before.index);
let forced = false, stopped = false, waitedFrames = 0, redClamps = 0, released = false, stoppedDistance = null;
for (let frame = 0; frame < 9000; frame++) {
  let state = ride.getState(), signal = signals.getState().signals[choice.signalIndex];
  const gap = choice.stopDistance - state.distance;
  if (!forced && state.phase === 'moving' && gap < 65 && gap > 33) {
    // Put the real selected junction into an ordinary red interval. The
    // production main loop must then enforce it and later release on green.
    for (let tick = 0; tick < 2000; tick++) {
      signal = signals.getState().signals[choice.signalIndex];
      if (signal.state.elapsed >= 40 && signal.state.elapsed < 40.26) break;
      signals.update(.25, state.distance);
    }
    assert.equal(signals.getState().signals[choice.signalIndex].state.main, 'red');
    signals.reset(); forced = true;
  }
  h.frame(); state = ride.getState(); signal = signals.getState().signals[choice.signalIndex];
  if (!forced) continue;
  if (signal.state.main === 'red' && state.distance <= choice.stopDistance + .001) {
    assert(state.distance <= choice.stopDistance + 1e-5, 'main never advances the bus centre past the active red stop limit'); redClamps++;
    if (Math.abs(state.distance - choice.stopDistance) < .015 && state.speed < .04) {
      stopped = true; waitedFrames++; stoppedDistance = state.distance;
    }
  }
  if (stopped && state.distance > choice.stopDistance + 8) { released = true; break; }
}
assert(forced, 'bus reaches the selected actual approach');
assert(stopped && waitedFrames > 50, 'production main holds a real red signal for more than 2.5 seconds');
assert(released, 'a later green lets the production bus resume through the same junction');
// The exact mesh used in the live scene agrees with the centre stop distance.
const sample = world.sampleRoute(stoppedDistance), lineSample = world.sampleRoute(choice.signal.stopLineDistance);
const forward = { x: -Math.sin(lineSample.yaw), z: -Math.cos(lineSample.yaw) };
const front = { x: sample.x + forward.x * 5.4, z: sample.z + forward.z * 5.4 };
const mesh = signals.group.children[choice.signalIndex].children.find(m => m.name === 'controlled crosswalks and exact stop lines');
const matrix = new h.scope.THREE.Matrix4(); mesh.getMatrixAt(0, matrix);
const line = { x: matrix.elements[12], z: matrix.elements[14] };
const physicalLineGap = (line.x - front.x) * forward.x + (line.z - front.z) * forward.z;
assert(Math.abs(physicalLineGap) < .65, 'rendered road stop line matches the actual stopped bus front bumper within mapped-geometry tolerance');
assert.equal(h.errors.length, 0);
signals.dispose(); h.destroy(); world.dispose();
console.log(JSON.stringify({ result:'PASS', checks:['production full-route mapped signal initialization','actual main-loop red stop','front-bumper limit','sustained red wait','next-green release','rendered stop-line agreement'], stop:choice.before.name, signal:choice.signal.id, mappedSignals:signalStates.length, waitedSeconds:waitedFrames*.05, redFrames:redClamps, stoppedDistance, physicalLineGap },null,2));
