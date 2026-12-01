import {test,expect} from '@playwright/test';

test('autoplay dapat disetel per ruang dengan pencarian, shuffle, dan resume',async({page})=>{
  const uri='spotify:track:1234567890123456789012';
  const track={uri,title:'Lagu Otomatis',artist:'Carubra Artist',album:'Single',image:'',durationMs:180000,url:'https://open.spotify.com/track/1234567890123456789012'};
  let stored:any={enabled:false,paused:true,shuffle:false,tracks:[]};let putBody:any=null,resumes=0;
  await page.route('**/api/session',r=>r.fulfill({json:{authenticated:true,user:{id:'owner',name:'Pemilik'},rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/state',r=>r.fulfill({json:{roomId:'default',current:null,autoplayCurrent:null,queue:[],history:[],playback:{connected:false,paused:true,positionMs:0,durationMs:0,updatedAt:Date.now(),volume:70},spotifyPlayback:{current:null,queue:[],observedAt:Date.now(),paused:true,positionMs:0,durationMs:0,volume:70},spotifyConnected:true,spotifyConfigured:true,whatsappConfigured:false}}));
  await page.route('**/api/rooms',r=>r.fulfill({json:{rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/rooms/default/members',r=>r.fulfill({json:{members:[]}}));
  await page.route('**/api/rooms/default/pairing',r=>r.fulfill({json:{code:null,expiresAt:null}}));
  await page.route('**/api/rooms/default/autoplay',async r=>{
    if(r.request().method()==='GET')return r.fulfill({json:stored});
    putBody=r.request().postDataJSON();stored={...putBody,paused:true,tracks:putBody.tracks.map(()=>track)};return r.fulfill({json:stored});
  });
  await page.route('**/api/rooms/default/autoplay/resume',r=>{resumes++;stored.paused=false;return r.fulfill({json:{ok:true}});});
  await page.route('**/api/search**',r=>r.fulfill({json:{tracks:[track]}}));
  await page.goto('/?room=default&view=settings');
  await expect(page.getByRole('heading',{name:'Musik otomatis'}).last()).toBeVisible();
  await expect(page.getByText('Musik otomatis tertahan setelah /stop.')).toBeVisible();
  await page.getByLabel('Cari lagu atau tempel URL track Spotify').fill('Lagu Otomatis');
  await expect(page.getByText('Carubra Artist')).toBeVisible();
  await page.getByRole('button',{name:'Tambah Lagu Otomatis ke musik otomatis'}).click();
  await page.getByLabel('Aktifkan musik otomatis').check();
  await page.getByLabel('Acak urutan lagu').check();
  await page.getByRole('button',{name:'Simpan perubahan'}).click();
  await expect(page.getByText('Pengaturan musik otomatis tersimpan.')).toBeVisible();
  expect(putBody).toEqual({enabled:true,shuffle:true,tracks:[uri]});
  await page.getByRole('button',{name:'Lanjutkan musik otomatis'}).click();
  await expect(page.getByText('Musik otomatis tertahan setelah /stop.')).toHaveCount(0);
  expect(resumes).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
