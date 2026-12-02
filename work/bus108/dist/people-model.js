/* Small original low-poly people. Floor=0, forward=-Z; caller owns group pose. */
(function () {
  'use strict';
  const caches = new WeakMap();
  function hash(value) { let n=2166136261;for(const c of String(value)){n=Math.imul(n^c.charCodeAt(0),16777619)>>>0;}return n; }
  function assets(THREE) {
    if(caches.has(THREE))return caches.get(THREE);
    const geometry={box:new THREE.BoxGeometry(1,1,1),head:new THREE.SphereGeometry(1,6,4),plane:new THREE.PlaneGeometry(1,1)};
    const materials=new Map(),textures=new Set();
    const cache={geometry,materials,textures,references:0,
      material(color){if(!materials.has(color))materials.set(color,new THREE.MeshLambertMaterial({color}));return materials.get(color);},
      face(skin,glasses){const key='face:'+skin+':'+glasses;if(materials.has(key))return materials.get(key);const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const c=canvas.getContext('2d');c.fillStyle=skin;c.fillRect(0,0,32,32);c.fillStyle='#273137';c.fillRect(7,12,3,2);c.fillRect(22,12,3,2);c.fillStyle='#a17161';c.fillRect(15,17,2,3);c.fillStyle='#7b5a50';c.fillRect(12,24,8,1);if(glasses){c.strokeStyle='#52605d';c.lineWidth=1;c.strokeRect(4,9,10,7);c.strokeRect(18,9,10,7);c.fillRect(14,11,4,1);}const map=new THREE.CanvasTexture(canvas);map.magFilter=map.minFilter=THREE.NearestFilter;map.generateMipmaps=false;textures.add(map);const mat=new THREE.MeshLambertMaterial({map});materials.set(key,mat);return mat;}
    };
    caches.set(THREE,cache);return cache;
  }
  function create(THREE,options) {
    options=options||{};const seed=hash(options.seed==null?108:options.seed),variant=options.variant||['casual','student','older','commuter'][seed%4];
    const shared=assets(THREE);shared.references++;
    const group=new THREE.Group();group.name='일상의 승객 '+String(options.seed==null?108:options.seed);group.userData.kind='person';group.userData.seed=options.seed;
    const scale=.97+(seed%7)*.01,skin=['#d9b899','#cba285','#ba8d72','#e0c4a5','#ab8067'][seed%5],shirt=['#6a7c88','#ad8070','#7c8c6b','#6f7385','#b09e77','#597a7b','#8e717a','#b1b7a5'][(seed>>>3)%8],pants=['#3d4a54','#4b5559','#5c5b59','#405469'][(seed>>>5)%4],hair=variant==='older'?'#a1a39a':['#2d3030','#3d352f','#51463c','#272b2e'][(seed>>>7)%4];
    const state={time:0,pose:'standing',speed:0,look:0,phone:!!options.phone,card:false,seatedAmount:0,disposed:false};
    const root=new THREE.Group();root.scale.setScalar(scale);group.add(root);
    const hips=new THREE.Group();root.add(hips);
    function piece(name,geo,mat,parent,x,y,z,sx,sy,sz){const object=new THREE.Mesh(geo,mat);object.name=name;object.position.set(x||0,y||0,z||0);object.scale.set(sx||1,sy||1,sz||1);(parent||hips).add(object);object.userData.kind='person';return object;}
    const body=piece('shirt',shared.geometry.box,shared.material(shirt),hips,0,.265,.015,.34,.50,.23);
    piece('hips',shared.geometry.box,shared.material(pants),hips,0,-.005,0,.29,.14,.22);
    const head=new THREE.Group();head.position.set(0,.615,-.015);hips.add(head);
    piece('head',shared.geometry.head,shared.material(skin),head,0,0,0,.135,.18,.14);
    const longHair=variant==='student'&&seed%3===0;
    piece('hair',shared.geometry.box,shared.material(hair),head,0,longHair?.075:.145,longHair?.045:.025,.275,longHair?.22:.105,longHair?.26:.24);
    const face=piece('face',shared.geometry.plane,shared.face(skin,variant==='older'||seed%7===0),head,0,.008,-.145,.205,.235,1);face.rotation.y=Math.PI;
    const arms=[];
    for(const side of [-1,1]){const joint=new THREE.Group();joint.position.set(side*.19,.415,.005);hips.add(joint);piece('sleeve',shared.geometry.box,shared.material(shirt),joint,0,-.23,0,.085,.46,.12);arms.push(joint);}
    const legs=[];
    for(const side of [-1,1]){const hip=new THREE.Group();hip.position.set(side*.085,-.025,0);hips.add(hip);piece('upper leg',shared.geometry.box,shared.material(pants),hip,0,-.20,0,.125,.40,.145);const knee=new THREE.Group();knee.position.set(0,-.40,0);hip.add(knee);const shin=piece('lower leg',shared.geometry.box,shared.material(pants),knee,0,-.19,0,.115,.38,.13);const ankle=new THREE.Group();ankle.position.set(0,-.38,0);knee.add(ankle);piece('shoe',shared.geometry.box,shared.material('#343b3d'),ankle,0,-.045,-.045,.145,.09,.245);legs.push({hip,knee,shin,ankle});}
    const bag=piece('bag',shared.geometry.box,shared.material(['#76695a','#566b70','#65606b'][seed%3]),hips,-.13,.08,.205,.16,.28,.13);bag.visible=options.bag==null?variant==='student'||seed%3===0:!!options.bag;
    const phone=piece('phone',shared.geometry.box,shared.material('#819c9b'),hips,0,.19,-.37,.075,.13,.012);phone.rotation.x=-1.05;phone.visible=state.phone;
    const metrics=Object.freeze({standingHeight:1.70*scale,seatedHipHeight:.56*scale,seatedHeadHeight:1.36*scale,width:.465*scale,bodyWidth:.34*scale,aisleHalfWidth:.2325*scale,seatedFootReach:.585*scale,scale});
    function update(frame) {
      if(state.disposed)return;frame=frame||{};state.time=Number.isFinite(frame.time)?frame.time:state.time;state.pose=['walking','seated','standing'].includes(frame.pose)?frame.pose:'standing';state.speed=Math.max(0,Number(frame.speed)||0);if(frame.phone!==undefined)state.phone=!!frame.phone;state.card=!!frame.card;state.seatedAmount=Number.isFinite(frame.seatedAmount)?Math.max(0,Math.min(1,frame.seatedAmount)):(state.pose==='seated'?1:0);if(frame.look!==undefined)state.look=Math.max(-.7,Math.min(.7,Number(frame.look)||0));
      const sit=state.seatedAmount,seated=sit>.5,walking=state.pose==='walking'&&state.speed>.015,time=state.time,phase=(seed%103)*.11,cycle=Math.sin(time*(walking?5.5+Math.min(2,state.speed):.6)+phase),swing=walking?cycle*Math.min(.42,.22+state.speed*.10):0;
      hips.position.y=sit>0?.40*Math.cos(sit*Math.PI/2)+.38+.06*sit+.12:.90+(walking?Math.abs(cycle)*.012:0);
      body.rotation.z=Math.sin(time*.65+phase)*(seated?.006:.008);body.rotation.x=seated&&state.phone?-.055:0;
      head.rotation.y=state.look+Math.sin(time*.31+phase)*.045;head.rotation.x=state.phone?-.22:Math.sin(time*.37+phase)*.015;
      legs.forEach((leg,i)=>{const sign=i?1:-1,angle=swing*sign;leg.hip.rotation.x=sit>0?sit*Math.PI/2:angle;leg.knee.rotation.x=sit>0?-sit*Math.PI/2:Math.max(0,-angle)*1.25;const length=.38+.06*sit;leg.shin.position.y=-length/2;leg.shin.scale.y=length;leg.ankle.position.y=-length;leg.ankle.rotation.x=-(leg.hip.rotation.x+leg.knee.rotation.x);});
      arms.forEach((arm,i)=>{arm.rotation.x=state.phone?(seated?1.05:1.25):seated?.30:-swing*(i?1:-1)*.72;arm.rotation.z=(i?-.055:.055);});
      bag.position.set(-.13,.08,sit>.5?-.27:.205);phone.visible=state.card||state.phone;phone.material=state.card?shared.material('#d9cca8'):shared.material('#819c9b');phone.position.set(state.card?-.34:0,state.card?.58:state.phone&&seated?.19:.25,state.card?-.28:state.phone&&seated?-.37:-.43);phone.rotation.x=state.card?0:state.phone&&seated?-1.05:-1.10;if(state.card){arms[0].rotation.x=1.9;arms[0].rotation.z=-.35;head.rotation.x=-.10;}
      group.updateMatrixWorld(true);
    }
    function getLookTarget(){group.updateMatrixWorld(true);return new THREE.Vector3(0,.02,-.08).applyMatrix4(head.matrixWorld);}
    function dispose(){if(state.disposed)return;state.disposed=true;group.visible=false;if(group.parent)group.parent.remove(group);shared.references--;if(shared.references===0){for(const geo of Object.values(shared.geometry))geo.dispose();for(const mat of shared.materials.values())mat.dispose();for(const map of shared.textures)map.dispose();caches.delete(THREE);}}
    update({time:0,pose:'standing',phone:state.phone});
    return {group,metrics,update,getLookTarget,getState:()=>({...state,seed:options.seed,variant,bag:bag.visible}),dispose};
  }
  window.Bus108Person=Object.freeze({create});
})();
