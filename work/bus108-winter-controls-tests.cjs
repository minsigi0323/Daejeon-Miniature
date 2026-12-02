/* Exercise production key/pointer handlers and scene objects. No browser or GPU. */
'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createHarness}=require('./bus108-people-integration-tests.cjs');
const math=Object.create(Math);let controlledRandom=null;math.random=()=>controlledRandom===null?Math.random():controlledRandom;
const h=createHarness({math}),checks=[],measurements={};
const point=()=>Array.from(h.state().walk.position),distance=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
function test(name,run){run();checks.push(name);}
function key(type,code,value,extra={}){return h.dispatch('window',type,{code,key:value,target:h.document.activeElement,...extra});}
function enterWalk(){
  if(h.state().paused)h.togglePause();
  if(h.state().onFoot)h.click('stop-button');
  h.selectStop(0);assert.equal(h.state().ride.phase,'stopped');h.click('stop-button');h.frame();
  assert(h.state().onFoot&&h.state().walk.enabled);assert.equal(h.byId.get('walk-panel').hidden,false);
  return point();
}
function sample(keys){
  const before=enterWalk(),yaw=h.state().walk.bounds.yaw;
  for(const [code,value]of keys)key('keydown',code,value);
  h.run(.25);const after=point();
  for(const [code,value]of keys)key('keyup',code,value);
  return{before,after,yaw,delta:[after[0]-before[0],after[2]-before[2]],distance:distance(before,after)};
}
h.frame();
test('The winter experience starts with the walking guide hidden',()=>{assert.equal(h.state().season,'winter');assert.equal(h.state().onFoot,false);assert.equal(h.byId.get('walk-panel').hidden,true);});
h.click('board-quiet');
test('Alighting adopts the actual sidewalk heading and keeps a visible WASD guide',()=>{
  enterWalk();const bounds=h.state().walk.bounds;assert(Number.isFinite(bounds.yaw));assert(Math.abs(h.controllers.camera.rotation.y-bounds.yaw)<1e-9);assert.match(h.byId.get('hint').textContent,/WASD/);assert.match(h.byId.get('walk-distance').textContent,/0m/);
});
test('Physical KeyW moves under Korean IME even when an alighting button has focus',()=>{
  const before=enterWalk(),button=h.byId.get('stop-button');assert.equal(button.tagName,'BUTTON');button.focus();
  const event=key('keydown','KeyW','ㅈ',{target:button});assert(event.defaultPrevented);assert.equal(h.document.activeElement,h.byId.get('scene'));
  h.run(.5);const after=point(),moved=distance(before,after);assert(moved>1.1&&moved<1.3,'the actual constrained walking position advances about 1.2 metres');
  key('keyup','KeyW','w');const released=point();h.run(.3);assert(distance(released,point())<1e-9,'releasing the physical key stops movement even after an IME change');
  assert.match(h.byId.get('walk-distance').textContent,/1m/);measurements.koreanKeyWMetres=moved;
});
test('WASD and arrows use the same normalized horizontal movement speed',()=>{
  const forward=sample([['KeyW','ㅈ']]),arrow=sample([['ArrowUp','ArrowUp']]),diagonal=sample([['KeyW','w'],['KeyD','d']]);
  for(const item of [forward,arrow,diagonal])assert(Math.abs(item.distance-.6)<.025,'all movement samples cover about 0.6 metres in 0.25 seconds');
  assert(Math.abs(forward.distance-arrow.distance)<1e-7);assert(Math.abs(diagonal.distance-forward.distance)<.025,'diagonal walking has no sqrt(2) speed boost');
  const expected=[-Math.sin(forward.yaw),-Math.cos(forward.yaw)],dot=(forward.delta[0]*expected[0]+forward.delta[1]*expected[1])/forward.distance;assert(dot>.995,'forward movement follows the sidewalk yaw rather than a fixed world axis');
  const left=sample([['KeyA','ㅁ']]),back=sample([['KeyS','ㄴ']]),right=sample([['KeyD','ㅇ']]);
  for(const item of [left,back,right])assert(item.distance>.3,'the other physical WASD keys move the real walking target');
  measurements.walkSamples={forward:forward.distance,arrows:arrow.distance,diagonal:diagonal.distance,left:left.distance,back:back.distance,right:right.distance};
});
test('Editable fields, contenteditable areas and modified shortcuts do not move the walker',()=>{
  for(const target of [new h.Element('input'),new h.Element('textarea'),new h.Element('select'),Object.assign(new h.Element('div'),{isContentEditable:true})]){
    const before=enterWalk(),event=key('keydown','KeyW','ㅈ',{target});assert.equal(event.defaultPrevented,false);h.run(.2);assert(distance(before,point())<1e-9);key('keyup','KeyW','ㅈ',{target});
  }
  for(const modifier of ['ctrlKey','metaKey','altKey']){const before=enterWalk();key('keydown','KeyW','w',{[modifier]:true});h.run(.2);assert(distance(before,point())<1e-9);key('keyup','KeyW','w');}
});
test('Pointer capture restores scene focus and drawer, pause, blur and visibility changes clear held keys',()=>{
  enterWalk();const canvas=h.byId.get('scene'),button=h.byId.get('stop-button');button.focus();h.dispatch(canvas,'pointerdown',{clientX:200,clientY:200,pointerId:1});assert.equal(h.document.activeElement,canvas);h.dispatch(canvas,'pointercancel');
  key('keydown','KeyW','w');h.run(.1);h.click('more-button');let frozen=point();h.run(.3);assert(distance(frozen,point())<1e-9);h.click('drawer-close');h.run(.3);assert(distance(frozen,point())<1e-9,'opening the drawer releases the old held key');
  key('keydown','KeyW','w');h.run(.1);h.dispatch('window','blur');frozen=point();h.run(.3);assert(distance(frozen,point())<1e-9);
  key('keydown','KeyW','w');h.run(.1);h.dispatch('document','visibilitychange');frozen=point();h.run(.3);assert(distance(frozen,point())<1e-9);
  key('keydown','KeyW','w');h.run(.1);h.togglePause();frozen=point();key('keydown','KeyW','w');h.run(.3);assert(distance(frozen,point())<1e-9);h.togglePause();h.run(.3);assert(distance(frozen,point())<1e-9,'resuming from the drawer does not resume a stale movement key');key('keyup','KeyW','w');
});
test('Boarding again hides the walking guide and disables walking displacement',()=>{
  enterWalk();h.click('stop-button');h.frame();assert.equal(h.state().onFoot,false);assert.equal(h.byId.get('walk-panel').hidden,true);const before=point();key('keydown','KeyW','w');h.run(.3);key('keyup','KeyW','w');assert(distance(before,point())<1e-9);
});
test('Gray, black and orange coats are chosen at event start and update the rendered materials',()=>{
  h.selectStop(1);h.run(2);assert.equal(h.controllers.service.isBusy(),false);
  const cat=h.controllers.bus.group.children.find(o=>o.userData&&o.userData.coats);assert(cat);
  const counts={gray:0,black:0,orange:0},maps=new Set();
  for(let i=0;i<90;i++){
    h.controllers.events.trigger('letter');controlledRandom=(i+.5)/90;const event=h.controllers.events.trigger('cat');assert(event&&!event.queued);const state=h.state().cat;assert(state.visible);counts[state.coat]++;
    const coat=cat.userData.coats.find(c=>c.id===state.coat);assert(coat);assert.equal(cat.userData.fur.map,coat.map);assert.equal(cat.userData.paws.color.getHexString(),coat.paws.slice(1));assert.equal(cat.userData.eyes.color.getHexString(),coat.eyes.slice(1));maps.add(coat.map);
    const prior=state.coat;controlledRandom=1-controlledRandom;h.frame();assert.equal(h.state().cat.coat,prior,'coat stays fixed during one visit');
  }
  controlledRandom=null;assert.deepEqual(counts,{gray:30,black:30,orange:30});assert.equal(maps.size,3);measurements.catCoatCoverage=counts;h.controllers.events.trigger('letter');
});
test('Snow falls only outside the cabin, freezes on pause, and is optional within the winter season',()=>{
  const snow=h.controllers.scene.getObjectByName('winter-snow-outside');assert(snow&&snow.isPoints);assert.equal(snow.visible,false);
  const positions=snow.geometry.getAttribute('position');assert(positions.count>100&&positions.count<=512);for(let i=0;i<positions.count;i++){assert(Math.abs(positions.getX(i))>=3);assert([positions.getX(i),positions.getY(i),positions.getZ(i)].every(Number.isFinite));}
  h.click('more-button');const atmosphere=h.byId.get('atmosphere');atmosphere.value='rain';atmosphere.onchange({target:atmosphere});h.click('drawer-close');assert(snow.visible);let falling=0;while(positions.getY(falling)<1)falling++;const before=positions.getY(falling);h.run(.2);assert(positions.getY(falling)<before);
  h.togglePause();const paused=Array.from(positions.array);h.run(.3);assert.deepEqual(Array.from(positions.array),paused);h.togglePause();h.run(.2);assert.notDeepEqual(Array.from(positions.array),paused);
  h.click('more-button');const nightAtmosphere=h.byId.get('atmosphere');nightAtmosphere.value='night';nightAtmosphere.onchange({target:nightAtmosphere});h.click('drawer-close');assert.equal(snow.visible,false);assert.equal(h.state().season,'winter');measurements.snowParticles=positions.count;
});
function clickBell(button){
  const THREE=h.scope.THREE,camera=h.controllers.camera;h.controllers.bus.group.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  const point=button.getWorldPosition(new THREE.Vector3()),screen=point.clone().project(camera);assert(Math.abs(screen.x)<1&&Math.abs(screen.y)<1,'selected physical bell is in the current camera viewport');
  const event={clientX:(screen.x+1)*600,clientY:(1-screen.y)*400,pointerId:1};h.dispatch(h.byId.get('scene'),'pointerdown',event);h.dispatch(h.byId.get('scene'),'pointerup',event);
}
function visibleBell(near){
  const THREE=h.scope.THREE,camera=h.controllers.camera;h.controllers.bus.group.updateMatrixWorld(true);camera.updateMatrixWorld(true);
  return h.controllers.bus.stopButtons.find(button=>{const point=button.getWorldPosition(new THREE.Vector3()),d=point.distanceTo(camera.position),screen=point.clone().project(camera);return Math.abs(screen.x)<.9&&Math.abs(screen.y)<.9&&screen.z>0&&screen.z<1&&(near?d<2.6:d>3);});
}
test('A window bell clicked through the production pointer ray requests alighting only once',()=>{
  h.selectStop(1);let moving=false;for(let i=0;i<500;i++){if(h.frame().ride.phase==='moving'){moving=true;break;}}assert(moving);h.click('look-front');h.run(.8);h.click('sound-button');
  assert.equal(h.state().ride.requested,false);const far=visibleBell(false);assert(far);let before=h.audioRequests.filter(r=>r.kind==='bell').length;clickBell(far);assert.equal(h.state().ride.requested,false,'distant bells do not trigger through the cabin');assert.equal(h.audioRequests.filter(r=>r.kind==='bell').length,before);
  const button=visibleBell(true);assert(button);clickBell(button);assert(h.state().ride.requested);assert.equal(h.audioRequests.filter(r=>r.kind==='bell').length-before,1);clickBell(button);assert(h.state().ride.requested,'pressing a physical bell again never cancels the reservation');assert.equal(h.audioRequests.filter(r=>r.kind==='bell').length-before,1,'repeat presses do not duplicate the bell');measurements.physicalBellRequests=1;
});
test('A stopped physical bell rings and lights the sign without forcibly stepping outside',()=>{
  h.selectStop(0);h.click('look-front');h.run(.3);const before=h.audioRequests.filter(r=>r.kind==='bell').length,button=visibleBell(true);assert(button);clickBell(button);assert.equal(h.state().onFoot,false);assert.equal(h.state().ride.requested,false);h.frame();assert.equal(h.audioRequests.filter(r=>r.kind==='bell').length-before,1);const lamp=h.controllers.bus.group.children.find(o=>o.userData&&o.userData.on&&o.userData.off);assert(lamp&&lamp.userData.active);h.run(2.6);assert.equal(lamp.userData.active,false);
});
assert.equal(h.errors.length,0);h.destroy();
console.log(JSON.stringify({result:'PASS',mainSourceSha256:crypto.createHash('sha256').update(h.mainSource).digest('hex'),checks,measurements,limitations:['Production keyboard/pointer handlers, route constraints, model raycasts and scene state are executed. DOM paint, GPU drawing and speaker output use the shared deterministic harness.','Uniform coat coverage verifies the selector across 90 evenly spaced RNG values; it is not a statistical claim about user sessions.']},null,2));
