/* Original pedestrian activity on supplied mapped walking paths. */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    const factory = options.createPerson || (window.Bus108Person && window.Bus108Person.create);
    if (!factory || typeof options.sampleRoute !== 'function') throw new Error('거리 사람 모형 또는 보도 자료가 없습니다.');
    const group = new THREE.Group(); group.name = '108 · people on mapped walking paths';
    const sampleRoute = options.sampleRoute, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const toXZ = p => ({ x: Number(p[0]), z: -Number(p[1]) });
    const tagsOf = feature => Object.assign({}, feature.properties || {}, feature.tags || {});
    const roads = [], paths = [], waters = [], buildings = [];
    const within = (p, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
      }
      return inside;
    };
    const inRings = (point, rings) => within(point, rings[0]) && !rings.slice(1).some(ring => within(point, ring));
    function ringsOf(feature) { return (feature.rings || []).map(ring => ring.map(toXZ)); }
    for (const building of data.features.buildings || []) { const rings = ringsOf(building); if (rings[0]) buildings.push(rings); }
    for (const area of data.features.areas || []) {
      const tags = tagsOf(area), rings = ringsOf(area);
      if (rings[0] && (area.kind === 'water' || tags.natural === 'water' || tags.waterway === 'riverbank' || tags.water)) waters.push(rings);
    }
    function polygonIndex(polygons){
      const grid=new Map(),cell=80;
      for(const rings of polygons){const outer=rings[0],xs=outer.map(p=>p.x),zs=outer.map(p=>p.z);for(let x=Math.floor(Math.min(...xs)/cell);x<=Math.floor(Math.max(...xs)/cell);x++)for(let z=Math.floor(Math.min(...zs)/cell);z<=Math.floor(Math.max(...zs)/cell);z++){const key=x+','+z;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(rings);}}
      return point=>(grid.get(Math.floor(point.x/cell)+','+Math.floor(point.z/cell))||[]).some(rings=>inRings(point,rings));
    }
    const inBuilding=polygonIndex(buildings),inWater=polygonIndex(waters);
    const surfaceHeight=point=>typeof options.getWalkSurfaceHeight==='function'?options.getWalkSurfaceHeight(point):.005;
    function project(point, a, b) {
      const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = a.x + dx * t, z = a.z + dz * t;
      return { x, z, t, distance: Math.hypot(point.x - x, point.z - z) };
    }
    for (const road of data.features.roads || []) {
      const tags = tagsOf(road), points = (road.points || []).map(toXZ), width = Number(road.width || tags.renderWidth) || 2;
      if (points.length < 2 || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
      const pedestrian = ['footway', 'pedestrian', 'path'].includes(tags.highway) || tags.highway === 'cycleway' && ['yes', 'designated'].includes(tags.foot);
      if (pedestrian) {
        if (tags.footway !== 'crossing' && tags.foot !== 'no' && tags.access !== 'private') paths.push({ id: road.id, points, tags, width, layer: Number(tags.layer) || 0 });
      } else if (!['steps', 'cycleway'].includes(tags.highway)) {
        for (let i = 1; i < points.length; i++) roads.push({ a: points[i - 1], b: points[i], width, layer: Number(tags.layer) || 0 });
      }
    }
    const roadGrid = new Map();
    for (const road of roads) {
      for (let x = Math.floor((Math.min(road.a.x, road.b.x) - road.width / 2) / 24); x <= Math.floor((Math.max(road.a.x, road.b.x) + road.width / 2) / 24); x++) {
        for (let z = Math.floor((Math.min(road.a.z, road.b.z) - road.width / 2) / 24); z <= Math.floor((Math.max(road.a.z, road.b.z) + road.width / 2) / 24); z++) {
          const key = x + ',' + z; if (!roadGrid.has(key)) roadGrid.set(key, []); roadGrid.get(key).push(road);
        }
      }
    }
    const routeGrid=new Map(),routeCell=100;
    const routePoints=data.route.points.map(toXZ);
    for(let i=1;i<routePoints.length;i++){const a=routePoints[i-1],b=routePoints[i];for(let x=Math.floor((Math.min(a.x,b.x)-80)/routeCell);x<=Math.floor((Math.max(a.x,b.x)+80)/routeCell);x++)for(let z=Math.floor((Math.min(a.z,b.z)-80)/routeCell);z<=Math.floor((Math.max(a.z,b.z)+80)/routeCell);z++){const key=x+','+z;if(!routeGrid.has(key))routeGrid.set(key,[]);routeGrid.get(key).push({a,b});}}
    const nearRoute=point=>(routeGrid.get(Math.floor(point.x/routeCell)+','+Math.floor(point.z/routeCell))||[]).some(line=>project(point,line.a,line.b).distance<=80);
    function safe(point, path) {
      if(!nearRoute(point))return false;
      if (inBuilding(point)) return false;
      if(typeof options.isWalkablePoint==='function'&&!options.isWalkablePoint(point))return false;
      if (path.tags.bridge !== 'yes' && inWater(point)) return false;
      // Explicit mapped sidewalks take priority over estimated carriageway
      // widths where the source layers overlap; no new sidewalks are invented.
      if (typeof options.isWalkablePoint!=='function') {
        for (const road of roadGrid.get(Math.floor(point.x / 24) + ',' + Math.floor(point.z / 24)) || []) if (road.layer === path.layer && project(point, road.a, road.b).distance < road.width / 2 - .15) return false;
      }
      return true;
    }
    function makeTrack(path, points) {
      const distances = [0]; for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
      const length = distances[distances.length - 1]; if (length < 8) return null;
      function sample(distance) {
        const d = clamp(distance, 0, length); let i = 1; while (i < distances.length - 1 && distances[i] < d) i++;
        const a = points[i - 1], b = points[i], t = (d - distances[i - 1]) / (distances[i] - distances[i - 1] || 1);
        const point={x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};return { ...point,y:surfaceHeight(point), yaw: Math.atan2(-(b.x - a.x), -(b.z - a.z)) };
      }
      function closest(point) {
        let best = null;
        for (let i = 1; i < points.length; i++) {
          const p = project(point, points[i - 1], points[i]);
          if (!best || p.distance < best.distance) best = Object.assign(p, { at: distances[i - 1] + (distances[i] - distances[i - 1]) * p.t });
        }
        return best;
      }
      return { path, points, distances, length, sample, closest };
    }
    const tracks = [];
    for (const path of paths) {
      let run = [];
      const flush = () => { if (run.length > 1) { const track = makeTrack(path, run); if (track) tracks.push(track); } run = []; };
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1], b = path.points[i], d = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(d));
        for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
          const point = { x: a.x + (b.x - a.x) * step / steps, z: a.z + (b.z - a.z) * step / steps };
          if (safe(point, path)) run.push(point); else flush();
        }
      }
      flush();
    }
    if (!tracks.length) throw new Error('안전한 보행 경로를 찾을 수 없습니다.');
    const initialPose = sampleRoute(0), actors = [], walkers = [], waiting = [];
    const actorDescriptor = actor => ({ id: actor.id, seed: actor.seed, variant: actor.variant, point: [actor.point.x, actor.point.y, actor.point.z], sourcePathId: actor.track.path.id, stopId: actor.stopId || null });
    function personActor(id, seed, track, distance, kind, stopId) {
      const variant = ['casual', 'student', 'older', 'commuter'][seed % 4], person = factory.length >= 2 ? factory(THREE, { seed, variant, phone: seed % 5 === 0, bag: seed % 3 === 0 }) : factory({ seed, variant, phone: seed % 5 === 0, bag: seed % 3 === 0 });
      const actor = { id, seed, variant, person, track, distance: clamp(distance, 0, track.length), kind, stopId, direction: seed % 2 ? 1 : -1, speed: .78 + (seed % 7) * .085, turnUntil: 0, yaw: track.sample(distance).yaw, claimed: false, point: track.sample(distance) };
      person.group.position.set(actor.point.x, actor.point.y, actor.point.z); person.group.rotation.y = actor.yaw; group.add(person.group); actors.push(actor); return actor;
    }
    function nearestTrack(point, preferLeft) {
      let best = null;
      for (const track of tracks) {
        const p = track.closest(point), dx = p.x - initialPose.x, dz = p.z - initialPose.z;
        const localX = Math.cos(initialPose.yaw) * dx - Math.sin(initialPose.yaw) * dz;
        const score = p.distance + (preferLeft && localX > -2 ? 100 : 0);
        if (!best || score < best.score) best = { track, at: p.at, score, point: p };
      }
      return best;
    }
    const walkerCount=Math.min(160,Math.max(44,Math.ceil((data.route.length||2084)/160)));
    for (let i = 0; i < walkerCount; i++) {
      const close = i < 14, pose = close ? initialPose : sampleRoute((i - 14) / Math.max(1,walkerCount-15) * (data.route.length || 2084));
      const side = close ? -1 : i % 2 ? -1 : 1, forward = close ? -35 + i * 7 : (i % 5 - 2) * 9;
      const point = { x: pose.x + Math.cos(pose.yaw) * side * 15 - Math.sin(pose.yaw) * forward, z: pose.z - Math.sin(pose.yaw) * side * 15 - Math.cos(pose.yaw) * forward };
      const selected = nearestTrack(point, close);
      let distance = clamp(selected.at + (i % 3 - 1) * 1.8, .3, selected.track.length - .3);
      for (let attempt = 0; attempt < 12; attempt++) {
        const p = selected.track.sample(distance);
        if (!actors.some(actor => Math.hypot(actor.point.x - p.x, actor.point.z - p.z) < 1.7)) break;
        distance = (distance + 2.2) % selected.track.length;
      }
      walkers.push(personActor('street-walker-' + i, 10800 + i * 17, selected.track, distance, 'walking'));
    }
    function worldPoint(pose, local) {
      return [pose.x + Math.cos(pose.yaw) * local[0] + Math.sin(pose.yaw) * local[2], local[1], pose.z - Math.sin(pose.yaw) * local[0] + Math.cos(pose.yaw) * local[2]];
    }
    const platforms = (data.route.stops || []).map((stop, index) => {
      const pose = sampleRoute(stop.distance), frontDoor = worldPoint(pose, [1.3, .28, -4.77]), middleDoor = worldPoint(pose, [1.3, .28, .36]);
      let selected = null;
      for (const track of tracks) {
        const candidate = track.closest({ x: frontDoor[0], z: frontDoor[2] }), dx = candidate.x - pose.x, dz = candidate.z - pose.z;
        const localX = Math.cos(pose.yaw) * dx - Math.sin(pose.yaw) * dz;
        if (localX < 1.5 || Math.hypot(candidate.x - stop.point[0], candidate.z + stop.point[1]) > 45) continue;
        if (!selected || candidate.distance < selected.distance) selected = Object.assign(candidate, { track });
      }
      if (!selected) return { id: String(stop.id || index), index, name: stop.name, frontDoor, middleDoor, boardingAllowed: false, reason: 'no verified walking path near this stop', waitingActorIds: [] };
      const pathEdgeDistance = Math.max(0, selected.distance - selected.track.path.width / 2);
      const waitingPoint = [selected.x, surfaceHeight(selected), selected.z], waitingActorIds = [];
      const offsets = selected.at < 2.2 ? [0, 1.9, 3.8] : selected.at > selected.track.length - 2.2 ? [0, -1.9, -3.8] : [-1.9, 0, 1.9];
      for (let i = 0; i < 3; i++) {
        const actor = personActor('stop-' + index + '-waiting-' + i, 20800 + index * 53 + i * 7, selected.track, selected.at + offsets[i], 'waiting', String(stop.id || index));
        const toBus = Math.atan2(-(pose.x - actor.point.x), -(pose.z - actor.point.z)); actor.yaw = toBus; actor.person.group.rotation.y = toBus;
        waiting.push(actor); waitingActorIds.push(actor.id);
      }
      const boardingAllowed = pathEdgeDistance <= 3.0;
      return { id: String(stop.id || index), index, name: stop.name, distance: stop.distance, coordinateSpace: 'absolute local-metre geographic root [x,y,z]', sourcePathId: selected.track.path.id, waitingPoint, frontDoor, middleDoor, sidewalkHeight: waitingPoint[1], centerToDoorDistance: selected.distance, accessDistance: pathEdgeDistance, boardingAllowed, reason: boardingAllowed ? 'mapped sidewalk edge is within three metres of the entrance' : 'mapped sidewalk is too far from the currently rendered bus lane; curb alignment is required', waitingActorIds };
    });
    let elapsed = 0, disposed = false, observer = initialPose;
    const metadata = { kind: 'simulated people on mapped pedestrian paths', walkerCount: walkers.length, waitingCount: waiting.length, pathCount: tracks.length, personCount: actors.length, cullRadiusMeters: 140, sidewalkPriority: 'all pedestrian tracks are clipped against the same rendered carriageway used by vehicles', source: 'OpenStreetMap walking paths and official stop points', attribution: '© OpenStreetMap contributors', ground: 'flat mapped sidewalks; pedestrian timing and appearance are simulated' };
    function update(dt, state) {
      if (disposed) return; state = state || {}; observer = state.pose || sampleRoute(Number(state.travel) || 0);
      const step = state.paused ? 0 : Math.max(0, Math.min(.1, Number(dt) || 0)); elapsed += step;
      for (const actor of actors) {
        if (actor.claimed) { actor.person.group.visible = false; continue; }
        let pose = 'standing', speed = 0;
        if (actor.kind === 'walking') {
          if (elapsed >= actor.turnUntil) {
            actor.distance += step * actor.speed * actor.direction;
            if (actor.distance <= .15 || actor.distance >= actor.track.length - .15) {
              actor.distance = clamp(actor.distance, .15, actor.track.length - .15); actor.direction *= -1; actor.turnUntil = elapsed + 1.2;
            } else { pose = 'walking'; speed = actor.speed; }
          }
          actor.point = actor.track.sample(actor.distance);
          const targetYaw = actor.point.yaw + (actor.direction < 0 ? Math.PI : 0), difference = Math.atan2(Math.sin(targetYaw - actor.yaw), Math.cos(targetYaw - actor.yaw));
          actor.yaw += difference * Math.min(1, step * 5);
        }
        actor.person.group.position.set(actor.point.x, actor.point.y, actor.point.z); actor.person.group.rotation.y = actor.yaw;
        const visible = Math.hypot(actor.point.x - observer.x, actor.point.z - observer.z) < 140; actor.person.group.visible = visible;
        if (visible) actor.person.update({ time: elapsed + actor.seed % 19, pose, speed, look: Math.sin(elapsed * .16 + actor.seed) * .12, phone: actor.kind === 'waiting' && actor.seed % 3 === 0 });
      }
    }
    function getStopPlatforms() { return platforms.map(platform => Object.assign({}, platform, { waitingActorIds: platform.waitingActorIds.slice(), frontDoor: platform.frontDoor.slice(), middleDoor: platform.middleDoor.slice(), waitingPoint: platform.waitingPoint && platform.waitingPoint.slice() })); }
    function takeWaiting(stopId, count) {
      const platform = platforms.find(platform => platform.id === String(stopId) || platform.index === Number(stopId)); if (!platform || !platform.boardingAllowed) return [];
      return waiting.filter(actor => actor.stopId === platform.id && !actor.claimed).slice(0, count === undefined ? 3 : Math.max(0, Number(count) || 0)).map(actor => { const descriptor = actorDescriptor(actor); actor.claimed = true; actor.person.group.visible = false; return descriptor; });
    }
    function returnWaiting(stopId, descriptors) {
      const platform = platforms.find(platform => platform.id === String(stopId) || platform.index === Number(stopId)); if (!platform) return;
      for (const descriptor of descriptors || []) { const actor = waiting.find(actor => actor.id === descriptor.id && actor.stopId === platform.id); if (actor) actor.claimed = false; }
      update(0, { pose: observer });
    }
    function getState() {
      return { elapsed, metadata, visiblePeople: actors.filter(actor => actor.person.group.visible && !actor.claimed).length, platforms: getStopPlatforms(), actors: actors.map(actor => Object.assign(actorDescriptor(actor), { kind: actor.kind, claimed: actor.claimed, visible: actor.person.group.visible, direction: actor.direction, distance: actor.distance, pathMeters: actor.track.length, sourcePathTags: actor.track.path.tags, yaw: actor.yaw })) };
    }
    update(0, { pose: initialPose });
    return { group, metadata, update, getState, getStopPlatforms, takeWaiting, returnWaiting, dispose() { disposed = true; for (const actor of actors) actor.person.dispose(); if (group.parent) group.parent.remove(group); } };
  }
  window.Bus108StreetPedestrians = Object.freeze({ create });
})();
