/* Independent scenery placement checks against actual source polygons. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const base=path.join(__dirname,'bus108/dist'),THREE=require(path.join(base,'vendor/three-r128.min.js'));
const paint=new Proxy({},{get:(target,key)=>target[key]||(()=>{}),set:(target,key,value)=>(target[key]=value,true)});
const scope={window:{},document:{createElement:()=>({getContext:()=>paint})},console,Math,Number,Object,Float32Array};vm.createContext(scope);
for(const name of ['geographic-data.js','urban-frontage.js'])vm.runInContext(fs.readFileSync(path.join(base,name),'utf8'),scope,{filename:name});
const data=scope.window.Bus108GeographicData,original=JSON.stringify(data),start=performance.now(),create=options=>scope.window.Bus108UrbanFrontage.create(THREE,data,options);
const world=create({}),state=world.getState();
assert(state.buildings.length>=120&&state.buildings.length<=170,'substantial but bounded urban infill');
assert(world.metadata.actualFrontageCount>=100,'original near-street buildings receive readable entrances');
assert(state.buildings.every(b=>b.interpreted&&b.distanceToRoute<221));
assert.equal(JSON.stringify(data),original,'source coordinates, source heights and original footprints remain unchanged');
let triangles=0,meshes=0;
world.group.traverse(object=>{if(!object.isMesh)return;meshes++;const positions=object.geometry.getAttribute('position');for(const n of positions.array)assert(Number.isFinite(n));triangles+=(object.geometry.index?object.geometry.index.count:positions.count)/3;});
assert(triangles<45000,'frontages and supplementary buildings stay in the shared geometry budget');
assert(meshes<300,'material/chunk batching bounds added draw calls');
world.update(0,{pose:{x:0,z:0},hour:17});const frozen=world.group.children.map(c=>c.visible);world.update(0,{pose:{x:0,z:0},hour:17});assert.deepEqual(world.group.children.map(c=>c.visible),frozen);
const selected=state.buildings[0].point,zone={id:'qa-construction',bounds:{minX:selected[0]-18,maxX:selected[0]+18,minZ:-selected[1]-18,maxZ:-selected[1]+18}};
const excluded=create({excludeZones:[zone]}),excludedState=excluded.getState();
const python=String.raw`
import json,sys
from shapely.geometry import Polygon,LineString,box
d=json.load(sys.stdin);data=d['data'];generated=d['generated'];excluded=d['excluded'];z=d['zone']['bounds']
def polygon(rings):return Polygon(rings[0],rings[1:])
urban={a['id']:polygon(a['rings']) for a in data['features']['areas'] if a['tags'].get('landuse') in ['residential','commercial','retail']}
protected=[polygon(a['rings']) for a in data['features']['areas'] if a['kind']!='urban' and a['tags'].get('landuse') not in ['residential','commercial','retail','industrial','religious','farmyard']]
old=[polygon(b['rings']) for b in data['features']['buildings']]
roads=[]
for r in data['features']['roads']:
 t=r.get('tags',{});ped=t.get('highway') in ['footway','path','cycleway','pedestrian','steps','corridor'];width=float(r.get('width') or t.get('renderWidth') or (2 if ped else 6));roads.append((LineString(r['points']),width/2+(1 if ped else 2.4)))
polys=[Polygon(b['ring']) for b in generated['buildings']]
for b,p in zip(generated['buildings'],polys):
 assert p.is_valid and urban[b['sourceUrbanId']].covers(p),'infill stays wholly inside mapped urban land'
 assert not any(p.intersection(q).area>1e-5 for q in old),'infill must not overlap actual footprints'
 assert not any(p.intersection(q).area>1e-5 for q in protected),'infill must not occupy park/grass/water/other protected ground'
 assert all(p.distance(line)>=radius+.149 for line,radius in roads),'infill avoids road and footpath buffers'
for i,p in enumerate(polys):assert not any(p.intersection(q).area>1e-5 for q in polys[i+1:]),'infill buildings do not overlap'
zone=box(z['minX']-2,-z['maxZ']-2,z['maxX']+2,-z['minZ']+2)
assert all(not Polygon(b['ring']).intersects(zone) for b in excluded['buildings']),'construction safety zone kept clear'
print(json.dumps({'placement':'PASS','infill':len(polys),'actualSourceBuildings':len(old),'protectedPolygons':len(protected),'roadsAndPaths':len(roads),'constructionExclusion':'PASS'}))
`;
const validation=execFileSync('python3',['-c',python],{input:JSON.stringify({data,generated:state,excluded:excludedState,zone}),encoding:'utf8',env:{...process.env,PYTHONPATH:path.join(__dirname,'realcity-data/geography/vendor')},maxBuffer:1024*1024});
const report=JSON.parse(validation);
excluded.dispose();world.dispose();world.dispose();assert(world.getState().disposed);assert.equal(JSON.stringify(data),original);
console.log(JSON.stringify({result:'PASS',createAndValidateMilliseconds:Math.round(performance.now()-start),actualFrontages:world.metadata.actualFrontageCount,supplementalBuildings:state.buildings.length,meshes,triangles,...report,limitation:'Shop labels, infill architecture and roof equipment are interpreted scenery; browser visibility is checked separately.'},null,2));
