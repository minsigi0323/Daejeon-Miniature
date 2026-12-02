/* Ambient vehicles on mapped Daejeon carriageways. Density, schedules, lane
 * choice and the decorative 108 displays are simulations, not live bus data. */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    if (!data || !data.features || typeof options.sampleRoute !== 'function') throw new Error('도심 교통 경로 자료가 없습니다.');
    const group = new THREE.Group(); group.name = '108 · populated mapped city traffic';
    const geometryResources = new Set(), materials = new Set(), textures = new Set();
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const mod = (v, n) => ((v % n) + n) % n;
    const toXZ = p => ({ x: Number(p[0]), z: -Number(p[1]) });
    const samplePlayer = options.sampleRoute, routeLength = Number(data.route.length) || 2084;
    const sourceRoads = [], edges = [], nodes = new Map();
    const key = point => Math.round(point.x * 2) + ',' + Math.round(point.z * 2);
    const walkways = [];
    function closest(point, edge) {
      const dx = edge.b.x - edge.a.x, dz = edge.b.z - edge.a.z;
      const t = clamp(((point.x - edge.a.x) * dx + (point.z - edge.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = edge.a.x + dx * t, z = edge.a.z + dz * t;
      return { x, z, t, distance: Math.hypot(point.x - x, point.z - z) };
    }
    for (const road of data.features.roads || []) {
      const tags = Object.assign({}, road.properties || {}, road.tags || {}), points = (road.points || []).map(toXZ);
      if (points.length < 2 || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
      const width = Number(road.width || road.renderWidth || tags.renderWidth || parseFloat(tags.width)) || Math.max(3.2, (Number(tags.lanes) || 2) * 3.25);
      const footway = ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(tags.highway);
      if (!footway && width < 3.2) continue;
      const record = { id: road.id, points, width, tags, lanes: Math.max(1, Number(tags.lanes) || Math.round(width / 3.3)), layer: Number(tags.layer) || 0 };
      if (!footway) sourceRoads.push(record);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z); if (length < .05) continue;
        if (footway) { if (tags.footway === 'sidewalk') walkways.push({ a, b, width, layer: record.layer }); continue; }
        const append = (a, b) => {
          const edge = { a, b, length, road: record, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, from: key(a), to: key(b) };
          edges.push(edge);
          if (!nodes.has(edge.from)) nodes.set(edge.from, { outgoing: [], incoming: [] });
          if (!nodes.has(edge.to)) nodes.set(edge.to, { outgoing: [], incoming: [] });
          nodes.get(edge.from).outgoing.push(edge); nodes.get(edge.to).incoming.push(edge);
        };
        if (String(tags.oneway) === '-1') append(b, a);
        else { append(a, b); if (!/^(yes|1|true)$/.test(String(tags.oneway))) append(b, a); }
      }
    }
    if (!edges.length) throw new Error('주변 도로를 찾을 수 없습니다.');
    const sidewalkGrid = new Map();
    for (const sidewalk of walkways) {
      for (let x = Math.floor((Math.min(sidewalk.a.x, sidewalk.b.x) - 3) / 24); x <= Math.floor((Math.max(sidewalk.a.x, sidewalk.b.x) + 3) / 24); x++) {
        for (let z = Math.floor((Math.min(sidewalk.a.z, sidewalk.b.z) - 3) / 24); z <= Math.floor((Math.max(sidewalk.a.z, sidewalk.b.z) + 3) / 24); z++) {
          const k = x + ',' + z; if (!sidewalkGrid.has(k)) sidewalkGrid.set(k, []); sidewalkGrid.get(k).push(sidewalk);
        }
      }
    }
    function sidewalkCost(point, edge) {
      let cost = 0;
      for (const sidewalk of sidewalkGrid.get(Math.floor(point.x / 24) + ',' + Math.floor(point.z / 24)) || []) {
        if (sidewalk.layer !== edge.road.layer) continue;
        const dx = sidewalk.b.x - sidewalk.a.x, dz = sidewalk.b.z - sidewalk.a.z;
        if (Math.abs((dx * edge.dx + dz * edge.dz) / (Math.hypot(dx, dz) || 1)) < .85) continue;
        const overlap = sidewalk.width / 2 + 1.7 - closest(point, sidewalk).distance;
        if (overlap > 0) cost += overlap * overlap * 100;
      }
      return cost;
    }
    function compatibleCandidates(wanted, heading, lanePreference) {
      const fx = -Math.sin(heading), fz = -Math.cos(heading), candidates = [];
      for (const edge of edges) {
        const alignment = edge.dx * fx + edge.dz * fz;
        if (alignment < .45) continue;
        const point = closest(wanted, edge); if (point.distance > 42) continue;
        const right = { x: -edge.dz, z: edge.dx }, safe = Math.max(0, edge.road.width / 2 - 1.6);
        const target = clamp((wanted.x - point.x) * right.x + (wanted.z - point.z) * right.z + (lanePreference || 0), -safe, safe);
        const rank = { primary: 0, primary_link: 1, secondary: 0, secondary_link: 1, tertiary: 1, tertiary_link: 2, unclassified: 4, residential: 7, service: 12 }[edge.road.tags.highway] ?? 4;
        for (const offset of new Set([target, safe * .55, 0, -safe * .55])) {
          const p = { x: point.x + right.x * offset, z: point.z + right.z * offset };
          candidates.push({ x: p.x, z: p.z, edge, offset, score: point.distance * point.distance * .055 + (1 - alignment) * 15 + rank + Math.pow(offset - target, 2) * .28 + sidewalkCost(p, edge) });
        }
      }
      return candidates.sort((a, b) => a.score - b.score).slice(0, 28);
    }
    function extension(endpoint, heading, backwards, meters) {
      const direction = { x: -Math.sin(heading), z: -Math.cos(heading) };
      let best = null;
      for (const edge of edges) {
        const alignment = edge.dx * direction.x + edge.dz * direction.z;
        if (alignment < .65) continue;
        const p = closest(endpoint, edge), score = p.distance + (1 - alignment) * 8;
        if (!best || score < best.score) best = { edge, p, score };
      }
      if (!best || best.p.distance > 18) return [];
      const result = [], visited = new Set(); let edge = best.edge, remaining = meters, cursor = best.p;
      for (let steps = 0; edge && steps < 80 && remaining > 0; steps++) {
        const end = backwards ? edge.a : edge.b, travel = Math.hypot(end.x - cursor.x, end.z - cursor.z);
        const right = { x: -edge.dz, z: edge.dx }, safe = Math.max(0, edge.road.width / 2 - 1.6);
        const ideal = clamp((endpoint.x - best.p.x) * -best.edge.dz + (endpoint.z - best.p.z) * best.edge.dx, -safe, safe);
        for (let along = 4; along <= travel + .01; along += 4) {
          const t = clamp(Math.min(along, remaining) / (travel || 1), 0, 1);
          result.push({ x: cursor.x + (end.x - cursor.x) * t + right.x * ideal, z: cursor.z + (end.z - cursor.z) * t + right.z * ideal, edge, offset: ideal });
          if (along >= remaining) break;
        }
        remaining -= travel; visited.add(edge);
        const at = nodes.get(backwards ? edge.from : edge.to);
        const choices = at ? (backwards ? at.incoming : at.outgoing).filter(candidate => !visited.has(candidate) && candidate !== edge && candidate.road.width >= 4 && edge.dx * candidate.dx + edge.dz * candidate.dz > .35) : [];
        choices.sort((a, b) => (1 - edge.dx * a.dx - edge.dz * a.dz) * 10 + (a.road.id === edge.road.id ? -2 : 0) - ((1 - edge.dx * b.dx - edge.dz * b.dz) * 10 + (b.road.id === edge.road.id ? -2 : 0)));
        edge = choices[0]; cursor = end;
      }
      return result;
    }
    function makeTrack(id, kind, samples) {
      const first = samples[0], last = samples[samples.length - 1];
      const beforeHeading = Math.atan2(-(samples[1].x - first.x), -(samples[1].z - first.z));
      const afterHeading = Math.atan2(-(last.x - samples[samples.length - 2].x), -(last.z - samples[samples.length - 2].z));
      const before = extension(first, beforeHeading, true, 220).reverse(), after = extension(last, afterHeading, false, 220);
      const points = [...before, ...samples, ...after].filter((point, i, array) => !i || Math.hypot(point.x - array[i - 1].x, point.z - array[i - 1].z) > .05);
      const cumulative = [0]; for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
      const length = cumulative[cumulative.length - 1];
      function pointAt(distance) {
        const d = clamp(distance, 0, length); let lo = 1, hi = cumulative.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cumulative[mid] < d) lo = mid + 1; else hi = mid; }
        const i = lo, a = points[i - 1], b = points[i], t = clamp((d - cumulative[i - 1]) / (cumulative[i] - cumulative[i - 1] || 1), 0, 1);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, edge: t < .5 ? a.edge : b.edge, i };
      }
      function sample(distance) {
        const p = pointAt(distance), before = pointAt(distance - 3), after = pointAt(distance + 4);
        return Object.assign(p, { yaw: Math.atan2(-(after.x - before.x), -(after.z - before.z)), roadId: p.edge ? p.edge.road.id : null, roadWidth: p.edge ? p.edge.road.width : 0, y: p.edge && p.edge.road.tags.bridge === 'yes' ? .03 : -.10 });
      }
      function project(point) {
        let best = null;
        for (let i = 1; i < points.length; i++) {
          const p = closest(point, { a: points[i - 1], b: points[i] });
          if (!best || p.distance < best.distance) best = { distance: p.distance, at: cumulative[i - 1] + (cumulative[i] - cumulative[i - 1]) * p.t };
        }
        return best.at;
      }
      return { id, kind, points, cumulative, length, sample, project, beforeMeters: before.length ? cumulative[before.length] : 0 };
    }
    function corridor(kind) {
      const layers = [], stations = [];
      for (let distance = 0; distance <= routeLength; distance += 4) stations.push(Math.min(distance, routeLength));
      if (stations[stations.length - 1] !== routeLength) stations.push(routeLength);
      if (kind === 'opposite') stations.reverse();
      for (const distance of stations) {
        const player = samplePlayer(distance), reverse = kind === 'opposite';
        const wanted = kind === 'adjacent' ? { x: player.x - Math.cos(player.yaw) * 3.3, z: player.z + Math.sin(player.yaw) * 3.3 } : { x: player.centerX ?? player.x, z: player.centerZ ?? player.z };
        const candidates = compatibleCandidates(wanted, player.yaw + (reverse ? Math.PI : 0), 0);
        if (!candidates.length) continue;
        const previous = layers[layers.length - 1];
        for (const candidate of candidates) {
          candidate.cost = candidate.score; candidate.parent = -1;
          if (!previous) continue;
          let best = Infinity;
          for (let i = 0; i < previous.length; i++) {
            const jump = Math.hypot(candidate.x - previous[i].x, candidate.z - previous[i].z);
            const cost = previous[i].cost + Math.pow(jump - 4, 2) * 2 + (jump > 13 ? 500 : 0) + (candidate.edge.road.id === previous[i].edge.road.id ? 0 : .3);
            if (cost < best) { best = cost; candidate.parent = i; }
          }
          candidate.cost += best;
        }
        layers.push(candidates);
      }
      if (layers.length < 20) return null;
      let index = layers[layers.length - 1].reduce((best, item, i, array) => item.cost < array[best].cost ? i : best, 0);
      const samples = [];
      for (let i = layers.length - 1; i >= 0; i--) { const point = layers[i][index]; samples[i] = point; index = point.parent; }
      const smoothed = samples.map((point, i) => {
        let x = 0, z = 0, w = 0;
        for (let j = -1; j <= 1; j++) { const p = samples[clamp(i + j, 0, samples.length - 1)], weight = j ? 1 : 3; x += p.x * weight; z += p.z * weight; w += weight; }
        return Object.assign({}, point, { x: x / w, z: z / w });
      });
      return makeTrack(kind, kind, smoothed);
    }
    const playerSamples = [];
    for (let distance = 0; distance <= routeLength; distance += 3) {
      const p = samplePlayer(distance), candidates = compatibleCandidates(p, p.yaw, 0);
      playerSamples.push({ x: p.x, z: p.z, edge: candidates[0] && candidates[0].edge });
    }
    const end = samplePlayer(routeLength); playerSamples.push({ x: end.x, z: end.z, edge: compatibleCandidates(end, end.yaw, 0)[0]?.edge });
    const tracks = [makeTrack('following', 'following', playerSamples), corridor('adjacent'), corridor('opposite')].filter(Boolean);
    const byTrack = new Map(tracks.map(track => [track.id, track]));
    if (!byTrack.has('opposite')) throw new Error('반대편 도로의 연속 경로를 찾을 수 없습니다.');

    const unitBox = new THREE.BoxGeometry(1, 1, 1); geometryResources.add(unitBox);
    function vehicleGeometry(type, busColor) {
      const parts = [];
      const box = (color, x, y, z, sx, sy, sz) => {
        const object = new THREE.Mesh(unitBox); object.position.set(x, y, z); object.scale.set(sx, sy, sz); object.updateMatrix();
        const geometry = unitBox.toNonIndexed().applyMatrix4(object.matrix), rgb = new THREE.Color(color), attribute = new Float32Array(geometry.getAttribute('position').count * 3);
        for (let i = 0; i < attribute.length; i += 3) attribute.set([rgb.r, rgb.g, rgb.b], i);
        geometry.setAttribute('color', new THREE.BufferAttribute(attribute, 3)); parts.push(geometry);
      };
      if (type === 'bus') {
        box(busColor, 0, 1.55, 0, 2.50, 2.55, 11.5); box('#d8d9d1', 0, 2.91, 0, 2.48, .16, 11.3);
        box('#182e38', 0, 2.03, -5.79, 2.20, 1.34, .06); box('#183039', 0, 2.03, 5.79, 2.20, 1.29, .06);
        for (const side of [-1, 1]) {
          for (let z = -4.2; z <= 4.4; z += 1.45) box('#203943', side * 1.255, 2.1, z, .035, 1.11, 1.20);
          for (const z of [-3.7, 3.5]) box('#293438', side * 1.18, .51, z, .18, .85, .95);
          box('#d1d9cd', side * 1.25, 1.23, 0, .03, .11, 10.7);
        }
        box('#d6d5b8', 0, .86, -5.80, 1.85, .18, .05); box('#b75547', 0, .86, 5.80, 1.95, .16, .05);
      } else {
        const van = type === 'delivery', suv = type === 'suv';
        const width = van ? 1.92 : suv ? 1.89 : 1.80, length = van ? 5.0 : suv ? 4.65 : 4.25;
        box('#d9ddda', 0, .64, 0, width, .70, length);
        box(van ? '#bbc5c5' : '#384d57', 0, van ? 1.56 : suv ? 1.26 : 1.12, van ? .35 : .10, width - .17, van ? 1.40 : suv ? .71 : .58, van ? 3.7 : 2.2);
        if (!van) box('#d6ddd9', 0, suv ? 1.64 : 1.45, .2, width - .23, .08, 1.75);
        else box('#29454d', 0, 1.50, -1.65, width - .23, .85, 1.10);
        box('#e3dfbd', 0, .75, -length / 2 - .025, width - .25, .17, .04); box('#b75d50', 0, .75, length / 2 + .025, width - .25, .16, .04);
        if (type === 'taxi') box('#e1b96d', 0, 1.56, -.05, .65, .19, .30);
        for (const side of [-1, 1]) for (const z of [-length * .29, length * .29]) box('#293337', side * width * .48, .34, z, .14, .56, .70);
      }
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) {
        const array = new Float32Array(parts.reduce((sum, part) => sum + part.getAttribute(name).array.length, 0)); let cursor = 0;
        for (const part of parts) { array.set(part.getAttribute(name).array, cursor); cursor += part.getAttribute(name).array.length; }
        geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
      }
      for (const part of parts) part.dispose(); geometry.computeBoundingSphere(); geometryResources.add(geometry); return geometry;
    }
    const vehicleMaterial = new THREE.MeshLambertMaterial({ vertexColors: true }); materials.add(vehicleMaterial);
    const specifications = [
      { type: 'sedan', count: 40, width: 1.80, length: 4.25 }, { type: 'suv', count: 18, width: 1.89, length: 4.65 },
      { type: 'taxi', count: 10, width: 1.80, length: 4.25 }, { type: 'delivery', count: 12, width: 1.92, length: 5.0 },
      { type: 'bus', color: '#276da9', count: 6, width: 2.55, length: 11.7 }, { type: 'bus', color: '#5d9565', count: 6, width: 2.55, length: 11.7 }
    ];
    const batches = [], actors = [], initialPlayer = samplePlayer(0), playerTrackPositions = new Map(tracks.map(track => [track.id, track.project(initialPlayer)]));
    const palette = ['#dce0da', '#a8b5b9', '#71888e', '#67727d', '#8c847b', '#c9c7b9'];
    let serial = 0, carSerial = 0, busSerial = 0;
    for (const spec of specifications) {
      const mesh = new THREE.InstancedMesh(vehicleGeometry(spec.type, spec.color), vehicleMaterial, spec.count); mesh.name = 'city traffic ' + spec.type + (spec.color || ''); mesh.frustumCulled = false; group.add(mesh); batches.push(mesh);
      for (let index = 0; index < spec.count; index++) {
        const isBus = spec.type === 'bus', ordinal = isBus ? busSerial++ : carSerial++;
        const trackId = isBus ? ordinal < 4 ? 'opposite' : ordinal < 6 ? 'adjacent' : ordinal < 8 ? 'following' : ordinal < 10 ? 'opposite' : ordinal === 10 ? 'adjacent' : 'following' : ordinal % 4 < 2 ? 'opposite' : ordinal % 4 === 2 ? 'adjacent' : 'following';
        const track = byTrack.get(trackId) || tracks[0], anchor = playerTrackPositions.get(track.id);
        let offset;
        if (isBus) offset = track.kind === 'opposite' ? -155 - ordinal * 220 : ordinal % 2 ? 165 + Math.floor(ordinal / 4) * 100 : -165 - Math.floor(ordinal / 4) * 100;
        else if (track.kind === 'opposite') offset = -38 - Math.floor(ordinal / 4) * 58 - (ordinal % 2) * 27;
        else offset = ordinal % 8 < 4 ? 30 + Math.floor(ordinal / 8) * 115 : -38 - Math.floor(ordinal / 8) * 115;
        const pacing = isBus && ordinal === 4;
        if (pacing) offset = 2;
        const distance = mod(anchor + offset, track.length);
        const actor = { id: 'traffic-' + serial++, type: spec.type, bus: isBus, width: spec.width, length: spec.length, mesh, slot: index, track, distance, speed: pacing ? .25 : isBus ? 10 : 11 + ordinal % 4, desiredSpeed: isBus ? 10.5 : 11.5 + ordinal % 4, paceUntil: pacing ? 9 : 0, pose: track.sample(distance), recycled: 0, lastRecycleCameraDistance: null, passed: false };
        actors.push(actor);
        mesh.setColorAt(index, new THREE.Color(isBus ? '#ffffff' : spec.type === 'taxi' ? '#d9b67e' : palette[ordinal % palette.length]));
      }
    }
    // Spread duplicates deterministically without changing the density near the
    // observer. Each lane has a real longitudinal leader before the first frame.
    for (const track of tracks) {
      const list = actors.filter(actor => actor.track === track).sort((a, b) => a.distance - b.distance);
      for (let i = 1; i < list.length; i++) list[i].distance = Math.min(track.length - 2, Math.max(list[i].distance, list[i - 1].distance + (list[i].length + list[i - 1].length) / 2 + 16));
    }
    const ledCanvas = document.createElement('canvas'); ledCanvas.width = 128; ledCanvas.height = 32;
    const ledContext = ledCanvas.getContext('2d'); ledContext.fillStyle = '#102b2a'; ledContext.fillRect(0, 0, 128, 32); ledContext.fillStyle = '#78d7b0'; ledContext.font = 'bold 27px monospace'; ledContext.textAlign = 'center'; ledContext.fillText('108', 64, 26);
    const ledTexture = new THREE.CanvasTexture(ledCanvas); ledTexture.magFilter = THREE.NearestFilter; textures.add(ledTexture);
    const ledMaterial = new THREE.MeshBasicMaterial({ map: ledTexture, side: THREE.DoubleSide }); materials.add(ledMaterial);
    const ledGeometry = new THREE.PlaneGeometry(1.30, .34); ledGeometry.rotateY(Math.PI); ledGeometry.translate(0, 2.62, -5.835); geometryResources.add(ledGeometry);
    const busActors = actors.filter(actor => actor.bus), ledMesh = new THREE.InstancedMesh(ledGeometry, ledMaterial, busActors.length); ledMesh.name = 'illustrative bus route displays'; ledMesh.frustumCulled = false; group.add(ledMesh);
    for (let index = 0; index < busActors.length; index++) ledMesh.setColorAt(index, new THREE.Color('#ffffff'));
    const metadata = {
      kind: 'simulated traffic on actual mapped roads', vehicleCount: actors.length, carCount: actors.filter(actor => !actor.bus).length, busCount: busActors.length,
      vehicleTypes: ['sedan', 'suv', 'taxi', 'delivery', 'city bus'], drawBatches: batches.length + 1,
      source: 'OpenStreetMap carriageway geometry and supplied 108 route', attribution: '© OpenStreetMap contributors',
      traffic: 'simulated density, timing, lane choice and route display; not live operation',
      initialNeighbour: 'one adjacent city bus starts slightly ahead and overtakes gently for nine seconds, leaving the window scenery open',
      recycling: 'both old and new positions must be more than 160 metres from the observer',
      tracks: tracks.map(track => ({ id: track.id, meters: Math.round(track.length), points: track.points.length }))
    };
    let elapsed = 0, passedCars = 0, passedBuses = 0, lastTravel = 0, lastPlayer = initialPlayer, lastBusPass = null;
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    function render() {
      for (const actor of actors) {
        actor.pose = actor.track.sample(actor.distance);
        position.set(actor.pose.x, actor.pose.y, actor.pose.z); rotation.setFromAxisAngle(up, actor.pose.yaw); matrix.compose(position, rotation, scale); actor.mesh.setMatrixAt(actor.slot, matrix);
        if (actor.bus) ledMesh.setMatrixAt(busActors.indexOf(actor), matrix);
      }
      for (const mesh of [...batches, ledMesh]) mesh.instanceMatrix.needsUpdate = true;
    }
    function update(dt, frame) {
      frame = frame || {}; const player = frame.pose || samplePlayer(Number(frame.travel) || 0);
      const previousPlayer = lastPlayer;
      lastPlayer = player; lastTravel = Number(frame.travel) || 0;
      const seconds = frame.paused ? 0 : Math.min(1, Math.max(0, Number(dt) || 0));
      if (seconds <= 0) return;
      const playerStations = new Map(tracks.map(track => {
        const at = track.project(player), p = track.sample(at);
        return [track.id, { at, lateralDistance: Math.hypot(p.x - player.x, p.z - player.z) }];
      }));
      const currentPlayerRoad = sourceRoads.find(road => road.id === player.matchedRoadId);
      const substeps = Math.max(1, Math.ceil(seconds / .1)), step = seconds / substeps;
      for (let n = 0; n < substeps; n++) {
        elapsed += step;
        for (const actor of actors) actor.pose = actor.track.sample(actor.distance);
        const advances = [];
        for (const actor of actors) {
          let desired = actor.desiredSpeed, maximum = actor.track.length - actor.distance;
          if (actor.paceUntil > elapsed) {
            const playerAt = playerStations.get(actor.track.id).at;
            desired = clamp((Number(frame.playerSpeed) || 0) + .25 + (playerAt + 2 + elapsed * .25 - actor.distance) * .9, 0, 12);
          }
          const leader = actors.filter(other => other !== actor && other.track === actor.track && other.distance > actor.distance).sort((a, b) => a.distance - b.distance)[0];
          if (leader) {
            const gap = leader.distance - actor.distance - (leader.length + actor.length) / 2;
            maximum = Math.min(maximum, Math.max(0, gap - 5)); desired = Math.min(desired, Math.max(0, (gap - 10) * .65));
          }
          const playerStation = playerStations.get(actor.track.id);
          if (actor.track.kind !== 'opposite' && playerStation.at > actor.distance && playerStation.at - actor.distance < 100 && playerStation.lateralDistance < (actor.width + 2.55) / 2 + .75) {
            // Arc distance remains valid through a turn while a tangent-only
            // front/behind test briefly points outside the bending lane.
            const gap = playerStation.at - actor.distance - (actor.length + 12.2) / 2;
            maximum = Math.min(maximum, Math.max(0, gap - 7)); desired = Math.min(desired, Math.max(0, (gap - 12) * .65));
          }
          const dx = player.x - actor.pose.x, dz = player.z - actor.pose.z;
          const forward = -dx * Math.sin(actor.pose.yaw) - dz * Math.cos(actor.pose.yaw), lateral = dx * Math.cos(actor.pose.yaw) - dz * Math.sin(actor.pose.yaw);
          if (forward > 0 && Math.abs(lateral) < (actor.width + 2.55) / 2 + .75 && Math.cos(actor.pose.yaw - player.yaw) > .6) {
            const gap = forward - (actor.length + 12.2) / 2;
            maximum = Math.min(maximum, Math.max(0, gap - 5)); desired = Math.min(desired, Math.max(0, (gap - 10) * .65));
          }
          for (const zone of frame.constructionZones || []) {
            const center = zone.center || zone;
            if (!Number.isFinite(center.x) || !Number.isFinite(center.z)) continue;
            if (Math.hypot(actor.pose.x - center.x, actor.pose.z - center.z) < (zone.radius || 25)) desired = Math.min(desired, Number(zone.speedLimit) || 5);
          }
          actor.speed = Math.max(0, actor.speed + clamp(desired - actor.speed, -4.5 * step, 1.6 * step));
          advances.push(Math.min(maximum, actor.speed * step));
        }
        for (let i = 0; i < actors.length; i++) {
          const actor = actors[i], before = actor.pose;
          actor.distance += advances[i];
          const after = actor.track.sample(actor.distance), observerDistance = Math.hypot(after.x - player.x, after.z - player.z);
          const oldObserver = n === 0 ? previousPlayer : player;
          const oldForward = -(before.x - oldObserver.x) * Math.sin(oldObserver.yaw) - (before.z - oldObserver.z) * Math.cos(oldObserver.yaw);
          const newForward = -(after.x - player.x) * Math.sin(player.yaw) - (after.z - player.z) * Math.cos(player.yaw);
          const localX = (after.x - player.x) * Math.cos(player.yaw) - (after.z - player.z) * Math.sin(player.yaw);
          const sameGrade = !currentPlayerRoad || !after.edge || currentPlayerRoad.layer === after.edge.road.layer;
          if (actor.track.kind === 'opposite' && oldForward >= 0 && newForward < 0 && Math.abs(localX) < 15 && sameGrade) {
            if (actor.bus) { passedBuses++; lastBusPass = { second: elapsed, localX, sameGrade, roadId: actor.pose.roadId }; } else passedCars++;
          }
          if (actor.distance >= actor.track.length - .05) {
            const beginning = actor.track.sample(0), beginningDistance = Math.hypot(beginning.x - player.x, beginning.z - player.z);
            const occupied = actors.some(other => other !== actor && other.track === actor.track && other.distance < 32);
            if (observerDistance > 160 && beginningDistance > 160 && !occupied) {
              actor.distance = 0; actor.speed = actor.desiredSpeed; actor.recycled++; actor.lastRecycleCameraDistance = Math.min(observerDistance, beginningDistance);
            }
          }
        }
      }
      render();
    }
    function getState() {
      return {
        elapsed, travel: lastTravel, vehicleCount: actors.length, passedCars, passedBuses, lastBusPass,
        nearbyVehicles: actors.filter(actor => Math.hypot(actor.pose.x - lastPlayer.x, actor.pose.z - lastPlayer.z) < 140).length,
        nearbyBuses: actors.filter(actor => actor.bus && Math.hypot(actor.pose.x - lastPlayer.x, actor.pose.z - lastPlayer.z) < 180).length,
        vehicles: actors.map(actor => ({ id: actor.id, type: actor.type, track: actor.track.id, distance: actor.distance, speed: actor.speed, pacing: actor.paceUntil > elapsed, x: actor.pose.x, y: actor.pose.y, z: actor.pose.z, yaw: actor.pose.yaw, width: actor.width, length: actor.length, roadId: actor.pose.roadId, roadWidth: actor.pose.roadWidth, recycled: actor.recycled, lastRecycleCameraDistance: actor.lastRecycleCameraDistance }))
      };
    }
    render();
    return { group, metadata, update, getState, dispose() { for (const geometry of geometryResources) geometry.dispose(); for (const material of materials) material.dispose(); for (const texture of textures) texture.dispose(); if (group.parent) group.parent.remove(group); } };
  }
  window.Bus108UrbanTraffic = Object.freeze({ create });
})();
