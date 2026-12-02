/* 108 bus: original procedural model and pixel textures. Three.js r128. */
(function () {
  'use strict';

  function create(THREE) {
    const group = new THREE.Group();
    group.name = 'daejeon-108-bus';
    const fixed = new THREE.Group();
    fixed.name = 'bus-fixed-parts';
    group.add(fixed);
    const textures = [];
    const materials = [];
    let randomState = 108771;
    const random = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 4294967296;
    };

    function texture(width, height, draw) {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      draw(canvas.getContext('2d'), width, height);
      const map = new THREE.CanvasTexture(canvas);
      map.magFilter = THREE.NearestFilter;
      map.minFilter = THREE.NearestFilter;
      map.generateMipmaps = false;
      textures.push(map);
      return map;
    }
    function pixelSurface(base, flecks, count, size) {
      return texture(size || 64, size || 64, (c, w, h) => {
        c.fillStyle = base; c.fillRect(0, 0, w, h);
        for (let i = 0; i < count; i++) {
          c.fillStyle = flecks[(random() * flecks.length) | 0];
          c.fillRect((random() * w) | 0, (random() * h) | 0, random() > .82 ? 3 : 1, 1);
        }
      });
    }
    function material(color, map, extra) {
      const m = new THREE.MeshLambertMaterial(Object.assign({ color: color || '#ffffff', map: map || null }, extra || {}));
      materials.push(m); return m;
    }
    function unlit(color, map, extra) {
      const m = new THREE.MeshBasicMaterial(Object.assign({ color: color || '#ffffff', map: map || null }, extra || {}));
      materials.push(m); return m;
    }

    const floorTexture = pixelSurface('#3a4245', ['#555d5c', '#293234', '#707574', '#454d4e'], 620);
    const wallTexture = pixelSurface('#bebdaf', ['#b1b1a4', '#c8c7b9', '#a8aa9f', '#d1cfc0'], 320);
    const roofTexture = pixelSurface('#ccc9b9', ['#bcbcb0', '#d3d0c0', '#b1b3a9'], 260);
    const blueTexture = pixelSurface('#205c9c', ['#2c6cae', '#16467c', '#5181ae', '#a3adb1'], 140);
    const fabricTexture = texture(64, 64, (c, w, h) => {
      c.fillStyle = '#263c52'; c.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
          c.fillStyle = ['#314b63', '#2e4359', '#405a6b', '#22364a'][(random() * 4) | 0];
          c.fillRect(x, y, 1, 1);
        }
      }
      for (let i = 0; i < 40; i++) {
        c.fillStyle = i % 3 === 0 ? '#7b817b' : '#516d7d';
        c.fillRect((random() * 64) | 0, (random() * 64) | 0, 1, 3);
      }
    });
    for (const map of [floorTexture, wallTexture, roofTexture, blueTexture, fabricTexture]) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
    }
    const dark = material('#202a2d');
    const black = material('#101c22');
    const metal = material('#79868b');
    const silver = material('#aeb4ad');
    const gray = material('#ffffff', wallTexture);
    const roof = material('#ffffff', roofTexture);
    const blue = material('#ffffff', blueTexture);
    const bodyBlue = material('#1d5799');
    const floor = material('#ffffff', floorTexture);
    const stepEdge = material('#ccab48');
    const yellow = material('#d2b642');
    const yellowDark = material('#b79a31');
    const fabric = material('#ffffff', fabricTexture);
    const priorityFabric = material('#ffffff', pixelSurface('#d9bc4e', ['#efd174', '#c7aa42', '#b59b3d'], 150));
    const pregnancyFabric = material('#ffffff', pixelSurface('#c96d91', ['#df8faa', '#b75f82', '#d87da0'], 150));
    const pregnancyTrim = material('#c96d91');
    const backShell = material('#969e96', wallTexture);
    const glass = unlit('#8baea5', null, { transparent: true, opacity: .035, depthWrite: false, side: THREE.DoubleSide });
    const lamp = unlit('#e4e3c7');
    const red = material('#b14838');
    const belt = material('#b8c0b4');
    const green = material('#78a066');
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
    const up = new THREE.Vector3(0, 1, 0);

    function box(parent, mat, x, y, z, sx, sy, sz, rz) {
      const mesh = new THREE.Mesh(unitBox, mat);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
      if (rz) mesh.rotation.z = rz;
      parent.add(mesh); return mesh;
    }
    function rod(parent, mat, a, b, radius) {
      const from = new THREE.Vector3(a[0], a[1], a[2]);
      const to = new THREE.Vector3(b[0], b[1], b[2]);
      const delta = to.sub(from);
      const mesh = new THREE.Mesh(unitCylinder, mat);
      mesh.position.copy(from).addScaledVector(delta, .5);
      mesh.scale.set(radius, delta.length(), radius);
      mesh.quaternion.setFromUnitVectors(up, delta.normalize());
      parent.add(mesh); return mesh;
    }
    function sign(parent, x, y, z, width, height, painter, rotationY) {
      const map = texture(256, 64, painter);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), unlit('#ffffff', map));
      face.position.set(x, y, z); face.rotation.y = rotationY || 0;
      parent.add(face); return face;
    }
    function outline(parent, mat, points, radius) {
      for (let i = 1; i < points.length; i++) rod(parent, mat, points[i - 1], points[i], radius);
    }
    const seatLabels = { general: '일반석', priority: '교통약자석', pregnancy: '임산부 배려석' };
    const seatBadgeMaterials = {};
    for (const category of Object.keys(seatLabels)) {
      const map = texture(256, 64, (c, w, h) => {
        c.fillStyle = category === 'pregnancy' ? '#b55078' : category === 'priority' ? '#d0af36' : '#315674';
        c.fillRect(0, 0, w, h);
        c.fillStyle = category === 'priority' ? '#26332d' : '#fff5e6';
        c.font = 'bold 29px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(seatLabels[category], w / 2, h / 2);
      });
      seatBadgeMaterials[category] = unlit('#ffffff', map, { side: THREE.DoubleSide });
    }
    const seatLayout = [], stanchions = [], stopButtons = [], bellLayout = [], wheelHousings = [];
    function categoryAt(x, z) {
      if (x > 0 && z < -1.5) return 'pregnancy';
      if (x < 0 && z < .5 || x > 0 && z < -1) return 'priority';
      return 'general';
    }
    function categoryPlaque(parent, category, x, y, z, width, height, rotationY) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), seatBadgeMaterials[category]);
      face.position.set(x, y, z); face.rotation.y = rotationY || 0;
      parent.add(face); return face;
    }

    // A wide, quiet interior. Opaque geometry stops below the windows.
    box(fixed, floor, 0, -.095, 0, 2.52, .19, 12.2);
    box(fixed, dark, 0, -.22, .4, 2.4, .12, 11.4);
    box(fixed, roof, 0, 2.49, .02, 2.55, .17, 12.32);
    box(fixed, gray, 0, .64, 6.08, 2.5, 1.28, .14);
    box(fixed, gray, 0, 2.3, 6.08, 2.5, .32, .14);
    for (const x of [-1.12, 1.12]) box(fixed, dark, x, 1.65, 6.07, .055, 1.01, .025);
    for (const y of [1.15, 2.15]) box(fixed, dark, 0, y, 6.07, 2.29, .055, .025);
    box(fixed, glass, 0, 1.65, 6.04, 2.18, .91, .015);

    // Lower exterior body and interior panels are distinct surfaces.
    for (const side of [-1, 1]) {
      const segments = side < 0 ? [[0, 12.2]] : [[-5.74, .72], [-2.32, 3.12], [3.64, 4.8]];
      for (const [z, length] of segments) {
        box(fixed, bodyBlue, side * 1.267, .48, z, .07, 1, length);
        box(fixed, gray, side * 1.219, .57, z, .045, 1.1, length);
        box(fixed, dark, side * 1.195, 1.115, z, .09, .055, length);
      }
      box(fixed, gray, side * 1.22, 2.315, 0, .11, .26, 12.18);
      box(fixed, dark, side * 1.18, 2.18, 0, .075, .045, 11.9);
      // Long open views, with rubber surrounds and narrow metal mullions.
      for (const z of [-5.95, -3.95, -1.94, .06, 2.06, 4.06, 5.98]) {
        box(fixed, gray, side * 1.215, 1.66, z, .085, 1.1, .09);
        box(fixed, dark, side * 1.168, 1.66, z, .026, 1.03, .032);
      }
      for (const z of [-4.95, -2.95, -.94, 1.06, 3.06, 5.02]) {
        if (side > 0 && (z < -3.8 || (z > -.5 && z < 1.4))) continue;
        box(fixed, glass, side * 1.24, 1.66, z, .01, 1, 1.85);
        // A little sliding top vent and old black latch.
        box(fixed, dark, side * 1.175, 2.005, z, .028, .028, 1.84);
        box(fixed, black, side * 1.16, 2.055, z + .55, .055, .05, .12);
      }
    }
    // Front windshield, blue bonnet, bumper and side mirrors.
    box(fixed, bodyBlue, 0, .35, -6.02, 2.52, .7, .2);
    box(fixed, dark, 0, .79, -6.07, 2.41, .08, .11);
    box(fixed, gray, 0, 2.31, -6.02, 2.52, .3, .12);
    for (const side of [-1, 1]) {
      box(fixed, dark, side * 1.18, 1.54, -6.03, .11, 1.58, .12);
      rod(fixed, dark, [side * 1.15, 2.15, -5.9], [side * 1.46, 2.12, -6.25], .026);
      box(fixed, dark, side * 1.47, 1.99, -6.26, .17, .32, .055);
      box(fixed, silver, side * 1.47, 1.99, -6.225, .13, .26, .01);
    }
    box(fixed, glass, 0, 1.54, -6.075, 2.27, 1.43, .012);
    box(fixed, dark, 0, .17, -6.17, 2.42, .14, .12);
    for (const x of [-.94, .94]) {
      box(fixed, lamp, x, .52, -6.14, .29, .13, .025);
      box(fixed, yellowDark, x * .73, .52, -6.145, .12, .08, .025);
    }
    // Wheels are visible when stepping outside.
    const tireGeo = new THREE.CylinderGeometry(.42, .42, .24, 10).rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(.23, .23, .25, 8).rotateZ(Math.PI / 2);
    for (const z of [-3.7, 3.7]) for (const side of [-1, 1]) {
      const tire = new THREE.Mesh(tireGeo, black); tire.position.set(side * 1.22, -.08, z); fixed.add(tire);
      const rim = new THREE.Mesh(rimGeo, metal); rim.position.set(side * 1.245, -.08, z); fixed.add(rim);
      // The tire crown is at y=.34; its cover must end below the seat cushion.
      box(fixed, gray, side * .99, .19, z, .5, .38, 1.17);
      box(fixed, dark, side * .99, .4, z, .51, .045, 1.18);
      wheelHousings.push({ min: [side * .99 - .255, 0, z - .59], max: [side * .99 + .255, .4225, z + .59] });
    }

    // Raised rear deck and its yellow stair edges.
    box(fixed, floor, 0, .1, 4.93, 2.37, .2, 2.13);
    box(fixed, stepEdge, 0, .205, 3.9, 2.37, .025, .06);
    box(fixed, floor, 0, .05, 3.77, 2.37, .1, .2);
    box(fixed, stepEdge, 0, .103, 3.69, 2.37, .02, .045);
    // Floor grooves and the access hatch are part of the texture-like geometry.
    box(fixed, metal, 0, .003, -1.2, .47, .009, .75);
    box(fixed, floor, 0, .009, -1.2, .43, .01, .71);
    for (const z of [-4.9, -.7, 1.2]) box(fixed, silver, 0, .005, z, .59, .01, .025);

    const seatShape = new THREE.Shape();
    seatShape.moveTo(-.22, 0); seatShape.lineTo(.22, 0); seatShape.lineTo(.22, .56);
    seatShape.lineTo(.15, .64); seatShape.lineTo(-.15, .64); seatShape.lineTo(-.22, .56); seatShape.closePath();
    const seatBackGeometry = new THREE.ExtrudeGeometry(seatShape, { depth: .065, bevelEnabled: false, steps: 1 });
    // Extrusion UVs are spatial rather than normalized; repeat them deliberately.
    const uv = seatBackGeometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.7, uv.getY(i) * 1.7);
    uv.needsUpdate = true;
    const seatRows = [-3.02, -2.08, -1.14, -.2, .74, 1.68, 2.62, 3.56, 4.5, 5.43];
    function seat(x, z, raised) {
      const b = raised || 0;
      const category = categoryAt(x, z);
      const cover = category === 'priority' ? priorityFabric : category === 'pregnancy' ? pregnancyFabric : fabric;
      const trim = category === 'priority' ? yellow : category === 'pregnancy' ? pregnancyTrim : silver;
      // Dark plastic frame, textured cushion, gray shell seen from behind.
      box(fixed, dark, x, b + .43, z, .44, .08, .5);
      box(fixed, cover, x, b + .505, z - .02, .43, .1, .47);
      const shell = new THREE.Mesh(seatBackGeometry, backShell);
      shell.position.set(x, b + .56, z + .195); shell.rotation.x = -.085; fixed.add(shell);
      const cushion = new THREE.Mesh(seatBackGeometry, cover);
      cushion.position.set(x, b + .57, z + .17); cushion.scale.set(.88, .84, .42); cushion.rotation.x = -.085; fixed.add(cushion);
      box(fixed, trim, x, b + 1.195, z + .245, .445, .105, .12);
      for (const sx of [-.205, .205]) {
        // A chair's own short frame ends at the backrest; it is not a floor-to-ceiling pole.
        rod(fixed, silver, [x + sx, b + .48, z + .23], [x + sx, b + 1.12, z + .29], .019);
        rod(fixed, dark, [x + sx, b + .65, z + .04], [x + sx, b + .67, z + .26], .019);
      }
      rod(fixed, metal, [x, b + .04, z + .12], [x, b + .42, z + .12], .035);
      categoryPlaque(fixed, category, x, b + .98, z + .297, .32, .09);
      seatLayout.push({ id: 'seat-' + (x < 0 ? x < -.7 ? 'LW' : 'LA' : x > .7 ? 'RW' : 'RA') + '-' + seatRows.indexOf(z),
        category, categoryLabel: seatLabels[category], position: [x, b, z],
        cushionCenter: [x, b + .505, z - .02], cushionSize: [.43, .1, .47],
        backBounds: { min: [x - .225, b + .56, z + .17], max: [x + .225, b + 1.255, z + .33] } });
    }
    for (let row = 0; row < seatRows.length; row++) {
      const z = seatRows[row], raised = z > 3.8 ? .2 : 0;
      for (const x of [-.96, -.49]) seat(x, z, raised);
      // Clear the middle doors and leave room for a front wheelchair bay.
      if (z > 1.4 || (z < -1 && z > -3.5)) {
        seat(.96, z, raised);
        if (z > 2) seat(.49, z, raised);
      }
    }
    // A horizontal rail defines the wheelchair/standing bay at the center door.
    outline(fixed, blue, [[1.13, .65, -.58], [.48, .65, -.58], [.48, 1.3, -.58], [.86, 1.3, -.58]], .027);
    box(fixed, gray, 1.16, .58, -.24, .12, .77, .61);
    // Long yellow upper handrails and independent silver floor stanchions.
    // The former x=+/-0.5124 poles ran through the aisle-side seat cushions.
    // These feet stand in the longitudinal gaps between chair rows, beside the aisle.
    for (const x of [-.42, .42]) {
      rod(fixed, yellow, [x, 2.22, -4.85], [x, 2.22, 5.55], .025);
      for (const z of [-4.3, -2.55, -.67, 1.21, 3.09, 4.965]) {
        const bottom = z > 3.8 ? .2 : 0;
        const floorX = Math.sign(x) * .34;
        outline(fixed, silver, [[floorX, bottom, z], [floorX, 1.84, z], [x, 2.13, z], [x, 2.22, z]], .022);
        box(fixed, dark, floorX, bottom + .014, z, .075, .028, .075);
        rod(fixed, yellow, [floorX, 1.02, z], [floorX, 1.38, z], .026);
        stanchions.push({ foot: [floorX, bottom, z], shoulder: [floorX, 1.84, z], upper: [x, 2.22, z], radius: .026 });
        box(fixed, dark, x, 2.21, z, .08, .07, .08);
      }
      for (let n = 0; n < 12; n++) {
        const z = -4.52 + n * .81;
        const grip = [yellow, red, green, yellow][n % 4];
        box(fixed, dark, x, 2.12, z, .047, .18, .027);
        outline(fixed, grip, [[x - .085, 1.985, z], [x + .085, 1.985, z], [x, 1.82, z], [x - .085, 1.985, z]], .014);
      }
    }
    // Ceiling fixtures, air ducts, fluorescent tubes and dark screw marks.
    for (const z of [-4.15, -1.45, 1.3, 4.13]) {
      for (const x of [-.73, .73]) {
        box(fixed, silver, x, 2.387, z, .31, .035, .91);
        box(fixed, lamp, x, 2.362, z, .24, .025, .78);
      }
      box(fixed, gray, 0, 2.384, z, .38, .07, .38);
      for (let i = -3; i <= 3; i++) box(fixed, dark, i * .038, 2.341, z, .011, .009, .24);
    }
    for (const side of [-1, 1]) {
      box(fixed, roof, side * 1.05, 2.33, 0, .25, .12, 11.7);
      for (let z = -5.5; z <= 5.5; z += 1.3) {
        for (let i = -2; i <= 2; i++) box(fixed, dark, side * 1.06, 2.263, z + i * .027, .12, .009, .012);
      }
    }
    box(fixed, silver, 0, 2.385, 2.74, .79, .05, .65);
    box(fixed, roof, 0, 2.348, 2.74, .7, .025, .55);
    box(fixed, red, .22, 2.326, 2.95, .15, .018, .06);

    // Driver cabin, fare reader and the recognisable round steering wheel.
    box(fixed, gray, -.67, .55, -5.45, .98, 1.05, .87);
    box(fixed, dark, -.67, 1.06, -5.43, .99, .13, .88);
    box(fixed, gray, -.23, .76, -4.7, .1, 1.5, 1.3);
    box(fixed, dark, -.72, .55, -4.62, .48, .16, .57);
    box(fixed, fabric, -.72, .98, -4.32, .49, .67, .12);
    rod(fixed, dark, [-.67, .73, -4.98], [-.67, 1.04, -5.19], .033);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(.21, .019, 5, 14), dark);
    wheel.position.set(-.67, 1.07, -5.2); wheel.rotation.x = -.65; fixed.add(wheel);
    box(fixed, black, -.67, 1.07, -5.19, .045, .33, .025);
    box(fixed, black, -.67, 1.07, -5.19, .32, .035, .025);
    box(fixed, dark, .32, .73, -4.7, .28, 1.45, .28);
    const reader = box(fixed, blue, .32, 1.48, -4.77, .34, .25, .20);
    box(fixed, dark, .32, 1.48, -4.663, .28, .21, .014);
    box(fixed, unlit('#84b8a6'), .32, 1.48, -4.65, .20, .13, .008);
    box(fixed, yellow, .32, .83, -4.52, .19, .12, .025);
    // A rear-facing reader serves the middle-door alighting flow.
    rod(fixed, blue, [.86, 0, 1.19], [.86, 1.43, 1.19], .033);
    const exitReader = box(fixed, blue, .86, 1.48, 1.14, .30, .28, .20);
    box(fixed, dark, .86, 1.48, 1.032, .24, .21, .016);
    box(fixed, unlit('#8cd8bd'), .86, 1.48, 1.02, .16, .11, .008);
    box(fixed, yellow, .86, 1.33, 1.025, .20, .045, .01);
    rod(fixed, blue, [.57, 0, -3.72], [.57, 2.25, -3.72], .03);
    rod(fixed, blue, [.57, .94, -3.72], [1.14, .94, -3.72], .027);

    // Fire extinguisher, passenger bell buttons, emergency hammer and decals.
    const extinguisher = new THREE.Mesh(new THREE.CylinderGeometry(.095, .095, .46, 8), red);
    extinguisher.position.set(.58, .31, -3.57); fixed.add(extinguisher);
    box(fixed, black, .58, .57, -3.57, .15, .09, .08);
    rod(fixed, black, [.63, .58, -3.57], [.69, .25, -3.57], .015);
    // Window-side request bells stay separate from the static merged meshes so
    // the application can raycast the actual red button beside a passenger.
    const bellGroup = new THREE.Group(); bellGroup.name = 'window-stop-bells'; group.add(bellGroup);
    const bellGeometry = new THREE.CylinderGeometry(.054, .054, .022, 10).rotateZ(Math.PI / 2);
    const bellMaterial = unlit('#ed5d43');
    const bellLabelMap = texture(128, 64, (c, w, h) => {
      c.fillStyle = '#e7d36c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#3c3929'; c.font = 'bold 26px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('하차벨', w / 2, h / 2);
    });
    const bellLabelMaterial = unlit('#ffffff', bellLabelMap, { side: THREE.DoubleSide });
    function windowBell(side, z, y, accessible) {
      box(fixed, yellow, side * 1.169, y, z, .038, .18, .145);
      const button = new THREE.Mesh(bellGeometry, bellMaterial);
      button.position.set(side * 1.137, y + .015, z);
      button.name = 'window-stop-bell-' + stopButtons.length;
      button.userData = { kind: 'stopBell', label: accessible ? '낮은 하차벨' : '창가 하차벨', accessible: !!accessible, side: side < 0 ? 'left' : 'right' };
      bellGroup.add(button); stopButtons.push(button);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(.145, .06), bellLabelMaterial);
      label.position.set(side * 1.143, y - .075, z); label.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2; fixed.add(label);
      bellLayout.push({ position: button.position.toArray(), side: button.userData.side, accessible: !!accessible, kind: 'stopBell' });
    }
    for (const side of [-1, 1]) for (const z of seatRows) {
      if (side > 0 && !(z > 1.4 || z < -1 && z > -3.5)) continue;
      const raised = z > 3.8 ? .2 : 0;
      windowBell(side, z - .12, raised + 1.18, false);
      if (Math.abs(z + 2.08) < .01 || Math.abs(z + .2) < .01 || Math.abs(z - 3.56) < .01) {
        categoryPlaque(fixed, categoryAt(side * .96, z), side * 1.145, raised + 1.37, z + .38, .48, .12, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }
    // The extra low control faces the wheelchair/standing bay opposite the exit.
    windowBell(-1, .36, .87, true);
    box(fixed, red, -1.14, 1.75, 1.99, .05, .29, .045);
    box(fixed, yellow, -1.14, 1.87, 1.99, .065, .05, .16);
    sign(fixed, 0, 2.09, -4.94, 1.02, .26, (c, w, h) => {
      c.fillStyle = '#111f1a'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#b9bd6f'; c.font = 'bold 43px monospace'; c.textBaseline = 'middle'; c.fillText('108', 12, h / 2);
      c.fillStyle = '#cdac63'; c.font = '19px sans-serif'; c.fillText('대전 시내버스', 102, h / 2);
    });
    // Same route number is legible from the street.
    sign(fixed, 0, 2.06, -6.105, 1.85, .34, (c, w, h) => {
      c.fillStyle = '#101c19'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#81c197'; c.font = 'bold 51px monospace'; c.textBaseline = 'middle'; c.fillText('108', 10, h / 2);
      c.font = '20px sans-serif'; c.fillText('대전 시내버스', 112, h / 2);
    }, Math.PI);
    // A restrained faded paper route diagram, above the large side window.
    const routeMap = texture(256, 64, (c, w, h) => {
      c.fillStyle = '#b5b9a4'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#24694e'; c.fillRect(4, 4, w - 8, 15);
      c.fillStyle = '#e7e4c9'; c.font = 'bold 13px sans-serif'; c.fillText('108  대전 시내버스', 10, 16);
      c.strokeStyle = '#547763'; c.lineWidth = 3; c.beginPath(); c.moveTo(12, 37); c.lineTo(242, 37); c.stroke();
      for (let x = 16; x < 245; x += 25) { c.fillStyle = '#d8d9ba'; c.fillRect(x, 33, 7, 7); c.fillStyle = '#53745b'; c.fillRect(x + 2, 35, 3, 3); }
      c.fillStyle = '#516254'; c.font = '10px sans-serif'; c.fillText('천천히, 함께 가는 길', 12, 56);
    });
    const routeFace = new THREE.Mesh(new THREE.PlaneGeometry(1.38, .31), unlit('#ffffff', routeMap));
    routeFace.position.set(-1.145, 2.02, -1); routeFace.rotation.y = Math.PI / 2; fixed.add(routeFace);

    // Center double doors can be animated independently by the application.
    const door = new THREE.Group(); door.name = 'middle-door'; door.position.set(1.22, 0, .36); group.add(door);
    const doorLeaves = [];
    for (const side of [-1, 1]) {
      const leaf = new THREE.Group(); leaf.position.z = side * .29; door.add(leaf); doorLeaves.push(leaf);
      box(leaf, gray, 0, .5, 0, .07, 1, .56);
      for (const z of [-.265, .265]) box(leaf, dark, -.03, 1.6, z, .06, 1.17, .03);
      box(leaf, glass, -.065, 1.6, 0, .015, 1.04, .45);
      // Narrow opaque frame around the door window, leaving its centre clear.
      for (const z of [-.255, .255]) box(leaf, silver, -.07, 1.6, z, .02, 1.04, .025);
      box(leaf, silver, -.07, 1.095, 0, .02, .025, .53);
      box(leaf, silver, -.07, 2.105, 0, .02, .025, .53);
      box(leaf, dark, -.05, 2.22, 0, .1, .09, .55);
      rod(leaf, blue, [-.12, .88, -.12], [-.12, 1.55, -.12], .018);
    }
    door.userData.leaves = doorLeaves;
    // Independently sliding front leaves let people enter through a clear doorway.
    const frontDoor = new THREE.Group(); frontDoor.name = 'front-door'; frontDoor.position.set(1.22, 0, -4.77); group.add(frontDoor);
    frontDoor.userData.leaves = [];
    for (const side of [-1, 1]) {
      const leaf = new THREE.Group(); leaf.position.z = side * .29; frontDoor.add(leaf); frontDoor.userData.leaves.push(leaf);
      box(leaf, gray, 0, .44, 0, .06, .88, .56);
      for (const z of [-.265, .265]) box(leaf, dark, -.03, 1.55, z, .06, 1.34, .03);
      box(leaf, glass, -.065, 1.55, 0, .015, 1.23, .46);
      box(leaf, silver, -.07, .91, 0, .02, .035, .53);
      box(leaf, silver, -.07, 2.17, 0, .02, .035, .53);
    }
    for (const z of [-5.34, -4.2]) box(fixed, gray, 1.22, 1.08, z, .1, 2.16, .065);
    box(fixed, dark, 1.17, 2.2, -4.77, .07, .08, 1.12);
    box(fixed, stepEdge, 1.15, .015, .36, .15, .025, 1.16);
    box(fixed, stepEdge, 1.15, .015, -4.77, .15, .025, 1.1);

    // Collapse static pieces by shared material to keep the small-window scene light.
    // Door panels remain separate for boarding/alighting animation.
    fixed.updateMatrixWorld(true);
    const bins = new Map();
    fixed.traverse(object => {
      if (!object.isMesh) return;
      const geometry = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
      geometry.applyMatrix4(object.matrixWorld);
      const key = object.material;
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(geometry);
    });
    while (fixed.children.length) fixed.remove(fixed.children[fixed.children.length - 1]);
    bins.forEach((parts, mat) => {
      let length = 0; for (const geometry of parts) length += geometry.getAttribute('position').count;
      const positions = new Float32Array(length * 3), normals = new Float32Array(length * 3), uvs = new Float32Array(length * 2);
      let offset = 0;
      for (const geometry of parts) {
        const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
        positions.set(p.array, offset * 3);
        if (n) normals.set(n.array, offset * 3);
        if (uv) uvs.set(uv.array, offset * 2);
        offset += p.count; geometry.dispose();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, mat); mesh.name = 'bus-static-' + fixed.children.length; fixed.add(mesh);
    });
    group.userData.originalArtwork = true;
    group.userData.textures = textures;
    group.userData.materials = materials;

    return {
      group,
      seats: [
        { id: 'left-rear', label: '왼쪽 뒤 창가', category: 'general', categoryLabel: seatLabels.general, position: [-.94, 1.5, 3.43], yaw: .14, pitch: -.025 },
        { id: 'left-front', label: '왼쪽 앞 창가', category: 'priority', categoryLabel: seatLabels.priority, position: [-.94, 1.47, -2.21], yaw: .12, pitch: -.025 },
        { id: 'right-front', label: '오른쪽 앞 창가', category: 'pregnancy', categoryLabel: seatLabels.pregnancy, position: [.94, 1.47, -2.21], yaw: -.22, pitch: -.025 },
        { id: 'left-middle', label: '왼쪽 가운데', category: 'general', categoryLabel: seatLabels.general, position: [-.94, 1.47, 1.55], yaw: .18, pitch: -.025 },
        { id: 'right-rear', label: '오른쪽 뒤 창가', category: 'general', categoryLabel: seatLabels.general, position: [.94, 1.5, 3.43], yaw: -.3, pitch: -.025 },
        { id: 'back-row', label: '맨 뒤 창가', category: 'general', categoryLabel: seatLabels.general, position: [-.94, 1.7, 5.3], yaw: .15, pitch: -.025 }
      ],
      aisleBounds: { minX: -.25, maxX: .25, minZ: -3.45, maxZ: 5.6 },
      lookTargets: { cat: [0, .32, 1.3], letter: [-1.14, 1.72, 3.08] },
      door, frontDoor,
      interiorLights: { fixtures: lamp, display: routeMap },
      doorPosition: [1.22, .05, .36],
      frontDoorPosition: [1.22, .05, -4.77],
      cardReaderPositions: { boarding: [.32, 1.48, -4.66], alighting: [.86, 1.48, 1.02] },
      stopButtons, bellButtons: stopButtons,
      cabinLayout: { seats: seatLayout, stanchions, bells: bellLayout, wheelHousings, categoryLabels: seatLabels,
        referenceFile: 'data/cabin-references.json', exact108FleetReplica: false, clearAisleWidth: .605, clearAisleBetweenPoles: .628 },
      bounds: { width: 2.55, length: 12.32, height: 2.58 }
    };
  }
  window.Bus108Model = Object.freeze({ create });
})();
