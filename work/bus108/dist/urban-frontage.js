/* Street-level frontage and explicitly interpreted infill inside mapped urban land.
 * The original footprints, streets, parks and source heights are never changed.
 * Shop labels and supplemental buildings are scenery, not real business listings.
 */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    const group = new THREE.Group(); group.name = '도시의 상가와 건물 · 해석 보완';
    const resources = { geometry: new Set(), materials: new Set(), textures: new Set() };
    const chunks = new Map(), batches = new Map(), descriptors = [], frontages = [];
    const CHUNK=360;
    const metadata = { actualFrontageCount: 0, supplementalBuildingCount: 0, rooftopDetails: 0, winterRoofDetails: 0, source: 'Mapped urban land-use boundaries and original footprints', interpreted: true, note: 'Infill volumes, shop labels, entrance appearances, light roof snow and roof equipment are artistic interpretation; no real business, live weather or current opening information is asserted.' };
    const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
    const tags = f => f.tags || f.properties || {};
    const toXZ = p => ({x:p[0],z:-p[1]});
    const route = data.route.points;
    function hash(value) { let h=2166136261;for(const c of String(value)){h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;}return h; }
    function inside(p,ring) { let value=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])value=!value;}return value; }
    function inPolygon(p,rings){return inside(p,rings[0])&&!rings.slice(1).some(r=>inside(p,r));}
    function bounds(ring){return ring.reduce((b,p)=>({minX:Math.min(b.minX,p[0]),maxX:Math.max(b.maxX,p[0]),minY:Math.min(b.minY,p[1]),maxY:Math.max(b.maxY,p[1])}),{minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity});}
    function overlaps(a,b,pad){pad=pad||0;return a.minX<=b.maxX+pad&&a.maxX>=b.minX-pad&&a.minY<=b.maxY+pad&&a.maxY>=b.minY-pad;}
    function closest(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);return {point:[a[0]+dx*t,a[1]+dy*t],distance:Math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dy*t),t};}
    function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
    function intersects(a,b,c,d){const e=1e-7,ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);return ((ab1>e&&ab2< -e)||(ab1< -e&&ab2>e))&&((cd1>e&&cd2< -e)||(cd1< -e&&cd2>e));}
    function polygonOverlap(rect,rings){if(rect.some(p=>inPolygon(p,rings))||rings[0].some(p=>inside(p,rect)))return true;for(const ring of rings)for(let i=1;i<ring.length;i++)for(let j=0;j<rect.length;j++)if(intersects(rect[j],rect[(j+1)%rect.length],ring[i-1],ring[i]))return true;return false;}
    function segmentDistanceToRect(segment,rect){
      if(inside(segment.a,rect)||inside(segment.b,rect))return 0;
      let result=Infinity;for(let i=0;i<rect.length;i++){const a=rect[i],b=rect[(i+1)%rect.length];if(intersects(a,b,segment.a,segment.b))return 0;result=Math.min(result,closest(a,segment.a,segment.b).distance,closest(b,segment.a,segment.b).distance,closest(segment.a,a,b).distance,closest(segment.b,a,b).distance);}return result;
    }
    function routeDistance(point){let best=Infinity;for(let i=1;i<route.length;i++)best=Math.min(best,closest(point,route[i-1],route[i]).distance);return best;}
    const buildings = (data.features.buildings||[]).map(b=>({feature:b,rings:b.rings,bounds:bounds(b.rings[0])}));
    const urban = (data.features.areas||[]).filter(a=>['residential','commercial','retail'].includes(tags(a).landuse)).map(a=>({id:a.id,rings:a.rings,bounds:bounds(a.rings[0]),landuse:tags(a).landuse}));
    const protectedAreas = (data.features.areas||[]).filter(a=>!['urban'].includes(a.kind)&&!['residential','commercial','retail','industrial','religious','farmyard'].includes(tags(a).landuse)).map(a=>({rings:a.rings,bounds:bounds(a.rings[0])}));
    const roadSegments = [], motorSegments = [];
    for(const road of data.features.roads||[]){const t=tags(road);const pedestrian=['footway','path','cycleway','pedestrian','steps','corridor'].includes(t.highway);const width=Number(road.width||t.renderWidth)|| (pedestrian?2:6);for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(length<.1)continue;const item={a,b,length,width,radius:width/2+(pedestrian?1:2.4),road,id:road.id,pedestrian,bounds:bounds([a,b])};roadSegments.push(item);if(!pedestrian&&!['track','elevator'].includes(t.highway)&&t.tunnel!=='yes'&&Number(t.layer||0)>=0)motorSegments.push(item);}}
    // Small grid queries keep collision tests bounded while considering exact shapes.
    const grid = new Map(), CELL=40;
    function insert(kind,item,box,pad){pad=pad||0;const entry={kind,item};for(let x=Math.floor((box.minX-pad)/CELL);x<=Math.floor((box.maxX+pad)/CELL);x++)for(let y=Math.floor((box.minY-pad)/CELL);y<=Math.floor((box.maxY+pad)/CELL);y++){const k=x+','+y;if(!grid.has(k))grid.set(k,[]);grid.get(k).push(entry);}}
    function nearby(box){const found=new Set();for(let x=Math.floor(box.minX/CELL);x<=Math.floor(box.maxX/CELL);x++)for(let y=Math.floor(box.minY/CELL);y<=Math.floor(box.maxY/CELL);y++)for(const entry of grid.get(x+','+y)||[])found.add(entry);return [...found];}
    for(const item of buildings)insert('building',item,item.bounds,2);
    for(const item of protectedAreas)insert('protected',item,item.bounds);
    for(const item of roadSegments)insert('road',item,item.bounds,item.radius);
    const exclude = (options.excludeZones||[]).map(z=>({minX:z.bounds.minX-2,maxX:z.bounds.maxX+2,minY:-z.bounds.maxZ-2,maxY:-z.bounds.minZ+2}));
    function excluded(box){return exclude.some(zone=>overlaps(box,zone));}
    function permissible(rect,container){
      const box=bounds(rect);if(excluded(box)||!rect.every(p=>inPolygon(p,container.rings)))return false;
      for(const ring of container.rings)for(let i=1;i<ring.length;i++)for(let j=0;j<rect.length;j++)if(intersects(rect[j],rect[(j+1)%rect.length],ring[i-1],ring[i]))return false;
      for(const entry of nearby(box)){const item=entry.item;
        if(entry.kind==='road'){if(segmentDistanceToRect(item,rect)<item.radius+.15)return false;}
        else if(overlaps(box,item.bounds,entry.kind==='building'?1.1:0)&&polygonOverlap(rect,item.rings))return false;
      }
      for(const prior of descriptors)if(overlaps(box,prior.bounds,2)&&polygonOverlap(rect,[prior.ring]))return false;
      return true;
    }
    const palettes=[['#b8b3a4','#425b68'],['#d1b6a1','#647986'],['#a5afb0','#43555a'],['#c6c3b4','#718582'],['#b4a3a1','#526571'],['#d0c7b0','#4c6571']];
    function texture(width,height,draw){const c=document.createElement('canvas');c.width=width;c.height=height;draw(c.getContext('2d'),width,height);const map=new THREE.CanvasTexture(c);map.magFilter=THREE.NearestFilter;map.minFilter=THREE.LinearMipmapLinearFilter;resources.textures.add(map);return map;}
    function material(color,extra){const m=new THREE.MeshLambertMaterial(Object.assign({color},extra));resources.materials.add(m);return m;}
    const roofMat=material('#d4dbdc'),concrete=material('#92958e'),glassMat=material('#526d74'),trimMat=material('#e0d9c5'),darkMat=material('#33474d'),snowMat=material('#e0e6e7');
    const facadeMats=palettes.map(([base,windowColor],index)=>{const map=texture(64,64,c=>{c.fillStyle=base;c.fillRect(0,0,64,64);c.fillStyle=index%2?'#8d948e':'#a7aaa0';c.fillRect(0,61,64,3);c.fillStyle=windowColor;const margin=index%3===0?8:13;c.fillRect(margin,10,64-margin*2,42);c.fillStyle='#b4c3bd';c.fillRect(margin+2,12,7,38);c.fillStyle=base;c.fillRect(31,10,2,42);if(index%2)c.fillRect(margin,31,64-margin*2,2);});map.wrapS=map.wrapT=THREE.RepeatWrapping;return material('#ffffff',{map});});
    const labels=['카페','약국','분식','문구','세탁','안경','사진','서점','입구','주거동','연구동'];
    const signColors=['#536f65','#456d68','#a0644b','#486a86','#77735f','#4f677d','#6b5d71','#6c7960','#4c626c','#687472','#5e737a'];
    const shopMats=labels.map((label,index)=>material('#ffffff',{map:texture(256,128,c=>{
      c.fillStyle='#d6cbb5';c.fillRect(0,0,256,128);c.fillStyle=signColors[index];c.fillRect(0,0,256,34);c.fillStyle='#f4ead1';c.textAlign='center';c.font='bold 23px sans-serif';c.fillText(label,128,26);
      c.fillStyle='#526e76';c.fillRect(6,39,153,83);c.fillRect(170,39,79,83);c.fillStyle='#abc0b8';c.fillRect(9,42,10,75);c.fillRect(174,42,7,74);c.fillStyle='#a5b3a9';c.fillRect(81,39,3,83);c.fillRect(211,39,3,83);c.fillStyle='#e9ddc1';c.fillRect(241,81,3,8);c.fillStyle='#adab9c';c.fillRect(0,123,256,5);if(index%3===0){c.fillStyle='#d0b283';c.fillRect(29,81,48,25);}
    })}));
    const awningMats=signColors.slice(0,8).map(c=>material(c));
    function batch(geometry,mat,center){const key=Math.floor(center[0]/CHUNK)+','+Math.floor(-center[1]/CHUNK),id=key+':'+mat.id;if(!batches.has(id))batches.set(id,{key,mat,parts:[]});batches.get(id).parts.push(geometry.index?geometry.toNonIndexed():geometry);if(geometry.index)geometry.dispose();}
    const unitBox=new THREE.BoxGeometry(1,1,1);resources.geometry.add(unitBox);
    function box(mat,p,y,w,h,d,yaw){const mesh=new THREE.Mesh(unitBox,mat);mesh.position.set(p[0],y,-p[1]);mesh.scale.set(w,h,d);mesh.rotation.y=yaw||0;mesh.updateMatrix();batch(unitBox.clone().applyMatrix4(mesh.matrix),mat,p);}
    function frontage(p,normal,width,height,labelIndex,id){
      const yaw=Math.atan2(normal[0],-normal[1]),z=-p[1],at=[p[0]+normal[0]*.07,p[1]+normal[1]*.07];
      const front=new THREE.PlaneGeometry(width,height);front.rotateY(yaw);front.translate(at[0],height/2-.025,-at[1]);batch(front,shopMats[labelIndex],at);
      const canopy=[p[0]+normal[0]*.45,p[1]+normal[1]*.45];box(awningMats[hash(id)%awningMats.length],canopy,height-.16,width+.22,.15,.85,yaw);
      box(trimMat,p,.08,width+.30,.16,.55,yaw);
      frontages.push({id,point:p.slice(),normal:normal.slice(),width,height,label:labels[labelIndex],interpreted:true});
    }
    // Add entrances to original facades closest to a motor street. Known branded
    // premises receive only a neutral entrance, never an invented new business.
    for(const building of buildings){const feature=building.feature,t=tags(feature),ring=building.rings[0],h=Number(feature.height||t.renderHeight)||9;
      if(h<4.5||t.building==='greenhouse'||t.building==='shed'||t.building==='roof')continue;
      const center=ring.reduce((v,p)=>[v[0]+p[0]/ring.length,v[1]+p[1]/ring.length],[0,0]);if(routeDistance(center)>220||excluded(building.bounds))continue;
      let best=null;
      for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],edge=Math.hypot(b[0]-a[0],b[1]-a[1]);if(edge<6)continue;const point=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        for(const road of motorSegments){if(!overlaps(bounds([point]),road.bounds,70))continue;const near=closest(point,road.a,road.b);if(near.distance<road.width/2+1||near.distance>70)continue;const perpendicular=[-(b[1]-a[1])/edge,(b[0]-a[0])/edge],sign=perpendicular[0]*(near.point[0]-point[0])+perpendicular[1]*(near.point[1]-point[1])>=0?1:-1,direction=[perpendicular[0]*sign,perpendicular[1]*sign];if(inPolygon([point[0]+direction[0]*.3,point[1]+direction[1]*.3],building.rings))continue;
          const score=near.distance-road.width/2;if(!best||score<best.score)best={point,direction,edge,score};
        }
      }
      if(!best)continue;
      const branded=t.brand||t.shop||t['brand:ko'];const label=branded?8:['university','school','college'].includes(t.building)?10:['apartments','residential','dormitory'].includes(t.building)?9:hash(feature.id)%8;
      const width=Math.min(best.edge*.76,branded?14:12),height=Math.min(3.35,h-.5);
      frontage(best.point,best.direction,width,height,label,feature.id);metadata.actualFrontageCount++;
      if(h>=8&&h<30&&[[-1.35,-.9],[-1.35,.9],[1.35,-.9],[1.35,.9]].every(p=>inPolygon([center[0]+p[0],center[1]+p[1]],building.rings))){box(concrete,center,h+.30,2.7,.6,1.8,0);box(darkMat,[center[0]+.15,center[1]],h+.63,1.7,.12,1.0,0);metadata.rooftopDetails++;}
    }
    // Supplemental volumes are limited to actual urban polygons and never fill
    // parkland simply to make the image busier. Their locations remain inspectable.
    const candidateSegments=motorSegments.filter(s=>s.length>=14&&routeDistance([(s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2])<205).sort((a,b)=>routeDistance(a.a)-routeDistance(b.a)||hash(a.id)-hash(b.id));
    outer:for(const road of candidateSegments){const tangent=[(road.b[0]-road.a[0])/road.length,(road.b[1]-road.a[1])/road.length],normal=[-tangent[1],tangent[0]];
      for(let along=8+(hash(road.id)%7);along<road.length-7;along+=13){for(const side of [-1,1]){
        if(descriptors.length>=170)break outer;const seed=hash(road.id+':'+Math.floor(along)+':'+side),w=6.4+(seed%5)*1.15,d=7.5+(seed%4)*1.5,h=9+(seed%8)*3;
        const street=[road.a[0]+tangent[0]*along,road.a[1]+tangent[1]*along],offset=road.width/2+4.0+d/2,center=[street[0]+normal[0]*side*offset,street[1]+normal[1]*side*offset];if(routeDistance(center)>220)continue;
        const container=urban.find(a=>overlaps(a.bounds,bounds([center]))&&inPolygon(center,a.rings));if(!container)continue;
        const rect=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[center[0]+tangent[0]*a*w/2+normal[0]*b*d/2,center[1]+tangent[1]*a*w/2+normal[1]*b*d/2]);if(!permissible(rect,container))continue;
        const descriptor={id:'interpreted-infill-'+descriptors.length,sourceUrbanId:container.id,landuse:container.landuse,ring:rect,point:center,width:w,depth:d,height:h,bounds:bounds(rect),distanceToRoute:routeDistance(center),interpreted:true};descriptors.push(descriptor);
        const shape=new THREE.Shape(rect.map(p=>new THREE.Vector2(p[0],p[1]))),geometry=new THREE.ExtrudeGeometry(shape,{depth:h,bevelEnabled:false,steps:1,UVGenerator:{generateTopUV:(g,v,a,b,c)=>[a,b,c].map(i=>new THREE.Vector2(v[i*3]/8,v[i*3+1]/8)),generateSideWallUV:(g,v,a,b,c,e)=>{const useX=Math.abs(v[a*3]-v[b*3])>Math.abs(v[a*3+1]-v[b*3+1]);return[a,b,c,e].map(i=>new THREE.Vector2(v[i*3+(useX?0:1)]/3.4,v[i*3+2]/3));}}});
        geometry.rotateX(-Math.PI/2);geometry.translate(0,-.08,0);
        for(const part of geometry.groups){const sliced=new THREE.BufferGeometry();for(const attribute of ['position','normal','uv']){const source=geometry.getAttribute(attribute);sliced.setAttribute(attribute,new THREE.BufferAttribute(source.array.slice(part.start*source.itemSize,(part.start+part.count)*source.itemSize),source.itemSize));}batch(sliced,part.materialIndex===0?roofMat:facadeMats[seed%facadeMats.length],center);}geometry.dispose();
        const frontNormal=[-normal[0]*side,-normal[1]*side],front=[center[0]+frontNormal[0]*d/2,center[1]+frontNormal[1]*d/2];frontage(front,frontNormal,w*.88,3.15,container.landuse==='residential'&&seed%3===0?9:seed%8,descriptor.id);
        box(concrete,center,h+.32,w*.45,.64,d*.40,Math.atan2(tangent[1],tangent[0]));
        box(snowMat,center,h+.66,w*.46,.045,d*.41,Math.atan2(tangent[1],tangent[0])); metadata.winterRoofDetails++;
        metadata.rooftopDetails++;
      }}
    }
    metadata.supplementalBuildingCount=descriptors.length;
    metadata.frontageCount=frontages.length;
    for(const batchEntry of batches.values()){
      if(!chunks.has(batchEntry.key)){const chunk=new THREE.Group();const [x,z]=batchEntry.key.split(',').map(Number);chunk.userData.center={x:(x+.5)*CHUNK,z:(z+.5)*CHUNK};chunks.set(batchEntry.key,chunk);group.add(chunk);}
      const merged=new THREE.BufferGeometry();for(const[name,size]of[['position',3],['normal',3],['uv',2]]){const length=batchEntry.parts.reduce((sum,part)=>sum+part.getAttribute(name).array.length,0),array=new Float32Array(length);let offset=0;for(const part of batchEntry.parts){array.set(part.getAttribute(name).array,offset);offset+=part.getAttribute(name).array.length;}merged.setAttribute(name,new THREE.BufferAttribute(array,size));}
      merged.computeBoundingSphere();resources.geometry.add(merged);const mesh=new THREE.Mesh(merged,batchEntry.mat);mesh.name='interpreted frontage batch';chunks.get(batchEntry.key).add(mesh);for(const part of batchEntry.parts)part.dispose();
    }
    batches.clear();metadata.chunks=chunks.size;let disposed=false,lastHour=-1;
    function update(dt,state){if(disposed)return;state=state||{};const pose=state.pose||{x:0,z:0};for(const chunk of chunks.values()){const c=chunk.userData.center;chunk.visible=Math.hypot(c.x-pose.x,c.z-pose.z)<600;}if(state.hour!==lastHour){lastHour=state.hour;const night=lastHour>=19||lastHour<6;for(const mat of shopMats){mat.emissive.set(night?'#26352e':'#000000');mat.emissiveIntensity=night?.18:0;}}}
    function dispose(){if(disposed)return;disposed=true;for(const type of Object.keys(resources))for(const resource of resources[type])resource.dispose();group.clear();}
    return {group,metadata,update,getState:()=>({disposed,buildings:descriptors.map(d=>({...d,ring:d.ring.map(p=>p.slice()),point:d.point.slice(),bounds:{...d.bounds}})),frontages:frontages.map(f=>({...f,point:f.point.slice(),normal:f.normal.slice()}))}),dispose};
  }
  window.Bus108UrbanFrontage={create};
})();
