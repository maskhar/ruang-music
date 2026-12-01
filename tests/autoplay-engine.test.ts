import test from 'node:test';
import assert from 'node:assert/strict';
import { Queue } from '../server/queue.ts';
import { Store } from '../server/database.ts';

const track=(title:string)=>({uri:'spotify:track:'+title,title,artist:'Artis',album:'',image:'',durationMs:100000,url:'https://open.spotify.com/track/'+title});
const state=(uri:string,positionMs=100,paused=false)=>({uri,positionMs,paused,durationMs:100000});
const who={requester:'Peminta',source:'web' as const};
function fixture(){const store=new Store(':memory:');const calls:any[]=[];store.set('autoplay',{enabled:true,paused:false,shuffle:false,tracks:[track('auto-a'),track('auto-b')],cursor:0});const queue=new Queue(store,{connected:true,api:async(...args:any[])=>{calls.push(args);return null;}});return {store,calls,queue};}
test('request menunggu lagu otomatis selesai, lalu otomatis lanjut setelah request',async()=>{
  const f=fixture();try{
    await f.queue.claim('owner','device');assert.equal(f.queue.autoplayTrack()?.uri,track('auto-a').uri);
    await f.queue.telemetry('owner',state(track('auto-a').uri));
    const before=f.calls.length;await f.queue.enqueue([track('request')],who);
    assert.equal(f.calls.length,before);assert.equal(f.store.list('queued').length,1);
    await f.queue.telemetry('owner',state(track('auto-a').uri,99000));
    await f.queue.telemetry('owner',state(track('auto-a').uri,0,true));
    assert.equal(f.queue.autoplayTrack(),null);assert.equal(f.queue.current()?.title,'request');
    assert.deepEqual(f.calls.at(-1)[2],{uris:[track('request').uri]});
    await f.queue.telemetry('owner',state(track('request').uri));
    await f.queue.telemetry('owner',state(track('request').uri,99000));
    await f.queue.telemetry('owner',state(track('request').uri,0,true));
    assert.equal(f.queue.current(),null);assert.equal(f.queue.autoplayTrack()?.uri,track('auto-b').uri);
    assert.deepEqual(f.calls.at(-1)[2],{uris:[track('auto-b').uri]});
  } finally {f.store.close();}
});
test('request lebih dulu saat player aktif; next pada musik otomatis pindah lagu',async()=>{
  const f=fixture();try{
    await f.queue.enqueue([track('request')],who);
    await f.queue.claim('owner','device');assert.equal(f.queue.current()?.title,'request');assert.equal(f.queue.autoplayTrack(),null);
    await f.queue.next();assert.equal(f.queue.autoplayTrack()?.title,'auto-a');
    await f.queue.next();assert.equal(f.queue.autoplayTrack()?.title,'auto-b');
  } finally {f.store.close();}
});
test('/stop menahan musik otomatis sampai resume eksplisit',async()=>{
  const f=fixture();try{
    await f.queue.claim('owner','device');assert.equal(f.queue.autoplayTrack()?.title,'auto-a');
    await f.queue.stop();assert.equal(f.queue.autoplayTrack(),null);
    assert.equal(f.store.get<any>('autoplay')?.paused,true);
    const count=f.calls.length;await f.queue.refreshAutoplay();await f.queue.telemetry('owner',state('',0,true));
    assert.equal(f.calls.length,count);
    await f.queue.resume();assert.equal(f.store.get<any>('autoplay')?.paused,false);
    assert.equal(f.queue.autoplayTrack()?.title,'auto-b');
  } finally {f.store.close();}
});
test('resume musik otomatis melanjutkan track yang dijeda tanpa mengganti lagu',async()=>{
  const f=fixture();try{
    await f.queue.claim('owner','device');await f.queue.telemetry('owner',state(track('auto-a').uri,28000));
    await f.queue.pause();assert.equal(f.store.get<any>('autoplay')?.paused,true);
    await f.queue.setAutoplayPaused(false);
    assert.equal(f.queue.autoplayTrack()?.title,'auto-a');
    assert.deepEqual(f.calls.at(-1)[2],{uris:[track('auto-a').uri],position_ms:28000});
    assert.equal(f.store.get<any>('autoplay')?.paused,false);
  } finally {f.store.close();}
});
