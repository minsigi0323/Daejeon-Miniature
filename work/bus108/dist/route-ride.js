/* Ambient playback along a measured, selected full route direction. No live vehicle data. */
(function (global) {
  'use strict';
  function create(data) {
    const points = data.route.points;
    const measured = [0];
    for (let i = 1; i < points.length; i++) measured.push(measured[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const length = measured[measured.length - 1];
    if (!(length > 20)) throw new Error('실제 경로의 길이를 확인할 수 없습니다.');
    const turns = [];
    for (let i = 1; i < points.length - 1; i++) {
      let before = i - 1, after = i + 1;
      while (before > 0 && measured[i] - measured[before] < 10) before--;
      while (after < points.length - 1 && measured[after] - measured[i] < 10) after++;
      const ax = points[i][0] - points[before][0], ay = points[i][1] - points[before][1], bx = points[after][0] - points[i][0], by = points[after][1] - points[i][1];
      const angle = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1))));
      if (angle > 0.35) turns.push({ distance: measured[i], limit: angle > 0.9 ? 3.4 : 5.2 });
    }
    const stops = data.route.stops.filter(s => Number.isFinite(s.distance) && s.distance >= 0 && s.distance <= length + 1).map((s, index) => ({ ...s, index, distance: Math.min(length, s.distance) }));
    if (stops.some((s, i) => i && s.distance < stops[i - 1].distance)) throw new Error('정류장 순서가 경로와 맞지 않습니다.');
    let distance = 0, speed = 0, next = 0, current = -1, dwell = 0, phase = 'moving', restartAge = 0, restartApplied = false, requested = false, lap = 0;
    let justArrived = false, shouldAlight = false, justRestarted = false;
    const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
    function state() {
      const nextStop = stops[next] || null;
      let fade = 0;
      if (phase === 'returning') fade = restartAge < 1.2 ? clamp(restartAge / 1.2, 0, 1) : clamp(1 - (restartAge - 1.2) / 1.2, 0, 1);
      if (justRestarted) fade = 1;
      return { distance, speed, phase, length, stops, nextStop, nextStopIndex: nextStop ? nextStop.index : Math.max(0, stops.length - 1), currentStop: stops[current] || null, remainingToStop: nextStop ? Math.max(0, nextStop.distance - distance) : Math.max(0, length - distance), dwell, fade, requested, justArrived, shouldAlight, justRestarted, lap };
    }
    function update(dt, options) {
      justArrived = shouldAlight = justRestarted = false;
      if (!Number.isFinite(dt) || dt <= 0 || options && (options.paused || options.onFoot)) return state();
      let remaining = Math.min(dt, 1);
      while (remaining > 0.00001) {
        const step = Math.min(remaining, 0.05); remaining -= step;
        if (phase === 'returning') {
          restartAge += step;
          if (restartAge >= 1.2 && !restartApplied) { distance = 0; speed = 0; next = 0; current = -1; requested = false; restartApplied = true; justRestarted = true; lap++; }
          if (restartAge >= 2.4) { phase = 'moving'; restartAge = 0; restartApplied = false; }
          continue;
        }
        if (phase === 'stopped') {
          dwell = Math.max(0, dwell - step);
          if (dwell === 0) { next = current + 1; phase = 'moving'; }
          continue;
        }
        const stationTarget = stops[next] ? stops[next].distance : length;
        const barrier = options && Number.isFinite(options.stopDistance) ? Math.max(distance, options.stopDistance) : Infinity;
        const heldByTraffic = barrier < stationTarget - .001;
        const target = Math.min(stationTarget, barrier);
        const gap = Math.max(0, target - distance);
        let desired = Math.min(8.3, Math.sqrt(2 * 1.05 * gap));
        const environmentLimit = Number(options && options.speedLimit);
        if (Number.isFinite(environmentLimit) && environmentLimit >= 0) desired = Math.min(desired, environmentLimit);
        for (const turn of turns) {
          const until = turn.distance - distance;
          if (until > -12 && until < 70) desired = Math.min(desired, until < 12 ? turn.limit : Math.sqrt(turn.limit * turn.limit + 2 * 0.85 * (until - 12)));
        }
        speed += clamp(desired - speed, -1.2 * step, 0.72 * step);
        const advance = Math.max(0, speed) * step;
        if (gap < 0.12 || advance >= gap) {
          distance = target; speed = 0;
          if (heldByTraffic) continue;
          if (stops[next]) {
            current = next; phase = 'stopped'; dwell = 7; justArrived = true;
            if (requested) { shouldAlight = true; requested = false; break; }
          } else { phase = 'returning'; restartAge = 0; restartApplied = false; }
        } else distance += advance;
      }
      return state();
    }
    return {
      update, getState: state,
      requestStop() { requested = !requested; return state(); },
      resume() { requested = false; if (phase === 'stopped') dwell = Math.min(2.5, dwell); return state(); },
      seekStop(index) {
        const stop = stops[index]; if (!stop) return state();
        distance = stop.distance; speed = 0; next = current = index; phase = 'stopped'; dwell = 7; restartAge = 0; requested = false; justArrived = shouldAlight = justRestarted = false; return state();
      }
    };
  }
  global.Bus108Ride = { create };
})(window);
