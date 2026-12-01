import {test,expect} from '@playwright/test';

test('URL TV lama diganti secara sadar, lalu salin terpisah tanpa rotasi',async({page})=>{
  const url='https://dev-ruangmusic.carubra.com/tv/new-token';
  let rotations=0;
  await page.route('**/api/session',r=>r.fulfill({json:{authenticated:true,user:{id:'owner',name:'Pemilik'},rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/state',r=>r.fulfill({json:{roomId:'default',current:null,queue:[],history:[],playback:{connected:false,paused:true,positionMs:0,durationMs:0,updatedAt:Date.now(),volume:70},spotifyPlayback:{current:null,queue:[],observedAt:Date.now(),paused:true,positionMs:0,durationMs:0,volume:70},spotifyConnected:false,spotifyConfigured:true,whatsappConfigured:false}}));
  await page.route('**/api/rooms',r=>r.fulfill({json:{rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/rooms/default/members',r=>r.fulfill({json:{members:[]}}));
  await page.route('**/api/rooms/default/pairing',r=>r.fulfill({json:{code:null,expiresAt:null}}));
  await page.route('**/api/rooms/default/tv',r=>r.fulfill({json:{url:null,legacy:true}}));
  await page.route('**/api/rooms/default/tv/rotate',r=>{rotations++;return r.fulfill({json:{url}});});
  await page.goto('/?room=default');
  await page.getByRole('button',{name:'Buka pengaturan'}).click();
  await page.locator('details.room-settings-disclosure').filter({hasText:'Tautan TV'}).locator('summary').click();
  await expect(page.getByText('Pertahankan URL lama')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Salin URL TV'})).toHaveCount(0);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Buat URL Baru'}).click();
  await expect.poll(()=>rotations).toBe(1);
  await expect(page.getByLabel('Tautan tampilan TV')).toHaveValue(url);
  await expect(page.getByRole('button',{name:'Salin URL TV'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Buat URL Baru'})).toBeVisible();
  await page.getByRole('button',{name:'Salin URL TV'}).click();
  await expect.poll(()=>rotations).toBe(1);
  await expect(page.getByLabel('Tautan tampilan TV')).toHaveValue(url);
});
