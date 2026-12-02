import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.ts';
import {loadConfig} from '../server/config.ts';
import {Store} from '../server/database.ts';
import {encrypt} from '../server/crypto.ts';
import {scopes} from '../server/spotify.ts';

test('OAuth Spotify meminta izin membaca playlist saat koneksi ulang',()=>{
  assert.match(scopes,/\bplaylist-read-private\b/);
  assert.match(scopes,/\bplaylist-read-collaborative\b/);
});

test('autoplay config terisolasi per ruang dan hanya operator/pemilik yang dapat mengaturnya',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'admin-password-long-enough',ENCRYPTION_KEY:'a'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210',SPOTIFY_CLIENT_ID:'test'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+((app.server.address() as {port:number}).port);
  const login=async(password:string)=>{const response=await fetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password})});assert.equal(response.status,200);return response.headers.get('set-cookie')!.split(';')[0];};
  const call=(path:string,method='GET',body?:unknown,cookie='')=>fetch(base+path,{method,headers:{Origin:config.origin,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  try{
    const owner=await login(config.password);
    const initial=await call('/api/rooms/default/autoplay','GET',undefined,owner);assert.equal(initial.status,200);assert.deepEqual(await initial.json(),{enabled:false,paused:false,shuffle:false,tracks:[]});
    const invalid=await call('/api/rooms/default/autoplay','PUT',{enabled:true,shuffle:false,tracks:[]},owner);assert.equal(invalid.status,400);
    const badInput=await call('/api/rooms/default/autoplay','PUT',{enabled:false,shuffle:false,tracks:['https://open.spotify.com/playlist/4ksUygfNi4swlzqnVMrcwA']},owner);assert.equal(badInput.status,400);
    const saved=await call('/api/rooms/default/autoplay','PUT',{enabled:false,shuffle:true,tracks:[]},owner);assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{enabled:false,paused:false,shuffle:true,tracks:[]});
    assert.equal((await call('/api/rooms/default/autoplay','PUT',{enabled:true,shuffle:false,tracks:[]},'')).status,401);
  }finally{app.close();}
});

test('track Spotify disimpan per ruang; playlist ditolak dan resume memulihkan jeda otomatis',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'admin-password-long-enough',ENCRYPTION_KEY:'b'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210',SPOTIFY_CLIENT_ID:'test'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+((app.server.address() as {port:number}).port);
  const originalFetch=globalThis.fetch;
  let spotifyReads=0;
  globalThis.fetch=(async(...args:Parameters<typeof fetch>)=>{
    const url=String(args[0]);
    if(url.startsWith('https://api.spotify.com/v1/tracks/')){
      spotifyReads++;
      const id=url.split('/').at(-1)!;
      return Response.json({id,uri:'spotify:track:'+id,name:'Lagu '+id[0],artists:[{name:'Artis'}],album:{name:'Album',images:[]},duration_ms:180000,external_urls:{spotify:'https://open.spotify.com/track/'+id}});
    }
    return originalFetch(...args);
  }) as typeof fetch;
  try{
    const response=await originalFetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password:config.password})});
    assert.equal(response.status,200);
    const cookie=response.headers.get('set-cookie')!.split(';')[0];
    const call=(path:string,method='GET',body?:unknown)=>originalFetch(base+path,{method,headers:{Origin:config.origin,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const create=await call('/api/rooms','POST',{name:'Ruang kedua'});assert.equal(create.status,201);
    const other=(await create.json() as {id:string}).id;
    const memberCreated=await call('/api/admin/users','POST',{email:'member@example.test',name:'Anggota',password:'member-password-long',roomId:other,role:'member'});assert.equal(memberCreated.status,201);
    const memberLogin=await originalFetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({email:'member@example.test',password:'member-password-long'})});assert.equal(memberLogin.status,200);
    const memberCookie=memberLogin.headers.get('set-cookie')!.split(';')[0];
    const memberRead=await originalFetch(base+'/api/rooms/'+other+'/autoplay',{headers:{Origin:config.origin,Cookie:memberCookie}});assert.equal(memberRead.status,403);
    const tokens=encrypt({access_token:'test-token',refresh_token:'test-refresh',expiresAt:Date.now()+3600000,scope:'streaming'},config.encryptionKey);
    app.store.set('spotifyTokens',tokens);
    app.runtime(other).store.set('spotifyTokens',tokens);
    const first='A'.repeat(22),second='B'.repeat(22);
    const saveA=await call('/api/rooms/default/autoplay','PUT',{enabled:true,shuffle:false,tracks:['spotify:track:'+first]});
    assert.equal(saveA.status,200);
    const savedA=await saveA.json() as any;
    assert.deepEqual(savedA.tracks.map((track:any)=>track.uri),['spotify:track:'+first]);
    assert.equal(savedA.enabled,true);
    assert.deepEqual(await (await call('/api/rooms/'+other+'/autoplay')).json(),{enabled:false,paused:false,shuffle:false,tracks:[]});
    const saveB=await call('/api/rooms/'+other+'/autoplay','PUT',{enabled:true,shuffle:true,tracks:['https://open.spotify.com/track/'+second+'?si=example']});
    assert.equal(saveB.status,200);
    assert.deepEqual((await saveB.json() as any).tracks.map((track:any)=>track.uri),['spotify:track:'+second]);
    assert.equal(spotifyReads,2);
    const saveTwo=await call('/api/rooms/default/autoplay','PUT',{enabled:true,shuffle:false,tracks:['spotify:track:'+second,'spotify:track:'+first]});
    assert.equal(saveTwo.status,200);
    assert.deepEqual((await saveTwo.json() as any).tracks.map((track:any)=>track.uri),['spotify:track:'+second,'spotify:track:'+first]);
    assert.equal(spotifyReads,4);
    assert.deepEqual((await (await call('/api/rooms/default/autoplay')).json() as any).tracks.map((track:any)=>track.uri),['spotify:track:'+second,'spotify:track:'+first]);
    app.runtime(other).store.set('autoplay',{...app.runtime(other).store.get('autoplay') as object,paused:true});
    assert.equal((await (await call('/api/rooms/'+other+'/autoplay')).json() as any).paused,true);
    const resume=await call('/api/rooms/'+other+'/autoplay/resume','POST',{});
    assert.equal(resume.status,200);
    assert.equal((await resume.json() as any).paused,false);
    assert.equal((await (await call('/api/rooms/'+other+'/autoplay')).json() as any).paused,false);
  }finally{globalThis.fetch=originalFetch;app.close();}
});


test('preview playlist membaca halaman track tanpa menyimpan atau mengubah antrean; 403 dijelaskan',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'admin-password-long-enough',ENCRYPTION_KEY:'c'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210',SPOTIFY_CLIENT_ID:'test'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+((app.server.address() as {port:number}).port);
  const originalFetch=globalThis.fetch;
  const playlistId='4ksUygfNi4swlzqnVMrcwA';
  let forbidden=false,offsets:number[]=[];
  globalThis.fetch=(async(...args:Parameters<typeof fetch>)=>{
    const url=String(args[0]);
    if(url.startsWith('https://api.spotify.com/v1/playlists/')){
      if(url.includes('/tracks?')){
        if(forbidden)return Response.json({error:'forbidden'},{status:403});
        const offset=Number(new URL(url).searchParams.get('offset'));offsets.push(offset);
        const count=Math.min(50,65-offset);
        return Response.json({total:65,items:Array.from({length:count},(_,i)=>{const id=String(offset+i).padStart(22,'0');return {track:{id,type:'track',uri:'spotify:track:'+id,name:'Lagu '+(offset+i),artists:[{name:'Artis'}],album:{name:'Album',images:[]},duration_ms:180000}};})});
      }
      return Response.json({name:'Playlist Uji'});
    }
    return originalFetch(...args);
  }) as typeof fetch;
  try{
    const login=await originalFetch(base+'/api/login',{method:'POST',headers:{Origin:config.origin,'Content-Type':'application/json'},body:JSON.stringify({password:config.password})});
    const cookie=login.headers.get('set-cookie')!.split(';')[0];
    app.store.set('spotifyTokens',encrypt({access_token:'test-token',refresh_token:'test-refresh',expiresAt:Date.now()+3600000,scope:'streaming'},config.encryptionKey));
    const call=(url:string,session=cookie)=>originalFetch(base+'/api/rooms/default/autoplay/playlist-preview',{method:'POST',headers:{Origin:config.origin,Cookie:session,'Content-Type':'application/json'},body:JSON.stringify({url})});
    assert.equal((await call('https://open.spotify.com/playlist/'+playlistId,'')).status,401);
    assert.equal((await call('https://example.com/playlist/'+playlistId)).status,400);
    const response=await call('https://open.spotify.com/playlist/'+playlistId+'?si=abc');assert.equal(response.status,200);
    const preview=await response.json() as any;
    assert.equal(preview.name,'Playlist Uji');assert.equal(preview.tracks.length,65);assert.equal(preview.total,65);assert.equal(preview.truncated,false);
    assert.deepEqual(offsets,[0,50]);
    assert.deepEqual((await (await originalFetch(base+'/api/rooms/default/autoplay',{headers:{Origin:config.origin,Cookie:cookie}})).json() as any).tracks,[]);
    forbidden=true;
    const denied=await call('spotify:playlist:'+playlistId);assert.equal(denied.status,403);
    assert.match((await denied.json() as any).error,/daftar lagunya.*HTTP 403/i);
  }finally{globalThis.fetch=originalFetch;app.close();}
});
