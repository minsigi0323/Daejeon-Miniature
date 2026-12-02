/* Ambient traffic follows a directed OSM road graph. Every actor uses the
 * permitted direction and the right-hand lanes of its actual carriageway.
 * Vehicle demand and signal timing are simulated, not live traffic. */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    if (!data || !data.features || typeof options.sampleRoute !== 'function') throw new Error('도심 교통 도로 자료가 없습니다.');
    const group = new THREE.Group(); group.name = '108 · directed mapped city traffic';
    const geometryResources = new Set(), materials = new Set(), textures = new Set();
    const samplePlayer = options.sampleRoute, routeLength = Number(data.route.length) || 2084;
    const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
    const roads = [], edges = [], nodes = new Map(), grid = new Map(), CELL = 48;
    const key = p => Math.round(p.x * 2) + ',' + Math.round(p.z * 2);
    const pedestrian = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'corridor', 'construction', 'proposed']);
    function closest(p, edge) {
      const t = clamp(((p.x - edge.a.x) * edge.dx + (p.z - edge.a.z) * edge.dz) / edge.length, 0, 1);
      const x = edge.a.x + edge.dx * edge.length * t, z = edge.a.z + edge.dz * edge.length * t;
      return { x, z, at: t * edge.length, distance: Math.hypot(p.x - x, p.z - z) };
    }
    for (const source of data.features.roads || []) {
      const tags = Object.assign({}, source.properties || {}, source.tags || {});
      if (pedestrian.has(tags.highway) || ((tags.access === 'no' || tags.motor_vehicle === 'no') && tags.bus !== 'yes')) continue;
      const width = Number(source.width || source.renderWidth || tags.renderWidth || parseFloat(tags.width)) || (Number(tags.lanes) || 2) * 3.25;
      const direction = String(tags.oneway) === '-1' ? -1 : /^(yes|1|true)$/.test(String(tags.oneway)) || tags.junction === 'roundabout' ? 1 : 0;
      if (width < (direction ? 3.2 : 5.8)) continue;
      const points = (source.points || []).map(p => ({ x: Number(p[0]), z: -Number(p[1]) }));
      const road = { id: source.id, tags, width, oneWay: direction !== 0, lanes: Math.max(1, Number(tags.lanes) || Math.round(width / 3.25)), layer: Number(tags.layer) || 0 }; roads.push(road);
      for (let i = 1; i < points.length; i++) {
        const length = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z); if (length < .05) continue;
        const append = (a, b, reversed) => {
          const edge = { id: edges.length, road, a, b, length, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length, reversed, from: key(a), to: key(b) };
          edges.push(edge); if (!nodes.has(edge.from)) nodes.set(edge.from, []); nodes.get(edge.from).push(edge);
          for (let x = Math.floor(Math.min(a.x, b.x) / CELL); x <= Math.floor(Math.max(a.x, b.x) / CELL); x++) for (let z = Math.floor(Math.min(a.z, b.z) / CELL); z <= Math.floor(Math.max(a.z, b.z) / CELL); z++) { const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(edge); }
        };
        if (direction === -1) append(points[i], points[i - 1], true);
        else { append(points[i - 1], points[i], false); if (!direction) append(points[i], points[i - 1], true); }
      }
    }
    if (!edges.length) throw new Error('통행 가능한 주변 도로가 없습니다.');
    function nearby(p, radius) {
      const found = new Set();
      for (let x = Math.floor((p.x - radius) / CELL); x <= Math.floor((p.x + radius) / CELL); x++) for (let z = Math.floor((p.z - radius) / CELL); z <= Math.floor((p.z + radius) / CELL); z++) for (const edge of grid.get(x + ',' + z) || []) found.add(edge);
      return found;
    }
    function offsetFor(edge, actor) {
      const road = edge.road, margin = actor.width / 2 + .16;
      const count = road.oneWay ? road.lanes : Math.max(1, Number(road.tags['lanes:' + (edge.reversed ? 'backward' : 'forward')]) || Math.floor(road.lanes / 2));
      const lane = Math.min(actor.lane || 0, count - 1), laneWidth = road.oneWay ? road.width / count : road.width / 2 / count;
      return clamp(road.width / 2 - laneWidth * (lane + .5), road.oneWay ? -road.width / 2 + margin : Math.min(margin, road.width / 4), road.width / 2 - margin);
    }
    function lanePoint(edge, distance, actor) {
      const at = clamp(distance, 0, edge.length), offset = offsetFor(edge, actor);
      return { x: edge.a.x + edge.dx * at - edge.dz * offset, z: edge.a.z + edge.dz * at + edge.dx * offset };
    }
    function nextEdge(edge, actor) {
      const turnTags = edge.road.tags[edge.road.oneWay ? 'turn:lanes' : 'turn:lanes:' + (edge.reversed ? 'backward' : 'forward')];
      const lanes = String(turnTags || '').split('|'), indicated = lanes[Math.max(0, lanes.length - 1 - (actor.lane || 0))] || '';
      const candidates = (nodes.get(edge.to) || []).filter(other => {
        const dot = edge.dx * other.dx + edge.dz * other.dz;
        if (other.to === edge.from || dot < -.45 || (actor.bus && other.road.width < (other.road.oneWay ? 3.2 : 5.8))) return false;
        if (!indicated || indicated === 'none' || indicated === 'unknown') return true;
        const turn = edge.dx * other.dz - edge.dz * other.dx;
        return Math.abs(turn) < .35 ? /through|merge/.test(indicated) : turn > 0 ? /right/.test(indicated) : /left/.test(indicated);
      });
      candidates.sort((a, b) => {
        const score = item => (1 - edge.dx * item.dx - edge.dz * item.dz) * 10 + (item.road.id === edge.road.id ? -2 : 0) + (item.road.tags.name === edge.road.tags.name ? -1 : 0);
        return score(a) - score(b) || a.id - b.id;
      });
      return candidates[0] || null;
    }
    function poseFor(actor) {
      const edge = actor.edge; let p = lanePoint(edge, actor.edgeDistance, actor), dx = edge.dx, dz = edge.dz;
      const next = actor.nextEdge, previous = actor.previousEdge;
      const curve = (a, b, t, lead) => {
        const A = lanePoint(a, a.length - lead, actor), B = lanePoint(a, a.length, actor), C = lanePoint(b, 0, actor), D = lanePoint(b, lead, actor), u = 1 - t;
        p = { x: u*u*u*A.x + 3*u*u*t*B.x + 3*u*t*t*C.x + t*t*t*D.x, z: u*u*u*A.z + 3*u*u*t*B.z + 3*u*t*t*C.z + t*t*t*D.z };
        dx = 3*u*u*(B.x-A.x)+6*u*t*(C.x-B.x)+3*t*t*(D.x-C.x); dz = 3*u*u*(B.z-A.z)+6*u*t*(C.z-B.z)+3*t*t*(D.z-C.z);
      };
      if (previous) {
        const lead = Math.min(actor.bus ? 9 : 6, previous.length * .35, edge.length * .35);
        if (actor.edgeDistance < lead) curve(previous, edge, (actor.edgeDistance + lead) / (2 * lead), lead);
      }
      if (next) {
        const lead = Math.min(actor.bus ? 9 : 6, edge.length * .35, next.length * .35);
        if (actor.edgeDistance > edge.length - lead) curve(edge, next, (actor.edgeDistance - edge.length + lead) / (2 * lead), lead);
      }
      return { x: p.x, z: p.z, y: edge.road.tags.bridge === 'yes' ? .03 : -.10, yaw: Math.atan2(-dx, -dz), roadId: edge.road.id, roadWidth: edge.road.width, roadLayer: edge.road.layer, laneOffset: offsetFor(edge, actor), edgeId: edge.id, sourceHeading: Math.atan2(-edge.dx, -edge.dz), onTurn: Math.abs(dx * edge.dz - dz * edge.dx) > .04 };
    }
    let elapsed = 0, lastTravel = 0, passedCars = 0, passedBuses = 0, lastBusPass = null;
    const initialPlayer = samplePlayer(0); let lastPlayer = initialPlayer;
    const actors = [];
    function overlapsSpawn(actor, p) {
      const checks = actors.filter(other => other !== actor && other.pose);
      if (Math.hypot(p.x - lastPlayer.x, p.z - lastPlayer.z) < 15 && Math.abs((p.x-lastPlayer.x)*Math.cos(lastPlayer.yaw)-(p.z-lastPlayer.z)*Math.sin(lastPlayer.yaw)) < (actor.width+2.55)/2+.4) return true;
      return checks.some(other => { const dx = p.x-other.pose.x, dz = p.z-other.pose.z, forward = Math.abs(-dx*Math.sin(p.yaw)-dz*Math.cos(p.yaw)), lateral = Math.abs(dx*Math.cos(p.yaw)-dz*Math.sin(p.yaw)); return forward < (actor.length+other.length)/2+9 && lateral < (actor.width+other.width)/2+.3; });
    }
    function place(actor, player, travel, initial) {
      const kind = actor.track, sign = kind === 'opposite' ? 1 : actor.ordinal % 2 ? 1 : -1;
      for (let attempt = 0; attempt < 18; attempt++) {
        const offset = initial ? (kind === 'opposite' ? 38 + actor.ordinal * 19 : 30 + actor.ordinal * 17) + attempt * 23 : 205 + (actor.serial * 47 + attempt * 59) % 390;
        const routeAt = clamp(travel + sign * offset, 0, routeLength), routePose = samplePlayer(routeAt);
        const beyond = travel + sign * offset - routeAt;
        const wanted = { x: routePose.x - Math.sin(routePose.yaw) * beyond, z: routePose.z - Math.cos(routePose.yaw) * beyond };
        const heading = routePose.yaw + (kind === 'opposite' ? Math.PI : 0), fx = -Math.sin(heading), fz = -Math.cos(heading);
        const candidates = [];
        for (const edge of nearby(wanted, 90)) {
          const alignment = edge.dx * fx + edge.dz * fz; if (alignment < .45) continue;
          const near = closest(wanted, edge); if (near.distance > 85) continue;
          const p = lanePoint(edge, near.at, actor), yaw = Math.atan2(-edge.dx, -edge.dz);
          const playerDistance = Math.hypot(p.x-player.x,p.z-player.z);
          if (!initial && playerDistance <= 170 || overlapsSpawn(actor, { ...p, yaw })) continue;
          const rank = { primary: 0, primary_link: 2, secondary: 0, secondary_link: 2, tertiary: 3, tertiary_link: 4, residential: 8, service: 12 }[edge.road.tags.highway] || 5;
          candidates.push({ edge, at: near.at, score: near.distance + (1-alignment)*25 + rank });
        }
        candidates.sort((a,b)=>a.score-b.score || a.edge.id-b.edge.id);
        if (!candidates.length) continue;
        const choice = candidates[0]; actor.edge = choice.edge; actor.edgeDistance = choice.at; actor.previousEdge = null; actor.nextEdge = nextEdge(actor.edge, actor); actor.pose = poseFor(actor); actor.speed = initial ? 3 : actor.desiredSpeed; actor.active = true; return true;
      }
      actor.active = false; actor.speed = 0; return false;
    }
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
    const batches = [], palette = ['#dce0da', '#a8b5b9', '#71888e', '#67727d', '#8c847b', '#c9c7b9'];
    let serial = 0, carSerial = 0, busSerial = 0;
    for (const spec of specifications) {
      const mesh = new THREE.InstancedMesh(vehicleGeometry(spec.type, spec.color), vehicleMaterial, spec.count); mesh.name = 'city traffic ' + spec.type + (spec.color || ''); mesh.frustumCulled = false; group.add(mesh); batches.push(mesh);
      for (let index = 0; index < spec.count; index++) {
        const isBus = spec.type === 'bus', ordinal = isBus ? busSerial++ : carSerial++;
        const track = ordinal % 4 < 2 ? 'opposite' : ordinal % 4 === 2 ? 'adjacent' : 'following';
        const actor = { id: 'traffic-' + serial, serial: serial++, ordinal, type: spec.type, bus: isBus, width: spec.width, length: spec.length, mesh, slot: index, track, lane: track === 'adjacent' ? 1 : 0, speed: 0, desiredSpeed: isBus ? 8.8 : 9.5 + ordinal % 3, distance: 0, recycled: 0, lastRecycleCameraDistance: null, edge: null, active: false };
        place(actor, initialPlayer, 0, true); actors.push(actor);
        mesh.setColorAt(index, new THREE.Color(isBus ? '#ffffff' : spec.type === 'taxi' ? '#d9b67e' : palette[ordinal % palette.length]));
      }
    }
    const ledCanvas = document.createElement('canvas'); ledCanvas.width = 128; ledCanvas.height = 32;
    const ledContext = ledCanvas.getContext('2d'); ledContext.fillStyle = '#102b2a'; ledContext.fillRect(0, 0, 128, 32); ledContext.fillStyle = '#78d7b0'; ledContext.font = 'bold 27px monospace'; ledContext.textAlign = 'center'; ledContext.fillText('108', 64, 26);
    const ledTexture = new THREE.CanvasTexture(ledCanvas); ledTexture.magFilter = THREE.NearestFilter; textures.add(ledTexture);
    const ledMaterial = new THREE.MeshBasicMaterial({ map: ledTexture, side: THREE.DoubleSide }); materials.add(ledMaterial);
    const ledGeometry = new THREE.PlaneGeometry(1.30, .34); ledGeometry.rotateY(Math.PI); ledGeometry.translate(0, 2.62, -5.835); geometryResources.add(ledGeometry);
    const busActors = actors.filter(actor => actor.bus), ledMesh = new THREE.InstancedMesh(ledGeometry, ledMaterial, busActors.length); ledMesh.name = 'illustrative bus route displays'; ledMesh.frustumCulled = false; group.add(ledMesh);
    for (let index = 0; index < busActors.length; index++) ledMesh.setColorAt(index, new THREE.Color('#ffffff'));

    const metadata = { kind: 'simulated traffic on a directed mapped road graph', vehicleCount: actors.length, carCount: actors.filter(a=>!a.bus).length, busCount: busActors.length, vehicleTypes: ['sedan','suv','taxi','delivery','city bus'], drawBatches: batches.length + 1, graphEdges: edges.length, source: 'OpenStreetMap directed carriageways, oneway and mapped lane counts', attribution: '© OpenStreetMap contributors', traffic: 'simulated demand, signals and turn choice; not live traffic', recycling: 'old and new locations must both be more than 170 metres from observer', laneRules: 'right-hand lanes; reverse oneway=-1 honored; shared narrow two-way roads excluded from ambient traffic' };
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
    function render() {
      for (const actor of actors) {
        if (actor.active) actor.pose = poseFor(actor);
        const p = actor.pose || {x:0,y:0,z:0,yaw:0};
        position.set(p.x,p.y,p.z); rotation.setFromAxisAngle(up,p.yaw); scale.setScalar(actor.active?1:0); matrix.compose(position,rotation,scale); actor.mesh.setMatrixAt(actor.slot,matrix); if(actor.bus) ledMesh.setMatrixAt(busActors.indexOf(actor),matrix);
      }
      for(const mesh of [...batches,ledMesh])mesh.instanceMatrix.needsUpdate=true;
    }
    function obstacleControl(pose, length, width, ignore) {
      let distanceToObstacle = Infinity;
      for (const other of actors) {
        if (!other.active || other === ignore || other.pose.roadLayer !== (Number(pose.roadLayer) || 0)) continue;
        const dx=other.pose.x-pose.x,dz=other.pose.z-pose.z,forward=-dx*Math.sin(pose.yaw)-dz*Math.cos(pose.yaw),lateral=dx*Math.cos(pose.yaw)-dz*Math.sin(pose.yaw);
        if(forward<=0 || forward>100 || Math.abs(lateral)>(width+other.width)/2+.35 || Math.cos(other.pose.yaw-pose.yaw)<.60)continue;
        distanceToObstacle=Math.min(distanceToObstacle,Math.max(0,forward-(length+other.length)/2-3));
      }
      return {mustStop:Number.isFinite(distanceToObstacle),distanceToObstacle,speedLimit:Number.isFinite(distanceToObstacle)?Math.sqrt(2*1.4*distanceToObstacle):Infinity};
    }
    function getPlayerControl(pose,speed,settings) { return obstacleControl(pose,Number(settings&&settings.vehicleLength)||10.8,2.55,null); }
    function update(dt, frame) {
      frame=frame||{};const player=frame.pose||samplePlayer(Number(frame.travel)||0),previousPlayer=lastPlayer;lastPlayer=player;lastTravel=Number(frame.travel)||0;
      const seconds=frame.paused?0:clamp(Number(dt)||0,0,1);if(seconds<=0)return;
      const steps=Math.max(1,Math.ceil(seconds/.05)),step=seconds/steps;
      for(let sub=0;sub<steps;sub++) {
        elapsed+=step;for(const actor of actors)if(actor.active)actor.pose=poseFor(actor);
        const advances=[];
        for(const actor of actors) {
          if(!actor.active){advances.push(0);continue;}
          let desired=actor.desiredSpeed,maximum=actor.nextEdge?Infinity:Math.max(0,actor.edge.length-actor.edgeDistance-.2);
          const obstacle=obstacleControl(actor.pose,actor.length,actor.width,actor);maximum=Math.min(maximum,obstacle.distanceToObstacle);desired=Math.min(desired,obstacle.speedLimit);
          const dx=player.x-actor.pose.x,dz=player.z-actor.pose.z,forward=-dx*Math.sin(actor.pose.yaw)-dz*Math.cos(actor.pose.yaw),lateral=dx*Math.cos(actor.pose.yaw)-dz*Math.sin(actor.pose.yaw);
          if(actor.pose.roadLayer===(Number(player.roadLayer)||0)&&forward>0&&forward<100&&Math.abs(lateral)<(actor.width+2.55)/2+.5&&Math.cos(actor.pose.yaw-player.yaw)>.6){const gap=Math.max(0,forward-(actor.length+10.8)/2-4);maximum=Math.min(maximum,gap);desired=Math.min(desired,Math.sqrt(2*1.6*gap));}
          const signals=frame.trafficSignals||options.trafficSignals;
          if(signals&&typeof signals.vehicleControl==='function'){const control=signals.vehicleControl(actor.pose.x,actor.pose.z,actor.pose.yaw,actor.speed,{vehicleLength:actor.length,roadId:actor.pose.roadId,roadLayer:actor.pose.roadLayer});if(control&&control.mustStop){maximum=Math.min(maximum,Math.max(0,Number(control.distanceToStopLine)||0));desired=Math.min(desired,Math.max(0,Number(control.speedLimit)||0));}}
          if(actor.nextEdge&&actor.edge.length-actor.edgeDistance<22&&actor.edge.dx*actor.nextEdge.dx+actor.edge.dz*actor.nextEdge.dz<.75)desired=Math.min(desired,actor.bus?3.3:4.5);
          for(const zone of frame.constructionZones||options.constructionZones||[]){const c=zone.center||zone;if(Number.isFinite(c.x)&&Math.hypot(actor.pose.x-c.x,actor.pose.z-c.z)<(zone.radius||25))desired=Math.min(desired,Number(zone.speedLimit)||4.5);}
          actor.speed=Math.max(0,actor.speed+clamp(desired-actor.speed,-4.5*step,1.6*step));const advance=Math.min(maximum,actor.speed*step);if(advance<actor.speed*step-.00001)actor.speed=advance/step;advances.push(advance);
        }
        for(let index=0;index<actors.length;index++) {
          const actor=actors[index];if(!actor.active){if((Math.floor(elapsed*2)+actor.serial)%6===0)place(actor,player,lastTravel,false);continue;}
          const before=actor.pose;actor.edgeDistance+=advances[index];actor.distance+=advances[index];
          for(let guard=0;actor.edgeDistance>=actor.edge.length&&actor.nextEdge&&guard<20;guard++){actor.edgeDistance-=actor.edge.length;actor.previousEdge=actor.edge;actor.edge=actor.nextEdge;actor.nextEdge=nextEdge(actor.edge,actor);}
          actor.pose=poseFor(actor);const after=actor.pose,observerDistance=Math.hypot(after.x-player.x,after.z-player.z);
          const old= sub===0?previousPlayer:player,oldForward=-(before.x-old.x)*Math.sin(old.yaw)-(before.z-old.z)*Math.cos(old.yaw),newForward=-(after.x-player.x)*Math.sin(player.yaw)-(after.z-player.z)*Math.cos(player.yaw),localX=(after.x-player.x)*Math.cos(player.yaw)-(after.z-player.z)*Math.sin(player.yaw);
          if(oldForward>=0&&newForward<0&&Math.cos(after.yaw-player.yaw)<-.6&&localX< -2.6&&localX> -45){if(actor.bus){passedBuses++;lastBusPass={second:elapsed,localX,sameGrade:true,roadId:after.roadId};}else passedCars++;}
          if(observerDistance>700||(!actor.nextEdge&&actor.edge.length-actor.edgeDistance<.25&&observerDistance>170)){const oldDistance=observerDistance;if(place(actor,player,lastTravel,false)){actor.recycled++;actor.lastRecycleCameraDistance=Math.min(oldDistance,Math.hypot(actor.pose.x-player.x,actor.pose.z-player.z));}}
        }
      }
      render();
    }
    function getState() { return {elapsed,travel:lastTravel,vehicleCount:actors.length,activeVehicleCount:actors.filter(a=>a.active).length,passedCars,passedBuses,lastBusPass,nearbyVehicles:actors.filter(a=>a.active&&Math.hypot(a.pose.x-lastPlayer.x,a.pose.z-lastPlayer.z)<140).length,nearbyBuses:actors.filter(a=>a.active&&a.bus&&Math.hypot(a.pose.x-lastPlayer.x,a.pose.z-lastPlayer.z)<180).length,vehicles:actors.filter(a=>a.active).map(a=>({id:a.id,type:a.type,track:a.track,distance:a.distance,speed:a.speed,pacing:false,x:a.pose.x,y:a.pose.y,z:a.pose.z,yaw:a.pose.yaw,width:a.width,length:a.length,roadId:a.pose.roadId,roadWidth:a.pose.roadWidth,edgeId:a.edge.id,sourceHeading:a.pose.sourceHeading,onTurn:a.pose.onTurn,laneOffset:a.pose.laneOffset,recycled:a.recycled,lastRecycleCameraDistance:a.lastRecycleCameraDistance}))}; }
    render();
    return {group,metadata,update,getState,getPlayerControl,dispose(){for(const g of geometryResources)g.dispose();for(const m of materials)m.dispose();for(const t of textures)t.dispose();if(group.parent)group.parent.remove(group);}};
  }
  window.Bus108UrbanTraffic=Object.freeze({create});
})();
