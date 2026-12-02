/* Generated audio effects with cancellable playback and host synthesis fallback.
 * All sources route through the existing master gain; no context is created.
 * stopAll() invalidates pending work before physically stopping active audio.
 */
(function (global) {
  'use strict';
  const ALIASES = Object.freeze({ stop:'bell', 'stop-bell':'bell', vader:'breath', chime:'cloud', 'door-open':'doorOpen', 'door-close':'doorClose' });
  const LIMITS = Object.freeze({ bell:1, door:1, doorOpen:1, doorClose:1, card:3, meow:1, tap:2, announcement:1, cloud:1, breath:1, engine:1, rain:1 });
  const isEngineKind = kind => kind==='engine'||kind==='engineIdle'||kind==='engineRunning';
  function create(options) {
    options = options || {};
    const getManifest = typeof options.getManifest === 'function' ? options.getManifest : () => global.Bus108AudioManifest || {};
    const fetchAudio = options.fetch || (typeof global.fetch === 'function' ? global.fetch.bind(global) : null);
    const schedule = options.setTimeout || (typeof global.setTimeout === 'function' ? global.setTimeout.bind(global) : null);
    const unschedule = options.clearTimeout || (typeof global.clearTimeout === 'function' ? global.clearTimeout.bind(global) : null);
    const encoded = new Map(), fetched = new Set(), fetching = new Set(), failed = new Map(), generations = new Map(), jobs = new Set(), engineJobs = new Map();
    let decoded = new WeakMap(), ready = new WeakMap(), decoding = new WeakMap(), epoch = 0, nextId = 0, disposed = false;
    let engineDesired = { level:0, speed:0 }, fetchCount = 0, decodeCount = 0, lastError = '';
    const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
    function kindOf(value) { const key=String(value || '').trim();return Object.prototype.hasOwnProperty.call(ALIASES,key)?ALIASES[key]:key; }
    function enabled() { if(disposed)return false;try{return !options.getEnabled || !!options.getEnabled();}catch(_){return false;} }
    function context() { if(disposed)return null;try{const value=options.getAudioContext&&options.getAudioContext();return value&&value.state!=='closed'?value:null;}catch(error){lastError=String(error.message||error);return null;} }
    function volume(kind) { try{const value=Number(options.getVolume?options.getVolume(isEngineKind(kind)?'engine':kind):1);return Number.isFinite(value)?clamp(value,0,1):1;}catch(_){return 0;} }
    function effect(kind) {
      let manifest;try{manifest=getManifest()||{};}catch(_){return null;}
      const entry=manifest.effects&&manifest.effects[kind];
      if(!entry)return null;
      const value=typeof entry==='string'?{src:entry}:entry;
      if(value.enabled===false||typeof value.src!=='string'||!value.src.trim())return null;
      return Object.assign({},value,{src:value.src.trim()});
    }
    function amplitude(entry) { const gain=Number(entry.gain);return Number.isFinite(gain)?clamp(gain,0,2):1; }
    function generation(kind) { return generations.get(isEngineKind(kind)?'engine':kind)||0; }
    function valid(job) { const current=effect(job.kind);return !job.done&&jobs.has(job)&&enabled()&&job.epoch===epoch&&job.generation===generation(job.kind)&&job.context.state!=='closed'&&current&&current.src===job.src; }
    function smooth(param,value,at,seconds) { if(!param)return;if(typeof param.setTargetAtTime==='function')param.setTargetAtTime(value,at,seconds);else if(typeof param.setValueAtTime==='function')param.setValueAtTime(value,at);else param.value=value; }
    function finish(job,reason,physicalStop) {
      if(job.done)return;
      job.done=true;job.state=reason||'ended';jobs.delete(job);
      if(job.timer!=null&&unschedule){unschedule(job.timer);job.timer=null;}
      if(job.source){job.source.onended=null;if(physicalStop){try{job.source.stop();}catch(_){}}}
      for(const node of job.nodes){try{node.disconnect();}catch(_){}}
      job.nodes.length=0;
      if(engineJobs.get(job.kind)===job)engineJobs.delete(job.kind);
      if(isEngineKind(job.kind)&&engineDesired.level>0)updateEngineParameters();
    }
    function loadBytes(src) {
      if(!encoded.has(src)){
        fetching.add(src);
        const loading=(async()=>{
          if(!fetchAudio)throw new Error('효과음 파일을 불러올 수 없습니다.');
          fetchCount++;
          const response=await fetchAudio(src);
          if(!response||!response.ok)throw new Error('효과음 응답 '+(response&&response.status||'없음'));
          const bytes=await response.arrayBuffer();
          if(!bytes||!bytes.byteLength)throw new Error('효과음 파일이 비어 있습니다.');
          if(!disposed)fetched.add(src);
          return bytes;
        })();
        encoded.set(src,loading);
        loading.finally(()=>fetching.delete(src)).catch(()=>{});
        loading.catch(()=>{if(encoded.get(src)===loading)encoded.delete(src);});
      }
      return encoded.get(src);
    }
    function loadDecoded(c,src) {
      if(!decoded.has(c))decoded.set(c,new Map());
      if(!ready.has(c))ready.set(c,new Set());
      if(!decoding.has(c))decoding.set(c,new Set());
      const cache=decoded.get(c);
      if(!cache.has(src)){
        const pending=decoding.get(c);pending.add(src);
        const loading=(async()=>{const bytes=await loadBytes(src);if(disposed)throw new Error('효과음 재생이 종료되었습니다.');decodeCount++;const buffer=await c.decodeAudioData(bytes.slice(0));if(!buffer||!Number.isFinite(buffer.duration)||buffer.duration<=0)throw new Error('효과음 길이를 확인할 수 없습니다.');if(!disposed)ready.get(c).add(src);return buffer;})();
        cache.set(src,loading);
        loading.finally(()=>pending.delete(src)).catch(()=>{});
        loading.catch(()=>{if(cache.get(src)===loading)cache.delete(src);});
      }
      return cache.get(src);
    }
    function engineWeight(job) {
      if(job.kind==='engine')return 1;
      const idle=engineJobs.get('engineIdle'),running=engineJobs.get('engineRunning');
      const hasIdle=!!idle&&!idle.done&&!!idle.source,hasRunning=!!running&&!running.done&&!!running.source;
      // A delayed or unavailable second stem must not leave the ready stem quiet.
      if(!hasIdle||!hasRunning)return job.source?1:0;
      const speed=clamp((engineDesired.speed-.3)/3.9,0,1),blend=speed*speed*(3-2*speed);
      return job.kind==='engineIdle'?Math.cos(blend*Math.PI/2):Math.sin(blend*Math.PI/2);
    }
    function engineParameters(job) {
      const now=job.context.currentTime,entry=effect(job.kind)||job.entry;
      const rate=clamp(Number(entry.playbackRate)||1,.25,3)*(job.kind==='engineIdle'?1:.92+.16*clamp(engineDesired.speed/8.3,0,1));
      const weight=engineWeight(job);
      smooth(job.source&&job.source.playbackRate,rate,now,.18);
      // The host's level already includes its PA duck. Apply the engine slider
      // once, then distribute that level between the two equal-power stems.
      smooth(job.gain&&job.gain.gain,engineDesired.level*volume('engine')*amplitude(entry)*weight,now,.35);
      job.rate=rate;job.weight=weight;
    }
    function updateEngineParameters() { for(const job of engineJobs.values())if(!job.done&&job.source)engineParameters(job); }
    function engineEntries() {
      const entries=new Map();
      for(const kind of ['engineIdle','engineRunning']){const entry=effect(kind);if(entry&&!failed.has(entry.src))entries.set(kind,entry);}
      if(!entries.size){const entry=effect('engine');if(entry&&!failed.has(entry.src))entries.set('engine',entry);}
      return entries;
    }
    async function start(job) {
      let stage='resume';
      try{
        if(job.context.state!=='running'&&typeof job.context.resume==='function')await job.context.resume();
        if(!valid(job)){finish(job,'cancelled',false);return;}
        if(job.context.state!=='running')throw new Error('Audio context is '+job.context.state);
        stage='load';const buffer=await loadDecoded(job.context,job.src);
        if(!valid(job)||volume(job.kind)===0||isEngineKind(job.kind)&&engineDesired.level<=0){finish(job,'cancelled',false);return;}
        stage='connect';
        const source=job.context.createBufferSource(),gain=job.context.createGain();
        job.source=source;job.gain=gain;job.nodes.push(source,gain);source.buffer=buffer;
        const entry=effect(job.kind)||job.entry;
        job.loop=isEngineKind(job.kind)||entry.loop===true||job.kind==='rain'&&entry.loop!==false;
        source.loop=job.loop;
        if(job.loop){const loopStart=Number(entry.loopStart),loopEnd=Number(entry.loopEnd);if(Number.isFinite(loopStart)&&loopStart>=0&&loopStart<buffer.duration)source.loopStart=loopStart;if(Number.isFinite(loopEnd)&&loopEnd>source.loopStart&&loopEnd<=buffer.duration)source.loopEnd=loopEnd;}
        let destination;try{destination=options.getDestination&&options.getDestination();}catch(_){}
        source.connect(gain);gain.connect(destination||job.context.destination);
        const now=job.context.currentTime,baseRate=clamp(Number(entry.playbackRate)||1,.25,3);
        if(source.playbackRate)source.playbackRate.value=baseRate;
        if(isEngineKind(job.kind)){gain.gain.value=0;engineParameters(job);}else{gain.gain.value=volume(job.kind)*amplitude(entry);job.rate=baseRate;}
        source.onended=()=>finish(job,'ended',false);
        if(!valid(job)){finish(job,'cancelled',true);return;}
        source.start(now+.006);job.state='playing';job.startedAt=now+.006;
        if(isEngineKind(job.kind))updateEngineParameters();
        // SourceNode normally fires onended. Stop physically if an implementation
        // misses it so a later mute cannot leave an orphaned one-shot behind.
        if(!job.loop&&schedule)job.timer=schedule(()=>finish(job,'watchdog',true),Math.ceil((buffer.duration/baseRate+1.5)*1000));
        failed.delete(job.src);lastError='';
      }catch(error){
        if(!disposed){lastError=String(error&&error.message||error);if(stage==='load')failed.set(job.src,lastError);}
        finish(job,'failed',true);
      }
    }
    function makeJob(kind,entry,c) {
      const job={id:++nextId,kind,src:entry.src,entry,context:c,epoch,generation:generation(kind),state:'loading',done:false,loop:false,source:null,gain:null,nodes:[],timer:null,startedAt:null,rate:1,weight:0};
      jobs.add(job);start(job);return job;
    }
    function play(value) {
      const kind=kindOf(value);
      if(isEngineKind(kind))return setEngine({level:engineDesired.level||1,speed:engineDesired.speed});
      const entry=effect(kind),c=context();
      if(!enabled()||!entry||!c||failed.has(entry.src)||volume(kind)<=0)return false;
      if(kind==='doorOpen')stopAll('doorClose');else if(kind==='doorClose')stopAll('doorOpen');
      let existing=[...jobs].filter(job=>job.kind===kind&&!job.done);
      if(existing.some(job=>job.src!==entry.src)){stopAll(kind);existing=[];}
      // Separate passengers can tap in the same frame. They share cached bytes
      // and decode work, but each accepted card event keeps its own sound node.
      if(kind!=='card'&&existing.some(job=>job.state==='loading'))return true;
      const maximum=clamp(Math.floor(Number(entry.maxInstances)||LIMITS[kind]||2),1,kind==='card'?3:6);
      if(existing.length>=maximum)return true;
      makeJob(kind,entry,c);return true;
    }
    function setEngine(frame) {
      frame=frame||{};
      const level=Number(frame.level),speed=Number(frame.speed);
      engineDesired={level:Number.isFinite(level)?clamp(level,0,1):0,speed:Number.isFinite(speed)?Math.max(0,speed):0};
      const entries=engineEntries(),c=context();
      if(!enabled()||!entries.size||!c||volume('engine')<=0||engineDesired.level<=0){stopAll('engine');return false;}
      for(const [kind,job]of [...engineJobs]){
        const entry=entries.get(kind);
        if(!entry||job.src!==entry.src||job.done||job.context!==c||job.generation!==generation(kind))finish(job,'replaced',true);
      }
      for(const [kind,entry]of entries)if(!engineJobs.has(kind)){
        const pending=makeJob(kind,entry,c);if(!pending.done)engineJobs.set(kind,pending);
      }
      updateEngineParameters();return engineJobs.size>0;
    }
    function stopAll(value) {
      let kind=value==null?null:kindOf(value);if(isEngineKind(kind))kind='engine';
      if(kind)generations.set(kind,generation(kind)+1);else epoch++;
      if(!kind||kind==='engine')engineDesired={level:0,speed:engineDesired.speed};
      for(const job of [...jobs])if(!kind||job.kind===kind||kind==='engine'&&isEngineKind(job.kind))finish(job,'stopped',true);
      if(!kind||kind==='engine')engineJobs.clear();
    }
    async function preload() {
      if(disposed)return[];
      let effects;try{effects=(getManifest()||{}).effects||{};}catch(_){return[];}
      const c=context();
      return Promise.all(Object.keys(effects).map(async kind=>{
        const entry=effect(kind);if(!entry)return{kind,available:false};
        try{if(c)await loadDecoded(c,entry.src);else await loadBytes(entry.src);if(!disposed)failed.delete(entry.src);return{kind,available:!disposed,decoded:!!c};}
        catch(error){if(!disposed){lastError=String(error&&error.message||error);failed.set(entry.src,lastError);}return{kind,available:false,error:String(error&&error.message||error)};}
      }));
    }
    function sourceLabel(src){return src.startsWith('data:')?src.slice(0,src.indexOf(',')<0?40:src.indexOf(','))+' [embedded]':src;}
    function assetState(){
      const c=context(),available=c&&ready.get(c),pending=c&&decoding.get(c);
      let effects;try{effects=(getManifest()||{}).effects||{};}catch(_){effects={};}
      const items=Object.keys(effects).map(kind=>{
        const entry=effect(kind);if(!entry)return null;
        const src=entry.src,state=available&&available.has(src)?'ready':failed.has(src)?'failed':fetching.has(src)||pending&&pending.has(src)?'loading':fetched.has(src)?'fetched':'idle';
        return{kind,src:sourceLabel(src),state,error:failed.get(src)||''};
      }).filter(Boolean);
      return{total:items.length,ready:items.filter(item=>item.state==='ready').length,loading:items.filter(item=>item.state==='loading').length,failed:items.filter(item=>item.state==='failed').length,items};
    }
    function getState(){
      const engines=[...engineJobs.values()],primary=engineJobs.get('engine')||engineJobs.get('engineRunning')||engineJobs.get('engineIdle');
      return{disposed,enabled:enabled(),active:jobs.size,pending:[...jobs].filter(job=>job.state==='loading').length,playing:[...jobs].filter(job=>job.state==='playing').length,clips:[...jobs].map(job=>({id:job.id,kind:job.kind,src:sourceLabel(job.src),state:job.state,loop:job.loop,startedAt:job.startedAt})),engine:{level:engineDesired.level,speed:engineDesired.speed,playing:engines.some(job=>job.state==='playing'),loading:engines.some(job=>job.state==='loading'),rate:primary?primary.rate:null,stems:engines.map(job=>({kind:job.kind,state:job.state,weight:job.weight,rate:job.rate}))},cachedSources:encoded.size,fetchCount,decodeCount,failedSources:failed.size,lastError,assets:assetState()};
    }
    function dispose(){if(disposed)return;stopAll();disposed=true;encoded.clear();fetched.clear();fetching.clear();failed.clear();decoded=new WeakMap();ready=new WeakMap();decoding=new WeakMap();}
    return{play,preload,setEngine,stopAll,getState,dispose};
  }
  global.Bus108GeneratedSounds=Object.freeze({create});
})(window);
