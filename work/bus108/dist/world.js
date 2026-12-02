/* Stylized Daejeon scenery for the 108 bus prototype.
   This is an illustrative loop, not a geographic reproduction of route 108. */
(function () {
  'use strict';

  function create(THREE) {
    const group = new THREE.Group();
    group.name = '108 · an ordinary, slightly strange Daejeon';
    const SEGMENT = 90, SEGMENTS = 10, LENGTH = SEGMENT * SEGMENTS;
    let seed = 108;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const choose = a => a[Math.floor(random() * a.length)];
    const range = (a, b) => a + random() * (b - a);
    const materialCache = new Map(), textures = [], geometries = [];
    const facades = [];
    const mat = (color, extra) => {
      const key = color + JSON.stringify(extra || {});
      if (!materialCache.has(key)) materialCache.set(key, new THREE.MeshLambertMaterial(Object.assign({ color }, extra)));
      return materialCache.get(key);
    };
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1); geometries.push(boxGeometry);
    const cylinderGeometry = new THREE.CylinderGeometry(1, 1, 1, 6); geometries.push(cylinderGeometry);
    const crownGeometry = new THREE.IcosahedronGeometry(1, 0); geometries.push(crownGeometry);
    const sphereGeometry = new THREE.SphereGeometry(1, 5, 4); geometries.push(sphereGeometry);

    function mesh(parent, geometry, material, x, y, z, sx, sy, sz) {
      const object = new THREE.Mesh(geometry, material);
      object.position.set(x, y, z); object.scale.set(sx || 1, sy || 1, sz || 1);
      parent.add(object); return object;
    }
    function box(parent, color, x, y, z, w, h, d) {
      return mesh(parent, boxGeometry, typeof color === 'string' ? mat(color) : color, x, y, z, w, h, d);
    }
    function canvasTexture(w, h, paint) {
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      paint(canvas.getContext('2d'), w, h);
      const texture = new THREE.CanvasTexture(canvas);
      texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      textures.push(texture); return texture;
    }

    function facade(base, accent, floors) {
      const texture = canvasTexture(64, floors * 28, (c, w, h) => {
        c.fillStyle = base; c.fillRect(0, 0, w, h);
        for (let i = 0; i < 110; i++) {
          c.fillStyle = random() > .5 ? 'rgba(35,32,28,.09)' : 'rgba(255,248,224,.09)';
          c.fillRect(Math.floor(random() * w), Math.floor(random() * h), 1 + Math.floor(random() * 8), 2);
        }
        for (let f = 0; f < floors; f++) {
          c.fillStyle = accent; c.fillRect(0, f * 28 + 25, 64, 3);
          for (let x = 6; x < 64; x += 19) {
            c.fillStyle = '#b2ada1'; c.fillRect(x - 1, f * 28 + 5, 15, 17);
            c.fillStyle = choose(['#4c676b', '#536165', '#6c7971', '#897f60']); c.fillRect(x, f * 28 + 6, 12, 14);
            c.fillStyle = 'rgba(220,228,191,.35)'; c.fillRect(x + 1, f * 28 + 7, 4, 5);
            c.fillStyle = '#adb6a9'; c.fillRect(x + 5, f * 28 + 6, 1, 14);
            if (random() < .28) { c.fillStyle = '#e1d5b8'; c.fillRect(x + 1, f * 28 + 7, 3, 12); }
          }
        }
      });
      const m = new THREE.MeshLambertMaterial({ map: texture });
      facades.push(m); return m;
    }
    const shopFacades = [
      facade('#c4bd9a', '#a9a081', 3), facade('#bcbea8', '#8d9587', 4),
      facade('#c3b09d', '#a28975', 2), facade('#e0cfac', '#b3a07a', 3),
      facade('#9ba9a0', '#778f83', 3), facade('#b7aba6', '#968b83', 4)
    ];
    const apartmentFacade = facade('#d1ccaf', '#a5ad9d', 8);
    const shopNames = ['오늘의 서점', '동네 문구', '따뜻한 분식', '초록 세탁소', '별빛 다방', '작은 꽃집', '안경', '오후의 빵'];
    const signs = shopNames.map((name, index) => {
      const background = ['#31504c', '#946b50', '#7b4544', '#567558', '#424d63', '#b49771', '#52696a', '#8c734f'][index];
      const tex = canvasTexture(256, 64, c => {
        c.fillStyle = background; c.fillRect(0, 0, 256, 64);
        c.fillStyle = '#eadbb7'; c.fillRect(5, 5, 246, 1); c.fillRect(5, 57, 246, 1);
        c.font = 'bold 31px "Noto Sans KR", sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
        c.fillText(name, 128, 32);
      });
      const material = new THREE.MeshBasicMaterial({ map: tex }); facades.push(material); return material;
    });
    const signPlane = new THREE.PlaneGeometry(1, 1); geometries.push(signPlane);
    const roadSurface = canvasTexture(64, 64, (c, w, h) => {
      c.fillStyle = '#666b65'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 680; i++) {
        const light = Math.floor(range(75, 125)); c.fillStyle = `rgb(${light},${light + 3},${light})`;
        c.fillRect(Math.floor(random() * w), Math.floor(random() * h), 1, 1);
      }
    });
    roadSurface.wrapS = roadSurface.wrapT = THREE.RepeatWrapping;
    roadSurface.repeat.set(12, 350);
    const roadMaterial = new THREE.MeshLambertMaterial({ map: roadSurface }); facades.push(roadMaterial);
    box(group, '#8c9a76', -1, -.4, -360, 1000, .2, 1800);
    box(group, roadMaterial, -2, -.22, -350, 22, .08, 1150);
    const white = mat('#d7d2b7'), yellow = mat('#c5a74f');
    const sidewalk = mat('#aaa992'), curb = mat('#d0c8a9'), pole = mat('#717b72');
    const treeGreen = ['#667b4b', '#718957', '#7e925d', '#586d45'];
    const foliageMats = treeGreen.map(color => mat(color));
    const lampBulbs = [], movingVehicles = [];

    function tree(parent, x, z, size) {
      mesh(parent, cylinderGeometry, mat('#6b6751'), x, size * 1.3, z, size * .16, size * 2.6, size * .16);
      const crown = mesh(parent, crownGeometry, choose(foliageMats), x, size * 3.0, z, size * 1.4, size * 1.65, size * 1.25);
      crown.rotation.y = random() * Math.PI;
      if (random() > .6) mesh(parent, crownGeometry, choose(foliageMats), x + size * .7, size * 2.6, z + size * .3, size, size * 1.1, size);
    }
    function streetLamp(parent, x, z, side) {
      mesh(parent, cylinderGeometry, pole, x, 3.4, z, .08, 6.8, .08);
      box(parent, pole, x - side * .6, 6.7, z, 1.3, .09, .09);
      const bulbMat = new THREE.MeshLambertMaterial({ color: '#e4d9ab', emissive: '#dbc28d', emissiveIntensity: .1 });
      facades.push(bulbMat); lampBulbs.push(bulbMat);
      box(parent, bulbMat, x - side * 1.15, 6.64, z, .9, .14, .38);
    }
    const routeSign = canvasTexture(128, 192, c => {
      c.fillStyle = '#d9d7bc'; c.fillRect(0, 0, 128, 192);
      c.fillStyle = '#3e704d'; c.fillRect(0, 0, 128, 45);
      c.fillStyle = '#eee7c8'; c.textAlign = 'center'; c.font = 'bold 21px sans-serif'; c.fillText('BUS STOP', 64, 29);
      c.fillStyle = '#3f5b43'; c.font = 'bold 55px monospace'; c.fillText('108', 64, 108);
      c.font = '15px sans-serif'; c.fillText('느린 대전', 64, 143);
      c.fillStyle = '#8b9581'; for (let y = 158; y < 182; y += 5) c.fillRect(14, y, 100, 1);
    });
    const routeSignMat = new THREE.MeshBasicMaterial({ map: routeSign, side: THREE.DoubleSide }); facades.push(routeSignMat);

    function busStop(parent, z) {
      box(parent, '#668071', 10.5, 2.75, z, 2.8, .15, 6.8);
      for (const dz of [-3, 3]) mesh(parent, cylinderGeometry, pole, 11.4, 1.3, z + dz, .07, 2.7, .07);
      box(parent, '#566454', 11.4, 1.4, z, .1, 2.7, 6.3);
      box(parent, '#9c8664', 11.0, .58, z, .8, .1, 3.5);
      mesh(parent, cylinderGeometry, pole, 9.5, 1.9, z - 4, .06, 3.8, .06);
      const sign = mesh(parent, signPlane, routeSignMat, 9.5, 3.0, z - 4, .8, 1.2, 1);
      sign.rotation.y = -Math.PI / 2;
      for (let i = 0; i < 5; i++) box(parent, yellow, 7.6, -.155, z - 4 + i * 2.0, .25, .02, 1.0);
    }
    function lowBuilding(parent, side, z, width, depth, floors, paletteIndex) {
      const x = side * (16 + width * .5 + range(0, 2));
      const height = floors * 2.9;
      const b = box(parent, shopFacades[paletteIndex % shopFacades.length], x, height / 2 - .15, z, width, height, depth);
      b.rotation.y = (random() - .5) * .025;
      const innerX = x - side * (width / 2 + .02);
      box(parent, '#828977', x, height + .05, z, width + .2, .25, depth + .25);
      const awning = box(parent, choose(['#6a7b60', '#958061', '#597476', '#8a6058']), innerX - side * .6, 2.7, z, 1.3, .15, depth * .87);
      awning.rotation.z = -side * .08;
      const sign = mesh(parent, signPlane, choose(signs), innerX - side * .08, 3.15, z, depth * .82, .8, 1);
      sign.rotation.y = -side * Math.PI / 2;
      for (const dz of [-depth * .26, depth * .26]) {
        box(parent, '#4f6561', innerX - side * .06, 1.32, z + dz, .06, 2.05, depth * .32);
        box(parent, '#c8baa0', innerX - side * .1, 1.3, z + dz - depth * .16, .07, 2.2, .07);
      }
      if (random() > .55) {
        box(parent, '#b8b8a4', innerX - side * .25, 4.15, z + depth * .3, .6, .65, .85);
        box(parent, '#7a8175', innerX - side * .56, 4.15, z + depth * .3, .03, .45, .55);
      }
      if (random() > .35) box(parent, '#756c5b', innerX - side * 1.3, .32, z - depth * .4, 1.0, .65, .8);
    }
    function apartment(parent, side, z, height, width) {
      const x = side * range(29, 48);
      box(parent, apartmentFacade, x, height / 2, z, width, height, 14);
      box(parent, '#9ba18a', x, height + .35, z, width + .5, .7, 14.5);
      box(parent, '#b3b19a', x + side * width * .42, height * .48, z, 1.5, height * .96, 14.3);
    }
    function crosswalk(parent, z) {
      for (let i = 0; i < 15; i++) box(parent, white, -11.8 + i * 1.38, -.16, z, .77, .02, 4.2);
      mesh(parent, cylinderGeometry, pole, 8.2, 3.4, z - 4, .08, 6.8, .08);
      box(parent, '#3d4840', 6.8, 6.6, z - 4, 3.3, .13, .14);
      box(parent, '#3d4840', 5.45, 6.2, z - 4, 1.1, .48, .24);
      for (let i = 0; i < 3; i++) mesh(parent, sphereGeometry, mat(i === 2 ? '#acc288' : '#596053'), 5.1 + i * .34, 6.2, z - 3.85, .12, .12, .07);
    }
    function riverSection(parent, index) {
      const side = index === 3 ? -1 : 1;
      const x = side * 35;
      box(parent, '#708a62', side * 22, -.21, 0, 22, .06, SEGMENT);
      box(parent, '#728f8c', x, -.32, 0, 21, .06, SEGMENT);
      box(parent, '#c0b398', side * 22.7, -.11, 0, 2.2, .08, SEGMENT);
      for (let z = -43; z < 44; z += 6) {
        mesh(parent, cylinderGeometry, pole, side * 15.3, .7, z, .05, 1.5, .05);
        if (z % 12 < 3) tree(parent, side * 45, z, range(1.1, 1.6));
        box(parent, '#9cae9e', x + range(-7, 7), -.26, z, range(1, 3), .025, .15);
      }
      box(parent, pole, side * 15.3, 1.35, 0, .06, .06, SEGMENT);
      box(parent, pole, side * 15.3, .65, 0, .05, .05, SEGMENT);
      for (const z of [-26, 20]) {
        box(parent, '#7b745b', side * 12.6, .58, z, .7, .11, 2.4);
        box(parent, '#7b745b', side * 12.9, .95, z, .1, .65, 2.4);
      }
    }

    // Each scenery block becomes a handful of meshes rather than hundreds of
    // individual props. No external BufferGeometryUtils dependency is needed.
    function batchSegment(segment) {
      const buckets = new Map();
      for (const object of [...segment.children]) {
        if (!object.isMesh || Array.isArray(object.material)) continue;
        object.updateMatrix();
        const source = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
        source.applyMatrix4(object.matrix);
        let bucket = buckets.get(object.material.id);
        if (!bucket) { bucket = { material: object.material, geometry: [] }; buckets.set(object.material.id, bucket); }
        bucket.geometry.push(source); segment.remove(object);
      }
      for (const bucket of buckets.values()) {
        const merged = new THREE.BufferGeometry();
        for (const [attribute, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
          const length = bucket.geometry.reduce((sum, geometry) => sum + geometry.getAttribute(attribute).array.length, 0);
          const array = new Float32Array(length); let offset = 0;
          for (const geometry of bucket.geometry) { const values = geometry.getAttribute(attribute).array; array.set(values, offset); offset += values.length; }
          merged.setAttribute(attribute, new THREE.BufferAttribute(array, size));
        }
        merged.computeBoundingSphere(); geometries.push(merged);
        segment.add(new THREE.Mesh(merged, bucket.material));
        for (const geometry of bucket.geometry) geometry.dispose();
      }
    }

    const segments = [];
    for (let index = 0; index < SEGMENTS; index++) {
      const segment = new THREE.Group(); segment.name = 'Daejeon vignette ' + (index + 1); group.add(segment); segments.push(segment);
      const greenSide = index === 3 ? -1 : index === 7 ? 1 : 0;
      box(segment, sidewalk, 10.8, -.1, 0, 3.4, .18, SEGMENT);
      box(segment, sidewalk, -14.4, -.1, 0, 3, .18, SEGMENT);
      box(segment, curb, 9.1, -.08, 0, .18, .25, SEGMENT);
      box(segment, curb, -12.9, -.08, 0, .18, .25, SEGMENT);
      for (const x of [-3.45, -3.15]) box(segment, yellow, x, -.16, 0, .09, .02, SEGMENT);
      for (let z = -43; z < 45; z += 9) {
        box(segment, white, 3.2, -.16, z, .12, .02, 3.4);
        box(segment, white, -8.4, -.16, z, .12, .02, 3.4);
      }
      for (let z = -37; z <= 40; z += 22) {
        tree(segment, 11.0, z, range(.8, 1.1));
        tree(segment, -14.0, z + 7, range(.9, 1.3));
      }
      streetLamp(segment, 9.5, -9, 1); streetLamp(segment, -13.3, 31, -1);
      if (greenSide) riverSection(segment, index);
      for (const side of [-1, 1]) {
        if (side === greenSide) continue;
        for (let z = -32; z < 44; z += 19) {
          if (index % 3 === 1 && z > 2) {
            apartment(segment, side, z + range(-3, 3), range(22, 36), range(10, 18));
            if (random() > .45) tree(segment, side * 18.5, z, 1.7);
          } else lowBuilding(segment, side, z + range(-2, 2), range(6.5, 11), range(12, 17), choose([2, 3, 3, 4]), index + (side === 1 ? 2 : 0));
        }
        for (let i = 0; i < 2; i++) apartment(segment, side, range(-40, 40), range(20, 42), range(11, 17));
      }
      if ([0, 2, 5, 8].includes(index)) busStop(segment, 9);
      if ([1, 5, 9].includes(index)) crosswalk(segment, -28);
      if (index === 6) {
        // A small fictional plaza supplies a quiet gap between the dense streets.
        box(segment, '#a4a589', 25, -.1, -15, 20, .1, 35);
        for (const z of [-25, -11, 3]) tree(segment, 20, z, 1.9);
        box(segment, '#b1aa89', 29, 1.6, -15, 1.4, 3.2, 1.4);
        mesh(segment, crownGeometry, mat('#a59e7c'), 29, 4, -15, 2.1, 1.1, 2.1);
      }
      batchSegment(segment);
    }

    // Low, faceted mountain silhouettes remain far beyond the streets.
    const mountainGeo = new THREE.ConeGeometry(1, 1, 7, 1); geometries.push(mountainGeo);
    for (const side of [-1, 1]) for (let i = 0; i < 11; i++) {
      const mountain = mesh(group, mountainGeo, mat(choose(['#75846e', '#84917b', '#8a957c'])), side * range(170, 245), range(14, 22), -600 + i * 105, range(65, 110), range(38, 68), range(65, 105));
      mountain.rotation.y = random() * Math.PI;
    }

    const carColors = ['#c8c6ae', '#7a8e8a', '#777c78', '#c5b996', '#9e7770'];
    for (let i = 0; i < 7; i++) {
      const car = new THREE.Group(); group.add(car);
      box(car, choose(carColors), 0, .6, 0, 1.8, .7, 4.0);
      box(car, '#556c6d', 0, 1.15, -.05, 1.55, .55, 2.0);
      box(car, '#e3d9b4', 0, .6, 2.01, 1.35, .15, .06);
      for (const x of [-.85, .85]) for (const z of [-1.2, 1.2]) {
        const wheel = mesh(car, cylinderGeometry, mat('#3d453e'), x, .32, z, .32, .22, .32); wheel.rotation.z = Math.PI / 2;
      }
      movingVehicles.push({ group: car, lane: i % 2 ? -6.2 : -10.0, offset: i * 132 + 62 });
    }

    let elapsed = 0, lastNight = -1;
    function update(dt, travelMeters, timeOfDay) {
      elapsed += Math.max(0, Number(dt) || 0);
      const travel = Number.isFinite(travelMeters) ? travelMeters : 0;
      for (let i = 0; i < segments.length; i++) {
        const z = ((travel - i * SEGMENT + LENGTH) % LENGTH + LENGTH) % LENGTH;
        segments[i].position.z = z > SEGMENT ? z - LENGTH : z;
        segments[i].visible = segments[i].position.z >= -350 && segments[i].position.z <= 100;
      }
      for (const vehicle of movingVehicles) {
        const phase = ((vehicle.offset + travel * 1.55 + elapsed * 3.5) % LENGTH + LENGTH) % LENGTH;
        vehicle.group.position.set(vehicle.lane, -.15, phase - LENGTH + 90);
      }
      const hour = Number.isFinite(timeOfDay) ? timeOfDay : 17;
      const night = hour < 6 || hour > 19 ? 1 : hour > 18 || hour < 7 ? .5 : 0;
      if (night !== lastNight) { for (const bulb of lampBulbs) bulb.emissiveIntensity = .1 + night * .65; lastNight = night; }
    }
    update(0, 0, 17);

    return {
      group, update,
      metadata: { kind: 'stylized-loop', segmentMeters: SEGMENT, loopMeters: LENGTH, segmentCount: SEGMENTS },
      dispose() {
        for (const geometry of geometries) geometry.dispose();
        for (const material of materialCache.values()) material.dispose();
        for (const material of facades) material.dispose();
        for (const texture of textures) texture.dispose();
      }
    };
  }
  window.Bus108World = Object.freeze({ create });
})();
