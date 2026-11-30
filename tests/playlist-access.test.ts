import test from 'node:test';
import assert from 'node:assert/strict';
import { Spotify, spotifyReference } from '../server/spotify.ts';
import { Store } from '../server/database.ts';
import { loadConfig } from '../server/config.ts';
import { AppError } from '../server/types.ts';
import { createApp } from '../server/app.ts';
const id='4ksUygfNi4swlzqnVMrcwA';
test('URL playlist pengguna mempertahankan ID tanpa query si',()=>{assert.deepEqual(spotifyReference(`https://open.spotify.com/playlist/${id}?si=zGfrScbuSyOYeIxkcEsrFg`),{type:'playlist',id});});
test('album dan playlist ditolak sebelum API Spotify; URL track tetap satu lagu',async()=>{const store=new Store(':memory:');const spotify=new Spotify(loadConfig({ADMIN_PASSWORD:'test-password-123456',ENCRYPTION_KEY:'a'.repeat(64)}),store);const paths:string[]=[];spotify.api=async(path,method='GET')=>{assert.equal(method,'GET');paths.push(path);return {id,name:'Judul',uri:`spotify:track:${id}`,artists:[{name:'Artis'}],duration_ms:180000};};try{for(const input of [`https://open.spotify.com/album/${id}?si=abc`,`https://open.spotify.com/playlist/${id}?si=abc`,`spotify:album:${id}`,`spotify:playlist:${id}`,'lagu galau playlist'])await assert.rejects(()=>spotify.resolve(input),(e:unknown)=>e instanceof AppError&&e.status===400&&e.message.includes('sementara'));assert.equal(paths.length,0);const tracks=await spotify.resolve(`https://open.spotify.com/track/${id}?si=abc`);assert.equal(tracks.length,1);assert.deepEqual(paths,[`/tracks/${id}`]);}finally{store.close();}});

test('browser dan WhatsApp menolak album/playlist tanpa mengubah antrean',async()=>{
  const groupId='120363500000000123@g.us';
  const config=loadConfig({ADMIN_PASSWORD:'test-password-123456',ENCRYPTION_KEY:'a'.repeat(64),INTEGRATION_TOKEN:'test-token',WHATSAPP_GROUP_IDS:groupId,APP_ORIGIN:'http://127.0.0.1:3210'});
  const app=createApp(config,new Store(':memory:'));
  let calls=0;
  app.spotify.api=async()=>{calls++;throw new Error('Spotify tidak boleh dipanggil');};
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}`;
  try {
    const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password:config.password})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie')!.split(';')[0];
    for(const type of ['album','playlist']){
      const url=`https://open.spotify.com/${type}/${id}?si=test`;
      const web=await fetch(base+'/api/requests',{method:'POST',headers:{Origin:config.origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({input:url})});
      assert.equal(web.status,400);
      assert.match((await web.json() as {error:string}).error,/satu lagu/);
      const wa=await fetch(base+'/api/integrations/whatsapp',{method:'POST',headers:{Authorization:'Bearer test-token','Content-Type':'application/json'},body:JSON.stringify({groupId,senderId:'628123@c.us',messageId:'request-'+type,text:'/play '+url})});
      assert.equal(wa.status,200);
      assert.equal((await wa.json() as {commandFailed:boolean}).commandFailed,true);
    }
    const alias=await fetch(base+'/api/integrations/whatsapp',{method:'POST',headers:{Authorization:'Bearer test-token','Content-Type':'application/json'},body:JSON.stringify({groupId,senderId:'628123@c.us',messageId:'request-alias',text:'/playlist apa saja'})});
    assert.equal((await alias.json() as {commandFailed:boolean}).commandFailed,true);
    assert.equal(calls,0);
    assert.equal(app.store.list('queued').length,0);
  } finally {app.close();}
});
