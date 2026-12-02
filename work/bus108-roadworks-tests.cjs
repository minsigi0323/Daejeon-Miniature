/* Fictional maintenance sites must fit mapped paving and leave the bus clear. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const base=path.join(__dirname,'bus108/dist'),THREE=require(path.join(base,'vendor/three-r128.min.js'));
const paint=new Proxy({}, {get:(target,key)=>key==='measureText'?()=>({width:90}):target[key]||(()=>{}),set:(target,key,value)=>(target[key]=value,true)});
const scope={window:{},document:{createElement:()=>({getContext:()=>paint})},console,Math,Number,Object,Float32Array};vm.createContext(scope);
for(const file of ['geographic-data.js','world-geographic.js','roadworks.js'])vm.runInContext(fs.readFileSync(path.join(base,file),'utf8'),scope,{filename:file});
const data=scope.window.Bus108GeographicData,original=JSON.stringify(data),world=scope.window.Bus108GeographicWorld.create(THREE,data);
const roadworks=scope.window.Bus108Roadworks.create(THREE,data,{sampleRoute:world.sampleRoute}),zones=roadworks.getZones();
const roadZones=zones.filter(z=>z.surface==='road'),footZones=zones.filter(z=>z.surface==='mapped-sidewalk');
assert(roadZones.length>=2&&roadZones.length<=3,'two or three safe, distributed road sites are chosen');
assert.equal(footZones.length,1,'one close right-hand sidewalk maintenance bay is visible early');
assert(footZones[0].distance<160&&footZones[0].lateralOffset>0&&footZones[0].pedestrianClearanceMeters>=1.2);
assert.equal(roadworks.metadata.simulated,true);assert.equal(roadworks.metadata.liveConstructionData,false);
let meshes=0,triangles=0;
roadworks.group.traverse(object=>{assert(object.position.toArray().every(Number.isFinite));assert(object.rotation.toArray().slice(0,3).every(Number.isFinite));if(!object.isMesh)return;meshes++;const p=object.geometry.getAttribute('position');for(const n of p.array)assert(Number.isFinite(n));triangles+=(object.geometry.index?object.geometry.index.count:p.count)/3;});
assert(triangles<20000,'three small sites remain within a restrained geometry budget');assert(meshes<250);
assert(roadworks.metadata.workerCount>=roadZones.length*2+footZones.length);assert(roadworks.metadata.coneCount>=roadZones.length*16+footZones.length*10);
function local(zone,point){const dx=point.x-zone.center.x,dz=point.z-zone.center.z,c=Math.cos(zone.yaw),s=Math.sin(zone.yaw);return{x:c*dx-s*dz,z:s*dx+c*dz};}
function inside(point,ring){let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a={x:ring[i][0],z:-ring[i][1]},b={x:ring[j][0],z:-ring[j][1]};if((a.z>point.z)!==(b.z>point.z)&&point.x<(b.x-a.x)*(point.z-a.z)/(b.z-a.z)+a.x)yes=!yes;}return yes;}
function distance(point,a,b){const x=b[0]-a[0],z=-(b[1]-a[1]),t=Math.max(0,Math.min(1,((point.x-a[0])*x+(point.z+a[1])*z)/(x*x+z*z||1)));return Math.hypot(point.x-a[0]-x*t,point.z+a[1]-z*t);}
const paved=data.features.roads.filter(road=>!['footway','path','cycleway','steps','pedestrian','track','service'].includes(road.tags.highway));
const bridges=paved.filter(road=>road.tags.bridge&&road.tags.bridge!=='no');
for(let index=0;index<zones.length;index++){
 const zone=zones[index];assert(zone.distance>50&&zone.end<data.route.length);assert(zone.simulated);assert.equal(zone.playerLaneObstructed,false);assert.equal(zone.speedLimit,4.5);
 if(index)assert(zone.distance>=zones[index-1].distance,'published sites stay ordered along the route');
 if(zone.surface==='road'){const i=roadZones.findIndex(z=>z.id===zone.id);if(i)assert(zone.distance-roadZones[i-1].distance>=390,'road construction remains distributed');}
 const halfWidth=zone.surface==='mapped-sidewalk'?.32:1.74,halfLength=zone.surface==='mapped-sidewalk'?4.5:18;
 assert(data.route.stops.every(stop=>Math.abs(stop.distance-zone.distance)>58),'stops remain unobstructed');
 assert(zone.busClearanceMeters>=1.3,'bus width plus a further lateral margin is clear');
 for(let at=zone.distance-26;at<=zone.distance+26;at+=.25){const bus=world.sampleRoute(at),p=local(zone,bus),separation=Math.hypot(Math.max(0,Math.abs(p.x)-halfWidth),Math.max(0,Math.abs(p.z)-halfLength))-1.275;assert(separation>1.27,'dense sampling preserves clearance of the 2.55m bus');}
 const sourcePolygons=data.features.buildings.concat(data.features.areas.filter(area=>zone.surface==='mapped-sidewalk'?area.kind==='water':['water','park'].includes(area.kind)));
 const allowedPaving=zone.surface==='mapped-sidewalk'?data.features.roads.filter(road=>road.id===zone.mappedWalkwayId):paved;
 assert(allowedPaving.length,'mapped construction surface is inspectable');
 const patch=roadworks.group.children[index];patch.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(patch);
 assert(bounds.min.x>=zone.bounds.minX-.02&&bounds.max.x<=zone.bounds.maxX+.02&&bounds.min.z>=zone.bounds.minZ-.02&&bounds.max.z<=zone.bounds.maxZ+.02,'published bounds contain cones, signs, machine and workers');
 for(let x=-halfWidth;x<=halfWidth+.001;x+=halfWidth/4)for(let z=-halfLength;z<=halfLength+.01;z+=halfLength/12){const p={x:zone.center.x+Math.cos(zone.yaw)*x+Math.sin(zone.yaw)*z,z:zone.center.z-Math.sin(zone.yaw)*x+Math.cos(zone.yaw)*z};assert(sourcePolygons.every(feature=>!inside(p,feature.rings[0])||feature.rings.slice(1).some(ring=>inside(p,ring))),'site avoids mapped building, park and water interiors');assert(allowedPaving.some(road=>!(road.tags.bridge&&road.tags.bridge!=='no')&&road.points.some((b,i)=>i&&distance(p,road.points[i-1],b)<(road.width||road.tags.renderWidth||6.5)/2)),'site footprint stays on its mapped road or sidewalk paving');assert(bridges.every(road=>road.points.every((b,i)=>!i||distance(p,road.points[i-1],b)>(road.width||9.75)/2+5.8)),'no bridge construction is invented');}
}
const snapshot=()=>{const values=[];roadworks.group.traverse(object=>values.push(object.position.toArray().concat(object.rotation.toArray().slice(0,3))));return JSON.stringify(values);};
roadworks.update(.1,{travel:zones[0].distance});const moving=snapshot();roadworks.update(0,{travel:zones[0].distance});assert.equal(snapshot(),moving,'zero dt freezes the machinery and workers');roadworks.update(2,{travel:zones[0].distance,paused:true});assert.equal(snapshot(),moving,'pause freezes the machinery and workers');roadworks.update(.1,{travel:zones[0].distance});assert.notEqual(snapshot(),moving,'normal time advances small machinery and arm motions');
roadworks.update(0,{pose:{x:1e8,z:1e8}});assert(roadworks.group.children.every(group=>!group.visible),'distant maintenance groups are culled');
assert.equal(JSON.stringify(data),original,'placement does not mutate the geographic snapshot');
zones[0].center.x=1e9;assert(roadworks.getZones()[0].center.x!==1e9,'public zones are detached snapshots');
let disposed=0;roadworks.group.traverse(object=>{if(object.isMesh)object.geometry.addEventListener('dispose',()=>disposed++);});roadworks.dispose();roadworks.dispose();assert(disposed>0);assert.equal(roadworks.group.visible,false);world.dispose();
console.log(JSON.stringify({result:'PASS',zones:roadworks.getZones().map(zone=>({distance:zone.distance,clearance:+zone.busClearanceMeters.toFixed(2)})),meshes,triangles,checks:['mapped paved site placement','no park, water, bridge or building overlap','2.55m bus plus lateral safety margin','distributed sites and stop clearance','full object bounds','finite batched geometry','zero-dt and pause freeze','small worker/machinery motion','distance culling and disposal'],limitation:'Construction is fictional scenery; GPU appearance and readable signs still need browser verification.'},null,2));
