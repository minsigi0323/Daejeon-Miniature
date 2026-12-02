/* Small, fictional road-maintenance scenes on mapped paved roads.
 * These are game scenery, not current construction or traffic information.
 * Input features use [east,north] metres; output attaches to geographic XZ.
 */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    if (typeof options.sampleRoute !== 'function') throw new Error('공사 연출에 사용할 경로가 없습니다.');
    const sampleRoute = options.sampleRoute, group = new THREE.Group();
    group.name = '게임 속 도로 보수 · 실제 공사정보 아님';
    const geometry = new Set(), materials = new Set(), textures = new Set(), actors = [], zones = [];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const toXZ = point => ({ x: Number(point[0]), z: -Number(point[1]) });
    const tagsOf = feature => Object.assign({}, feature.properties || {}, feature.tags || {});
    const metadata = { kind: 'simulated-road-maintenance', simulated: true, liveConstructionData: false, sourceBasis: 'Mapped road and sidewalk paving; not a survey or current work notice.', zoneCount: 0, roadZoneCount: 0, sidewalkZoneCount: 0, workerCount: 0, coneCount: 0, triangleCount: 0, siteExclusions: ['building footprints', 'water', 'unmapped park ground', 'bridges', 'stops', 'the player bus swept path'], cullRadiusMeters: 420 };
    let elapsed = 0, disposed = false;
    function material(color, extra) { const value = new THREE.MeshLambertMaterial(Object.assign({ color }, extra || {})); materials.add(value); return value; }
    const asphalt = material('#3e484d'), cutEdge = material('#71756e'), orange = material('#d78a41'), white = material('#dedfd2'), metal = material('#6e7c80'), black = material('#29333a'), glass = material('#577d89');
    const vest = material('#cfac45'), pants = material('#455965'), skin = material('#c49f7b'), helmet = material('#e1d5ad'), soil = material('#716b5a');
    const unitBox = new THREE.BoxGeometry(1, 1, 1); geometry.add(unitBox);
    function add(geo, mat, parent, x, y, z) { geometry.add(geo); const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x || 0, y || 0, z || 0); parent.add(mesh); return mesh; }
    function box(parent, mat, x, y, z, sx, sy, sz, yaw) { const mesh = new THREE.Mesh(unitBox, mat); mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.y = yaw || 0; parent.add(mesh); return mesh; }
    function pointInRing(point, ring) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.z > point.z) !== (b.z > point.z) && point.x < (b.x - a.x) * (point.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
      }
      return inside;
    }
    function insidePolygon(point, rings) { return pointInRing(point, rings[0]) && !rings.slice(1).some(ring => pointInRing(point, ring)); }
    function closest(point, a, b) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = a.x + dx * t, z = a.z + dz * t;
      return { x, z, distance: Math.hypot(point.x - x, point.z - z) };
    }
    const roads = [], bridgeSegments = [], excludedPolygons = [], hardExcludedPolygons = [], walkways = [];
    for (const feature of data.features.roads || []) {
      const tags = tagsOf(feature);
      if (['footway','path','pedestrian'].includes(tags.highway) && tags.tunnel !== 'yes' && Number(tags.layer || 0) >= 0) {
        const points = (feature.points || []).map(toXZ), width = parseFloat(feature.width || tags.renderWidth || tags.width) || 2;
        for (let i = 1; i < points.length; i++) if (Math.hypot(points[i].x - points[i-1].x, points[i].z - points[i-1].z) >= 5) walkways.push({a:points[i-1],b:points[i],width,id:feature.id});
      }
      if (!tags.highway || ['footway','path','cycleway','steps','pedestrian','track','service'].includes(tags.highway)) continue;
      const width = parseFloat(feature.width || tags.renderWidth || tags.width) || Math.max(3.25, (parseFloat(tags.lanes) || 2) * 3.25);
      const points = (feature.points || []).map(toXZ);
      for (let i = 1; i < points.length; i++) {
        const a = points[i-1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < .1) continue;
        const segment = { a, b, width, tags, id: feature.id, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
        roads.push(segment);
        if (tags.bridge && tags.bridge !== 'no') bridgeSegments.push(segment);
      }
    }
    for (const feature of (data.features.buildings || []).concat(data.features.areas || [])) {
      const tags = tagsOf(feature);
      const excluded = feature.rings && ((data.features.buildings || []).includes(feature) || feature.kind === 'park' || feature.kind === 'water' || tags.leisure === 'park' || tags.natural === 'water' || tags.landuse === 'forest');
      if (excluded) {
        const rings=feature.rings.map(ring => ring.map(toXZ));excludedPolygons.push(rings);
        if ((data.features.buildings || []).includes(feature) || feature.kind === 'water' || tags.natural === 'water') hardExcludedPolygons.push(rings);
      }
    }
    const stops = data.route.stops || [], routeLength = Number(data.route.length) || 2084;
    function rectangle(center, yaw, halfWidth, halfLength) {
      const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }, forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
      const local = (x, z) => ({ x: center.x + right.x * x - forward.x * z, z: center.z + right.z * x - forward.z * z });
      return { right, forward, local, corners: [local(-halfWidth,-halfLength),local(halfWidth,-halfLength),local(halfWidth,halfLength),local(-halfWidth,halfLength)] };
    }
    function crossing(a,b,c,d) {
      const turn = (p,q,r) => (q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x);
      const t1=turn(a,b,c),t2=turn(a,b,d),t3=turn(c,d,a),t4=turn(c,d,b);
      return t1*t2 < -1e-8 && t3*t4 < -1e-8;
    }
    function polygonOverlap(rect, rings) {
      if (rect.corners.some(point => insidePolygon(point, rings))) return true;
      if (rings[0].some(point => pointInRing(point, rect.corners))) return true;
      for (const ring of rings) for (let i=0;i<ring.length;i++) for(let j=0;j<4;j++) if(crossing(ring[i],ring[(i+1)%ring.length],rect.corners[j],rect.corners[(j+1)%4])) return true;
      return false;
    }
    function isPaved(point) { return roads.some(segment => !(segment.tags.bridge && segment.tags.bridge !== 'no') && closest(point,segment.a,segment.b).distance < segment.width/2 - .12); }
    function chooseSite(wanted) {
      const shifts = [0,-20,20,-40,40,-65,65,-90,90,-120,120];
      for (const shift of shifts) {
        const at = clamp(wanted + shift, 55, routeLength-55);
        if (zones.some(zone => Math.abs(zone.distance-at)<390) || stops.some(stop => Math.abs(stop.distance-at)<58)) continue;
        const pose = sampleRoute(at), before = sampleRoute(at-22), after = sampleRoute(at+22);
        const angle = Math.atan2(Math.sin(after.yaw-before.yaw),Math.cos(after.yaw-before.yaw));
        if (Math.abs(angle)>.13) continue;
        for (const lateral of [-4.8,-5.8,-6.8,4.8,5.8]) {
          const center={x:pose.x+Math.cos(pose.yaw)*lateral,z:pose.z-Math.sin(pose.yaw)*lateral};
          const rect=rectangle(center,pose.yaw,1.74,18);
          const samples=[];
          for(const z of [-18,-12,-6,0,6,12,18])for(const x of [-1.74,0,1.74])samples.push(rect.local(x,z));
          if (!samples.every(isPaved)) continue;
          if (bridgeSegments.some(segment => samples.some(point => closest(point,segment.a,segment.b).distance<segment.width/2+6))) continue;
          if (excludedPolygons.some(rings => polygonOverlap(rect,rings))) continue;
          // Keep the whole 2.55m-wide bus, with a further 1.35m lateral margin,
          // clear of cones, signs and the machine across this straight extract.
          let clearance=Infinity;
          for(let d=at-26;d<=at+26;d+=2){const bus=sampleRoute(d);const dx=bus.x-center.x,dz=bus.z-center.z;const x=dx*rect.right.x+dz*rect.right.z,z=-(dx*rect.forward.x+dz*rect.forward.z);const outside=Math.hypot(Math.max(0,Math.abs(x)-1.74),Math.max(0,Math.abs(z)-18));clearance=Math.min(clearance,outside-1.275);}
          if(clearance<1.30)continue;
          const minimumRoadMargin=Math.min(...samples.map(point=>Math.max(...roads.map(segment=>segment.width/2-closest(point,segment.a,segment.b).distance))));
          return {distance:at,center,yaw:pose.yaw,lateral,rect,busClearanceMeters:clearance,minimumRoadMarginMeters:minimumRoadMargin};
        }
      }
      return null;
    }
    function signMaterial(text) {
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
      const c=canvas.getContext('2d');c.fillStyle='#e1c58e';c.fillRect(0,0,256,256);c.fillStyle='#333e42';c.fillRect(7,7,242,242);c.fillStyle='#dd9551';c.fillRect(15,15,226,226);
      c.fillStyle='#283339';c.textAlign='center';c.font='bold 37px sans-serif';c.fillText(text==='보도'?'보도 정비중':'도로 보수중',128,66);c.font='bold 73px sans-serif';c.fillText(text,128,160);c.font='23px sans-serif';c.fillText('천천히 지나가요',128,217);
      const texture=new THREE.CanvasTexture(canvas);texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.LinearFilter;texture.generateMipmaps=false;textures.add(texture);
      const mat=material('#ffffff',{map:texture,side:THREE.DoubleSide});return mat;
    }
    const caution=signMaterial('서행'),footwayCaution=signMaterial('보도'),beacon=material('#ffbf45',{emissive:'#f6a824',emissiveIntensity:.42});
    const stripeCanvas=document.createElement('canvas');stripeCanvas.width=128;stripeCanvas.height=64;const stripePaint=stripeCanvas.getContext('2d');stripePaint.fillStyle='#e3e0ca';stripePaint.fillRect(0,0,128,64);stripePaint.fillStyle='#d8853e';for(let x=-64;x<192;x+=64){stripePaint.beginPath();stripePaint.moveTo(x,64);stripePaint.lineTo(x+42,0);stripePaint.lineTo(x+74,0);stripePaint.lineTo(x+32,64);stripePaint.closePath();stripePaint.fill();}
    const stripeTexture=new THREE.CanvasTexture(stripeCanvas);stripeTexture.wrapS=stripeTexture.wrapT=THREE.RepeatWrapping;stripeTexture.repeat.set(1,1);stripeTexture.magFilter=THREE.NearestFilter;textures.add(stripeTexture);const stripe=material('#ffffff',{map:stripeTexture});
    function cone(parent,x,z) {box(parent,black,x,-.035,z,.36,.07,.36);add(new THREE.ConeGeometry(.18,.76,6),orange,parent,x,.37,z);add(new THREE.CylinderGeometry(.073,.12,.18,6),white,parent,x,.44,z);metadata.coneCount++;}
    function smallCone(parent,x,z) {box(parent,black,x,.025,z,.20,.05,.20);add(new THREE.ConeGeometry(.10,.35,5),orange,parent,x,.22,z);add(new THREE.CylinderGeometry(.04,.065,.09,5),white,parent,x,.25,z);metadata.coneCount++;}
    function worker(parent,x,z,seed) {
      const person=new THREE.Group();person.position.set(x,-.07,z);parent.add(person);
      box(person,vest,0,1.0,0,.35,.42,.22);box(person,white,0,1.04,-.118,.35,.045,.012);
      for(const side of [-1,1]){box(person,pants,side*.105,.49,0,.14,.60,.17);box(person,black,side*.105,.14,-.04,.16,.13,.27);}
      add(new THREE.SphereGeometry(.135,6,4),skin,person,0,1.35,0);add(new THREE.CylinderGeometry(.175,.175,.035,8),helmet,person,0,1.48,0);add(new THREE.SphereGeometry(.147,8,4,0,Math.PI*2,0,Math.PI/2),helmet,person,0,1.49,0);
      const arms=[];for(const side of [-1,1]){const pivot=new THREE.Group();pivot.position.set(side*.205,1.16,0);person.add(pivot);box(pivot,vest,0,-.13,0,.105,.27,.12);box(pivot,skin,0,-.30,0,.09,.13,.1);arms.push(pivot);}
      const tool=new THREE.Group();tool.position.set(0,.43,-.32);person.add(tool);box(tool,metal,0,0,0,.09,.67,.09);box(tool,black,0,.28,0,.31,.07,.1);
      actors.push({type:'worker',group:person,arms,tool,seed});metadata.workerCount++;
    }
    function excavator(parent,fixed,x,z) {
      const machine=new THREE.Group();machine.position.set(x,-.07,z);machine.rotation.y=-.28;parent.add(machine);
      machine.scale.y=1.18;
      const chassis=new THREE.Group();machine.add(chassis);
      for(const side of [-1,1])box(chassis,black,side*.49,.23,0,.30,.38,2.05);
      box(chassis,orange,0,.57,.20,1.18,.40,1.37);box(chassis,metal,0,.82,.08,.80,.13,1.20);
      box(chassis,orange,.28,1.08,.34,.68,.79,.90);box(chassis,glass,.28,1.20,-.13,.54,.50,.025);box(chassis,glass,.634,1.20,.30,.023,.49,.66);
      box(chassis,orange,-.32,.91,.58,.48,.27,.74);
      const boom=new THREE.Group();boom.position.set(-.25,.98,-.38);machine.add(boom);const upper=box(boom,orange,0,.43,-.45,.18,.18,1.27);upper.rotation.x=.76;
      const elbow=new THREE.Group();elbow.position.set(0,.86,-.90);boom.add(elbow);const lower=box(elbow,orange,0,-.39,-.22,.16,.16,.95);lower.rotation.x=-1.05;
      const bucket=box(elbow,black,0,-.84,-.47,.51,.30,.43);bucket.rotation.x=-.28;
      actors.push({type:'machine',group:machine,boom,elbow,seed:2});
    }
    function mergeStatic(fixed) {
      fixed.updateMatrixWorld(true);const inverse=new THREE.Matrix4().copy(fixed.matrixWorld).invert(),bins=new Map();
      fixed.traverse(object=>{if(!object.isMesh)return;const part=object.geometry.index?object.geometry.toNonIndexed():object.geometry.clone();part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,object.matrixWorld));if(!bins.has(object.material))bins.set(object.material,[]);bins.get(object.material).push(part);});
      while(fixed.children.length)fixed.remove(fixed.children[fixed.children.length-1]);
      for(const [mat,parts]of bins){const merged=new THREE.BufferGeometry();for(const [name,size]of [['position',3],['normal',3],['uv',2]]){const total=parts.reduce((sum,part)=>sum+(part.getAttribute(name)?.array.length||0),0),array=new Float32Array(total);let offset=0;for(const part of parts){const source=part.getAttribute(name);if(source){array.set(source.array,offset);offset+=source.array.length;}}merged.setAttribute(name,new THREE.BufferAttribute(array,size));}merged.computeBoundingSphere();geometry.add(merged);const mesh=new THREE.Mesh(merged,mat);fixed.add(mesh);for(const part of parts)part.dispose();}
    }
    for(const wanted of [160,1050,1800]){
      const site=chooseSite(wanted);if(!site)continue;
      const patch=new THREE.Group();patch.name='가상 도로 보수 '+(zones.length+1);patch.position.set(site.center.x,0,site.center.z);patch.rotation.y=site.yaw;group.add(patch);
      const fixed=new THREE.Group();patch.add(fixed);
      box(fixed,cutEdge,0,-.078,0,2.85,.035,23.0);box(fixed,asphalt,0,-.055,0,2.62,.025,22.7);
      for(const side of [-1,1])for(let at=-12;at<=12;at+=3.0)cone(fixed,side*1.48,at);
      const nearSide=site.lateral<0?1:-1;
      for(let at=-8;at<=8;at+=4){for(const end of [-1,1])box(fixed,metal,nearSide*1.47,.60,at+end*1.37,.055,1.35,.055);box(fixed,stripe,nearSide*1.47,1.10,at,.12,.35,2.76);}
      for(const side of [-1,1])box(fixed,metal,side*.43,.85,16,.06,1.9,.06);
      box(fixed,black,0,1.80,16,1.28,1.28,.08);add(new THREE.PlaneGeometry(1.22,1.22),caution,fixed,0,1.80,16.045);
      for(const at of [-11,11]){box(fixed,metal,nearSide*1.45,.90,at,.07,1.9,.07);add(new THREE.SphereGeometry(.13,6,4),beacon,fixed,nearSide*1.45,1.93,at);}
      const gravel=add(new THREE.ConeGeometry(.72,.35,7),soil,fixed,.30,.10,-7.5);gravel.scale.z=1.25;
      excavator(patch,fixed,-.15,1.6);worker(patch,.50,-4.4,zones.length+1);worker(patch,-.58,6.0,zones.length+3);
      mergeStatic(fixed);
      const xs=site.rect.corners.map(p=>p.x),zs=site.rect.corners.map(p=>p.z);
      zones.push({id:'roadworks-'+(zones.length+1),kind:'road-maintenance',surface:'road',distance:site.distance,start:Math.max(0,site.distance-28),end:Math.min(routeLength,site.distance+27),center:{x:site.center.x,z:site.center.z},bounds:{minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)},radius:Math.hypot(1.74,18),speedLimit:4.5,simulated:true,playerLaneObstructed:false,yaw:site.yaw,lateralOffset:site.lateral,busClearanceMeters:site.busClearanceMeters,minimumMappedRoadMarginMeters:site.minimumRoadMarginMeters,group:patch});
    }
    metadata.roadZoneCount=zones.length;
    // A narrow maintenance bay occupies only the far edge of a mapped sidewalk.
    // Unlike inventing a closed right-hand road lane, this retains the bus path
    // and at least 1.2m of the original 2m pedestrian path beside the bay.
    function chooseSidewalkSite() {
      for(const at of [105,110,115,125,135]) {
        if(stops.some(stop=>Math.abs(stop.distance-at)<58))continue;
        const pose=sampleRoute(at);
        for(const segment of walkways) {
          if(segment.width<1.9)continue;
          const near=closest(pose,segment.a,segment.b);if(near.distance>9)continue;
          const length=Math.hypot(segment.b.x-segment.a.x,segment.b.z-segment.a.z),dx=(segment.b.x-segment.a.x)/length,dz=(segment.b.z-segment.a.z)/length;
          let yaw=Math.atan2(-dx,-dz);if(Math.cos(yaw-pose.yaw)<0)yaw+=Math.PI;
          if(Math.abs(Math.sin(yaw-pose.yaw))>.22)continue;
          const center={x:near.x+Math.cos(yaw)*.55,z:near.z-Math.sin(yaw)*.55},rect=rectangle(center,yaw,.32,4.5),lateral=(center.x-pose.x)*Math.cos(pose.yaw)-(center.z-pose.z)*Math.sin(pose.yaw);
          if(lateral<3||lateral>10)continue;
          if(![-4.5,-2.25,0,2.25,4.5].every(z=>[-.32,0,.32].every(x=>closest(rect.local(x,z),segment.a,segment.b).distance<segment.width/2-.06)))continue;
          if(hardExcludedPolygons.some(rings=>polygonOverlap(rect,rings)))continue;
          let clearance=Infinity;for(let d=at-13;d<=at+13;d+=1){const bus=sampleRoute(d),x=(bus.x-center.x)*rect.right.x+(bus.z-center.z)*rect.right.z,z=-((bus.x-center.x)*rect.forward.x+(bus.z-center.z)*rect.forward.z);clearance=Math.min(clearance,Math.hypot(Math.max(0,Math.abs(x)-.32),Math.max(0,Math.abs(z)-4.5))-1.275);}
          if(clearance<1.3)continue;
          return{at,center,rect,yaw,lateral,clearance,segment};
        }
      }return null;
    }
    const sidewalkSite=chooseSidewalkSite();
    if(sidewalkSite){
      const site=sidewalkSite,patch=new THREE.Group();patch.name='가상 보도 정비';patch.position.set(site.center.x,0,site.center.z);patch.rotation.y=site.yaw;group.add(patch);const fixed=new THREE.Group();patch.add(fixed);
      box(fixed,cutEdge,0,.025,0,.59,.04,6.5);box(fixed,soil,0,.05,0,.40,.04,5.4);
      for(const x of [-.21,.21])for(const z of [-4,-2,0,2,4])smallCone(fixed,x,z);
      box(fixed,metal,0,.95,4.1,.06,1.9,.06);box(fixed,black,0,1.72,4.1,.59,1.0,.06);add(new THREE.PlaneGeometry(.55,.96),footwayCaution,fixed,0,1.72,4.135);add(new THREE.SphereGeometry(.10,6,4),beacon,fixed,0,2.30,4.1);
      box(fixed,orange,0,.34,-1.2,.38,.54,.65);box(fixed,black,0,.08,-1.2,.46,.10,.80);box(fixed,metal,0,.87,-1.25,.045,.72,.045);
      const gravel=add(new THREE.ConeGeometry(.22,.26,5),soil,fixed,0,.18,2.1);gravel.scale.z=2.6;
      worker(patch,0,1.0,31);mergeStatic(fixed);
      const xs=site.rect.corners.map(p=>p.x),zs=site.rect.corners.map(p=>p.z);
      zones.push({id:'sidewalk-works-1',kind:'sidewalk-maintenance',surface:'mapped-sidewalk',mappedWalkwayId:site.segment.id,distance:site.at,start:site.at-13,end:site.at+13,center:{...site.center},bounds:{minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)},radius:5,speedLimit:4.5,simulated:true,playerLaneObstructed:false,yaw:site.yaw,lateralOffset:site.lateral,busClearanceMeters:site.clearance,pedestrianClearanceMeters:site.segment.width/2+.55-.32,group:patch});
      metadata.sidewalkZoneCount=1;
    }
    zones.sort((a,b)=>a.distance-b.distance);group.children.sort((a,b)=>zones.findIndex(z=>z.group===a)-zones.findIndex(z=>z.group===b));
    metadata.zoneCount=zones.length;
    group.traverse(object=>{if(object.isMesh){const p=object.geometry.getAttribute('position');metadata.triangleCount+=(object.geometry.index?object.geometry.index.count:p.count)/3;}});
    function getZones(){return zones.map(zone=>{const {group,...publicZone}=zone;return Object.assign({},publicZone,{center:Object.assign({},publicZone.center),bounds:Object.assign({},publicZone.bounds)});});}
    function update(dt,state){if(disposed)return;state=state||{};const step=Number(dt);if(!state.paused&&Number.isFinite(step)&&step>0)elapsed+=Math.min(.1,step);let pose=state.pose;if(!pose&&Number.isFinite(state.travel))pose=sampleRoute(state.travel);for(const zone of zones)zone.group.visible=!pose||Math.hypot(zone.center.x-pose.x,zone.center.z-pose.z)<metadata.cullRadiusMeters;for(const actor of actors){if(actor.type==='worker'){actor.arms[0].rotation.x=.45+Math.sin(elapsed*.9+actor.seed)*.10;actor.arms[1].rotation.x=.50+Math.sin(elapsed*.9+actor.seed+.5)*.10;actor.tool.position.y=.43+Math.sin(elapsed*2.5+actor.seed)*.013;}else{actor.boom.rotation.x=Math.sin(elapsed*.33+actor.seed)*.06;actor.elbow.rotation.x=Math.sin(elapsed*.33+actor.seed+.6)*.10;}}}
    function dispose(){if(disposed)return;disposed=true;group.visible=false;for(const geo of geometry)geo.dispose();for(const mat of materials)mat.dispose();for(const texture of textures)texture.dispose();}
    update(0,{travel:0});return{group,update,metadata,getZones,dispose};
  }
  window.Bus108Roadworks=Object.freeze({create});
})();
