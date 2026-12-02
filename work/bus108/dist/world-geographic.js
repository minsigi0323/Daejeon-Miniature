/* Actual Daejeon geography, rendered as restrained low-poly scenery.
 * Input coordinates are local metres [east, north], sharing data.origin.
 * Footprints, paths and area boundaries come from the supplied dataset.
 * Facade colours, windows, absent heights and vegetation are interpretations.
 */
(function () {
  'use strict';

  function create(THREE, data, options) {
    options = options || {};
    const progress = label => { if (typeof options.onProgress === 'function') options.onProgress(label); };
    progress('start');
    if (!data || !data.route || !Array.isArray(data.route.points) || data.route.points.length < 2) {
      throw new Error('실제 108번 경로 자료를 불러오지 못했습니다.');
    }
    const group = new THREE.Group();
    group.name = '108 · Daejeon, actual geographic layout';
    const geographic = new THREE.Group();
    group.add(geographic);
    const geometries = new Set(), materials = new Set(), textures = new Set();
    const buckets = new Map(), chunks = new Map(), materialCache = new Map();
    const CHUNK = 180, VISIBLE_RADIUS = 520;
    const winter = options.season !== 'summer';
    const metadata = {
      kind: 'geographic-corridor', coordinateSystem: 'local east/north metres',
      origin: data.origin || null, source: data.sources || [],
      buildingCount: 0, roadCount: 0, areaCount: 0, estimatedBuildingHeights: 0,
      interpretedDetails: ['facade colours and windows', 'unrecorded building heights', 'road widths where absent', 'stop shelter appearance', 'park vegetation', 'lane markings, kerbs, lamps and street furniture inferred from mapped roads', 'crossing dimensions interpreted at mapped crossing nodes'],
      terrain: 'flat; surveyed elevation is not included', chunkMeters: CHUNK,
      lanePosition: 'estimated from the official road centreline and mapped stop curbs', treeCount: 0,
      laneDashCount: 0, crossingCount: 0, lampCount: 0, streetTreeCount: 0, curbMeters: 0, trafficCount: 0,
      season: winter ? 'winter' : 'summer', seasonalScenery: 'Artistic December scenery; not a live weather report',
      leaflessTreeCount: 0, snowEdgeCount: 0, sidewalkRiseMeters: .20, curbRiseMeters: .22
    };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const finite = v => Number.isFinite(Number(v));
    const toXZ = p => ({ x: Number(p[0]), z: -Number(p[1]) });
    const validPoint = p => Array.isArray(p) && p.length >= 2 && finite(p[0]) && finite(p[1]);
    const route = data.route.points.filter(validPoint).map(toXZ);
    if (route.length < 2) throw new Error('108번 경로 좌표가 충분하지 않습니다.');
    const distances = [0];
    for (let i = 1; i < route.length; i++) distances.push(distances[i - 1] + Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z));
    const length = distances[distances.length - 1];
    if (length < 5) throw new Error('108번 경로 길이가 올바르지 않습니다.');
    metadata.routeMeters = length;
    const features = data.features || {};
    const featureTags = f => Object.assign({}, f.properties || {}, f.tags || {});
    const featurePoints = f => (f.points || f.coordinates || []).filter(validPoint).map(toXZ);
    const featureRings = f => {
      let rings = f.rings || (f.points ? [f.points] : f.coordinates || []);
      if (rings.length && validPoint(rings[0])) rings = [rings];
      return rings.filter(Array.isArray).map(ring => ring.filter(validPoint).map(toXZ)).filter(ring => ring.length >= 3);
    };
    function hash(value) {
      let h = 2166136261;
      for (const char of String(value || '108')) h = Math.imul(h ^ char.charCodeAt(0), 16777619) >>> 0;
      return h;
    }
    function seeded(seed) {
      let state = hash(seed);
      return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    }
    function mat(color, extra) {
      const key = color + JSON.stringify(extra || {});
      if (!materialCache.has(key)) {
        const material = new THREE.MeshLambertMaterial(Object.assign({ color }, extra));
        materialCache.set(key, material); materials.add(material);
      }
      return materialCache.get(key);
    }
    function streetTexture(kind) {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
      const c = canvas.getContext('2d'), random = seeded(kind);
      c.fillStyle = kind === 'asphalt' ? '#9da5ab' : '#ded7d0'; c.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 1200; i++) { c.fillStyle = random() > .5 ? 'rgba(20,28,34,.12)' : 'rgba(240,241,233,.10)'; c.fillRect(random() * 128, random() * 128, 1, 1); }
      if (kind === 'sidewalk') {
        c.fillStyle = '#877e7b'; for (let y = 0; y < 128; y += 32) { c.fillRect(0, y, 128, 3); for (let x = y % 64 ? 16 : 0; x < 128; x += 32) c.fillRect(x, y, 2, 32); }
      }
      const texture = new THREE.CanvasTexture(canvas); texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; textures.add(texture); return texture;
    }
    const roadMat = new THREE.MeshLambertMaterial({ color: '#56616c', map: streetTexture('asphalt') }); materials.add(roadMat);
    const sidewalkMat = new THREE.MeshLambertMaterial({ color: '#bcada7', map: streetTexture('sidewalk') }); materials.add(sidewalkMat);
    const pathMat = sidewalkMat, whiteMat = mat('#d9dbd3'), yellowMat = mat('#c9aa43');
    const curbMat = mat('#c8cdcf'), lampMat = mat('#68777c'), lampHeadMat = mat('#d2d9d3', { emissive: '#a5b4ad', emissiveIntensity: .12 });
    const snowMat = mat('#dce3e5'), roofMat = mat(winter ? '#d6dcdb' : '#999e95'), waterMat = mat('#718d99'), parkMat = mat(winter ? '#b5b3a4' : '#7f956d');
    const railMat = mat('#8b938b'), trunkMat = mat(winter ? '#655f5b' : '#756e59');
    const foliage = (winter ? ['#65736b', '#6d7c70', '#778379', '#596c62'] : ['#637b52', '#748c5f', '#839669', '#596f4e']).map(color => mat(color));
    const unitBox = new THREE.BoxGeometry(1, 1, 1), unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 5);
    const crownGeometry = new THREE.IcosahedronGeometry(1, 0);
    geometries.add(unitBox); geometries.add(unitCylinder); geometries.add(crownGeometry);
    const boxTemplate = unitBox.toNonIndexed(); geometries.add(boxTemplate);

    function chunkKey(x, z) { return Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK); }
    function addGeometry(geometry, material, x, z) {
      if (!geometry || !geometry.getAttribute('position') || !geometry.getAttribute('position').count) return;
      const expanded = geometry.index ? geometry.toNonIndexed() : geometry;
      addAttributes({ position: expanded.getAttribute('position'), normal: expanded.getAttribute('normal'), uv: expanded.getAttribute('uv') }, material, x, z);
      if (expanded !== geometry) expanded.dispose(); geometry.dispose();
    }
    function addAttributes(attributes, material, x, z) {
      const key = chunkKey(x, z), bucketKey = key + ':' + material.id;
      if (!buckets.has(bucketKey)) buckets.set(bucketKey, { key, material, geometry: [] });
      buckets.get(bucketKey).geometry.push(attributes);
    }
    function box(material, x, y, z, sx, sy, sz, yaw) {
      const source=boxTemplate.getAttribute('position').array,normals=boxTemplate.getAttribute('normal').array,positions=new Float32Array(source.length),rotatedNormals=new Float32Array(normals.length),c=Math.cos(yaw||0),s=Math.sin(yaw||0);
      sx=Math.max(.01,sx);sy=Math.max(.01,sy);sz=Math.max(.01,sz);
      for(let i=0;i<source.length;i+=3){const px=source[i]*sx,pz=source[i+2]*sz;positions[i]=x+c*px+s*pz;positions[i+1]=y+source[i+1]*sy;positions[i+2]=z-s*px+c*pz;rotatedNormals[i]=c*normals[i]+s*normals[i+2];rotatedNormals[i+1]=normals[i+1];rotatedNormals[i+2]=-s*normals[i]+c*normals[i+2];}
      addAttributes({position:{array:positions,count:positions.length/3},normal:{array:rotatedNormals,count:rotatedNormals.length/3},uv:boxTemplate.getAttribute('uv')},material,x,z);
    }
    function tree(x, z, scale, seed) {
      if (metadata.treeCount >= 1600) return;
      metadata.treeCount++;
      const random = seeded(seed), trunk = new THREE.Mesh(unitCylinder, trunkMat);
      trunk.position.set(x, scale * 1.35, z); trunk.scale.set(scale * .14, scale * 2.7, scale * .14); trunk.updateMatrix();
      addGeometry(unitCylinder.clone().applyMatrix4(trunk.matrix), trunkMat, x, z);
      if (winter && hash(seed) % 7 !== 0) {
        metadata.leaflessTreeCount++;
        for (let i = 0; i < 2; i++) {
          const yaw = random() * Math.PI * 2, reach = scale * (.7 + random() * .4);
          const branch = new THREE.Mesh(unitBox, trunkMat);
          branch.position.set(x + Math.cos(yaw) * reach * .4, scale * (2.4 + i * .43), z + Math.sin(yaw) * reach * .4);
          branch.scale.set(scale * .10, reach * 1.7, scale * .10); branch.rotation.set(.45 + i * .12, yaw, .5); branch.updateMatrix();
          addGeometry(unitBox.clone().applyMatrix4(branch.matrix), trunkMat, x, z);
        }
        if (hash(seed) % 3 === 0) box(snowMat, x, .025, z, scale * .9, .045, scale * .75, random());
      } else {
        const crown = new THREE.Mesh(crownGeometry, foliage[Math.floor(random() * foliage.length)]);
        crown.position.set(x, scale * 3.2, z); crown.scale.set(scale * 1.6, scale * 1.8, scale * 1.4);
        crown.rotation.y = random() * Math.PI; crown.updateMatrix();
        addGeometry(crownGeometry.clone().applyMatrix4(crown.matrix), crown.material, x, z);
      }
    }
    function shapeFromRings(rings) {
      if (!rings.length) return null;
      const shape = new THREE.Shape(rings[0].map(p => new THREE.Vector2(p.x, -p.z)));
      for (const ring of rings.slice(1)) shape.holes.push(new THREE.Path(ring.map(p => new THREE.Vector2(p.x, -p.z))));
      return shape;
    }
    function surface(rings, material, y) {
      const shape = shapeFromRings(rings); if (!shape) return;
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateX(-Math.PI / 2); geometry.translate(0, y, 0);
      const center = rings[0].reduce((p, v) => ({ x: p.x + v.x / rings[0].length, z: p.z + v.z / rings[0].length }), { x: 0, z: 0 });
      addGeometry(geometry, material, center.x, center.z);
    }
    // A joined strip follows the measured centre line. Widths without survey
    // attributes are estimates; the supplied road geometry is never randomized.
    function strip(points, width, material, y, offset) {
      if (points.length < 2 || width <= 0) return;
      const half = width / 2, vertices = [], uvs = [], normals = [];
      const sides = [], offsets = []; let traveled = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
        const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        sides.push({ x: -(b.z - a.z) / d, z: (b.x - a.x) / d });
        if (i) traveled += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
        offsets.push(traveled);
      }
      for (let i = 1; i < points.length; i++) {
        const previous = points[i - 1], current = points[i];
        if (Math.hypot(current.x - previous.x, current.z - previous.z) < .01) continue;
        const a = sides[i - 1], b = sides[i], o = offset || 0;
        const corners = [
          [previous.x + a.x * (o - half), y, previous.z + a.z * (o - half)],
          [previous.x + a.x * (o + half), y, previous.z + a.z * (o + half)],
          [current.x + b.x * (o - half), y, current.z + b.z * (o - half)],
          [current.x + b.x * (o + half), y, current.z + b.z * (o + half)]
        ];
        for (const triangle of [[0, 1, 2], [1, 3, 2]]) {
          const [a, b, c] = triangle.map(index => corners[index]);
          if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) [triangle[1], triangle[2]] = [triangle[2], triangle[1]];
          for (const corner of triangle) {
            vertices.push(...corners[corner]); normals.push(0, 1, 0);
            uvs.push((corner % 2) * width / 2, (corner < 2 ? offsets[i - 1] : offsets[i]) / 2);
          }
        }
      }
      const mid = points[Math.floor(points.length / 2)];
      addAttributes({position:{array:new Float32Array(vertices),count:vertices.length/3},normal:{array:new Float32Array(normals),count:normals.length/3},uv:{array:new Float32Array(uvs),count:uvs.length/2}},material,mid.x,mid.z);
    }
    function widthFor(tags) {
      const rendered = parseFloat(tags.renderWidth);
      if (Number.isFinite(rendered) && rendered > 0) return clamp(rendered, .8, 65);
      const specified = parseFloat(tags.width);
      if (Number.isFinite(specified) && specified > 0) return clamp(specified, .8, 65);
      const lanes = parseFloat(tags.lanes);
      if (Number.isFinite(lanes) && lanes > 0) return clamp(lanes * 3.15 + .6, 3.2, 60);
      return { motorway: 14, trunk: 13, primary: 13, secondary: 12, tertiary: 8, residential: 6, unclassified: 6, service: 3.8, living_street: 4, pedestrian: 5, footway: 2.0, cycleway: 2.2, path: 1.5, steps: 1.6, track: 2.8 }[tags.highway] || 6;
    }
    // One shared carriageway index drives placement AND the visible surface.
    // Buffer-only checks used to miss sidewalks drawn across another road.
    const ROAD_CELL = 48, carriagewayGrid = new Map(), carriagewaySegments = [];
    const pedestrianHighways = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'corridor']);
    const oneWayDirection = tags => String(tags.oneway) === '-1' ? -1 : /^(yes|1|true)$/.test(String(tags.oneway)) || tags.junction === 'roundabout' ? 1 : 0;
    for (const road of features.roads || []) {
      const tags = featureTags(road), points = featurePoints(road);
      if (pedestrianHighways.has(tags.highway)) continue;
      const width = widthFor(Object.assign({}, tags, { renderWidth: road.renderWidth || road.width || tags.renderWidth }));
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.z - a.z); if (d < .05) continue;
        const segment = { a, b, width, tags, roadId: road.id, source: 'road-edge', dx: (b.x - a.x) / d, dz: (b.z - a.z) / d, invLengthSquared: 1 / (d * d), minX: Math.min(a.x,b.x)-width/2-.5, maxX: Math.max(a.x,b.x)+width/2+.5, minZ: Math.min(a.z,b.z)-width/2-.5, maxZ: Math.max(a.z,b.z)+width/2+.5 };
        carriagewaySegments.push(segment);
        const radius = width / 2 + 3;
        for (let x = Math.floor((Math.min(a.x, b.x) - radius) / ROAD_CELL); x <= Math.floor((Math.max(a.x, b.x) + radius) / ROAD_CELL); x++) for (let z = Math.floor((Math.min(a.z, b.z) - radius) / ROAD_CELL); z <= Math.floor((Math.max(a.z, b.z) + radius) / ROAD_CELL); z++) {
          const key = x + ',' + z; if (!carriagewayGrid.has(key)) carriagewayGrid.set(key, []); carriagewayGrid.get(key).push(segment);
        }
      }
    }
    function nearbyCarriageways(point, radius) {
      const found = new Set(); radius = radius || 0;
      for (let x = Math.floor((point.x - radius) / ROAD_CELL); x <= Math.floor((point.x + radius) / ROAD_CELL); x++) for (let z = Math.floor((point.z - radius) / ROAD_CELL); z <= Math.floor((point.z + radius) / ROAD_CELL); z++) for (const segment of carriagewayGrid.get(x + ',' + z) || []) found.add(segment);
      return found;
    }
    function onPavement(point, tags, ignoredId, margin) {
      for (const segment of carriagewayGrid.get(Math.floor(point.x / ROAD_CELL) + ',' + Math.floor(point.z / ROAD_CELL)) || []) {
        // This version has a flat road surface. Layer-separated pedestrian
        // ways must not be painted over the road at ground level either.
        if (segment.roadId === ignoredId) continue;
        if(point.x<segment.minX||point.x>segment.maxX||point.z<segment.minZ||point.z>segment.maxZ)continue;
        const dx=segment.b.x-segment.a.x,dz=segment.b.z-segment.a.z,t=clamp(((point.x-segment.a.x)*dx+(point.z-segment.a.z)*dz)*segment.invLengthSquared,0,1),px=point.x-segment.a.x-dx*t,pz=point.z-segment.a.z-dz*t,r=segment.width/2+(margin||.12);
        if (px*px+pz*pz <= r*r) return true;
      }
      return false;
    }
    function clearWalkway(points, width, material, y, offset, tags, ignoredId) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.z - a.z); if (d < .01) continue;
        const nx = -(b.z - a.z) / d, nz = (b.x - a.x) / d, pieces = Math.max(1, Math.ceil(d / 6));
        for (let piece = 0; piece < pieces; piece++) {
          const start = piece / pieces, end = (piece + 1) / pieces;
          let blocked = false;
          checking: for (const t of [start, (start + end) / 2, end]) for (const side of [-.5, 0, .5]) {
            const p = { x: a.x + (b.x - a.x) * t + nx * ((offset || 0) + side * width), z: a.z + (b.z - a.z) * t + nz * ((offset || 0) + side * width) };
            if (onPavement(p, tags || {}, ignoredId)) { blocked = true; break checking; }
          }
          if (blocked) { metadata.clippedSidewalkSections = (metadata.clippedSidewalkSections || 0) + 1; continue; }
          strip([{ x: a.x + (b.x - a.x) * start, z: a.z + (b.z - a.z) * start }, { x: a.x + (b.x - a.x) * end, z: a.z + (b.z - a.z) * end }], width, material, y, offset);
        }
      }
    }
    function lineLength(points) { let d = 0; for (let i = 1; i < points.length; i++) d += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z); return d; }
    function pointAlong(points, at) {
      let rest = Math.max(0, at);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.z - a.z);
        if (rest <= length || i === points.length - 1) {
          const t = clamp(rest / (length || 1), 0, 1), dx = (b.x - a.x) / (length || 1), dz = (b.z - a.z) / (length || 1);
          return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx, dz, nx: -dz, nz: dx, yaw: Math.atan2(-dx, -dz) };
        }
        rest -= length;
      }
      return Object.assign({ dx: 0, dz: -1, nx: 1, nz: 0, yaw: 0 }, points[0]);
    }
    const walkSegments = [], roadSegments = [];
    function appendSegments(target, points, width, source, extra) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (Math.hypot(b.x - a.x, b.z - a.z) > .05) target.push(Object.assign({ a, b, width, source }, extra));
      }
    }
    const allPoints = route.slice();
    progress('road-index');
    for (const road of features.roads || []) allPoints.push(...featurePoints(road));
    for (const b of features.buildings || []) for (const ring of featureRings(b)) allPoints.push(...ring);
    const extents = allPoints.reduce((a, p) => ({ minX: Math.min(a.minX, p.x), maxX: Math.max(a.maxX, p.x), minZ: Math.min(a.minZ, p.z), maxZ: Math.max(a.maxZ, p.z) }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(extents.maxX - extents.minX + 900, extents.maxZ - extents.minZ + 900), mat(winter ? '#aaaead' : '#858b88'));
    ground.rotation.x = -Math.PI / 2; ground.position.set((extents.minX + extents.maxX) / 2, -.32, (extents.minZ + extents.maxZ) / 2);
    geographic.add(ground); geometries.add(ground.geometry);

    const junctionNodes = new Map(), junctionGrid = new Map();
    for (const road of features.roads || []) {
      const tags = featureTags(road); if (['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(tags.highway) || tags.tunnel === 'yes' || Number(tags.layer) < 0) continue;
      const points = featurePoints(road);
      for (let i = 0; i < points.length; i++) {
        const p = points[i], key = Math.round(p.x * 2) + ',' + Math.round(p.z * 2);
        if (!junctionNodes.has(key)) junctionNodes.set(key, { x: p.x, z: p.z, directions: [] });
        const node = junctionNodes.get(key);
        for (const j of [i - 1, i + 1]) if (points[j]) {
          const angle = Math.atan2(points[j].z - p.z, points[j].x - p.x);
          if (!node.directions.some(existing => Math.abs(Math.atan2(Math.sin(existing - angle), Math.cos(existing - angle))) < .3)) node.directions.push(angle);
        }
      }
    }
    const junctions = [...junctionNodes.values()].filter(node => node.directions.length >= 3);
    const markedCrossings = (features.points || []).filter(point => point.kind === 'crossing' && validPoint(point.point || point.coordinates)).map(point => Object.assign(toXZ(point.point || point.coordinates), { feature: point }));
    for (const point of [...junctions, ...markedCrossings]) {
      const key = Math.floor(point.x / 20) + ',' + Math.floor(point.z / 20);
      if (!junctionGrid.has(key)) junctionGrid.set(key, []); junctionGrid.get(key).push(point);
    }
    function nearJunction(point, radius) {
      const x = Math.floor(point.x / 20), z = Math.floor(point.z / 20);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const node of junctionGrid.get((x + dx) + ',' + (z + dz)) || []) if (Math.hypot(node.x - point.x, node.z - point.z) < radius) return true;
      return false;
    }

    function pointInside(point, ring) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a.z > point.z) !== (b.z > point.z) && point.x < (b.x - a.x) * (point.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
      }
      return inside;
    }
    for (const area of features.areas || []) {
      const tags = featureTags(area), rings = featureRings(area); if (!rings.length) continue;
      const kind = area.kind || tags.kind;
      const isWater = kind === 'water' || tags.natural === 'water' || tags.waterway === 'riverbank' || !!tags.water;
      const urban = ['residential', 'commercial', 'retail', 'industrial', 'railway', 'religious', 'farmyard'].includes(tags.landuse) || kind === 'urban';
      const material = isWater ? waterMat : urban ? mat('#9b9e9e') : kind === 'farmland' || tags.landuse === 'farmland' ? mat(winter ? '#c2bca5' : '#9a9b7b') : kind === 'pitch' || tags.leisure === 'pitch' ? mat(winter ? '#b4b8b1' : '#7c9281') : kind === 'park' || tags.leisure === 'park' ? parkMat : mat(winter ? '#b7b9ae' : '#8a9c77');
      surface(rings, material, isWater ? -.22 : -.18); metadata.areaCount++;
      if (!isWater && (kind === 'park' || tags.leisure === 'park' || tags.landuse === 'forest' || tags.natural === 'wood')) {
        const ring = rings[0], random = seeded(area.id || ring[0].x);
        const bounds = ring.reduce((a, p) => ({ minX: Math.min(a.minX, p.x), maxX: Math.max(a.maxX, p.x), minZ: Math.min(a.minZ, p.z), maxZ: Math.max(a.maxZ, p.z) }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
        const count = Math.min(90, Math.ceil((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ) / 260));
        for (let i = 0; i < count * 3; i++) {
          const point = { x: bounds.minX + random() * (bounds.maxX - bounds.minX), z: bounds.minZ + random() * (bounds.maxZ - bounds.minZ) };
          if (pointInside(point, ring) && !rings.slice(1).some(hole => pointInside(point, hole))) tree(point.x, point.z, .8 + random() * 1.0, area.id + ':' + i);
        }
      }
    }

    const roadModels = [];
    progress('areas-built');
    for (const road of features.roads || []) {
      const tags = featureTags(road), points = featurePoints(road); if (points.length < 2) continue;
      const width = widthFor(Object.assign({}, tags, { renderWidth: road.renderWidth || road.width || tags.renderWidth })), footway = pedestrianHighways.has(tags.highway);
      const bridge = tags.bridge && tags.bridge !== 'no', y = bridge ? .03 : -.10;
      const underground = tags.tunnel === 'yes' || Number(tags.layer) < 0;
      if (underground) metadata.tunnelRoadCount = (metadata.tunnelRoadCount || 0) + 1;
      if (footway) clearWalkway(points, width, pathMat, .005, 0, tags);
      else strip(points, width, roadMat, y);
      metadata.roadCount++;
      appendSegments(footway ? walkSegments : roadSegments, points, width, footway ? 'mapped-path' : 'road-edge', { tags, roadId: road.id });
      if (!footway) {
        const distance = lineLength(points), nearRoute = Math.min(...points.map(point => closestOnRoute(point).distance));
        const mainStreet = width >= 6 && !['service', 'living_street'].includes(tags.highway);
        const oneWay = oneWayDirection(tags) !== 0, lanes = clamp(Number(tags.lanes) || Math.round(width / 3.3), 1, 8);
        roadModels.push({ id: road.id, points, tags, width, length: distance, nearRoute, oneWay, lanes, y });
        if (mainStreet && nearRoute < 65 && !underground) {
          const boundaries = [];
          for (let lane = 1; lane < lanes; lane++) if (oneWay || lane !== lanes / 2) boundaries.push(-width / 2 + lane * width / lanes);
          for (let at = 3; at < distance - 2; at += 12) {
            const a = pointAlong(points, at), b = pointAlong(points, Math.min(distance - 1, at + 3));
            if (nearJunction(a, 7) || nearJunction(b, 7)) continue;
            for (const offset of boundaries) { strip([a, b], .13, whiteMat, y + .014, offset); metadata.laneDashCount++; }
          }
          for (let at = 0; at < distance; at += 6) {
            const a = pointAlong(points, at), b = pointAlong(points, Math.min(distance, at + 6)), middle = pointAlong(points, Math.min(distance, at + 3));
            if (nearJunction(middle, 7)) continue;
            if (!oneWay && width >= 7) { strip([a, b], .11, yellowMat, y + .015, -.11); strip([a, b], .11, yellowMat, y + .015, .11); }
            for (const side of [-1, 1]) {
              strip([a, b], .11, whiteMat, y + .014, side * (width / 2 - .18));
              if (!bridge && tags.sidewalk !== 'no') {
                clearWalkway([a, b], 2.4, sidewalkMat, y + .20, side * (width / 2 + 1.28), tags, road.id);
                const middleX = (a.x + b.x) / 2 + middle.nx * side * (width / 2 + .05), middleZ = (a.z + b.z) / 2 + middle.nz * side * (width / 2 + .05);
                if (!onPavement({ x: middleX, z: middleZ }, tags, road.id, .3)) strip([a,b], .24, curbMat, y + .22, side*(width/2+.05));
                if (winter && hash(road.id + ':' + at + ':' + side) % 3 === 0) {
                  clearWalkway([a, b], .34, snowMat, y + .225, side * (width / 2 + 2.34), tags, road.id); metadata.snowEdgeCount++;
                }
                metadata.curbMeters += Math.hypot(b.x - a.x, b.z - a.z);
              }
            }
          }
        }
      }
      if (bridge) {
        for (const side of [-1, 1]) {
          strip(points, .13, railMat, y + .82, side * (width / 2 + .15));
          strip(points, .11, railMat, y + 1.25, side * (width / 2 + .15));
          for (let i = 1; i < points.length; i++) {
            const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.z - a.z);
            const nx = -(b.z - a.z) / (d || 1), nz = (b.x - a.x) / (d || 1);
            for (let at = 0; at < d; at += 10) {
              const t = at / d; box(railMat, a.x + (b.x - a.x) * t + nx * side * (width / 2 + .15), y + .62, a.z + (b.z - a.z) * t + nz * side * (width / 2 + .15), .09, 1.3, .09);
            }
          }
        }
      }
    }

    progress('roads-built');
    function facade(seed) {
      // Original textures, shared by facade material batches.
      const palette = [['#c9c6b3', '#527077'], ['#b5c0b7', '#607778'], ['#d2c7b8', '#6b7875'], ['#b4b9b0', '#4d6974'], ['#c5b8ad', '#687c80'], ['#d6d3c0', '#4d6b76']];
      const [base, windowColor] = palette[hash(seed) % palette.length];
      const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
      const c = canvas.getContext('2d'), random = seeded(seed);
      c.fillStyle = base; c.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 110; i++) { c.fillStyle = i % 2 ? 'rgba(34,44,39,.05)' : 'rgba(255,251,226,.10)'; c.fillRect(random() * 64, random() * 64, 1, 2); }
      c.fillStyle = '#a4ada5'; c.fillRect(0, 60, 64, 4);
      c.fillStyle = '#a0aaa5'; c.fillRect(10, 11, 44, 39);
      c.fillStyle = windowColor; c.fillRect(12, 13, 40, 35);
      c.fillStyle = 'rgba(212,224,211,.35)'; c.fillRect(14, 15, 15, 30);
      c.fillStyle = '#9daaa6'; c.fillRect(31, 13, 2, 35);
      const texture = new THREE.CanvasTexture(canvas); texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.NearestFilter;
      texture.anisotropy = 1; textures.add(texture);
      const material = new THREE.MeshLambertMaterial({ map: texture }); materials.add(material); return material;
    }
    const facadeMats = Array.from({ length: 6 }, (_, i) => facade(i));
    const wallUV = {
      generateTopUV: (geometry, vertices, a, b, c) => [a, b, c].map(i => new THREE.Vector2(vertices[i * 3] / 12, vertices[i * 3 + 1] / 12)),
      generateSideWallUV: (geometry, vertices, a, b, c, d) => {
        const useX = Math.abs(vertices[a * 3] - vertices[b * 3]) > Math.abs(vertices[a * 3 + 1] - vertices[b * 3 + 1]);
        return [a, b, c, d].map(i => new THREE.Vector2(vertices[i * 3 + (useX ? 0 : 1)] / 3.5, vertices[i * 3 + 2] / 3.0));
      }
    };
    const buildingRings = [];
    for (const building of features.buildings || []) {
      const tags = featureTags(building), rings = featureRings(building); if (!rings.length) continue;
      const heightValue = parseFloat(building.height || tags.height), levels = parseFloat(building.levels || tags['building:levels']);
      const suppliedEstimate = building.heightIsEstimated === true || tags.heightIsEstimated === true;
      const measured = Number.isFinite(heightValue) && heightValue > 0 && !suppliedEstimate;
      const renderHeight = parseFloat(building.renderHeight || tags.renderHeight);
      const height = clamp(Number.isFinite(renderHeight) && renderHeight > 0 ? renderHeight : Number.isFinite(heightValue) && heightValue > 0 ? heightValue : Number.isFinite(levels) && levels > 0 ? levels * 3.05 : tags.building === 'garage' || tags.building === 'shed' ? 3 : 9, 2, 160);
      if (!measured) metadata.estimatedBuildingHeights++;
      const shape = shapeFromRings(rings), geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1, UVGenerator: wallUV });
      geometry.rotateX(-Math.PI / 2); geometry.translate(0, -.08, 0);
      const roof = geometry.clone(), walls = geometry.clone();
      // ExtrudeGeometry supplies top/bottom and side groups. Copy each group
      // into material batches so arbitrary footprints retain their outline.
      function isolate(source, materialIndex, material) {
        const positions = source.getAttribute('position'), normals = source.getAttribute('normal'), uvs = source.getAttribute('uv');
        const p = [], n = [], uv = [];
        for (const part of source.groups) if (part.materialIndex === materialIndex) {
          for (let i = part.start; i < part.start + part.count; i++) {
            p.push(positions.getX(i), positions.getY(i), positions.getZ(i));
            n.push(normals.getX(i), normals.getY(i), normals.getZ(i)); uv.push(uvs.getX(i), uvs.getY(i));
          }
        }
        const target = new THREE.BufferGeometry(); target.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); target.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); target.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        const center = rings[0][0]; addGeometry(target, material, center.x, center.z); source.dispose();
      }
      isolate(roof, 0, roofMat); isolate(walls, 1, facadeMats[hash(building.id || tags.name) % facadeMats.length]); geometry.dispose();
      buildingRings.push(rings); metadata.buildingCount++;
    }
    for (const point of features.points || []) {
      const p = point.point || point.coordinates; if (!validPoint(p)) continue;
      const position = toXZ(p), tags = featureTags(point);
      if (point.kind === 'tree' || tags.natural === 'tree') tree(position.x, position.z, 1.1, point.id || p.join(','));
    }

    const buildingGrid = new Map();
    progress('buildings-built');
    for (const rings of buildingRings) {
      const bounds = rings[0].reduce((b, p) => ({ minX: Math.min(b.minX, p.x), maxX: Math.max(b.maxX, p.x), minZ: Math.min(b.minZ, p.z), maxZ: Math.max(b.maxZ, p.z) }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
      for (let x = Math.floor(bounds.minX / ROAD_CELL); x <= Math.floor(bounds.maxX / ROAD_CELL); x++) for (let z = Math.floor(bounds.minZ / ROAD_CELL); z <= Math.floor(bounds.maxZ / ROAD_CELL); z++) { const key = x + ',' + z; if (!buildingGrid.has(key)) buildingGrid.set(key, []); buildingGrid.get(key).push(rings); }
    }
    function occupied(point) { return (buildingGrid.get(Math.floor(point.x / ROAD_CELL) + ',' + Math.floor(point.z / ROAD_CELL)) || []).some(rings => pointInside(point, rings[0]) && !rings.slice(1).some(ring => pointInside(point, ring))); }
    function lamp(x, z, point, side) {
      box(lampMat, x, 3.2, z, .12, 6.4, .12);
      box(lampMat, x - point.nx * side * .7, 6.35, z - point.nz * side * .7, 1.55, .10, .10, point.yaw);
      box(lampHeadMat, x - point.nx * side * 1.25, 6.29, z - point.nz * side * 1.25, .80, .16, .32, point.yaw);
      metadata.lampCount++;
    }
    for (const road of roadModels) {
      if (road.width < 7 || road.nearRoute > 110 || road.length < 18 || ['motorway', 'trunk', 'service', 'living_street'].includes(road.tags.highway)) continue;
      const phase = 10 + hash(road.id) % 15;
      for (let at = phase; at < road.length - 7; at += 38) {
        const p = pointAlong(road.points, at); if (nearJunction(p, 12)) continue;
        for (const side of [-1, 1]) {
          const x = p.x + p.nx * side * (road.width / 2 + 1.45), z = p.z + p.nz * side * (road.width / 2 + 1.45);
          if (!occupied({ x, z }) && !onPavement({ x, z }, road.tags, road.id, .5)) lamp(x, z, p, side);
          if (road.tags.bridge === 'yes' || hash(road.id + ':' + Math.round(at) + ':' + side) % 3 === 0) continue;
          const tx = x + p.dx * 11 + p.nx * side * .4, tz = z + p.dz * 11 + p.nz * side * .4;
          if (!occupied({ x: tx, z: tz }) && !nearJunction({ x: tx, z: tz }, 10) && !onPavement({ x: tx, z: tz }, road.tags, road.id, .8)) {
            tree(tx, tz, .9, road.id + ':' + at + ':' + side); metadata.streetTreeCount++;
            box(curbMat, tx, .025, tz, 1.25, .08, 1.25, p.yaw);
          }
        }
      }
    }

    const drawnCrossings = [];
    const signalBodyMat = mat('#303b3f');
    for (const crossing of markedCrossings) {
      const tags = featureTags(crossing.feature);
      if (tags.crossing === 'unmarked' || tags.crossing === 'no' || tags['crossing:markings'] === 'no') continue;
      let best = null;
      for (const segment of roadSegments) {
        const candidate = closestOnSegment(crossing, segment);
        if (candidate.distance > segment.width / 2 + 1 || segment.width < 4) continue;
        if (!best || candidate.distance < best.distance) best = candidate;
      }
      if (!best || closestOnRoute(best).distance > 180) continue;
      const segment = best.segment, dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z, d = Math.hypot(dx, dz);
      const p = { x: best.x, z: best.z, dx: dx / d, dz: dz / d, nx: -dz / d, nz: dx / d, yaw: Math.atan2(-dx, -dz) };
      if (drawnCrossings.some(previous => Math.hypot(previous.x - p.x, previous.z - p.z) < 5)) continue;
      drawnCrossings.push(p);
      const width = segment.width, y = segment.tags.bridge === 'yes' ? .048 : -.079;
      for (let across = -width / 2 + .6; across < width / 2 - .3; across += 1.15) box(whiteMat, p.x + p.nx * across, y, p.z + p.nz * across, .55, .014, 3.6, p.yaw);
      const oneWay = /^(yes|1|true)$/.test(String(segment.tags.oneway));
      for (const side of oneWay ? [1] : [-1, 1]) {
        const offset = oneWay ? 0 : side * width / 4;
        box(whiteMat, p.x - p.dx * side * 3.6 + p.nx * offset, y, p.z - p.dz * side * 3.6 + p.nz * offset, oneWay ? width - .6 : width / 2 - .35, .014, .32, p.yaw);
      }
      // Working vehicle and pedestrian signals are owned by traffic-signals.js.
      metadata.crossingCount++;
    }

    function closestOnSegment(point, segment) {
      const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z;
      const t = clamp(((point.x - segment.a.x) * dx + (point.z - segment.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = segment.a.x + dx * t, z = segment.a.z + dz * t;
      return { x, z, t, distance: Math.hypot(x - point.x, z - point.z), segment };
    }
    function closestOnRoute(point) {
      let nearest = null;
      for (let i = 1; i < route.length; i++) {
        const candidate = closestOnSegment(point, { a: route[i - 1], b: route[i] });
        if (!nearest || candidate.distance < nearest.distance) nearest = Object.assign(candidate, { at: distances[i - 1] + (distances[i] - distances[i - 1]) * candidate.t });
      }
      return nearest;
    }
    const stops = (data.route.stops || []).map((stop, index) => {
      const p = stop.point || stop.position || (finite(stop.x) && finite(stop.north) ? [stop.x, stop.north] : null);
      const position = validPoint(p) ? toXZ(p) : null;
      let distance = Number(stop.distance);
      if (!Number.isFinite(distance) && position) distance = closestOnRoute(position).at;
      if (!Number.isFinite(distance)) return null;
      return Object.assign({}, stop, { name: stop.name || '108번 정류장', distance: clamp(distance, 0, length), position, originalIndex: index });
    }).filter(Boolean).sort((a, b) => a.distance - b.distance);

    let laneHints = [];
    progress('street-details-built');
    function canonicalSample(travel) {
      const distance = clamp(Number(travel) || 0, 0, length);
      let lo = 0, hi = distances.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (distances[mid] < distance) lo = mid + 1; else hi = mid; }
      const i = clamp(lo, 1, route.length - 1), a = route[i - 1], b = route[i];
      const t = clamp((distance - distances[i - 1]) / (distances[i] - distances[i - 1] || 1), 0, 1);
      const centerX = a.x + (b.x - a.x) * t, centerZ = a.z + (b.z - a.z) * t;
      // Three.js Y rotation: a bus facing local -Z uses this angle in world.
      const lookBefore = Math.max(0, distance - 4), lookAfter = Math.min(length, distance + 9);
      const lookup = d => {
        let j = i;
        while (j > 1 && distances[j - 1] > d) j--;
        while (j < route.length - 1 && distances[j] < d) j++;
        const s = clamp((d - distances[j - 1]) / (distances[j] - distances[j - 1] || 1), 0, 1);
        return { x: route[j - 1].x + (route[j].x - route[j - 1].x) * s, z: route[j - 1].z + (route[j].z - route[j - 1].z) * s };
      };
      const before = lookup(lookBefore), after = lookup(lookAfter), yaw = Math.atan2(-(after.x - before.x), -(after.z - before.z));
      let laneOffset = 0;
      if (laneHints.length) {
        let next = laneHints.findIndex(hint => hint.distance >= distance);
        if (next < 0) next = laneHints.length - 1;
        const current = laneHints[next], previous = laneHints[Math.max(0, next - 1)];
        const blend = clamp((distance - previous.distance) / (current.distance - previous.distance || 1), 0, 1);
        laneOffset = previous.offset + (current.offset - previous.offset) * blend;
      }
      const x = centerX + Math.cos(yaw) * laneOffset, z = centerZ - Math.sin(yaw) * laneOffset;
      let nextStopIndex = stops.findIndex(stop => stop.distance >= distance - 4);
      if (nextStopIndex < 0) nextStopIndex = Math.max(0, stops.length - 1);
      const next = stops[nextStopIndex];
      const origin = data.origin || [0, 0], metresPerDegree = 6371008.8 * Math.PI / 180;
      const latitude = Number(origin[1]) + (-z) / metresPerDegree;
      const longitude = Number(origin[0]) + x / (metresPerDegree * Math.cos(Number(origin[1]) * Math.PI / 180));
      return {
        distance, x, z, centerX, centerZ, laneOffset, yaw, heading: yaw, routeProgress: distance / length,
        stopIndex: nextStopIndex, nextStopIndex, nextStopName: next ? next.name : '',
        remainingToStop: next ? Math.max(0, next.distance - distance) : length - distance,
        lat: latitude, lon: longitude, finished: distance >= length
      };
    }
    laneHints = stops.filter(stop => stop.position).map(stop => {
      const at = canonicalSample(stop.distance), dx = stop.position.x - at.centerX, dz = stop.position.z - at.centerZ;
      const curbOffset = dx * Math.cos(at.yaw) - dz * Math.sin(at.yaw);
      let offset = curbOffset - 1.75;
      const mappedSidewalk = walkSegments.map(segment => closestOnSegment(stop.position, segment)).filter(item => {
        if (item.distance > 8) return false;
        const pathX = item.x - at.centerX, pathZ = item.z - at.centerZ;
        const lateral = pathX * Math.cos(at.yaw) - pathZ * Math.sin(at.yaw);
        const segment = item.segment, sx = segment.b.x - segment.a.x, sz = segment.b.z - segment.a.z;
        const alignment = Math.abs((sx * -Math.sin(at.yaw) + sz * -Math.cos(at.yaw)) / (Math.hypot(sx, sz) || 1));
        return lateral > 2 && alignment > .65;
      }).sort((a, b) => a.distance - b.distance)[0];
      if (mappedSidewalk) {
        const lateral = (mappedSidewalk.x - at.centerX) * Math.cos(at.yaw) - (mappedSidewalk.z - at.centerZ) * Math.sin(at.yaw);
        offset = Math.min(offset, lateral - mappedSidewalk.segment.width / 2 - 1.5);
      }
      return { distance: stop.distance, offset: clamp(offset, 0, 18), curbOffset };
    }).filter(hint => hint.curbOffset > 1.75);

    // The official route is a coarse road link, not a bus lane. Its datum and
    // the OSM carriageways differ by several metres. Place the vehicle inside
    // a direction-compatible mapped road without altering either source.
    const matchedRoute = [];
    const sidewalkGrid = new Map();
    for (const segment of walkSegments) {
      if (segment.tags.footway !== 'sidewalk') continue;
      const radius = segment.width / 2 + 2;
      for (let x = Math.floor((Math.min(segment.a.x, segment.b.x) - radius) / 24); x <= Math.floor((Math.max(segment.a.x, segment.b.x) + radius) / 24); x++) {
        for (let z = Math.floor((Math.min(segment.a.z, segment.b.z) - radius) / 24); z <= Math.floor((Math.max(segment.a.z, segment.b.z) + radius) / 24); z++) {
          const key = x + ',' + z; if (!sidewalkGrid.has(key)) sidewalkGrid.set(key, []); sidewalkGrid.get(key).push(segment);
        }
      }
    }
    function sidewalkPenalty(point, yaw, tags) {
      const nearby = sidewalkGrid.get(Math.floor(point.x / 24) + ',' + Math.floor(point.z / 24)) || [];
      let penalty = 0;
      for (const sidewalk of nearby) {
        if ((Number(sidewalk.tags.layer) || 0) !== (Number(tags.layer) || 0)) continue;
        const dx = sidewalk.b.x - sidewalk.a.x, dz = sidewalk.b.z - sidewalk.a.z;
        if (Math.abs((-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / (Math.hypot(dx, dz) || 1)) < .85) continue;
        const nearest = closestOnSegment(point, sidewalk), clearance = sidewalk.width / 2 + 1.7;
        if (nearest.distance < clearance) penalty += Math.pow(clearance - nearest.distance, 2) * 100;
      }
      return penalty;
    }
    function roadCandidates(canonical) {
      const preferred = { x: -Math.sin(canonical.yaw), z: -Math.cos(canonical.yaw) };
      const options = [];
      for (const segment of nearbyCarriageways({ x: canonical.centerX, z: canonical.centerZ }, 35)) {
        const tags = segment.tags || {}, dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z;
        const magnitude = Math.hypot(dx, dz), dot = (dx * preferred.x + dz * preferred.z) / (magnitude || 1);
        const oneWay = oneWayDirection(tags);
        const alignment = oneWay ? dot * oneWay : Math.abs(dot);
        if (alignment < .45 || segment.width < 3.1) continue;
        if ((tags.access === 'no' || tags.motor_vehicle === 'no' || tags.motorcar === 'no') && !/^(yes|designated)$/.test(String(tags.bus))) continue;
        const nearest = closestOnSegment({ x: canonical.centerX, z: canonical.centerZ }, segment);
        if (nearest.distance > 35) continue;
        const rank = { motorway: 0, trunk: 0, primary: 0, primary_link: 1, secondary: 0, secondary_link: 1, tertiary: 1, tertiary_link: 2, unclassified: 5, residential: 8, service: 13, living_street: 12 }[tags.highway] ?? 3;
        const score = nearest.distance * nearest.distance * .045 + (1 - alignment) * 18 + rank;
        const sign = oneWay || (dot < 0 ? -1 : 1);
        const roadYaw = Math.atan2(-dx * sign, -dz * sign), right = { x: Math.cos(roadYaw), z: -Math.sin(roadYaw) };
        const lanes = Math.max(1, Number(tags.lanes) || Math.round(segment.width / 3.3));
        const safe = Math.max(0, segment.width / 2 - 1.45);
        const minimum = !oneWay && segment.width >= 5.8 ? 1.45 : -safe;
        const maximum = safe;
        let offset = clamp(segment.width / 2 - segment.width / lanes / 2, minimum, maximum);
        const nearStop = stops.filter(stop => stop.position && Math.abs(stop.distance - canonical.distance) < 35).sort((a, b) => Math.abs(a.distance - canonical.distance) - Math.abs(b.distance - canonical.distance))[0];
        if (nearStop) {
          const target = clamp((nearStop.position.x - nearest.x) * right.x + (nearStop.position.z - nearest.z) * right.z - 1.75, minimum, maximum);
          const blend = Math.pow(1 - Math.abs(nearStop.distance - canonical.distance) / 35, 2);
          offset += (target - offset) * blend;
        }
        const laneWidth = segment.width / lanes;
        const legalOffsets = [offset, clamp(offset - laneWidth, minimum, maximum), clamp(offset + laneWidth, minimum, maximum)];
        for (const lateral of new Set(legalOffsets)) {
          const point = { x: nearest.x + right.x * lateral, z: nearest.z + right.z * lateral };
          options.push({ score: score + Math.pow(lateral - offset, 2) * .4 + sidewalkPenalty(point, roadYaw, tags), x: point.x, z: point.z, roadX: nearest.x, roadZ: nearest.z, roadId: segment.roadId, roadWidth: segment.width, offset: lateral, yaw: roadYaw, segment, minimum, maximum });
        }
      }
      return options.length ? options.sort((a, b) => a.score - b.score).slice(0, 18) : [{ score: 100, x: canonical.centerX, z: canonical.centerZ, roadX: canonical.centerX, roadZ: canonical.centerZ, roadId: null, roadWidth: 0, offset: 0, yaw: canonical.yaw }];
    }
    // Resolve the complete short corridor together. A greedy nearest-way
    // choice can jump backwards between parallel turn links at a junction.
    const matchLayers = [];
    progress('matching-route');
    const MATCH_STEP = length > 8000 ? 3 : 1;
    for (let index = 0; index <= Math.ceil(length / MATCH_STEP); index++) {
      const options = roadCandidates(canonicalSample(Math.min(index * MATCH_STEP, length))), previous = matchLayers[index - 1];
      for (const option of options) {
        option.cost = option.score; option.parent = -1;
        if (!previous) continue;
        let best = Infinity;
        for (let p = 0; p < previous.length; p++) {
          const jump = Math.hypot(option.x - previous[p].x, option.z - previous[p].z);
          const forward = -(option.x - previous[p].x) * Math.sin(previous[p].yaw) - (option.z - previous[p].z) * Math.cos(previous[p].yaw);
          const transition = Math.pow(jump - MATCH_STEP, 2) * 4 + (jump > MATCH_STEP * 4 ? 2000 : 0) + (forward < -.2 ? 500 + forward * forward * 20 : 0) + (option.roadId === previous[p].roadId ? 0 : .25);
          const cost = previous[p].cost + transition;
          if (cost < best) { best = cost; option.parent = p; }
        }
        option.cost += best;
      }
      matchLayers.push(options);
    }
    let chosen = matchLayers[matchLayers.length - 1].reduce((best, option, index, array) => option.cost < array[best].cost ? index : best, 0);
    progress('route-matched');
    for (let i = matchLayers.length - 1; i >= 0; i--) {
      const option = matchLayers[i][chosen]; matchedRoute[i] = option; chosen = option.parent;
    }
    const unsmoothedRoute = matchedRoute.slice();
    for (let i = 0; i < matchedRoute.length; i++) {
      let x = 0, z = 0, weight = 0;
      for (let offset = -4; offset <= 4; offset++) {
        const point = unsmoothedRoute[clamp(i + offset, 0, unsmoothedRoute.length - 1)], center = unsmoothedRoute[i];
        if (point.roadId !== center.roadId || Math.cos(point.yaw - center.yaw) < .985) continue;
        const w = 5 - Math.abs(offset);
        x += point.x * w; z += point.z * w; weight += w;
      }
      const original = unsmoothedRoute[i], candidate = { x: x / weight, z: z / weight };
      if (original.segment) {
        const nearest = closestOnSegment(candidate, original.segment), right = { x: Math.cos(original.yaw), z: -Math.sin(original.yaw) };
        const lateral = clamp((candidate.x - nearest.x) * right.x + (candidate.z - nearest.z) * right.z, original.minimum, original.maximum);
        candidate.x = nearest.x + right.x * lateral; candidate.z = nearest.z + right.z * lateral;
      }
      matchedRoute[i] = Object.assign({}, original, candidate);
    }
    metadata.vehiclePoseSmoothingMeters = 8;
    metadata.matchedStepMeters = MATCH_STEP;
    const matchedPoint = distance => {
      const d = clamp(distance, 0, length), i = Math.min(Math.floor(d / MATCH_STEP), matchedRoute.length - 2), a = matchedRoute[i], b = matchedRoute[i + 1];
      const t = clamp((d - i * MATCH_STEP) / Math.min(MATCH_STEP, length - i * MATCH_STEP), 0, 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, a, b, t };
    };
    function sampleRoute(travel) {
      const canonical = canonicalSample(travel), p = matchedPoint(canonical.distance);
      const before = matchedPoint(Math.max(0, canonical.distance - 4)), after = matchedPoint(Math.min(length, canonical.distance + 7));
      const yaw = Math.atan2(-(after.x - before.x), -(after.z - before.z));
      const turnBefore = matchedPoint(Math.max(0, canonical.distance - 12)), turnAfter = matchedPoint(Math.min(length, canonical.distance + 18));
      const entryYaw = Math.atan2(-(p.x - turnBefore.x), -(p.z - turnBefore.z)), exitYaw = Math.atan2(-(turnAfter.x - p.x), -(turnAfter.z - p.z));
      const bend = Math.acos(clamp(Math.cos(exitYaw - entryYaw), -1, 1));
      const origin = data.origin || [0, 0], metresPerDegree = 6371008.8 * Math.PI / 180;
      return Object.assign(canonical, {
        x: p.x, z: p.z, yaw, heading: yaw, laneOffset: p.a.offset + (p.b.offset - p.a.offset) * p.t,
        roadCenterX: p.a.roadX + (p.b.roadX - p.a.roadX) * p.t,
        roadCenterZ: p.a.roadZ + (p.b.roadZ - p.a.roadZ) * p.t,
        matchedRoadId: p.a.roadId, matchedRoadWidth: p.a.roadWidth,
        roadLayer: Number(p.a.segment && p.a.segment.tags.layer) || 0,
        matchedRoadLayer: Number(p.a.segment && p.a.segment.tags.layer) || 0,
        tunnel: !!(p.a.segment && p.a.segment.tags.tunnel === 'yes'),
        speedLimit: bend > .9 ? 3.0 : bend > .4 ? 4.5 : 8.3,
        lat: Number(origin[1]) - p.z / metresPerDegree,
        lon: Number(origin[0]) + p.x / (metresPerDegree * Math.cos(Number(origin[1]) * Math.PI / 180))
      });
    }
    metadata.lanePosition = 'estimated outer lane within a heading-compatible mapped OSM carriageway; official distances and stop points are retained';

    const stopSignMaterials = [];
    function stopSign(name) {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
      const c = canvas.getContext('2d'); c.fillStyle = '#e2dfca'; c.fillRect(0, 0, 128, 128);
      c.fillStyle = '#345a74'; c.fillRect(0, 0, 128, 52); c.textAlign = 'center'; c.fillStyle = '#e8e7ce'; c.font = 'bold 39px monospace'; c.fillText('108', 64, 40);
      c.fillStyle = '#355369'; c.font = 'bold 15px sans-serif'; const label = name.length > 9 ? name.slice(0, 8) + '…' : name; c.fillText(label, 64, 83);
      c.font = '11px sans-serif'; c.fillText('대전 시내버스', 64, 108);
      const texture = new THREE.CanvasTexture(canvas); texture.magFilter = THREE.NearestFilter; textures.add(texture);
      const material = new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide }); materials.add(material); stopSignMaterials.push(material); return material;
    }
    for (const stop of stops) {
      if (!stop.position) continue;
      const p = stop.position, at = sampleRoute(stop.distance), forward = { x: -Math.sin(at.yaw), z: -Math.cos(at.yaw) }, right = { x: Math.cos(at.yaw), z: -Math.sin(at.yaw) };
      box(railMat, p.x, 1.7, p.z, .08, 3.4, .08);
      const plane = new THREE.PlaneGeometry(.95, .95); plane.rotateY(at.yaw - Math.PI / 2); plane.translate(p.x, 2.65, p.z);
      addGeometry(plane, stopSign(stop.name), p.x, p.z);
      const sx = p.x + right.x * .65 + forward.x * 3.4, sz = p.z + right.z * .65 + forward.z * 3.4;
      const yaw = at.yaw;
      box(mat('#647e82'), sx, 2.8, sz, 2.4, .14, 5.0, yaw);
      for (const offset of [-2.1, 2.1]) box(railMat, sx + forward.x * offset + right.x * .85, 1.35, sz + forward.z * offset + right.z * .85, .08, 2.7, .08);
      box(mat('#8b7b60'), sx + right.x * .55, .55, sz + right.z * .55, .55, .12, 3.2, yaw);
      const lane = sampleRoute(stop.distance), paint = mat('#9d9264');
      for (let offset = -12; offset <= 12; offset += 4) {
        const x = lane.x + forward.x * offset, z = lane.z + forward.z * offset;
        box(paint, x + right.x * 1.45, -.067, z + right.z * 1.45, .15, .015, 1.9, yaw);
      }
      // The stop position is surveyed data; this tactile strip and drain are
      // original street furniture used to make the boarding space legible.
      box(yellowMat, p.x + right.x * .8, .021, p.z + right.z * .8, .45, .025, 4.5, yaw);
      box(signalBodyMat, p.x - right.x * 1.0 + forward.x * 6, -.048, p.z - right.z * 1.0 + forward.z * 6, .40, .018, .75, yaw);
    }

    const trafficRoads = roadModels.filter(road => road.oneWay && road.width >= 6 && road.length > 90 && road.nearRoute < 180 && !road.tags.highway.endsWith('_link'));
    let trafficMesh = null;
    const traffic = [];
    if (trafficRoads.length && options.ambientTraffic !== false) {
      const parts = [];
      const part = (color, x, y, z, sx, sy, sz) => {
        const object = new THREE.Mesh(unitBox); object.position.set(x, y, z); object.scale.set(sx, sy, sz); object.updateMatrix();
        const geometry = unitBox.toNonIndexed().applyMatrix4(object.matrix), c = new THREE.Color(color), colors = new Float32Array(geometry.getAttribute('position').count * 3);
        for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3)); parts.push(geometry);
      };
      part('#b9c0bd', 0, .62, 0, 1.7, .66, 3.9); part('#81939a', 0, 1.09, -.08, 1.47, .48, 1.95);
      part('#b5bfbc', 0, 1.34, .06, 1.45, .08, 1.45); part('#d4d1b3', 0, .66, -1.97, 1.35, .14, .04); part('#a15d50', 0, .67, 1.97, 1.36, .14, .04);
      for (const side of [-1, 1]) for (const end of [-1, 1]) part('#343c3c', side * .83, .31, end * 1.2, .13, .49, .65);
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) {
        const length = parts.reduce((sum, part) => sum + part.getAttribute(name).array.length, 0), array = new Float32Array(length); let cursor = 0;
        for (const part of parts) { array.set(part.getAttribute(name).array, cursor); cursor += part.getAttribute(name).array.length; }
        geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
      }
      for (const part of parts) part.dispose(); geometries.add(geometry);
      const material = new THREE.MeshLambertMaterial({ vertexColors: true }); materials.add(material);
      trafficMesh = new THREE.InstancedMesh(geometry, material, 12); trafficMesh.name = 'ambient traffic on mapped one-way roads'; trafficMesh.frustumCulled = false; geographic.add(trafficMesh);
      for (let i = 0; i < 12; i++) {
        const road = trafficRoads[(i * 7) % trafficRoads.length]; traffic.push({ road, speed: 4.8 + i % 4, offset: (i * 47 + 15) % road.length, lane: (i % Math.max(1, road.lanes)) });
      }
      metadata.trafficCount = traffic.length;
    }

    for (const bucket of buckets.values()) {
      if (!chunks.has(bucket.key)) {
        const chunk = new THREE.Group(); chunk.name = 'geographic chunk ' + bucket.key;
        const [x, z] = bucket.key.split(',').map(Number); chunk.userData.center = { x: (x + .5) * CHUNK, z: (z + .5) * CHUNK };
        geographic.add(chunk); chunks.set(bucket.key, chunk);
      }
      const merged = new THREE.BufferGeometry();
      for (const [name, count] of [['position', 3], ['normal', 3], ['uv', 2]]) {
        const arrays = bucket.geometry.map(geometry => geometry[name]);
        const total = arrays.reduce((sum, array) => sum + (array ? array.count : 0), 0) * count;
        const array = new Float32Array(total); let offset = 0;
        for (const source of arrays) if (source) { array.set(source.array, offset); offset += source.array.length; }
        merged.setAttribute(name, new THREE.BufferAttribute(array, count));
      }
      merged.computeBoundingSphere(); geometries.add(merged);
      const mesh = new THREE.Mesh(merged, bucket.material); mesh.name = bucket.key + ' · mapped geometry';
      chunks.get(bucket.key).add(mesh);
      const chunk = chunks.get(bucket.key), sphere = merged.boundingSphere, chunkCenter = chunk.userData.center;
      chunk.userData.radius = Math.max(chunk.userData.radius || 0, sphere.radius + Math.hypot(sphere.center.x - chunkCenter.x, sphere.center.z - chunkCenter.z));
    }
    buckets.clear();
    progress('geometry-merged');
    metadata.chunkCount = chunks.size; metadata.stopCount = stops.length;
    metadata.stops = stops.map(stop => ({ name: stop.name, distance: stop.distance }));

    let pose = sampleRoute(0), lastHour = -1, trafficElapsed = 0;
    const vehicleMatrix = new THREE.Matrix4(), vehiclePosition = new THREE.Vector3(), vehicleRotation = new THREE.Quaternion(), vehicleScale = new THREE.Vector3(), verticalAxis = new THREE.Vector3(0, 1, 0);
    function toBus(point) {
      const dx = point.x - pose.x, dz = point.z - pose.z, c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
      return { x: c * dx - s * dz, z: s * dx + c * dz };
    }
    function toGeographic(point) {
      const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
      return { x: pose.x + c * point.x + s * point.z, z: pose.z - s * point.x + c * point.z };
    }
    let walkArea = null;
    const walkGrid = new Map();
    for (const segment of walkSegments) {
      const radius = segment.width / 2 + 1;
      for (let x = Math.floor((Math.min(segment.a.x, segment.b.x) - radius) / ROAD_CELL); x <= Math.floor((Math.max(segment.a.x, segment.b.x) + radius) / ROAD_CELL); x++) for (let z = Math.floor((Math.min(segment.a.z, segment.b.z) - radius) / ROAD_CELL); z <= Math.floor((Math.max(segment.a.z, segment.b.z) + radius) / ROAD_CELL); z++) { const key = x + ',' + z; if (!walkGrid.has(key)) walkGrid.set(key, []); walkGrid.get(key).push(segment); }
    }
    function nearbyWalkSegments(point, radius) {
      const found = new Set(); radius = radius || 0;
      for (let x = Math.floor((point.x - radius) / ROAD_CELL); x <= Math.floor((point.x + radius) / ROAD_CELL); x++) for (let z = Math.floor((point.z - radius) / ROAD_CELL); z <= Math.floor((point.z + radius) / ROAD_CELL); z++) for (const segment of walkGrid.get(x + ',' + z) || []) found.add(segment);
      return found;
    }
    function isWalkablePoint(pointOrX, z) {
      const point = typeof pointOrX === 'object' ? pointOrX : { x: pointOrX, z };
      return Number.isFinite(point.x) && Number.isFinite(point.z) && !onPavement(point, {}, null, .30) && !occupied(point);
    }
    function getWalkSurfaceHeight(point) {
      const mapped = [...nearbyWalkSegments(point)].some(segment => closestOnSegment(point, segment).distance <= segment.width / 2);
      return mapped ? .005 : .10;
    }
    function nearestWalkArea() {
      const nearbyStop = stops.filter(stop => stop.position && Math.abs(stop.distance - pose.distance) < 55).sort((a, b) => Math.abs(a.distance - pose.distance) - Math.abs(b.distance - pose.distance))[0];
      const desired = nearbyStop ? { x: nearbyStop.position.x + Math.cos(pose.yaw) * 1.1, z: nearbyStop.position.z - Math.sin(pose.yaw) * 1.1 } : toGeographic({ x: 4.5, z: 0 });
      const nearby = [...nearbyWalkSegments(desired, 45)].map(segment => closestOnSegment(desired, segment)).filter(item => item.distance < 45 && toBus(item).x > 1.5 && isWalkablePoint(item)).sort((a, b) => a.distance - b.distance);
      let selected = nearby[0], center, source;
      if (selected) { center = { x: selected.x, z: selected.z }; source = 'mapped-path'; }
      else {
        const nearestRoad = [...nearbyCarriageways(pose, 15)].map(segment => closestOnSegment(pose, segment)).sort((a, b) => a.distance - b.distance)[0];
        const offset = nearestRoad ? Math.max(3, nearestRoad.segment.width / 2 + 1.4) : 4.5;
        const base = nearestRoad || pose, right = { x: Math.cos(pose.yaw), z: -Math.sin(pose.yaw) };
        center = { x: base.x + right.x * offset, z: base.z + right.z * offset }; source = 'estimated-road-edge';
        for (let step = 0; step < 30 && !isWalkablePoint(center); step++) center = { x: center.x + right.x, z: center.z + right.z };
      }
      if (buildingRings.some(rings => pointInside(center, rings[0]) && !rings.slice(1).some(ring => pointInside(center, ring)))) {
        const alternatives = nearby.slice(1).filter(item => !buildingRings.some(rings => pointInside(item, rings[0])));
        if (alternatives.length) { selected = alternatives[0]; center = { x: selected.x, z: selected.z }; source = 'mapped-path'; }
      }
      const local = toBus(center);
      let yaw = 0;
      if (selected) {
        const segment = selected.segment, dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z;
        const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw); let localX = c * dx - s * dz, localZ = s * dx + c * dz;
        if (localZ > 0) { localX = -localX; localZ = -localZ; }
        if (Math.hypot(localX, localZ) > .01) yaw = Math.atan2(-localX, -localZ);
      }
      // The public API uses a compact safe patch. constrainWalk follows a mapped
      // footway when present and rejects footprints before accepting a step.
      const breadth = source === 'mapped-path' ? 36 : 1.1;
      return { minX: local.x - breadth, maxX: local.x + breadth, minZ: local.z - 36, maxZ: local.z + 36, spawn: [local.x, 1.42, local.z], source, center, lastPoint: center, selected, yaw };
    }
    function getWalkArea() { walkArea = nearestWalkArea(); return { minX: walkArea.minX, maxX: walkArea.maxX, minZ: walkArea.minZ, maxZ: walkArea.maxZ, spawn: walkArea.spawn.slice(), source: walkArea.source, yaw: walkArea.yaw }; }
    function constrainWalk(x, z) {
      if (!walkArea) walkArea = nearestWalkArea();
      let proposed = toGeographic({ x, z });
      if (walkArea.source === 'mapped-path') {
        const nearest = [...nearbyWalkSegments(proposed, 8)].map(segment => closestOnSegment(proposed, segment)).filter(item => Math.hypot(item.x - walkArea.center.x, item.z - walkArea.center.z) < 40).sort((a, b) => a.distance - b.distance)[0];
        if (nearest) {
          const radius = Math.max(.4, nearest.segment.width / 2 - .15), d = nearest.distance;
          if (d > radius) proposed = { x: nearest.x + (proposed.x - nearest.x) / d * radius, z: nearest.z + (proposed.z - nearest.z) / d * radius };
        }
      } else {
        const local = { x: clamp(x, walkArea.minX, walkArea.maxX), z: clamp(z, walkArea.minZ, walkArea.maxZ) };
        proposed = toGeographic(local);
      }
      const distance = Math.hypot(proposed.x - walkArea.center.x, proposed.z - walkArea.center.z);
      if (distance > 35) proposed = { x: walkArea.center.x + (proposed.x - walkArea.center.x) * 35 / distance, z: walkArea.center.z + (proposed.z - walkArea.center.z) * 35 / distance };
      if (!isWalkablePoint(proposed)) proposed = walkArea.lastPoint || walkArea.center;
      else walkArea.lastPoint = proposed;
      return toBus(proposed);
    }
    function update(dt, travel, hour) {
      const previousDistance = pose.distance;
      pose = sampleRoute(travel);
      group.rotation.y = -pose.yaw;
      geographic.position.set(-pose.x, 0, -pose.z);
      trafficElapsed += Math.max(0, Number(dt) || 0);
      if (trafficMesh) {
        for (let i = 0; i < traffic.length; i++) {
          const vehicle = traffic[i], road = vehicle.road, along = (vehicle.offset + trafficElapsed * vehicle.speed) % road.length;
          const point = pointAlong(road.points, along), laneWidth = road.width / road.lanes, offset = -road.width / 2 + laneWidth * (vehicle.lane + .5);
          const scale = clamp(Math.min(along, road.length - along) / 5, 0, 1);
          vehiclePosition.set(point.x + point.nx * offset, road.y, point.z + point.nz * offset); vehicleRotation.setFromAxisAngle(verticalAxis, point.yaw); vehicleScale.setScalar(scale);
          vehicleMatrix.compose(vehiclePosition, vehicleRotation, vehicleScale); trafficMesh.setMatrixAt(i, vehicleMatrix);
        }
        trafficMesh.instanceMatrix.needsUpdate = true;
      }
      for (const chunk of chunks.values()) {
        const center = chunk.userData.center;
        chunk.visible = Math.hypot(center.x - pose.x, center.z - pose.z) < VISIBLE_RADIUS + (chunk.userData.radius || CHUNK);
      }
      const currentHour = Number(hour) || 17;
      if (lastHour !== currentHour) {
        const night = currentHour < 6 || currentHour >= 19;
        for (const material of stopSignMaterials) { material.emissive.set(night ? '#263b3d' : '#000000'); material.emissiveIntensity = night ? .5 : 0; }
        lampHeadMat.emissiveIntensity = night ? .7 : .12;
        lastHour = currentHour;
      }
      if (Math.abs(previousDistance - pose.distance) > .02) walkArea = null;
      return pose;
    }
    update(0, 0, 17);
    progress('ready');
    return {
      group, geographicRoot: geographic, metadata, sampleRoute, sample: sampleRoute, update,
      getWalkArea, getWalkBounds: getWalkArea, constrainWalk, isWalkablePoint, getWalkSurfaceHeight,
      dispose() { for (const geometry of geometries) geometry.dispose(); for (const material of materials) material.dispose(); for (const texture of textures) texture.dispose(); }
    };
  }
  window.Bus108GeographicWorld = Object.freeze({ create });
})();
