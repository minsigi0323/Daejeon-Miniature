/* Mapped traffic signals with a coordinated, simulated Korean-style cycle.
 * Positions use east/north metres from the supplied OSM corridor; missing
 * junction centres and widths are estimates. Timings are NOT live signal data.
 */
(function (global) {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    if (!data || !data.route || !Array.isArray(data.route.points)) throw new Error('신호를 배치할 노선 자료가 없습니다.');
    const group = new THREE.Group(); group.name = '108 · coordinated vehicle and pedestrian signals';
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const mod = (x, n) => ((x % n) + n) % n;
    const tagsOf = f => Object.assign({}, f.properties || {}, f.tags || {});
    const valid = p => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]));
    const xz = p => ({ x: Number(p[0]), z: -Number(p[1]) });
    const points = data.route.points.filter(valid).map(xz), measured = [0];
    for (let i = 1; i < points.length; i++) measured.push(measured[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    const length = measured[measured.length - 1] || 0;
    const hash = value => { let n = 2166136261; for (const c of String(value)) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; return n; };
    function project(p, a, b) {
      const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = a.x + dx * t, z = a.z + dz * t;
      return { x, z, t, distance: Math.hypot(p.x - x, p.z - z) };
    }
    function routeProjection(p) {
      let best = null;
      for (let i = 1; i < points.length; i++) {
        const q = project(p, points[i - 1], points[i]);
        if (!best || q.distance < best.distance) best = Object.assign(q, { at: measured[i - 1] + (measured[i] - measured[i - 1]) * q.t, i });
      }
      return best;
    }
    function rawRouteSample(at) {
      const d = clamp(at, 0, length); let i = 1;
      while (i < measured.length - 1 && measured[i] < d) i++;
      const a = points[i - 1], b = points[i], t = (d - measured[i - 1]) / (measured[i] - measured[i - 1] || 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(-(b.x - a.x), -(b.z - a.z)), roadWidth: 12 };
    }
    function routeSample(at) { return typeof options.sampleRoute === 'function' ? options.sampleRoute(clamp(at, 0, length)) : rawRouteSample(at); }
    const features = data.features || {}, roads = [], junctionMap = new Map();
    const key = p => Math.round(p.x * 1.5) + ',' + Math.round(p.z * 1.5);
    for (const road of features.roads || []) {
      const tags = tagsOf(road), roadPoints = (road.points || []).filter(valid).map(xz);
      if (roadPoints.length < 2 || ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(tags.highway) || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
      const width = clamp(Number(road.width || road.renderWidth || tags.renderWidth || parseFloat(tags.width)) || Math.max(6, (Number(tags.lanes) || 2) * 3.25), 3.2, 36);
      const record = { id: road.id, points: roadPoints, width, tags }; roads.push(record);
      for (let i = 0; i < roadPoints.length; i++) {
        const p = roadPoints[i], k = key(p);
        if (!junctionMap.has(k)) junctionMap.set(k, { x: p.x, z: p.z, roads: new Map(), directions: [] });
        const j = junctionMap.get(k); j.roads.set(road.id, record);
        for (const n of [i - 1, i + 1]) if (roadPoints[n]) {
          const dx = roadPoints[n].x - p.x, dz = roadPoints[n].z - p.z, d = Math.hypot(dx, dz);
          if (d > .1) j.directions.push({ x: dx / d, z: dz / d, width });
        }
      }
    }
    const junctions = Array.from(junctionMap.values()).filter(j => j.roads.size > 1 && j.directions.some(a => j.directions.some(b => Math.abs(a.x * b.x + a.z * b.z) < .75)));
    function nearestRoad(p) {
      let best = null;
      for (const road of roads) for (let i = 1; i < road.points.length; i++) {
        const q = project(p, road.points[i - 1], road.points[i]);
        if (!best || q.distance < best.distance) best = Object.assign(q, { road });
      }
      return best;
    }
    const sourceNodes = [...(features.trafficSignals || []), ...(features.points || []).filter(f => {
      const t = tagsOf(f);
      return t.highway === 'traffic_signals' || t.crossing === 'traffic_signals' || t['crossing:signals'] === 'yes';
    })];
    const candidates = [];
    for (const f of sourceNodes) {
      const nodeTags = tagsOf(f); if (Number(nodeTags.layer) < 0 || nodeTags.tunnel === 'yes') continue;
      const coordinate = f.point || f.coordinates; if (!valid(coordinate)) continue;
      let p = xz(coordinate), projection = routeProjection(p);
      if (!projection || projection.distance > 38 || projection.at < 25 || projection.at > length - 25) continue;
      let junction = null, nearest = 48;
      for (const j of junctions) { const d = Math.hypot(p.x - j.x, p.z - j.z); if (d < nearest) { nearest = d; junction = j; } }
      if (junction) { p = { x: junction.x, z: junction.z }; projection = routeProjection(p); }
      else { p = { x: projection.x, z: projection.z }; }
      candidates.push({ id: String(f.id || 'signal-' + candidates.length), x: p.x, z: p.z, at: projection.at, junction, source: 'mapped-signal', tags: tagsOf(f) });
    }
    // OSM signal-node coverage varies along the full route. At a substantial
    // mapped arterial intersection with no nearby signal annotation, provide
    // an explicitly estimated controller instead of leaving whole districts
    // without traffic infrastructure. Small residential joins stay unregulated.
    for (const j of junctions) {
      const projection = routeProjection(j);
      if (!projection || projection.distance > 20 || projection.at < 30 || projection.at > length - 30) continue;
      if (candidates.some(c => Math.abs(c.at - projection.at) < 120 || Math.hypot(c.x - j.x, c.z - j.z) < 105)) continue;
      const connected = Array.from(j.roads.values()), heading = rawRouteSample(projection.at - 8).yaw;
      const forward = { x: -Math.sin(heading), z: -Math.cos(heading) };
      const major = connected.filter(r => ['primary', 'secondary', 'tertiary', 'primary_link', 'secondary_link', 'tertiary_link'].includes(r.tags.highway));
      const transverse = j.directions.filter(d => Math.abs(d.x * forward.x + d.z * forward.z) < .75);
      if (!major.length || !connected.some(r => r.width >= 8) || !transverse.some(d => d.width >= 6)) continue;
      const distinct = [];
      for (const d of j.directions) if (!distinct.some(a => a.x * d.x + a.z * d.z > .94)) distinct.push(d);
      if (distinct.length < 3) continue;
      candidates.push({ id: 'estimated-junction-' + key(j), x: j.x, z: j.z, at: projection.at, junction: j, source: 'estimated-regulation' });
    }
    candidates.sort((a, b) => a.at - b.at);
    const stations = [];
    for (const candidate of candidates) {
      const atGrade = routeSample(candidate.at);
      if (Number(atGrade.roadLayer ?? atGrade.matchedRoadLayer) < 0 || atGrade.tunnel) continue;
      const duplicate = stations.find(s => Math.abs(s.at - candidate.at) < 46 && Math.hypot(s.x - candidate.x, s.z - candidate.z) < 56);
      if (duplicate) { duplicate.sourceIds.push(candidate.id); continue; }
      const sample = routeSample(candidate.at - 12), nearby = nearestRoad(candidate);
      const yaw = Number(sample.yaw) || 0, forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
      const width = clamp(Number(sample.matchedRoadWidth || sample.roadWidth) || nearby && nearby.road.width || 12, 5.5, 30);
      let crossWidth = 9;
      if (candidate.junction) for (const d of candidate.junction.directions) if (Math.abs(d.x * forward.x + d.z * forward.z) < .75) crossWidth = Math.max(crossWidth, d.width);
      crossWidth = clamp(crossWidth, 5.5, 30);
      const transverse = candidate.junction && candidate.junction.directions.slice().sort((a, b) => Math.abs(a.x * forward.x + a.z * forward.z) - Math.abs(b.x * forward.x + b.z * forward.z))[0];
      const crossForward = transverse && Math.abs(transverse.x * forward.x + transverse.z * forward.z) < .75 ? { x: transverse.x, z: transverse.z } : { x: -forward.z, z: forward.x };
      const crossYaw = Math.atan2(-crossForward.x, -crossForward.z);
      const setback = clamp(crossWidth / 2 + 4.5, 8, 20), crossSetback = clamp(width / 2 + 4.5, 8, 20);
      const clearance = Math.ceil((Math.max(width, crossWidth) + 3) / 1.35) + 2;
      const station = Object.assign({}, candidate, { yaw, forward, crossYaw, crossForward, width, crossWidth, setback, crossSetback, oneWay: nearby && /^(yes|1|true|-1)$/.test(String(nearby.road.tags.oneway)), sourceIds: [candidate.id], kind: candidate.junction ? 'junction' : 'pedestrian-crossing', clearance, offset: Number(options.phaseOffset) || 0, state: null, lampRecords: [], group: new THREE.Group(), actors: [] });
      station.offset += options.synchronised ? 0 : hash(candidate.id) % 41;
      station.cycle = (station.kind === 'junction' ? 64 : 40) + 8 + clearance + 3;
      // This is a route-centre limit, accounting for the front of the bus in
      // getControl(). It is deliberately before the crosswalk, not its centre.
      station.routeStopLine = Math.max(0, station.at - setback);
      const approachPose = routeSample(station.routeStopLine), rawApproach = rawRouteSample(station.routeStopLine);
      station.approachOrigin = { x: Number.isFinite(approachPose.roadCenterX) ? approachPose.roadCenterX : rawApproach.x, z: Number.isFinite(approachPose.roadCenterZ) ? approachPose.roadCenterZ : rawApproach.z };
      station.approachYaw = Number(approachPose.yaw) || yaw;
      station.group.name = 'signal ' + station.id; group.add(station.group); stations.push(station);
    }
    const geometries = new Set(), materials = new Set();
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1), lampGeometry = new THREE.CylinderGeometry(1, 1, 1, 8);
    geometries.add(boxGeometry); geometries.add(lampGeometry);
    const black = new THREE.MeshLambertMaterial({ color: '#253239' }), metal = new THREE.MeshLambertMaterial({ color: '#7a858a' });
    const white = new THREE.MeshLambertMaterial({ color: '#dce0da' }), lights = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true });
    [black, metal, white, lights].forEach(m => materials.add(m));
    const dummy = new THREE.Object3D(), colors = { red: new THREE.Color('#ff493a'), amber: new THREE.Color('#ffca36'), green: new THREE.Color('#65eeaa'), off: new THREE.Color('#203038') };
    function matrix(origin, yaw, x, y, z, sx, sy, sz, lamp) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      dummy.position.set(origin.x + c * x + s * z, y, origin.z - s * x + c * z);
      dummy.rotation.set(0, yaw, 0);
      if (lamp) { dummy.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)); }
      dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); return dummy.matrix.clone();
    }
    function instanced(station, geometry, material, matrices, name) {
      if (!matrices.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length); mesh.name = name; mesh.frustumCulled = false;
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m)); station.group.add(mesh); return mesh;
    }
    for (const station of stations) {
      const blackBoxes = [], metalBoxes = [], paintBoxes = [], vehicleLamps = [], pedLamps = [];
      const append = (bucket, origin, yaw, x, y, z, sx, sy, sz) => bucket.push(matrix(origin, yaw, x, y, z, sx, sy, sz));
      const approaches = station.kind === 'junction' ? 4 : 2;
      for (let i = 0; i < approaches; i++) {
        const axis = i < 2 ? 'main' : 'cross', yaw = i === 0 ? station.approachYaw : (i < 2 ? station.yaw : station.crossYaw) + (i % 2 ? Math.PI : 0);
        const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) }, width = i < 2 ? station.width : station.crossWidth;
        const setback = i < 2 ? station.setback : station.crossSetback;
        const origin = i === 0 ? station.approachOrigin : { x: station.x - f.x * setback, z: station.z - f.z * setback };
        append(metalBoxes, origin, yaw, width / 2 + .8, 2.9, 0, .16, 5.8, .16);
        append(metalBoxes, origin, yaw, width * .36 + .4, 5.73, 0, width * .28 + .9, .13, .13);
        append(blackBoxes, origin, yaw, width * .22, 5.48, 0, 1.75, .56, .29);
        for (const [n, color] of ['red', 'amber', 'green'].entries()) {
          const index = vehicleLamps.length;
          vehicleLamps.push(matrix(origin, yaw, width * .22 + (n - 1) * .5, 5.48, .17, .18, .045, .18, true));
          station.lampRecords.push({ mesh: 'vehicle', index, axis, color });
        }
        // Stop line is only across the approach half on an undivided road.
        const wholeApproach = axis === 'main' && station.oneWay;
        append(paintBoxes, origin, yaw, wholeApproach ? 0 : width / 4, -.018, 0, Math.max(2.4, (wholeApproach ? width : width / 2) - .35), .025, .32);
        for (let x = -width / 2 + .5; x < width / 2 - .2; x += .86) append(paintBoxes, origin, yaw, x, -.016, -3.05, .42, .027, 3.8);
        for (const side of [-1, 1]) {
          const x = side * (width / 2 + .75), z = -3.05;
          append(metalBoxes, origin, yaw, x, 1.65, z, .11, 3.3, .11);
          const c = Math.cos(yaw), s = Math.sin(yaw), headOrigin = { x: origin.x + c * x + s * z, z: origin.z - s * x + c * z }, headYaw = yaw - side * Math.PI / 2;
          append(blackBoxes, headOrigin, headYaw, 0, 2.87, 0, .44, .95, .26);
          // A compact person silhouette is readable at low PS1 resolution.
          for (const [n, color] of ['red', 'green'].entries()) {
            const cy = 3.09 - n * .45;
            for (const shape of [[0, .11, .10, .10], [0, -.015, .10, .16], [-.085, -.11, .065, .13], [.085, -.11, .065, .13], [-.10, .025, .12, .045], [.10, .025, .12, .045]]) {
              const index = pedLamps.length;
              pedLamps.push(matrix(headOrigin, headYaw, shape[0], cy + shape[1], .15, shape[2], shape[3], .035));
              station.lampRecords.push({ mesh: 'pedestrian', index, axis: 'pedestrian', color });
            }
          }
        }
      }
      instanced(station, boxGeometry, black, blackBoxes, 'traffic signal housings');
      instanced(station, boxGeometry, metal, metalBoxes, 'traffic signal poles');
      instanced(station, boxGeometry, white, paintBoxes, 'controlled crosswalks and exact stop lines');
      station.vehicleMesh = instanced(station, lampGeometry, lights, vehicleLamps, 'exclusive red amber green vehicle lamps');
      station.pedestrianMesh = instanced(station, boxGeometry, lights, pedLamps, 'pedestrian red and walking green figures');
    }
    let elapsed = 0, playerCommitments = new Set(), disposed = false;
    function phase(station) {
      const t = mod(elapsed + station.offset, station.cycle), junction = station.kind === 'junction';
      const pedStart = junction ? 64 : 40, pedEnd = pedStart + 8 + station.clearance;
      let main = 'red', cross = 'red', pedestrian = 'red';
      if (t < 30) main = 'green'; else if (t < 34) main = 'amber';
      if (junction && t >= 36 && t < 58) cross = 'green'; else if (junction && t >= 58 && t < 62) cross = 'amber';
      if (t >= pedStart && t < pedStart + 8) pedestrian = 'green';
      else if (t >= pedStart + 8 && t < pedEnd) pedestrian = 'flashing';
      return { main, cross, pedestrian, elapsed: t, untilNext: station.cycle - t, pedestrianEntry: pedestrian === 'green', pedestrianClearance: t >= pedStart && t < pedEnd };
    }
    function paint(station) {
      const state = phase(station); station.state = state;
      const blink = state.pedestrian === 'flashing' ? Math.floor(elapsed * 3) % 2 : 0;
      const paintKey = state.main + '/' + state.cross + '/' + state.pedestrian + '/' + blink;
      if (paintKey === station.paintKey) return;
      station.paintKey = paintKey;
      for (const record of station.lampRecords) {
        const active = record.axis === 'pedestrian' ? record.color === 'red' ? state.pedestrian === 'red' : state.pedestrian === 'green' || state.pedestrian === 'flashing' && blink === 0 : state[record.axis] === record.color;
        const mesh = record.mesh === 'vehicle' ? station.vehicleMesh : station.pedestrianMesh;
        mesh.setColorAt(record.index, active ? colors[record.color] : colors.off);
      }
      if (station.vehicleMesh.instanceColor) station.vehicleMesh.instanceColor.needsUpdate = true;
      if (station.pedestrianMesh.instanceColor) station.pedestrianMesh.instanceColor.needsUpdate = true;
    }
    const factory = options.createPerson;
    if (factory) for (const station of stations.filter((s, i) => i % 3 === 0).slice(0, 18)) {
      const side = hash(station.id) % 2 ? 1 : -1;
      const f = { x: -Math.sin(station.approachYaw), z: -Math.cos(station.approachYaw) }, right = { x: -f.z, z: f.x }, crossing = { x: station.approachOrigin.x + f.x * 3.05, z: station.approachOrigin.z + f.z * 3.05 };
      const spec = { seed: hash(station.id) % 10000, variant: 'commuter', bag: true };
      const person = factory.length >= 2 ? factory(THREE, spec) : factory(spec);
      if (!person || !person.group) continue;
      const actor = { person, crossing, right, side, startSide: side, progress: 0, walking: false, lastCycle: -1, speed: 1.45, enteredOn: null };
      station.actors.push(actor); station.group.add(person.group);
    }
    function updateActors(station, dt) {
      const state = station.state, cycle = Math.floor((elapsed + station.offset) / station.cycle);
      for (const actor of station.actors) {
        if (!actor.walking && state.pedestrianEntry && actor.lastCycle !== cycle && state.elapsed % station.cycle >= (station.kind === 'junction' ? 65 : 41)) {
          actor.walking = true; actor.progress = 0; actor.startSide = actor.side; actor.lastCycle = cycle; actor.enteredOn = state.pedestrian;
        }
        if (actor.walking) {
          actor.progress = Math.min(1, actor.progress + dt * actor.speed / (station.width + 2.7));
          if (actor.progress >= 1) { actor.walking = false; actor.side = -actor.startSide; }
        }
        const side = actor.walking ? actor.startSide * (1 - actor.progress * 2) : actor.side;
        actor.person.group.position.set(actor.crossing.x + actor.right.x * side * (station.width / 2 + 1.35), actor.walking ? -.015 : .20, actor.crossing.z + actor.right.z * side * (station.width / 2 + 1.35));
        actor.person.group.rotation.y = Math.atan2(actor.right.x * actor.startSide, actor.right.z * actor.startSide);
        if (actor.person.update && station.group.visible) actor.person.update({ time: elapsed + hash(station.id) % 19, pose: actor.walking ? 'walking' : 'standing', speed: actor.walking ? actor.speed : 0, phone: false });
      }
    }
    function controlResult(station, state, gap, stopDistance, speed, commitmentKey, braking) {
      let mustStop = state === 'red';
      if (state === 'amber') {
        const stopping = Math.max(0, speed) * Math.max(0, speed) / (2 * braking) + Math.max(0, speed) * .35;
        if (speed > .5 && gap < stopping + .6) { if (commitmentKey) playerCommitments.add(commitmentKey); mustStop = false; }
        else mustStop = true;
      }
      if (commitmentKey && playerCommitments.has(commitmentKey)) mustStop = false;
      return { signalId: station.id, state, mustStop, distanceToStopLine: gap, stopDistance, speedLimit: mustStop ? gap <= .04 ? 0 : Math.sqrt(Math.max(0, 2 * braking * (gap - .08))) : Infinity };
    }
    function getControl(distance, speed, config) {
      const vehicleLength = Number(config && config.vehicleLength) || 10.8, braking = Number(config && config.braking) || 1.2;
      let best = null;
      for (const station of stations) {
        const stopDistance = station.routeStopLine - vehicleLength / 2, gap = stopDistance - distance;
        if (distance > station.at + station.setback + vehicleLength) { playerCommitments.delete(station.id); continue; }
        // Once the front bumper has entered, complete the crossing instead of
        // freezing inside the intersection when the cycle changes.
        if (gap < -.35 || gap > 150) continue;
        const result = controlResult(station, station.state.main, Math.max(0, gap), stopDistance, Number(speed) || 0, station.id, braking);
        if (!best || result.distanceToStopLine < best.distanceToStopLine) best = result;
      }
      return best || { signalId: null, state: null, mustStop: false, distanceToStopLine: Infinity, stopDistance: Infinity, speedLimit: Infinity };
    }
    function vehicleControl(x, z, yaw, speed, config) {
      if (Number(config && config.roadLayer) < 0 || config && config.tunnel) return { signalId: null, state: null, mustStop: false, distanceToStopLine: Infinity, stopDistance: null, speedLimit: Infinity };
      const f = { x: -Math.sin(yaw), z: -Math.cos(yaw) }, vehicleLength = Number(config && config.vehicleLength) || 4.5, braking = 2.2;
      let best = null;
      for (const station of stations) {
        const rx = station.x - x, rz = station.z - z;
        if (rx * rx + rz * rz > 160 * 160) continue;
        const alongMain = f.x * station.forward.x + f.z * station.forward.z, alongCross = f.x * station.crossForward.x + f.z * station.crossForward.z;
        const axis = Math.abs(alongMain) > .91 ? 'main' : Math.abs(alongCross) > .91 && station.kind === 'junction' ? 'cross' : null;
        if (!axis) continue;
        const axisF = axis === 'main' ? station.forward : station.crossForward;
        const sign = f.x * axisF.x + f.z * axisF.z >= 0 ? 1 : -1;
        const approach = { x: axisF.x * sign, z: axisF.z * sign }, right = { x: -approach.z, z: approach.x };
        const width = axis === 'main' ? station.width : station.crossWidth, setback = axis === 'main' ? station.setback : station.crossSetback;
        // Distance is measured along the controlled approach, and a lateral
        // test excludes parallel roads and unrelated nearby junction arms.
        const lateral = -rx * right.x - rz * right.z;
        if (lateral < (axis === 'main' && station.oneWay ? -width / 2 - .8 : -.8) || lateral > width / 2 + .8) continue;
        const gap = rx * approach.x + rz * approach.z - setback - vehicleLength / 2;
        if (gap < -.35 || gap > 130) continue;
        const result = controlResult(station, station.state[axis], Math.max(0, gap), null, Number(speed) || 0, null, braking);
        if (!best || result.distanceToStopLine < best.distanceToStopLine) best = result;
      }
      return best || { signalId: null, state: null, mustStop: false, distanceToStopLine: Infinity, stopDistance: null, speedLimit: Infinity };
    }
    function pedestrianControl(signalId) {
      const station = stations.find(s => s.id === signalId);
      return station ? { signalId, state: station.state.pedestrian, mayEnter: station.state.pedestrianEntry, clearance: station.state.pedestrianClearance } : { signalId: null, state: null, mayEnter: false, clearance: false };
    }
    function update(dt, distance) {
      if (disposed) return;
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, .25) : 0; elapsed += step;
      const pose = Number.isFinite(distance) ? routeSample(distance) : null;
      for (const station of stations) {
        station.group.visible = !pose || Math.hypot(station.x - pose.x, station.z - pose.z) < 650;
        paint(station); updateActors(station, step);
      }
    }
    function getState() {
      return { elapsed, signals: stations.map(s => ({ id: s.id, sourceIds: s.sourceIds.slice(), source: s.source, kind: s.kind, x: s.x, z: s.z, distance: s.at, stopLineDistance: s.routeStopLine, width: s.width, crossWidth: s.crossWidth, setback: s.setback, yaw: s.yaw, cycle: s.cycle, state: Object.assign({}, s.state), visible: s.group.visible, pedestrians: s.actors.map(a => ({ walking: a.walking, progress: a.progress, enteredOn: a.enteredOn, x: a.person.group.position.x, z: a.person.group.position.z })) })) };
    }
    update(0, 0);
    const metadata = { kind: 'coordinated-simulated-signals', mappedSignalNodes: new Set(sourceNodes.map(n => String(n.id || JSON.stringify(n.point || n.coordinates)))).size, mappedStations: stations.filter(s => s.source === 'mapped-signal').length, estimatedStations: stations.filter(s => s.source === 'estimated-regulation').length, controlledJunctions: stations.filter(s => s.kind === 'junction').length, pedestrianCrossings: stations.filter(s => s.kind === 'pedestrian-crossing').length, stationCount: stations.length, vehicleHeads: stations.reduce((n, s) => n + (s.kind === 'junction' ? 4 : 2), 0), pedestrianHeads: stations.reduce((n, s) => n + (s.kind === 'junction' ? 8 : 4), 0), crossingPedestrians: stations.reduce((n, s) => n + s.actors.length, 0), timing: 'simulated, not a live traffic-light feed', placement: 'mapped OSM signal nodes and separately labelled estimated regulation at major mapped arterial junctions; centres, widths and stop lines are interpreted' };
    return { group, metadata, update, getControl, getSpeedLimit: (distance, speed, config) => getControl(distance, speed, config).speedLimit, vehicleControl, pedestrianControl, getState,
      reset() { playerCommitments = new Set(); },
      dispose() { if (disposed) return; disposed = true; for (const station of stations) for (const a of station.actors) if (a.person.dispose) a.person.dispose(); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); group.clear(); }
    };
  }
  global.Bus108TrafficSignals = { create };
})(window);
