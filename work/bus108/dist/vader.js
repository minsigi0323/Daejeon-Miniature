/* A quiet, low-poly fan-art passenger, modelled locally for this bus scene.
 * No film models, soundtrack, recordings, or remote assets are included.
 * Coordinates share the bus interior: floor y=0, front=-Z, right=+X.
 */
(function () {
  'use strict';
  function create(THREE) {
    const group = new THREE.Group(); group.name = '다스베이더 · 잠깐 쉬는 승객';
    const geometry = new Set(), materials = new Set();
    const helmet = new THREE.MeshPhongMaterial({ color: '#171c24', specular: '#697b86', shininess: 70, flatShading: true });
    const armor = new THREE.MeshLambertMaterial({ color: '#242b33' });
    const fabric = new THREE.MeshLambertMaterial({ color: '#111820', side: THREE.DoubleSide });
    const black = new THREE.MeshLambertMaterial({ color: '#080d13' });
    const silver = new THREE.MeshLambertMaterial({ color: '#6c7782' });
    const red = new THREE.MeshBasicMaterial({ color: '#a94e45' });
    const blue = new THREE.MeshBasicMaterial({ color: '#709aa1' });
    const pale = new THREE.MeshBasicMaterial({ color: '#bac4be' });
    for (const material of [helmet, armor, fabric, black, silver, red, blue, pale]) materials.add(material);
    function mesh(geo, material, x, y, z, parent) {
      geometry.add(geo); const object = new THREE.Mesh(geo, material);
      object.position.set(x || 0, y || 0, z || 0); (parent || group).add(object);
      object.userData.kind = 'vader'; return object;
    }
    function box(material, x, y, z, sx, sy, sz, parent) { return mesh(new THREE.BoxGeometry(sx, sy, sz), material, x, y, z, parent); }
    function face(points, material, parent) {
      const geo = new THREE.BufferGeometry();
      const front = points.map(point => point.slice());
      for (let i = 0; i < front.length; i += 3) {
        const a = front[i], b = front[i + 1], c = front[i + 2];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) { front[i + 1] = c; front[i + 2] = b; }
      }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(front.flat(), 3)); geo.computeVertexNormals();
      return mesh(geo, material, 0, 0, 0, parent);
    }

    // Shoulder armour and the familiar chest controls remain legible in a small viewport.
    const torso = new THREE.Group(); group.add(torso);
    const trunk = mesh(new THREE.CylinderGeometry(.235, .19, .53, 6), armor, 0, 1.105, 0, torso); trunk.scale.z = .68;
    box(black, 0, .855, 0, .40, .15, .27, torso);
    box(armor, 0, 1.355, .01, .61, .15, .32, torso);
    const collar = mesh(new THREE.CylinderGeometry(.16, .21, .12, 8), black, 0, 1.405, -.015, torso); collar.scale.z = .72;
    box(black, 0, 1.125, -.172, .22, .235, .055, torso);
    for (let i = 0; i < 3; i++) box(silver, -.064 + i * .063, 1.185, -.205, .038, .04, .012, torso);
    for (let i = 0; i < 3; i++) box(i === 0 ? red : blue, -.064 + i * .063, 1.10, -.209, .036, .058, .012, torso);
    box(pale, -.08, .867, -.146, .075, .052, .014, torso); box(red, .08, .867, -.146, .065, .052, .014, torso);

    const head = new THREE.Group(); head.position.set(0, 1.43, -.015); torso.add(head);
    const dome = mesh(new THREE.SphereGeometry(.255, 10, 6, 0, Math.PI * 2, 0, Math.PI * .65), helmet, 0, .07, .015, head);
    dome.scale.set(1.02, 1.06, 1.04);
    const flared = mesh(new THREE.CylinderGeometry(.224, .31, .34, 10, 1, true), helmet, 0, -.07, .04, head);
    flared.scale.z = .80;
    // An angular front mask, narrow brows and a triangular respirator.
    face([[-.20,.075,-.18],[-.10,-.16,-.235],[0,-.205,-.285],[-.20,.075,-.18],[0,-.205,-.285],[0,.045,-.285]], armor, head);
    face([[.20,.075,-.18],[0,.045,-.285],[0,-.205,-.285],[.20,.075,-.18],[0,-.205,-.285],[.10,-.16,-.235]], armor, head);
    face([[-.175,.055,-.238],[-.045,.018,-.29],[-.13,-.026,-.259]], black, head);
    face([[.175,.055,-.238],[.13,-.026,-.259],[.045,.018,-.29]], black, head);
    face([[-.11,-.102,-.289],[0,-.205,-.315],[.11,-.102,-.289]], black, head);
    for (let i = -2; i <= 2; i++) {
      const grille = box(silver, i * .025, -.139, -.307, .009, .048 - Math.abs(i) * .008, .006, head);
      grille.rotation.z = i * -.13;
    }
    box(silver, 0, -.058, -.302, .018, .075, .014, head);
    for (const side of [-1, 1]) {
      const filter = mesh(new THREE.CylinderGeometry(.041, .041, .033, 6), silver, side * .17, -.15, -.205, head); filter.rotation.x = Math.PI / 2;
      const highlight = box(armor, side * .105, .19, -.192, .018, .12, .015, head); highlight.rotation.z = -side * .24;
    }

    // Arms are independent so the ticket tap and small greeting need no skeletal assets.
    const arms = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(side * .265, 1.30, .005); torso.add(arm);
      mesh(new THREE.SphereGeometry(.11, 6, 4), armor, 0, -.045, 0, arm);
      box(fabric, 0, -.18, 0, .135, .28, .15, arm);
      const elbow = new THREE.Group(); elbow.position.y = -.31; arm.add(elbow);
      box(black, 0, -.115, 0, .135, .25, .155, elbow);
      const hand = box(armor, 0, -.265, -.006, .125, .11, .15, elbow);
      arms.push({ arm, elbow, hand });
    }
    const card = box(blue, .014, -.035, -.087, .077, .046, .009, arms[1].hand); card.visible = false;

    const legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(side * .115, .84, 0); group.add(hip);
      box(fabric, 0, -.195, 0, .175, .39, .19, hip);
      const knee = new THREE.Group(); knee.position.y = -.39; hip.add(knee);
      box(black, 0, -.175, 0, .155, .35, .18, knee);
      const foot = mesh(new THREE.BoxGeometry(.17, .15, .30).translate(0, 0, -.067), armor, 0, -.371, 0, knee);
      legs.push({ hip, knee, foot });
    }
    const capeGeometry = new THREE.BufferGeometry();
    const capePositions = new Float32Array([
      -.29,1.36,.15, -.28,.10,.26, 0,.10,.31,
      -.29,1.36,.15, 0,.10,.31, 0,1.36,.18,
      0,1.36,.18, 0,.10,.31, .28,.10,.26,
      0,1.36,.18, .28,.10,.26, .29,1.36,.15
    ]);
    capeGeometry.setAttribute('position', new THREE.BufferAttribute(capePositions, 3)); capeGeometry.computeVertexNormals();
    const cape = mesh(capeGeometry, fabric, 0, 0, 0); cape.name = 'vader-soft-cape';
    const capeBase = capePositions.slice();
    const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
    const smooth = n => { n = clamp(n, 0, 1); return n * n * (3 - 2 * n); };
    const mix = (a, b, n) => a + (b - a) * n;
    let age = 0, phase = 'boarding', sitting = 0, disposed = false;
    function update(seconds) {
      if (disposed) return;
      age = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      let x = 0, z = .36, yaw = 0, walking = 0;
      sitting = 0; card.visible = false;
      if (age < 3) { phase = 'boarding'; const t = smooth(age / 3); x = mix(1.68, 0, t); yaw = Math.PI / 2; walking = Math.sin(age * 6) * .36; }
      else if (age < 8) { phase = 'walking-to-reader'; z = mix(.36, -4.03, smooth((age - 3) / 5)); yaw = Math.PI / 2 * (1 - smooth((age - 3) / .7)); walking = Math.sin((age - 3) * 6) * .36; }
      else if (age < 11) { phase = 'tapping-card'; z = -4.03; yaw = 0; card.visible = true; }
      else if (age < 13) { phase = 'turning'; z = -4.03; yaw = Math.PI * smooth((age - 11) / 2); }
      else if (age < 19) { phase = 'walking-to-seat'; z = mix(-4.03, 1.35, smooth((age - 13) / 6)); yaw = Math.PI; walking = Math.sin((age - 13) * 6) * .34; }
      else if (age < 22) { phase = 'taking-seat'; const t = smooth((age - 19) / 3); x = mix(0, .84, t); z = mix(1.35, 1.63, t); yaw = Math.PI * (1 - t); sitting = t; }
      else { phase = 'seated'; x = .84; z = 1.63; sitting = 1; }
      group.position.set(x, -.26 * sitting + (sitting < .01 ? Math.abs(walking) * .025 : 0), z); group.rotation.y = yaw;
      torso.rotation.z = sitting ? Math.sin(age * .8) * .008 : Math.sin(age * 3) * Math.abs(walking) * .02;
      torso.rotation.x = sitting * .035;
      legs.forEach((leg, i) => {
        leg.hip.rotation.x = mix(walking * (i ? -1 : 1), Math.PI / 2, sitting);
        leg.knee.rotation.x = -sitting * Math.PI / 2 - Math.max(0, -walking * (i ? -1 : 1)) * .45;
        leg.foot.rotation.x = -leg.hip.rotation.x - leg.knee.rotation.x;
      });
      const soleHeight = Math.min(...legs.map(leg => group.position.y + .84 - .39 * Math.cos(leg.hip.rotation.x) - .371 * Math.cos(leg.hip.rotation.x + leg.knee.rotation.x) - .075));
      if (soleHeight < .003) group.position.y += .003 - soleHeight;
      arms.forEach((part, i) => {
        part.arm.rotation.x = -walking * (i ? -1 : 1) * .45 + sitting * .65;
        part.arm.rotation.z = (i ? -1 : 1) * .07;
        part.elbow.rotation.x = sitting * .75;
      });
      if (phase === 'tapping-card') {
        const lift = smooth((age - 8) / .65) * (1 - smooth((age - 10.3) / .7));
        arms[1].arm.rotation.x = lift * 1.95; arms[1].elbow.rotation.x = -lift * .25;
      }
      head.rotation.y = sitting ? -.55 - Math.sin(age * .15) * .16 : Math.sin(age * .35) * .06;
      head.rotation.x = phase === 'tapping-card' ? .12 : sitting ? .025 : 0;
      for (let i = 0; i < capePositions.length; i += 3) {
        capePositions[i] = capeBase[i];
        const bottom = capeBase[i + 1] < .5;
        capePositions[i + 1] = capeBase[i + 1] + (bottom ? sitting * .39 : 0);
        capePositions[i + 2] = capeBase[i + 2] + (bottom ? Math.sin(age * 2.1 + capeBase[i] * 3) * (.018 + Math.abs(walking) * .06) + sitting * .09 : 0);
      }
      capeGeometry.getAttribute('position').needsUpdate = true;
      capeGeometry.computeVertexNormals();
      capeGeometry.computeBoundingBox(); capeGeometry.computeBoundingSphere();
      group.updateMatrixWorld(true);
    }
    function getLookTarget() { group.updateMatrixWorld(true); return new THREE.Vector3(0, .10, -.08).applyMatrix4(head.matrixWorld); }
    function reset() { group.visible = true; update(0); }
    function getState() { return { age, phase, sitting, position: group.position.toArray(), visible: group.visible, disposed }; }
    function dispose() { if (disposed) return; disposed = true; group.visible = false; for (const geo of geometry) geo.dispose(); for (const mat of materials) mat.dispose(); }
    group.traverse(object => { object.userData.kind = 'vader'; });
    update(0); group.visible = false;
    return { group, update, reset, getLookTarget, getState, dispose };
  }
  window.Bus108Vader = Object.freeze({ create });
})();
