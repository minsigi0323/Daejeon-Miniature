/* Station-gated front-door boarding and middle-door alighting.
 * A claimed person exists in one parent at a time. Geographic street models
 * and bus-local models exchange ownership at the door threshold.
 */
(function () {
  'use strict';
  function create(THREE, data, options) {
    options = options || {};
    const bus=options.bus,world=options.world,cabin=options.cabin,street=options.street;
    const factory=options.personFactory||(window.Bus108Person&&window.Bus108Person.create);
    if(!bus||!world||!cabin||!factory)throw new Error('버스 승하차에 필요한 사람·좌석 자료가 없습니다.');
    const cabinGroup=new THREE.Group(),streetGroup=new THREE.Group();
    cabinGroup.name='108번 승하차 · 실내 이동';streetGroup.name='108번 승하차 · 승강장';
    const metadata={kind:'simulated-stop-passenger-service',frontBoarding:true,middleAlighting:true,livePassengers:false,maximumDoorToSidewalkEdgeMeters:3,targetServiceSeconds:'10–16, with short exceptional waits for the unusual passenger',initialCabinPassengers:cabin.getState().passengers.length,cardReaders:'one boarding reader by the front door; one alighting reader by the middle door'};
    const initialRoster=cabin.getState().passengers.map(entry=>Object.assign({},entry));
    const seen=new Set(),managedBoarded=new Set(),claimed=new Map(),residents=[];
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    let active=null,gate=null,phase='idle',elapsed=0,lastTravel=null,lastLap=null,nextId=0,disposed=false;
    let totalBoarded=0,totalAlighted=0,cardTaps=0,justCardTapped=false,justFinished=false,lastReason='',vaderAge=0,vaderWasActive=false;
    let cardTapEvents=[];
    const cardTapsByDirection={boarding:0,alighting:0};
    let doorState={front:false,middle:false};
    function allSeats(){return cabin.getSeats();}
    function person(config){return factory.length>=2?factory(THREE,config):factory(config);}
    function pos(p){return[p[0],p[1],p[2]];}
    function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);}
    function cardSpec(model,direction){
      const supplied=bus.cardReaderPositions&&bus.cardReaderPositions[direction];
      const reader=Array.isArray(supplied)&&supplied.length===3&&supplied.every(Number.isFinite)?pos(supplied):direction==='alighting'?[.86,1.48,1.02]:[.32,1.48,-4.66];
      const scale=Number(model.metrics&&model.metrics.scale)||1,heading=direction==='alighting'?Math.PI:0;
      // The shared person model holds the card at this hip-relative location.
      // Keep the feet on the floor; reader height accommodates small variations.
      const hand={x:-.34*scale,y:1.48*scale,z:-.28*scale},c=Math.cos(heading),s=Math.sin(heading);
      return{readerPosition:reader,heading,point:[reader[0]-(c*hand.x+s*hand.z),0,reader[2]-(-s*hand.x+c*hand.z)],handHeight:hand.y};
    }
    function actualCardPosition(actor,spec){
      const mesh=actor.person.group.getObjectByName&&actor.person.group.getObjectByName('phone');
      if(mesh&&mesh.visible){mesh.updateWorldMatrix(true,false);const point=mesh.getWorldPosition(new THREE.Vector3());cabinGroup.updateWorldMatrix(true,false);return cabinGroup.worldToLocal(point).toArray();}
      return[spec.readerPosition[0],spec.handHeight,spec.readerPosition[2]];
    }
    function busPointFromStreet(point){streetGroup.updateWorldMatrix(true,false);cabinGroup.updateWorldMatrix(true,false);const vector=streetGroup.localToWorld(new THREE.Vector3().fromArray(point));return cabinGroup.worldToLocal(vector).toArray();}
    function toParent(actor,parent){if(actor.person.group.parent===parent)return;actor.person.group.updateWorldMatrix(true,false);parent.updateWorldMatrix(true,false);parent.attach(actor.person.group);}
    function place(actor,point,heading,pose){
      const object=actor.person.group;
      if(object.parent===streetGroup){const vector=cabinGroup.localToWorld(new THREE.Vector3().fromArray(point));streetGroup.worldToLocal(vector);object.position.copy(vector);object.rotation.set(0,(pose.yaw||0)+heading,0);}
      else{object.position.fromArray(point);object.rotation.set(0,heading,0);}
      object.visible=true;
    }
    function platformFor(stop){
      if(street&&typeof street.getStopPlatforms==='function'){const list=street.getStopPlatforms();return list.find(platform=>String(platform.id)===String(stop.id))||list.find(platform=>platform.index===stop.index)||null;}
      if(typeof world.getStopAccess==='function')return world.getStopAccess(stop.id);
      return null;
    }
    function safePlatform(platform){
      if(!platform||!platform.boardingAllowed||!platform.waitingPoint)return false;
      if(Number(platform.accessDistance)>3.0001)return false;
      const waiting=busPointFromStreet(platform.waitingPoint);
      return waiting.every(Number.isFinite)&&waiting[0]>1.5&&waiting[0]<6.5&&Math.abs(waiting[2])<16;
    }
    function keyFor(state){return String(state.lap||0)+':'+String(state.currentStop&&state.currentStop.id||state.currentStop&&state.currentStop.name||'unknown');}
    function segmentList(start){const list=[];let current=pos(start),clock=0;return{list,add(to,duration,kind,extra){duration=Math.max(.05,duration);const segment=Object.assign({from:pos(current),to:pos(to),start:clock,end:clock+duration,duration,kind},extra||{});list.push(segment);current=pos(to);clock+=duration;return segment;},get duration(){return clock;}};}
    function safeExitPoint(candidate){
      if(typeof world.constrainWalk!=='function')return candidate;
      const p=world.constrainWalk(candidate[0],candidate[2]);return[p.x,candidate[1],p.z];
    }
    function makeAlighter(entry,seat,index,platform){
      const existing=cabin.takeOut(entry.id);if(!existing)return null;
      cabin.reserveSeat(seat.id,entry.id);
      const actor={id:entry.id,kind:'alighting',person:existing,seat,entry:Object.assign({},entry),delay:.4+index*.8,finished:false,exited:false,cardCounted:false};
      cabinGroup.add(existing.group);const start=[seat.x,seat.floorY,seat.z-.03],middle=bus.doorPosition||[1.22,.05,.36],waiting=busPointFromStreet(platform.waitingPoint);
      const groundY=waiting[1],curbX=clamp(waiting[0],1.9,6.0),path=segmentList(start);
      path.add(start,.55,'stand',{sitFrom:1,sitTo:0});
      path.add([seat.x,seat.floorY,seat.z-.38],.4,'seat-step');
      path.add([0,seat.floorY,seat.z-.38],Math.max(.35,Math.abs(seat.x)/1.3),'to-aisle');
      path.add([0,0,middle[2]],Math.max(.5,Math.abs(seat.z-.38-middle[2])/1.7),'aisle');
      actor.cardSpec=cardSpec(existing,'alighting');
      path.add(actor.cardSpec.point,.55,'alighting-card-approach',{showCard:true,heading:actor.cardSpec.heading});
      path.add(actor.cardSpec.point,.65,'card',{card:true,heading:actor.cardSpec.heading,tapAt:.30});
      path.add([1.15,0,middle[2]],.65,'to-middle-door');
      path.add([curbX,groundY,middle[2]],Math.max(.7,(curbX-1.15)/1.5),'exit');
      const final=safeExitPoint([curbX+.25,groundY,middle[2]+3.0+index*1.6]);
      path.add(final,Math.max(.8,distance(path.list[path.list.length-1].to,final)/1.35),'onto-platform');
      actor.segments=path.list;actor.duration=path.duration;
      existing.update({time:elapsed,pose:'seated',seatedAmount:1,phone:false});place(actor,start,0,active.pose);
      return actor;
    }
    function makeBoarder(descriptor,seat,index,platform){
      const id='boarding-'+(++nextId)+'-'+String(descriptor.id||'visitor'),seed=Number(descriptor.seed)||31000+nextId*17;
      if(!cabin.reserveSeat(seat.id,id))return null;
      const model=person({seed,variant:descriptor.variant,phone:false,bag:seed%3===0});
      if(!model||!model.group){cabin.releaseSeat(seat.id,id);return null;}
      const actor={id,kind:'boarding',person:model,seat,descriptor,seed,delay:.8+index*1.25,finished:false,entered:false,cardCounted:false,held:0};
      streetGroup.add(model.group);model.group.position.fromArray(descriptor.point||platform.waitingPoint);
      const start=busPointFromStreet(descriptor.point||platform.waitingPoint),front=bus.frontDoorPosition||[1.22,.05,-4.77],groundY=start[1],curbX=Math.max(front[0]+.65,start[0]),path=segmentList(start);
      path.add([curbX,groundY,front[2]+.55],Math.max(.55,Math.abs(start[2]-front[2]-.55)/1.75),'platform-approach');
      path.add([curbX,groundY,front[2]],.35,'at-front-door');
      path.add([.72,0,front[2]+.12],Math.max(.75,(curbX-.72)/1.65),'entry');
      actor.cardSpec=cardSpec(model,'boarding');
      path.add(actor.cardSpec.point,.35,'boarding-card-approach',{showCard:true,heading:actor.cardSpec.heading});
      path.add(actor.cardSpec.point,.65,'card',{card:true,heading:actor.cardSpec.heading,tapAt:.30});
      path.add([.05,0,-3.70],.80,'to-front-aisle');
      path.add([.05,seat.floorY,seat.z-.38],Math.max(.35,Math.abs(seat.z-.38+3.70)/1.9),'aisle');
      path.add([seat.x,seat.floorY,seat.z-.38],Math.max(.35,Math.abs(seat.x-.05)/1.35),'seat-approach');
      path.add([seat.x,seat.floorY,seat.z-.03],.35,'seat-step');
      path.add([seat.x,seat.floorY,seat.z-.03],.65,'sit',{sitFrom:0,sitTo:1});
      actor.segments=path.list;actor.duration=path.duration;
      model.update({time:elapsed,pose:'standing',phone:false});place(actor,start,0,active.pose);
      const descriptorKey=String(platform.id)+':'+String(descriptor.id||id);claimed.set(descriptorKey,{stopId:String(platform.id),descriptor});
      return actor;
    }
    function finishActor(actor){
      if(actor.finished)return;
      if(actor.kind==='boarding'){
        const adopted=cabin.adopt(actor.person,{id:actor.id,seatId:actor.seat.id,seed:actor.seed,phone:actor.seed%3!==0});
        if(adopted){managedBoarded.add(actor.id);totalBoarded++;actor.finished=true;return;}
        // A seat can only be lost through an external reset or explicit reassignment.
        // Return the uncommitted visitor rather than retaining a stranded actor.
        cabin.releaseSeat(actor.seat.id,actor.id);if(street&&street.returnWaiting)street.returnWaiting(active.stop.id,[actor.descriptor]);if(actor.person.group.parent)actor.person.group.parent.remove(actor.person.group);actor.person.dispose();actor.finished=true;
      }else{
        cabin.releaseSeat(actor.seat.id,actor.id);actor.finished=true;totalAlighted++;residents.push({person:actor.person,seed:actor.entry.seed||0});
      }
    }
    function beginService(state,pose,platform){
      active={key:keyFor(state),stop:state.currentStop,platform,pose,age:0,jobs:[]};phase='servicing';lastReason='';seen.add(active.key);
      const seats=allSeats(),entries=cabin.getState().passengers.slice();
      const eligible=entries.map(entry=>({entry,seat:seats.find(seat=>seat.id===entry.seatId)})).filter(item=>item.seat&&!item.seat.reserved&&item.seat.floorY===0).sort((a,b)=>Math.abs(a.seat.z-.36)-Math.abs(b.seat.z-.36));
      const countOut=Math.min(eligible.length,1+(Number(state.currentStop.index||0)%2));
      for(let i=0;i<countOut;i++){const actor=makeAlighter(eligible[i].entry,eligible[i].seat,i,platform);if(actor)active.jobs.push(actor);}
      const free=allSeats().filter(seat=>seat.available&&!seat.reserved&&!seat.occupiedBy).sort((a,b)=>Math.abs(a.z+4.55)+Math.abs(a.x)*.4-(Math.abs(b.z+4.55)+Math.abs(b.x)*.4));
      const countIn=Math.min(free.length,1+(Number(state.currentStop.index||0)%3));
      const descriptors=street&&street.takeWaiting?street.takeWaiting(state.currentStop.id,countIn):[];
      for(let i=0;i<Math.min(countIn,descriptors.length);i++){const actor=makeBoarder(descriptors[i],free[i],i,platform);if(actor)active.jobs.push(actor);else if(street&&street.returnWaiting)street.returnWaiting(state.currentStop.id,[descriptors[i]]);}
      if(!active.jobs.length){active=null;phase='idle';doorState={front:false,middle:false};}
    }
    function cancelService(reason){
      if(!active){gate=null;phase='idle';doorState={front:false,middle:false};return;}
      for(const actor of active.jobs){
        if(actor.finished)continue;
        if(actor.kind==='boarding'){
          if(actor.entered){const adopted=cabin.adopt(actor.person,{id:actor.id,seatId:actor.seat.id,seed:actor.seed,phone:actor.seed%3!==0});if(adopted){managedBoarded.add(actor.id);totalBoarded++;actor.finished=true;continue;}}
          cabin.releaseSeat(actor.seat.id,actor.id);if(street&&street.returnWaiting)street.returnWaiting(active.stop.id,[actor.descriptor]);if(actor.person.group.parent)actor.person.group.parent.remove(actor.person.group);actor.person.dispose();
        }else if(!actor.exited){cabin.adopt(actor.person,{id:actor.id,seatId:actor.seat.id,seed:actor.entry.seed,phone:actor.entry.phone,look:actor.entry.look});}
        else{cabin.releaseSeat(actor.seat.id,actor.id);residents.push({person:actor.person,seed:actor.entry.seed||0});totalAlighted++;}
      }
      active=null;gate=null;phase='idle';doorState={front:false,middle:false};lastReason=reason||'cancelled';
    }
    function reset(){
      cancelService('reset');
      for(const id of managedBoarded)if(cabin.getPassenger(id))cabin.removePassenger(id,{dispose:true});managedBoarded.clear();
      for(const item of residents){if(item.person.group.parent)item.person.group.parent.remove(item.person.group);item.person.dispose();}residents.length=0;
      for(const item of claimed.values())if(street&&street.returnWaiting)street.returnWaiting(item.stopId,[item.descriptor]);claimed.clear();
      for(const entry of initialRoster)if(!cabin.getPassenger(entry.id)){const seat=allSeats().find(seat=>seat.id===entry.seatId);if(seat&&seat.available)cabin.addPassenger(Object.assign({},entry));}
      seen.clear();lastTravel=null;lastLap=null;vaderAge=0;vaderWasActive=false;gate=null;phase='idle';doorState={front:false,middle:false};
      cardTapEvents=[];justCardTapped=false;
    }
    function update(dt,frame){
      cardTapEvents=[];justCardTapped=false;justFinished=false;if(disposed)return getState();frame=frame||{};
      const state=frame.rideState||{},pose=frame.pose||(world.sampleRoute&&world.sampleRoute(Number(frame.travel)||0))||{x:0,z:0,yaw:0};
      const travel=Number.isFinite(frame.travel)?frame.travel:Number(state.distance)||0,step=frame.paused?0:Number.isFinite(dt)&&dt>0?Math.min(.1,dt):0;
      const lap=Number(state.lap)||0;
      if(lastLap!==null&&lap!==lastLap)reset();
      if(lastTravel!==null&&Math.abs(travel-lastTravel)>45)cancelService('position-jump');
      lastTravel=travel;lastLap=lap;
      if(step===0)return getState();elapsed+=step;
      const unusual=!!frame.vaderActive;
      if(unusual){const specified=typeof frame.vaderActive==='object'?Number(frame.vaderActive.age):NaN;vaderAge=Number.isFinite(specified)?specified:vaderWasActive?vaderAge+step:0;}else vaderAge=0;vaderWasActive=unusual;
      if(gate&&(state.phase!=='stopped'||!state.currentStop||gate.key!==keyFor(state))){gate=null;phase='idle';}
      if(active&&(state.phase!=='stopped'||!state.currentStop||active.key!==keyFor(state)))cancelService('stop-changed');
      if(!active&&state.phase==='stopped'&&state.currentStop&&!seen.has(keyFor(state))){
        const key=keyFor(state);if(!gate||gate.key!==key)gate={key,age:0};gate.age+=step;
        if(unusual&&vaderAge<4||frame.aisleReserved||frame.catActive){phase='waiting-for-aisle';return getState();}
        const platform=platformFor(state.currentStop);
        if(!safePlatform(platform)){
          phase='checking-platform';if(gate.age>1.5){seen.add(key);lastReason='no safe sidewalk access at this rendered stop';gate=null;phase='idle';}return getState();
        }
        beginService(state,pose,platform);gate=null;
      }
      if(active){
        active.pose=pose;active.age+=step;
        for(const actor of active.jobs){
          if(actor.finished)continue;
          let age=Math.max(0,active.age-actor.delay-(actor.held||0));
          const entry=actor.segments.find(segment=>segment.kind==='entry');
          if(actor.kind==='boarding'&&entry&&unusual&&vaderAge<12&&age>=entry.start){actor.held+=step;age=Math.max(0,age-step);}
          if(active.age<actor.delay){actor.person.update({time:elapsed,pose:actor.kind==='alighting'?'seated':'standing',seatedAmount:actor.kind==='alighting'?1:0,phone:false});continue;}
          let segment=actor.segments.find(segment=>age<segment.end)||actor.segments[actor.segments.length-1];
          const blend=clamp((age-segment.start)/segment.duration,0,1),point=segment.from.map((n,i)=>n+(segment.to[i]-n)*blend);
          if(actor.kind==='boarding'){
            const indoors=['boarding-card-approach','card','to-front-aisle','aisle','seat-approach','seat-step','sit'].includes(segment.kind)||segment.kind==='entry'&&point[0]<=1.25;
            if(indoors){toParent(actor,cabinGroup);actor.entered=true;if(point[0]<=.85||segment.kind!=='entry')actor.frontCleared=true;}else toParent(actor,streetGroup);
          }else{
            const outdoors=segment.kind==='onto-platform'||segment.kind==='exit'&&point[0]>=1.30;
            if(outdoors){toParent(actor,streetGroup);if(point[0]>=1.65)actor.middleCleared=true;if(!actor.exited){actor.exited=true;cabin.releaseSeat(actor.seat.id,actor.id);}}else toParent(actor,cabinGroup);
          }
          const moving=distance(segment.from,segment.to)>.02,heading=Number.isFinite(segment.heading)?segment.heading:moving?Math.atan2(-(segment.to[0]-segment.from[0]),-(segment.to[2]-segment.from[2])):0;
          const sit=segment.sitFrom==null?0:segment.sitFrom+(segment.sitTo-segment.sitFrom)*blend;
          place(actor,point,heading,pose);actor.person.update({time:elapsed+Number(actor.seed||actor.entry&&actor.entry.seed||0)%17,pose:sit>.9?'seated':moving?'walking':'standing',seatedAmount:sit,speed:moving?distance(segment.from,segment.to)/segment.duration:0,card:!!(segment.card||segment.showCard),phone:false,look:segment.card?.35:0});
          if(segment.card&&!actor.cardCounted&&blend>=(segment.tapAt||0)){
            const cardPosition=actualCardPosition(actor,actor.cardSpec);
            if(distance(cardPosition,actor.cardSpec.readerPosition)<=.10){
              actor.cardCounted=true;cardTaps++;cardTapsByDirection[actor.kind]++;justCardTapped=true;
              cardTapEvents.push({id:'card-tap-'+cardTaps,direction:actor.kind,personId:actor.id,stopId:String(active.stop.id),readerPosition:pos(actor.cardSpec.readerPosition),cardPosition,serviceAge:active.age});
            }
          }
          if(age>=actor.duration)finishActor(actor);
        }
        doorState={front:active.jobs.some(actor=>actor.kind==='boarding'&&!actor.finished&&!actor.frontCleared),middle:active.jobs.some(actor=>actor.kind==='alighting'&&!actor.finished&&!actor.middleCleared)};
        if(active.jobs.every(actor=>actor.finished)&&active.age>=10){active=null;phase='idle';doorState={front:false,middle:false};justFinished=true;}
      }
      for(let i=residents.length-1;i>=0;i--){const resident=residents[i],p=resident.person.group.position,d=Math.hypot(p.x-pose.x,p.z-pose.z);if(d>145){if(resident.person.group.parent)resident.person.group.parent.remove(resident.person.group);resident.person.dispose();residents.splice(i,1);}else{resident.person.group.visible=d<140;resident.person.update({time:elapsed+resident.seed%17,pose:'standing',phone:resident.seed%2===0,look:Math.sin(elapsed*.15+resident.seed)*.15});}}
      return getState();
    }
    function isBusy(){return !!active||!!gate&&phase!=='idle';}
    function getState(){return{phase,busy:isBusy(),stopId:active?String(active.stop.id):null,serviceAge:active?active.age:0,doorState:Object.assign({},doorState),frontDoorOpen:doorState.front,middleDoorOpen:doorState.middle,cardTaps,cardTapDelta:cardTapEvents.length,cardTapEvents:cardTapEvents.map(event=>Object.assign({},event,{readerPosition:pos(event.readerPosition),cardPosition:pos(event.cardPosition)})),cardTapsByDirection:Object.assign({},cardTapsByDirection),justCardTapped,justFinished,totalBoarded,totalAlighted,residentCount:residents.length,activeCount:active?active.jobs.filter(job=>!job.finished).length:0,seenStops:[...seen],lastReason,disposed};}
    function dispose(){if(disposed)return;cancelService('disposed');cardTapEvents=[];justCardTapped=false;for(const resident of residents){if(resident.person.group.parent)resident.person.group.parent.remove(resident.person.group);resident.person.dispose();}residents.length=0;disposed=true;if(cabinGroup.parent)cabinGroup.parent.remove(cabinGroup);if(streetGroup.parent)streetGroup.parent.remove(streetGroup);}
    return{cabinGroup,streetGroup,metadata,update,isBusy,getState,reset,dispose};
  }
  window.Bus108BoardingPassengers=Object.freeze({create});
})();
