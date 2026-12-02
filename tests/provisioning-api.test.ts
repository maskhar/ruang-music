import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.ts';
import {loadConfig} from '../server/config.ts';
import {Store} from '../server/database.ts';

test('admin mengelola provisioning per ruang; owner hanya membaca ruang miliknya',async()=>{
  const config=loadConfig({ADMIN_PASSWORD:'admin-password-long-enough',ENCRYPTION_KEY:'d'.repeat(64),APP_ORIGIN:'http://127.0.0.1:3210',SPOTIFY_CLIENT_ID:'test'});
  const app=createApp(config,new Store(':memory:'));
  await new Promise<void>(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+((app.server.address() as {port:number}).port);
  const originalFetch=globalThis.fetch;
  try{
    const call=(path:string,method='GET',body?:unknown,cookie='')=>originalFetch(base+path,{method,headers:{Origin:config.origin,Cookie:cookie,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const login=async(email='owner@local',password=config.password)=>{
      const response=await call('/api/login','POST',{email,password});assert.equal(response.status,200);
      return response.headers.get('set-cookie')!.split(';')[0];
    };
    const admin=await login();
    const create=await call('/api/admin/users','POST',{email:'cafe@example.test',name:'Pemilik Cafe',password:'owner-password-long',roomName:'Kopi Utama',role:'owner'},admin);
    assert.equal(create.status,201);
    const ownerCookie=await login('cafe@example.test','owner-password-long');
    const otherCreate=await call('/api/admin/users','POST',{email:'other@example.test',name:'Pemilik Lain',password:'other-password-long',roomName:'Kafe Lain',role:'owner'},admin);assert.equal(otherCreate.status,201);
    const otherCookie=await login('other@example.test','other-password-long');
    const rooms=(await (await call('/api/rooms','GET',undefined,admin)).json() as any).rooms;
    const room=rooms.find((item:any)=>item.name==='Kopi Utama');assert.ok(room);
    assert.equal((await call('/api/admin/provisioning','GET',undefined,ownerCookie)).status,403);
    const initial=await call('/api/rooms/'+room.id+'/provisioning','GET',undefined,ownerCookie);
    assert.equal(initial.status,200);assert.equal((await initial.json() as any).provisioning.status,'draft');
    const submitted={status:'submitted',cafeName:'Kopi Utama',cafeAddress:'Jalan Merdeka 1',licenseReference:'',submittedAt:Date.UTC(2026,11,2),issuedAt:null,licenseExpiresAt:null,subscriptionExpiresAt:Date.UTC(2027,11,2),spotifyTrialExpiresAt:Date.UTC(2027,0,2),spotifyPremiumExpiresAt:Date.UTC(2027,11,2)};
    assert.equal((await call('/api/admin/provisioning/'+room.id,'PUT',submitted,ownerCookie)).status,403);
    assert.equal((await call('/api/admin/provisioning/'+room.id,'PUT',{...submitted,extra:'no'},admin)).status,400);
    assert.equal((await call('/api/admin/provisioning/'+room.id,'PUT',{...submitted,status:'issued'},admin)).status,400);
    const saved=await call('/api/admin/provisioning/'+room.id,'PUT',submitted,admin);assert.equal(saved.status,200);
    assert.equal((await saved.json() as any).provisioning.status,'submitted');
    const ownerView=await call('/api/rooms/'+room.id+'/provisioning','GET',undefined,ownerCookie);assert.equal(ownerView.status,200);
    assert.equal((await ownerView.json() as any).provisioning.cafeAddress,'Jalan Merdeka 1');
    const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    assert.equal((await originalFetch(base+'/api/admin/provisioning/'+room.id+'/document',{method:'PUT',headers:{Origin:config.origin,Cookie:ownerCookie,'Content-Type':'application/pdf','X-File-Name':'izin.pdf'},body:pdf})).status,403);
    const upload=await originalFetch(base+'/api/admin/provisioning/'+room.id+'/document',{method:'PUT',headers:{Origin:config.origin,Cookie:admin,'Content-Type':'application/pdf','X-File-Name':encodeURIComponent('izin uji.pdf')},body:pdf});assert.equal(upload.status,200);
    const download=await call('/api/rooms/'+room.id+'/license-document','GET',undefined,ownerCookie);assert.equal(download.status,200);assert.equal(await download.text(),pdf.toString());
    assert.equal((await call('/api/rooms/'+room.id+'/license-document','GET',undefined,otherCookie)).status,403);
    assert.equal((await originalFetch(base+'/api/admin/provisioning/'+room.id+'/document',{method:'PUT',headers:{Origin:config.origin,Cookie:admin,'Content-Type':'application/pdf','X-File-Name':'fake.pdf'},body:Buffer.from('not pdf')})).status,400);
    const issued={...submitted,status:'issued',licenseReference:'LMKM-123',issuedAt:Date.UTC(2026,11,3),licenseExpiresAt:Date.UTC(2027,11,3)};
    assert.equal((await call('/api/admin/provisioning/'+room.id,'PUT',issued,admin)).status,200);
    const listed=(await (await call('/api/admin/provisioning','GET',undefined,admin)).json() as any).rooms.find((item:any)=>item.roomId===room.id);
    assert.equal(listed.provisioning.status,'issued');assert.equal(listed.provisioning.licenseReference,'LMKM-123');
    assert.equal((await call('/api/rooms/not-a-room/provisioning','GET',undefined,ownerCookie)).status,403);
  }finally{globalThis.fetch=originalFetch;app.close();}
});
