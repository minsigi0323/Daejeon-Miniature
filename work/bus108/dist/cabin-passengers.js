/* Seated passengers and an ownership-aware handoff registry for bus boarding. */
(function () {
  'use strict';
  function create(THREE,options) {
    options=options||{};const bus=options.bus;if(!bus||!Array.isArray(bus.seats))throw new Error('버스 좌석 정보가 필요합니다.');
    const factory=options.personFactory||window.Bus108Person.create;
    const group=new THREE.Group();group.name='108번 동승 승객';
    const rows=[-3.02,-2.08,-1.14,-.2,.74,1.68,2.62,3.56,4.5,5.43],seats=new Map(),passengers=new Map();
    const metadata={initialPassengerCount:0,permanentReservations:0,note:'Original ambient passengers; player camera presets, the aisle and Vader seat are reserved.'};
    let time=0,disposed=false,nextId=0;
    function slot(side,x,row){const z=rows[row],id='seat-'+side+'-'+row;seats.set(id,{id,x,z,row,side,floorY:z>3.8?.2:0,permanent:null,reservedBy:null,occupiedBy:null});}
    for(let row=0;row<rows.length;row++){const z=rows[row];slot('LW',-.96,row);slot('LA',-.49,row);if(z>1.4||(z< -1&&z> -3.5)){slot('RW',.96,row);if(z>2)slot('RA',.49,row);}}
    // Adjacent aisle seats at a camera's row stay empty so leaning to inspect a
    // cat/letter never puts the eye inside another person's head or shoulder.
    for(const camera of bus.seats){let nearest=null;for(const seat of seats.values()){const distance=Math.hypot(seat.x-camera.position[0],seat.z-camera.position[2]);if(!nearest||distance<nearest.distance)nearest={seat,distance};}if(!nearest)continue;for(const seat of seats.values())if(seat.row===nearest.seat.row&&Math.sign(seat.x)===Math.sign(camera.position[0]))seat.permanent='player';}
    for(const seat of seats.values())if(seat.side==='RW'&&seat.row===5)seat.permanent='vader';
    metadata.permanentReservations=[...seats.values()].filter(s=>s.permanent).length;
    function snapshotSeat(seat){return {id:seat.id,x:seat.x,z:seat.z,row:seat.row,side:seat.side,floorY:seat.floorY,position:[seat.x,seat.floorY,seat.z],permanent:!!seat.permanent,reserved:!!seat.permanent||!!seat.reservedBy,reservedBy:seat.permanent||seat.reservedBy,occupiedBy:seat.occupiedBy,available:!seat.permanent&&!seat.reservedBy&&!seat.occupiedBy};}
    function getSeats(){return [...seats.values()].map(snapshotSeat);}
    function reserveSeat(id,ownerId){const seat=seats.get(id);if(disposed||!seat||seat.permanent||seat.occupiedBy)return false;ownerId=ownerId||'reservation';if(seat.reservedBy&&seat.reservedBy!==ownerId)return false;seat.reservedBy=ownerId;return true;}
    function releaseSeat(id,ownerId){const seat=seats.get(id);if(!seat||seat.permanent||ownerId&&seat.reservedBy!==ownerId)return false;seat.reservedBy=null;return true;}
    function canTake(seat,id){return !!seat&&!seat.permanent&&!seat.occupiedBy&&(!seat.reservedBy||seat.reservedBy===id);}
    function place(entry){const seat=seats.get(entry.seatId);entry.person.group.position.set(seat.x,seat.floorY,seat.z-.03);entry.person.group.rotation.set(0,0,0);entry.person.update({time,pose:'seated',phone:entry.phone,look:entry.look});}
    function addPassenger(spec){
      if(disposed)return false;spec=spec||{};const id=spec.id||'cabin-passenger-'+(++nextId);if(passengers.has(id))return false;
      const seat=spec.seatId?seats.get(spec.seatId):[...seats.values()].find(s=>canTake(s,id));if(!canTake(seat,id))return false;
      if(spec.person&&([...passengers.values()].some(entry=>entry.person===spec.person)||spec.person.getState&&spec.person.getState().disposed))return false;
      const seed=spec.seed==null?10800+nextId++:spec.seed;const person=spec.person||factory(THREE,{seed,variant:spec.variant,phone:spec.phone,bag:spec.bag});if(!person||!person.group||typeof person.update!=='function')return false;
      const phone=spec.phone==null?Number(seed)%3!==0:!!spec.phone,look=spec.look==null?(phone?0:seat.x<0?.5:-.5):Number(spec.look)||0;
      const entry={id,person,seatId:seat.id,seed,phone,look};seat.occupiedBy=id;seat.reservedBy=null;passengers.set(id,entry);group.add(person.group);place(entry);return entry;
    }
    function removePassenger(id,settings){const entry=passengers.get(id);if(!entry)return false;const seat=seats.get(entry.seatId);if(seat&&seat.occupiedBy===id)seat.occupiedBy=null;passengers.delete(id);if(entry.person.group.parent===group)group.remove(entry.person.group);if(!settings||settings.dispose!==false)entry.person.dispose();return entry.person;}
    function setPersonSeat(id,seatId){const entry=passengers.get(id),next=seats.get(seatId);if(entry&&entry.seatId===seatId)return true;if(!entry||!canTake(next,id))return false;const current=seats.get(entry.seatId);if(current&&current.occupiedBy===id)current.occupiedBy=null;next.occupiedBy=id;next.reservedBy=null;entry.seatId=seatId;place(entry);return true;}
    function update(dt,frame){frame=frame||{};if(disposed||frame.paused||!Number.isFinite(dt)||dt<=0)return;time+=Math.min(.25,dt);for(const entry of passengers.values())entry.person.update({time,pose:'seated',phone:entry.phone,look:entry.look});}
    function getState(){return {time,disposed,passengerCount:passengers.size,passengers:[...passengers.values()].map(({id,seatId,seed,phone,look})=>({id,seatId,seed,phone,look})),seats:getSeats(),availableSeats:getSeats().filter(s=>s.available).length};}
    function dispose(){if(disposed)return;for(const id of [...passengers.keys()])removePassenger(id,{dispose:true});disposed=true;if(group.parent)group.parent.remove(group);}
    const initial=[['seat-LW-0',10801,false],['seat-RW-2',10802,true],['seat-LA-3',10803,true],['seat-LW-4',10804,false],['seat-RW-6',10805,true],['seat-LA-6',10806,true],['seat-LW-8',10807,false],['seat-RA-8',10808,true]];
    if(options.initialPassengers!==false)for(const[seatId,seed,phone]of initial){const entry=addPassenger({id:'local-'+seed,seatId,seed,phone,variant:['commuter','student','older','casual'][seed%4]});if(entry)metadata.initialPassengerCount++;}
    return {group,metadata,update,getSeats,reserveSeat,releaseSeat,addPassenger,removePassenger,getPassenger:id=>passengers.get(id)||null,setPersonSeat,getState,adopt:(person,spec)=>addPassenger(Object.assign({},spec||{},{person})),takeOut:id=>removePassenger(id,{dispose:false}),dispose};
  }
  window.Bus108CabinPassengers=Object.freeze({create});
})();
