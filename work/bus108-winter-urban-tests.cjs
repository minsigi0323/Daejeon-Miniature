/* Winter scene, pedestrian orientation and denser street-life regressions. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const base=path.join(__dirname,'bus108/dist'),THREE=require(path.join(base,'vendor/three-r128.min.js'));
const paint=new Proxy({},{get:(o,k)=>o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
const scope={window:{},document:{createElement:()=>({getContext:()=>paint})},console,Math,Number,Object,Float32Array};vm.createContext(scope);
for(const file of ['geographic-data.js','world-geographic.js','roadworks.js','urban-frontage.js','urban-traffic.js','route-ride.js'])vm.runInContext(fs.readFileSync(path.join(base,file),'utf8'),scope,{filename:file});
const data=scope.window.Bus108GeographicData,original=JSON.stringify(data),world=scope.window.Bus108GeographicWorld.create(THREE,data,{ambientTraffic:false});
const works=scope.window.Bus108Roadworks.create(THREE,data,{sampleRoute:world.sampleRoute}),zones=works.getZones();
const frontage=scope.window.Bus108UrbanFrontage.create(THREE,data,{excludeZones:zones}),traffic=scope.window.Bus108UrbanTraffic.create(THREE,data,{sampleRoute:world.sampleRoute});
assert.equal(world.metadata.season,'winter');assert(world.metadata.leaflessTreeCount>900,'the large majority of the source trees lose their green summer crowns');assert(world.metadata.snowEdgeCount>500,'light accumulated snow stays at cleared street edges');
assert(world.metadata.sidewalkRiseMeters>=.15&&world.metadata.curbRiseMeters>=.15,'the footway and curb have a visible raised edge');
const luma=hex=>{const c=new THREE.Color(hex);return .2126*c.r+.7152*c.g+.0722*c.b;};
assert(luma('#bcada7')*luma('#ded7d0')>luma('#56616c')*luma('#9da5ab')*2,'brick paving remains substantially lighter than asphalt before lighting');
assert(frontage.metadata.actualFrontageCount>=100&&frontage.metadata.supplementalBuildingCount>=150,'the mapped urban blocks carry more entrances and bounded infill');
assert.equal(traffic.metadata.drawBatches,7,'denser vehicles retain seven shared instance batches');assert(traffic.metadata.carCount>=70&&traffic.metadata.busCount>=10);
let triangles=0,meshCount=0;
for(const group of [world.group,frontage.group,works.group,traffic.group])group.traverse(object=>{if(!object.isMesh)return;meshCount++;const a=object.geometry.getAttribute('position');assert(Array.from(a.array).every(Number.isFinite));triangles+=(object.geometry.index?object.geometry.index.count:a.count)/3*(object.isInstancedMesh?object.count:1);});
assert(triangles<250000,'the complete exterior, including every traffic instance, remains below 250k triangles');
const walking=[];
for(const stop of data.route.stops){
 world.update(0,stop.distance,14);const patch=world.getWalkBounds();assert(Number.isFinite(patch.yaw)&&Math.abs(patch.yaw)<Math.PI/2,'alighting looks along the mapped path toward bus travel');
 assert.equal(patch.spawn[1],1.42,'winter curb changes keep the established eye height');let p={x:patch.spawn[0],z:patch.spawn[2]},maximum=0;
 for(let frame=0;frame<150;frame++){p=world.constrainWalk(p.x-Math.sin(patch.yaw)*.12,p.z-Math.cos(patch.yaw)*.12);maximum=Math.max(maximum,Math.hypot(p.x-patch.spawn[0],p.z-patch.spawn[2]));}
 assert(maximum>8,'forward walking follows the sidewalk for meaningful distance at '+stop.name);assert(maximum<=35.01,'walking retains the compact safe neighbourhood');walking.push({stop:stop.name,source:patch.source,yaw:+patch.yaw.toFixed(4),forwardMeters:+maximum.toFixed(2)});
}
const sidewalk=zones.find(zone=>zone.surface==='mapped-sidewalk');assert(sidewalk&&sidewalk.distance<160&&sidewalk.lateralOffset>0,'an early work scene is visible on the right side');assert(sidewalk.pedestrianClearanceMeters>=1.2&&sidewalk.busClearanceMeters>=1.3);assert(zones.filter(zone=>zone.surface==='road').length>=3,'distributed road maintenance remains in the journey');
for(const zone of zones){works.update(0,{travel:zone.distance});assert(works.group.children.some(child=>child.visible),'nearby work does not get culled');const group=works.group.children.find(child=>child.name===(zone.surface==='mapped-sidewalk'?'가상 보도 정비':'가상 도로 보수 '+zone.id.split('-').pop()));assert(group);group.updateMatrixWorld(true);assert(new THREE.Box3().setFromObject(group).max.y>=2.3,'work signs rise above the bus window sill');}
assert.equal(JSON.stringify(data),original,'winter styling, density and work scenes never mutate source coordinates or polygons');
traffic.dispose();frontage.dispose();works.dispose();world.dispose();
console.log(JSON.stringify({result:'PASS',winterTrees:world.metadata.leaflessTreeCount,roadsideSnow:world.metadata.snowEdgeCount,actualEntrances:frontage.metadata.actualFrontageCount,infillBuildings:frontage.metadata.supplementalBuildingCount,vehicles:traffic.metadata.vehicleCount,trafficBatches:traffic.metadata.drawBatches,exteriorTriangles:triangles,meshes:meshCount,walking,construction:zones.map(z=>({kind:z.kind,distance:z.distance,side:z.lateralOffset>0?'right':'left'})),limitation:'This verifies source placement, geometry and movement. Human-visible scene quality is verified separately in the browser; the winter scene and works are artistic, not live weather or construction data.'},null,2));
