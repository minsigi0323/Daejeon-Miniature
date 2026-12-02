/* Authored-effect playback: cache, master routing and late async cancellation. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'bus108/dist/generated-sounds.js'),'utf8');new vm.Script(source);
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
class Param{constructor(value=0){this.value=value;this.targets=[];}setTargetAtTime(value,time,constant){this.value=value;this.targets.push({value,time,constant});}setValueAtTime(value){this.value=value;}}
class AudioNode{constructor(){this.connections=[];this.disconnected=false;this.gain=new Param();this.playbackRate=new Param(1);}connect(node){this.connections.push(node);return node;}disconnect(){this.disconnected=true;}}
class Context{
 constructor(){this.state='running';this.currentTime=2;this.destination=new AudioNode();this.sources=[];this.gains=[];this.decodes=0;this.resumes=0;this.decodeImpl=null;this.resumeImpl=null;}
 resume(){this.resumes++;return this.resumeImpl?this.resumeImpl():Promise.resolve().then(()=>{this.state='running';});}
 decodeAudioData(bytes){assert(bytes.byteLength>0);this.decodes++;return this.decodeImpl?this.decodeImpl(bytes):Promise.resolve({duration:2.4,marker:this.decodes});}
 createBufferSource(){const node=new AudioNode();node.loop=false;node.loopStart=0;node.started=false;node.stopped=false;node.start=time=>{node.started=true;node.at=time;};node.stop=()=>{node.stopped=true;if(node.onended)node.onended();};this.sources.push(node);return node;}
 createGain(){const node=new AudioNode();this.gains.push(node);return node;}
}
function environment(effects,settings={}){
 const manifest={effects:effects||{}},context=settings.context||new Context(),master=new AudioNode(),timers=new Map();let nextTimer=0,enabled=settings.enabled!==false,fetchCount=0;
 const urls=[],volumes=Object.assign({},settings.volumes);let fetchImpl=settings.fetch||(()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(12))}));
 const window={console,setTimeout:(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,{window,console,Math,Number,Object,Map,Set,WeakMap,Promise});
 const player=window.Bus108GeneratedSounds.create({getManifest:()=>manifest,getAudioContext:()=>settings.noContext?null:context,getDestination:()=>master,getEnabled:()=>enabled,getVolume:kind=>volumes[kind]===undefined?1:volumes[kind],fetch:src=>{fetchCount++;urls.push(src);return fetchImpl(src);}});
 return{player,manifest,context,master,timers,urls,volumes,get enabled(){return enabled;},set enabled(value){enabled=value;},get fetchCount(){return fetchCount;},setFetch(fn){fetchImpl=fn;},runTimers(){for(const[id,timer]of[...timers]){timers.delete(id);timer.fn();}}};
}
(async()=>{
 const checks=[];const pass=name=>{checks.push(name);console.log('PASS',name);};
 {
  const e=environment({bell:{src:null}});assert.equal(e.player.play('bell'),false);assert.equal(e.player.play('missing'),false);assert.equal(e.player.setEngine({level:.5,speed:4}),false);assert.equal(e.fetchCount,0);
  const muted=environment({bell:{src:'audio/bell.mp3'}},{enabled:false});assert.equal(muted.player.play('bell'),false);assert.equal(muted.fetchCount,0);
  const absent=environment({bell:{src:'audio/bell.mp3'}},{noContext:true});assert.equal(absent.player.play('bell'),false);assert.equal(absent.fetchCount,0);e.player.dispose();muted.player.dispose();absent.player.dispose();pass('Missing, muted or context-free effects return false without claiming playback');
 }
 {
  const e=environment({bell:{src:'audio/bell.mp3'},card:{src:'data:audio/mp3;base64,AA=='} });e.context.state='suspended';
  const loaded=await e.player.preload();assert(loaded.every(item=>item.available));assert.equal(e.fetchCount,2);assert.equal(e.context.decodes,2);assert.equal(e.context.sources.length,0);assert.equal(e.context.resumes,0,'preload must not resume or play a context');
  e.context.state='running';assert.equal(e.player.play('bell'),true);await flush();assert.equal(e.context.sources.length,1);assert.equal(e.fetchCount,2);assert.equal(e.context.decodes,2);
  assert.equal(e.context.gains[0].connections[0],e.master,'all generated audio uses the current master bus');
  e.player.stopAll('bell');assert(e.context.sources[0].stopped&&e.context.sources[0].disconnected);e.player.play('bell');await flush();assert.equal(e.context.sources.length,2);assert.equal(e.fetchCount,2);e.player.play('card');await flush();assert.equal(e.context.sources.length,3);assert(e.player.getState().clips.some(item=>item.src==='data:audio/mp3;base64 [embedded]'));e.player.dispose();pass('Relative files and embedded data URIs preload silently, share decoded cache and route through master');
 }
 {
  const request=deferred(),e=environment({bell:{src:'audio/slow.mp3'}},{fetch:()=>request.promise});
  assert(e.player.play('bell'));assert(e.player.play('bell'));assert.equal(e.fetchCount,1,'pending duplicate requests coalesce');e.player.stopAll();
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().active,0);
  e.player.play('bell');await flush();assert.equal(e.context.sources.length,1);assert.equal(e.fetchCount,1,'cancelled playback may retain a reusable clip cache');e.player.dispose();pass('Stop invalidates pending fetches without replaying a stale request after resuming');
 }
 {
  const request=deferred(),e=environment({meow:{src:'audio/cat.mp3'}},{fetch:()=>request.promise});e.player.play('meow');e.enabled=false;
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().active,0);e.player.dispose();pass('A mute observed after fetching prevents source creation');
 }
 {
  const decode=deferred(),e=environment({breath:{src:'audio/breath.mp3'}});e.context.decodeImpl=()=>decode.promise;e.player.play('breath');await flush();assert.equal(e.context.decodes,1);
  e.enabled=false;e.player.stopAll();e.enabled=true;decode.resolve({duration:1.8});await flush();assert.equal(e.context.sources.length,0,'returning from pause cannot revalidate an earlier generation');e.player.dispose();pass('Pause/mute followed by resume cannot resurrect a delayed decode');
 }
 {
  const e=environment({engine:{src:'audio/engine.mp3'},breath:{src:'audio/breath.mp3'},card:{src:'audio/card.mp3'}});e.player.setEngine({level:.4,speed:4});e.player.play('vader');e.player.play('card');await flush();
  const engine=e.context.sources.find(source=>source.loop),oneShots=e.context.sources.filter(source=>!source.loop);assert(engine);assert.equal(oneShots.length,2);
  const late=oneShots[0].onended;e.player.stopAll('breath');assert(oneShots[0].stopped);assert(!engine.stopped&&!oneShots[1].stopped);late();assert.equal(e.player.getState().active,2);e.player.dispose();assert(e.context.sources.every(source=>source.stopped));pass('Per-kind cancellation stops the requested clip while preserving engine and other sounds');
 }
 {
  const request=deferred(),e=environment({engine:{src:'audio/engine.mp3',gain:.5,loopStart:.2,loopEnd:1.7}},{fetch:()=>request.promise,volumes:{engine:.6}});
  for(let i=1;i<=20;i++)assert(e.player.setEngine({level:i/25,speed:8.3}));assert.equal(e.fetchCount,1);assert.equal(e.player.getState().pending,1);
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,1);const source=e.context.sources[0],gain=e.context.gains[0];
  assert(source.loop);assert.equal(source.loopStart,.2);assert.equal(source.loopEnd,1.7);assert(Math.abs(gain.gain.value-.8*.6*.5)<1e-9);assert(Math.abs(source.playbackRate.value-1.08)<1e-9);assert(source.playbackRate.targets.every(target=>target.constant>0));
  e.player.setEngine({level:.2,speed:0});assert.equal(e.context.sources.length,1);assert(Math.abs(gain.gain.value-.2*.6*.5)<1e-9);assert(Math.abs(source.playbackRate.value-.92)<1e-9);
  e.player.setEngine({level:0,speed:0});assert(source.stopped);assert.equal(e.player.getState().active,0);e.player.dispose();pass('Engine requests coalesce into one smooth loop using the latest level, speed, volume and loop points');
 }
 {
  const decode=deferred(),e=environment({engine:{src:'audio/engine.mp3'}});e.context.decodeImpl=()=>decode.promise;e.player.setEngine({level:.9,speed:7});await flush();
  e.player.stopAll('engine');e.player.setEngine({level:.2,speed:1});decode.resolve({duration:3});await flush();assert.equal(e.context.sources.length,1);assert(Math.abs(e.context.gains[0].gain.value-.2)<1e-9);assert.equal(e.player.getState().active,1);e.player.dispose();pass('A new engine request replaces a cancelled pending loop without creating two sources');
 }
 {
  const e=environment({bell:{src:'audio/missing.mp3'}},{fetch:()=>Promise.resolve({ok:false,status:404})});assert.equal(e.player.play('bell'),true);await flush();assert.equal(e.player.getState().failedSources,1);assert.equal(e.player.play('bell'),false,'known failure releases the effect to synthesis fallback');assert.equal(e.context.sources.length,0);
  e.setFetch(()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))}));await e.player.preload();assert.equal(e.player.getState().failedSources,0);assert.equal(e.player.play('bell'),true);await flush();assert.equal(e.context.sources.length,1);e.player.dispose();pass('File errors are exposed and allow fallback; a later successful preload can repair the asset');
 }
 {
  const old=deferred(),e=environment({bell:{src:'audio/old.mp3'}},{fetch:src=>src.includes('old')?old.promise:Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});e.player.play('bell');e.manifest.effects.bell.src='audio/new.mp3';e.player.play('bell');await flush();assert.equal(e.context.sources.length,1);
  old.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,1);assert.equal(e.player.getState().active,1);e.player.dispose();pass('Replacing a manifest source cannot let the obsolete pending source play or stop the replacement');
 }
 {
  const e=environment({bell:{src:'audio/bell.mp3'},engine:{src:'audio/engine.mp3'}});e.player.play('bell');e.player.setEngine({level:.3,speed:2});await flush();const bell=e.context.sources.find(source=>!source.loop),engine=e.context.sources.find(source=>source.loop);assert.equal(e.timers.size,1);e.runTimers();assert(bell.stopped&&bell.disconnected);assert(!engine.stopped);assert.equal(e.player.getState().active,1);e.player.dispose();
  const natural=environment({tap:{src:'audio/tap.mp3'}});natural.player.play('tap');await flush();const node=natural.context.sources[0];node.onended();assert.equal(natural.player.getState().active,0);assert.equal(natural.timers.size,0);assert.equal(node.stopped,false);natural.player.dispose();pass('A missing onended is physically stopped by the watchdog; normal completion only cleans up');
 }
 {
  const open=deferred(),close=deferred(),e=environment({doorOpen:{src:'audio/open.mp3'},doorClose:{src:'audio/close.mp3'}},{fetch:src=>src.includes('open')?open.promise:close.promise});assert(e.player.play('door-open'));assert(e.player.play('door-close'));close.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();open.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,1);assert.equal(e.player.getState().clips[0].kind,'doorClose');e.player.dispose();pass('Door-open/close aliases are separate clips with cancellation when direction reverses');
 }
 {
  const resume=deferred(),e=environment({card:{src:'audio/card.mp3'}});e.context.state='suspended';e.context.resumeImpl=()=>resume.promise;e.player.play('card');assert.equal(e.context.resumes,1);e.player.stopAll();e.context.state='running';resume.resolve();await flush();assert.equal(e.fetchCount,0);assert.equal(e.context.sources.length,0);e.player.dispose();pass('Cancellation while context resume is pending does not proceed to fetching or playback');
 }
 {
  const request=deferred(),e=environment({card:{src:'audio/card.mp3'}},{fetch:()=>request.promise});e.player.play('card');e.player.dispose();request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().cachedSources,0);assert.equal(e.player.getState().active,0);assert.equal(e.player.play('card'),false);assert.equal(e.player.setEngine({level:1,speed:1}),false);assert.equal((await e.player.preload()).length,0);pass('Disposal cancels pending work, releases caches and rejects all later playback');
 }
 {
  const e=environment({engineIdle:{src:'audio/idle.wav',gain:.8,loopStart:.1,loopEnd:2},engineRunning:{src:'audio/running.wav',gain:.4},engine:{src:'audio/legacy.wav'}},{volumes:{engine:.5,engineIdle:0,engineRunning:0}});
  for(let i=0;i<100;i++)assert(e.player.setEngine({level:.6,speed:0}));await flush();
  assert.equal(e.fetchCount,2);assert.equal(e.context.sources.length,2);assert.equal(e.player.getState().active,2);assert.equal(e.timers.size,0);assert(!e.urls.includes('audio/legacy.wav'));
  const [idle,running]=e.context.sources,[idleGain,runningGain]=e.context.gains;
  assert(idle.loop&&running.loop);assert.equal(idle.loopStart,.1);assert.equal(idle.loopEnd,2);assert(Math.abs(idleGain.gain.value-.6*.5*.8)<1e-9);assert.equal(runningGain.gain.value,0);
  e.player.setEngine({level:.6,speed:2.25});const stems=e.player.getState().engine.stems;
  assert(stems.every(stem=>Math.abs(stem.weight-Math.SQRT1_2)<1e-9));
  assert(Math.abs((idleGain.gain.value/(.6*.5*.8))**2+(runningGain.gain.value/(.6*.5*.4))**2-1)<1e-9);
  const before=runningGain.gain.value;e.player.setEngine({level:.3,speed:2.25});assert(Math.abs(runningGain.gain.value-before*.5)<1e-9,'host PA duck must remain a single linear level factor');
  e.player.setEngine({level:.3,speed:8.3});assert(Math.abs(idleGain.gain.value)<1e-9);assert(Math.abs(runningGain.gain.value-.3*.5*.4)<1e-9);assert.equal(idle.playbackRate.value,1);assert(Math.abs(running.playbackRate.value-1.08)<1e-9);
  assert(idleGain.gain.targets.every(target=>target.constant>=.35));assert.equal(e.context.sources.length,2);e.player.dispose();assert(idle.stopped&&running.stopped);pass('Idle/running form one equal-power pair with shared engine volume and the host PA duck applied once');
 }
 {
  for(const kind of ['engineIdle','engineRunning']){
   const e=environment({[kind]:{src:'audio/only.wav'},engine:{src:'audio/legacy.wav'}},{volumes:{engine:.4,engineIdle:0,engineRunning:0}});assert(e.player.setEngine({level:.5,speed:4}));await flush();
   assert.equal(e.context.sources.length,1);assert.equal(e.player.getState().clips[0].kind,kind);assert(Math.abs(e.context.gains[0].gain.value-.2)<1e-9);assert.equal(e.player.getState().engine.stems[0].weight,1);e.player.dispose();
  }
  pass('Either engine stem works at full weight when the other stem is absent');
 }
 {
  const late=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}},{fetch:src=>src.includes('running')?late.promise:Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});
  e.player.setEngine({level:.4,speed:2.25});await flush();assert.equal(e.context.sources.length,1);assert.equal(e.context.gains[0].gain.value,.4);assert.equal(e.player.getState().pending,1);
  late.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,2);assert(e.context.gains.every(gain=>Math.abs(gain.gain.value-.4*Math.SQRT1_2)<1e-9));e.player.dispose();pass('A ready stem holds the full level while its partner loads, then both crossfade');
 }
 {
  const e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}},{fetch:src=>Promise.resolve(src.includes('running')?{ok:false,status:404}:{ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});
  e.player.setEngine({level:.35,speed:7});await flush();assert.equal(e.player.getState().active,1);assert.equal(e.player.getState().failedSources,1);assert.equal(e.context.gains[0].gain.value,.35);
  for(let i=0;i<20;i++)assert(e.player.setEngine({level:.35,speed:7}));assert.equal(e.fetchCount,2);assert.equal(e.context.sources.length,1);
  e.setFetch(()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))}));await e.player.preload();e.player.setEngine({level:.35,speed:7});await flush();assert.equal(e.player.getState().active,2);assert.equal(e.context.sources.length,2);assert.equal(e.fetchCount,3);e.player.dispose();pass('One failed stem leaves its partner audible, avoids retry loops and can recover through preload');
 }
 {
  const e=environment({engineIdle:{src:'audio/bad-idle.wav'},engineRunning:{src:'audio/bad-running.wav'},engine:{src:'audio/legacy.wav'}},{fetch:src=>Promise.resolve(src.includes('bad')?{ok:false,status:404}:{ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});
  e.player.setEngine({level:.25,speed:4});await flush();assert.equal(e.player.getState().active,0);assert(e.player.setEngine({level:.25,speed:4}));await flush();assert.equal(e.context.sources.length,1);assert.equal(e.player.getState().clips[0].kind,'engine');assert.equal(e.context.gains[0].gain.value,.25);e.player.dispose();pass('The legacy engine remains a fallback when both new stems fail');
 }
 {
  const decode=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}});e.context.decodeImpl=()=>decode.promise;
  e.player.setEngine({level:.9,speed:7});await flush();assert.equal(e.context.decodes,2);e.player.stopAll('engine');for(let i=0;i<20;i++)e.player.setEngine({level:.2,speed:2.25});
  decode.resolve({duration:10});await flush();assert.equal(e.context.sources.length,2);assert.equal(e.player.getState().active,2);assert(e.context.gains.every(gain=>Math.abs(gain.gain.value-.2*Math.SQRT1_2)<1e-9));
  e.player.stopAll('engineRunning');assert(e.context.sources.every(source=>source.stopped&&source.disconnected));assert.equal(e.player.getState().active,0);e.player.dispose();pass('Cancelling and restarting both delayed decodes cannot resurrect old or duplicate engine loops');
 }
 {
  const resume=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}});e.context.state='suspended';e.context.resumeImpl=()=>resume.promise;
  e.player.setEngine({level:.4,speed:3});e.player.stopAll('engine');e.context.state='running';resume.resolve();await flush();assert.equal(e.fetchCount,0);assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().active,0);e.player.dispose();pass('Engine-family cancellation during context resume prevents both later fetches');
 }
 {
  const old=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/old-running.wav'}},{fetch:src=>src.includes('old')?old.promise:Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});
  e.player.setEngine({level:.3,speed:2});await flush();const idle=e.context.sources[0];e.manifest.effects.engineRunning.src='audio/new-running.wav';e.player.setEngine({level:.3,speed:2});await flush();assert.equal(e.context.sources.length,2);assert(!idle.stopped);
  old.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,2);assert.equal(e.player.getState().active,2);assert(e.player.getState().clips.every(clip=>!clip.src.includes('old')));e.player.dispose();pass('Replacing a pending running stem preserves idle and prevents obsolete audio from joining the pair');
 }
 {
  const decode=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}});e.context.decodeImpl=()=>decode.promise;e.player.setEngine({level:.4,speed:3});await flush();e.volumes.engine=0;
  decode.resolve({duration:10});await flush();assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().active,0);assert.equal(e.player.setEngine({level:.4,speed:3}),false);e.player.dispose();pass('Muting the shared engine slider during decode suppresses both stems before source creation');
 }
 {
  const late=deferred(),e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'},meow:{src:'audio/cat.wav'}},{fetch:src=>src.includes('running')?late.promise:Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))})});
  e.player.setEngine({level:.4,speed:3});e.player.play('meow');await flush();const idle=e.context.sources.find(source=>source.loop),cat=e.context.sources.find(source=>!source.loop);e.player.stopAll('engine');assert(idle.stopped&&!cat.stopped);
  late.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,2);assert.equal(e.player.getState().active,1);assert(!e.player.getState().engine.playing);e.player.dispose();pass('Stopping the engine family cancels its pending partner and leaves unrelated events playing');
 }
 {
  const e=environment({engineIdle:{src:'audio/idle.wav'},engineRunning:{src:'audio/running.wav'}});e.player.setEngine({level:.4,speed:2.25});await flush();e.context.sources[1].onended();assert.equal(e.player.getState().active,1);assert.equal(e.context.gains[0].gain.value,.4);
  e.player.setEngine({level:.4,speed:2.25});await flush();assert.equal(e.context.sources.length,3);assert.equal(e.player.getState().active,2);assert(e.player.getState().engine.stems.every(stem=>Math.abs(stem.weight-Math.SQRT1_2)<1e-9));e.player.dispose();pass('An unexpectedly ended stem releases its slot and restarts without duplicating the surviving loop');
 }
 {
  const e=environment({announcement:{src:'audio/pa-chime.wav'},cloud:{src:'audio/cloud-chime.wav'}});assert(e.player.play('announcement'));assert(e.player.play('chime'));assert(e.player.play('chime'));await flush();
  assert.equal(e.context.sources.length,2);assert.equal(e.player.getState().active,2);assert(e.player.getState().clips.some(clip=>clip.kind==='announcement'));assert(e.player.getState().clips.some(clip=>clip.kind==='cloud'));
  const pa=e.context.sources[0],cloud=e.context.sources[1];e.player.stopAll('chime');assert(cloud.stopped&&!pa.stopped);e.player.dispose();pass('Cloud chime aliases have their own single-instance clip and do not replace the PA chime');
 }
 {
  const request=deferred(),e=environment({card:{src:'audio/card.wav'}},{fetch:()=>request.promise});assert(e.player.play('card'));assert(e.player.play('card'));assert.equal(e.player.getState().pending,2);assert.equal(e.fetchCount,1);
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,2);assert.equal(e.context.decodes,1);assert(e.context.sources.every(source=>source.started&&!source.loop));e.player.dispose();pass('Two card taps in the same frame keep two playback nodes while sharing fetch and decode');
 }
 {
  const request=deferred(),e=environment({card:{src:'audio/card.wav',maxInstances:99}},{fetch:()=>request.promise});for(let i=0;i<10;i++)assert(e.player.play('card'));assert.equal(e.player.getState().pending,3);assert.equal(e.fetchCount,1);
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();await flush();assert.equal(e.context.sources.length,3);assert.equal(e.context.decodes,1);assert(e.player.play('card'));assert.equal(e.player.getState().active,3);
  e.context.sources[0].onended();assert(e.player.play('card'));await flush();assert.equal(e.context.sources.length,4);assert.equal(e.player.getState().active,3);e.player.dispose();pass('The card cap counts loading and playing nodes together and reuses an ended slot');
 }
 {
  const request=deferred(),decode=deferred(),e=environment({card:{src:'audio/card.wav'},absent:{src:null}},{fetch:()=>request.promise});
  e.context.decodeImpl=()=>decode.promise;const pending=e.player.preload();
  assert.equal(e.player.getState().assets.total,1);assert.equal(e.player.getState().assets.loading,1);assert.equal(e.player.getState().assets.ready,0);
  request.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))});await flush();
  assert.equal(e.player.getState().assets.loading,1,'fetched bytes are not yet decoded audio');assert.equal(e.context.sources.length,0);
  decode.resolve({duration:1});await pending;
  assert.equal(e.player.getState().assets.ready,1);assert.equal(e.player.getState().assets.loading,0);assert.equal(e.context.sources.length,0);
  e.player.dispose();pass('Asset readiness distinguishes loading, decoding and ready clips without claiming silent preload is playback');
 }
 {
  const e=environment({meow:{src:'audio/missing-cat.mp3'}},{fetch:()=>Promise.resolve({ok:false,status:404})});
  await e.player.preload();assert.equal(e.player.getState().assets.failed,1);assert.equal(e.player.getState().assets.ready,0);assert.match(e.player.getState().assets.items[0].error,/404/);
  e.setFetch(()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(8))}));await e.player.preload();
  assert.equal(e.player.getState().assets.failed,0);assert.equal(e.player.getState().assets.ready,1);
  e.player.dispose();pass('Detailed asset errors identify failed files and clear when a new preload repairs them');
 }
 {
  const e=environment({bell:{src:'audio/bell.wav'}});e.context.state='suspended';e.context.resumeImpl=()=>Promise.resolve();
  assert(e.player.play('bell'));await flush();assert.equal(e.context.sources.length,0);assert.equal(e.player.getState().playing,0);assert.equal(e.fetchCount,0);assert.match(e.player.getState().lastError,/suspended/);
  e.player.dispose();pass('An audio context that remains suspended never creates a falsely playing effect node');
 }
 console.log(JSON.stringify({result:'PASS',checks:checks.length,limitation:'WebAudio/fetch are deterministic test doubles; actual clip content and speaker output require separate browser verification.'},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
