import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createApp} from '../server/app.ts';
import {loadConfig} from '../server/config.ts';
import {Store} from '../server/database.ts';

test('TV WebSocket accepts anonymous viewer and receives initial snapshot',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'test-password-long-enough',ENCRYPTION_KEY:'a'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}`;
  let ws:WebSocket|undefined;
  try {
    const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password:config.password})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie')!.split(';')[0];
    const created=await fetch(base+'/api/rooms/default/tv',{method:'POST',headers:{Origin:config.origin,Cookie:cookie}});
    assert.equal(created.status,201);
    const {url}=await created.json() as {url:string};
    const token=url.split('/tv/')[1];
    ws=new WebSocket(`${base.replace('http:','ws:')}/tv/ws?token=${token}`,{headers:{Origin:config.origin}});
    const message=await new Promise<string>((resolve,reject)=>{
      ws!.once('message',data=>resolve(String(data)));
      ws!.once('error',reject);
      ws!.once('unexpected-response',(_req,response)=>reject(new Error(`WebSocket rejected: ${response.statusCode}`)));
    });
    assert.equal(JSON.parse(message).type,'tv_snapshot');
  } finally { ws?.terminate();app.close(); }
});

test('TV shows fresh Spotify playback from the room player when no app request is active',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'test-password-long-enough',ENCRYPTION_KEY:'a'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}`;
  try {
    const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password:config.password})});
    const cookie=login.headers.get('set-cookie')!.split(';')[0];
    const created=await fetch(base+'/api/rooms/default/tv',{method:'POST',headers:{Origin:config.origin,Cookie:cookie}});
    const {url}=await created.json() as {url:string};
    const token=url.split('/tv/')[1];
    const rt=app.runtime('default');
    const [request]=rt.store.add([{uri:'spotify:track:starting',title:'Menunggu konfirmasi',artist:'Penyanyi',album:'Single',image:'',durationMs:180000,url:'https://open.spotify.com/track/starting'}],{requester:'Rina',source:'web'});
    request.status='starting';rt.store.save(request);rt.store.set('activeRequest',request.id);
    const starting=await fetch(base+`/api/tv/${token}`);
    const startingData=await starting.json() as {current:{title:string;status:string}|null;playback:unknown};
    assert.equal(startingData.current?.title,'Menunggu konfirmasi');
    assert.equal(startingData.current?.status,'starting');
    assert.ok(startingData.playback);
    request.status='completed';rt.store.save(request);rt.store.set('activeRequest',null);
    rt.queue.lease={connectionId:'player-1',deviceId:'device-1',updatedAt:Date.now()};
    rt.observer.state={current:{uri:'spotify:track:observed',title:'Sedang Berputar',artist:'Penyanyi',album:'Single',image:'',durationMs:180000,url:'https://open.spotify.com/track/observed'},queue:[],observedAt:Date.now(),paused:false,positionMs:42000,durationMs:180000,deviceId:'device-1',deviceName:'Player browser',volume:70,syncError:'',filteredCount:0};
    const response=await fetch(base+`/api/tv/${token}`);
    assert.equal(response.status,200);
    const data=await response.json() as {current:{title:string;requester:string}|null;playback:{paused:boolean;positionMs:number}|null};
    assert.equal(data.current?.title,'Sedang Berputar');
    assert.equal(data.current?.requester,'Spotify');
    assert.equal(data.playback?.paused,false);
    assert.equal(data.playback?.positionMs,42000);

    rt.observer.state={...rt.observer.state,deviceId:'different-device',observedAt:Date.now()};
    const unrelated=await fetch(base+`/api/tv/${token}`);
    assert.equal((await unrelated.json() as {current:unknown}).current,null);
  } finally { app.close(); }
});
