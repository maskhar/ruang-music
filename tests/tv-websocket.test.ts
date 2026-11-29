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
