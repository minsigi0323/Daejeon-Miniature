/* Cabin structure checks against independent seating/door envelopes. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const base=path.join(__dirname,'bus108/dist'),THREE=require(path.join(base,'vendor/three-r128.min.js'));
const paint=new Proxy({},{get:(o,k)=>o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
const scope={window:{},document:{createElement:()=>({getContext:()=>paint})}};
vm.runInNewContext(fs.readFileSync(path.join(base,'bus.js'),'utf8'),scope);
const bus=scope.window.Bus108Model.create(THREE),layout=bus.cabinLayout,checks=[];
function test(name,run){run();checks.push(name);}
test('All three seat classes are visible in the physical layout and camera presets',()=>{
  assert.equal(layout.seats.length,32);
  const classes=new Set(layout.seats.map(s=>s.category));assert.deepEqual([...classes].sort(),['general','pregnancy','priority']);
  for(const category of classes){assert(layout.seats.some(s=>s.category===category&&s.categoryLabel));assert(bus.seats.some(s=>s.category===category&&s.categoryLabel));}
  assert.equal(bus.seats[1].category,'priority');assert.equal(bus.seats[2].category,'pregnancy');
});
test('Floor uprights clear every seat cushion and back shell, leaving a usable aisle',()=>{
  assert.equal(layout.stanchions.length,12);assert(layout.clearAisleWidth>=.60);
  for(const pole of layout.stanchions){
    assert(Math.abs(pole.foot[0])<.4,'floor poles are independently mounted beside the aisle');
    for(const seat of layout.seats){
      const c=seat.cushionCenter,s=seat.cushionSize,boxes=[{min:c.map((v,i)=>v-s[i]/2),max:c.map((v,i)=>v+s[i]/2)},seat.backBounds];
      for(const box of boxes){const r=pole.radius,overlap=pole.foot[0]+r>box.min[0]&&pole.foot[0]-r<box.max[0]&&pole.foot[2]+r>box.min[2]&&pole.foot[2]-r<box.max[2]&&pole.shoulder[1]>box.min[1]&&pole.foot[1]<box.max[1];assert(!overlap,seat.id+' intersects floor stanchion '+pole.foot);}
    }
  }
});
test('Window seats each have a reachable request bell and doors remain clear',()=>{
  assert.equal(bus.stopButtons.length,19);assert.equal(bus.stopButtons,bus.bellButtons);
  assert.equal(layout.bells.filter(b=>b.accessible).length,1);
  for(const seat of layout.seats.filter(s=>Math.abs(s.position[0])>.7))assert(layout.bells.some(b=>Math.sign(b.position[0])===Math.sign(seat.position[0])&&Math.abs(b.position[2]-(seat.position[2]-.12))<1e-8&&Math.abs(b.position[1]-(seat.position[1]+1.195))<1e-8),seat.id+' lacks a window-side bell');
  for(const b of layout.bells.filter(b=>b.side==='right')){assert(!(b.position[2]>-.23&&b.position[2]<.95));assert(!(b.position[2]>-5.34&&b.position[2]<-4.2));}
});
test('Wheel housings remain below the seat cushions rather than protruding through them',()=>{
  assert.equal(layout.wheelHousings.length,4);
  for(const cover of layout.wheelHousings)for(const seat of layout.seats){
    const c=seat.cushionCenter,s=seat.cushionSize;
    assert(![0,1,2].every(i=>cover.max[i]>c[i]-s[i]/2&&cover.min[i]<c[i]+s[i]/2),seat.id+' intersects a wheel cover');
  }
});
test('Actual red button meshes, including the low accessible bell, receive a cabin raycast',()=>{
  bus.group.updateMatrixWorld(true);
  for(const button of bus.stopButtons){
    assert.equal(button.userData.kind,'stopBell');assert(button.visible);assert(button.parent);
    const point=button.getWorldPosition(new THREE.Vector3()),from=new THREE.Vector3(0,point.y,point.z),direction=point.clone().sub(from).normalize();
    const hits=new THREE.Raycaster(from,direction,0,2).intersectObjects(bus.stopButtons,false);assert(hits.length>0);assert.equal(hits[0].object,button);
  }
});
test('Existing camera, door and fare-reader APIs stay compatible with boarding',()=>{
  assert.deepEqual(Array.from(bus.seats,s=>s.id),['left-rear','left-front','right-front','left-middle','right-rear','back-row']);
  assert.deepEqual(Array.from(bus.seats[1].position),[-.94,1.47,-2.21]);
  assert.deepEqual(Array.from(bus.seats[2].position),[.94,1.47,-2.21]);
  assert.deepEqual(Array.from(bus.cardReaderPositions.boarding),[.32,1.48,-4.66]);assert.deepEqual(Array.from(bus.cardReaderPositions.alighting),[.86,1.48,1.02]);
  assert.equal(bus.door.userData.leaves.length,2);assert.equal(bus.frontDoor.userData.leaves.length,2);
});
let triangles=0,meshes=0;
bus.group.traverse(o=>{if(o.isMesh){meshes++;const p=o.geometry.getAttribute('position');assert(Array.from(p.array).every(Number.isFinite));triangles+=(o.geometry.index?o.geometry.index.count:p.count)/3;}});
assert(meshes<100);assert(triangles<50000);
const references=JSON.parse(fs.readFileSync(path.join(base,'data/cabin-references.json'),'utf8'));
assert.equal(references.exact108FleetReplica,false);assert.equal(references.photographsDistributed,false);assert(references.references.some(r=>r.publicationDate==='2025-04-29'));assert(references.references.some(r=>r.publicationDate==='2026-05-08'));
console.log(JSON.stringify({result:'PASS',checks,physicalSeats:layout.seats.length,seatClasses:layout.seats.reduce((o,s)=>(o[s.category]=(o[s.category]||0)+1,o),{}),clickableBells:bus.stopButtons.length,clearAisleMeters:layout.clearAisleWidth,meshes,triangles},null,2));
