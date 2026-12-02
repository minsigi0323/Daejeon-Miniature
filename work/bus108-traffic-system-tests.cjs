/* Independent rendered-pavement and legal-direction audit for both complete
 * directions. This deliberately tests visible sidewalk triangles as well as
 * numeric road buffers: the earlier buffer-only check missed the user's bug. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const base=path.join(__dirname,'bus108/dist'),THREE=require(path.join(base,'vendor/three-r128.min.js'));
const paint=new Proxy({},{get:(o,k)=>k==='measureText'?()=>({width:90}):o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
const scope={window:{},document:{createElement:()=>({getContext:()=>paint})},console,Math,Number,Object,Float32Array};vm.createContext(scope);
for(const n of ['geographic-data.js','world-geographic.js','urban-traffic.js'])vm.runInContext(fs.readFileSync(path.join(base,n),'utf8'),scope,{filename:n});
const original=scope.window.Bus108GeographicData;
function nearest(p,road){let best={distance:Infinity};for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i],dx=b[0]-a[0],dz=-(b[1]-a[1]),length=Math.hypot(dx,dz),t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z+a[1])*dz)/(length*length)));const x=a[0]+t*dx,z=-a[1]+t*dz,d=Math.hypot(p.x-x,p.z-z);if(d<best.distance)best={x,z,distance:d,dx:dx/length,dz:dz/length,lateral:(p.x-x)*-dz/length+(p.z-z)*dx/length};}return best;}
const report=[];
for(const direction of original.route.directions||[original.route]){
 const start=Date.now(),data={...original,route:{...original.route,...direction}},world=scope.window.Bus108GeographicWorld.create(THREE,data,{ambientTraffic:false}),byId=new Map(data.features.roads.map(r=>[r.id,r]));
 const traffic=scope.window.Bus108UrbanTraffic.create(THREE,data,{sampleRoute:world.sampleRoute}),paths=[];
 world.group.rotation.set(0,0,0);world.geographicRoot.position.set(0,0,0);world.group.updateMatrixWorld(true);world.geographicRoot.traverse(o=>{if(o.isMesh&&o.material.color?.getHexString()==='bcada7')paths.push(o);});
 const ray=new THREE.Raycaster(),sidewalk=[],wrongFlow=[],wrongSide=[],noRoad=[],straightSamples=[];
 for(let at=0;at<data.route.length;at+=10){const p=world.sampleRoute(at),r=byId.get(p.matchedRoadId);assert([p.x,p.z,p.yaw,p.speedLimit].every(Number.isFinite));if(!r){noRoad.push(at);continue;}
  const before=world.sampleRoute(Math.max(0,at-6)),after=world.sampleRoute(Math.min(data.route.length,at+6)),q=nearest(p,r),dot=-Math.sin(p.yaw)*q.dx-Math.cos(p.yaw)*q.dz,oneway=String(r.tags?.oneway),stable=before.matchedRoadId===p.matchedRoadId&&after.matchedRoadId===p.matchedRoadId&&Math.abs(dot)>.85;
  if(stable){straightSamples.push(at);if((/^(yes|1|true)$/.test(oneway)&&dot<0)||(oneway==='-1'&&dot>0))wrongFlow.push({at,id:r.id,dot});if(!/^(yes|1|true|-1)$/.test(oneway)&&Number(r.width)>=5.8&&q.lateral*Math.sign(dot)<-.1)wrongSide.push({at,id:r.id,lateral:q.lateral,dot});}
  ray.set(new THREE.Vector3(p.x,.3,p.z),new THREE.Vector3(0,-1,0));ray.far=.5;if(ray.intersectObjects(paths,false).length)sidewalk.push({at,id:r.id});
 }
 const badWalk=[];for(const stop of data.route.stops){world.update(0,stop.distance,14);const p=world.sampleRoute(stop.distance),area=world.getWalkBounds(),x=p.x+Math.cos(p.yaw)*area.spawn[0]+Math.sin(p.yaw)*area.spawn[2],z=p.z-Math.sin(p.yaw)*area.spawn[0]+Math.cos(p.yaw)*area.spawn[2];if(!world.isWalkablePoint({x,z}))badWalk.push(stop.name);}
 const ambientWrong=[],positions=[];
 for(let frame=0;frame<1800;frame++){const at=Math.min(data.route.length,frame*.1*6),p=world.sampleRoute(at);traffic.update(.1,{pose:p,travel:at,playerSpeed:6});if(frame%10)continue;for(const v of traffic.getState().vehicles){assert([v.x,v.y,v.z,v.yaw,v.sourceHeading,v.speed,v.laneOffset].every(Number.isFinite));assert(v.speed>=0);if(v.onTurn)continue;const r=byId.get(v.roadId);const directionDot=Math.cos(v.yaw-v.sourceHeading);if(directionDot<.7)ambientWrong.push({kind:'source-flow',v});if(!/^(yes|1|true|-1)$/.test(String(r.tags?.oneway))&&r.width>=5.8&&v.laneOffset<-.1)ambientWrong.push({kind:'wrong-half',v});if(v.recycled)assert(v.lastRecycleCameraDistance>160);}positions.push(traffic.getState().nearbyVehicles);}
 const final=traffic.getState(),entry={direction:direction.id||'selected',meters:data.route.length,stops:data.route.stops.length,seconds:(Date.now()-start)/1000,straightSamples:straightSamples.length,missingRoad:noRoad.length,renderedSidewalkAtBusCenter:sidewalk.length,wrongFlow:wrongFlow.length,wrongSide:wrongSide.length,badWalk,ambientWrong:ambientWrong.length,activeVehicles:final.activeVehicleCount,nearbyVehicleRange:[Math.min(...positions),Math.max(...positions)],examples:{sidewalk:sidewalk.slice(0,5),wrongFlow:wrongFlow.slice(0,5),wrongSide:wrongSide.slice(0,5),missingRoad:noRoad.slice(0,5),ambient:ambientWrong.slice(0,2)}};report.push(entry);console.log(JSON.stringify(entry));
 assert.equal(sidewalk.length,0,'rendered sidewalk must not cover the bus driving centre');assert.equal(wrongFlow.length,0,'bus respects oneway source flow on straight segments');assert.equal(wrongSide.length,0,'bus uses right-hand half on two-way streets');assert.equal(ambientWrong.length,0,'ambient actors obey their directed source edges');assert.equal(badWalk.length,0,'every stop has a safe alighting spawn');assert.equal(noRoad.length,0,'full route has no unmapped driving fallback');
 traffic.dispose();world.dispose();
}
fs.writeFileSync(path.join(__dirname,'traffic-audit/full-system-report.json'),JSON.stringify(report,null,2));console.log('PASS actual-road traffic system: both complete directions, rendered surfaces, legal lanes and safe alighting.');
