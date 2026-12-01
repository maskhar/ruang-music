import {test,expect} from '@playwright/test';

test('settings menutup topbar pada breakpoint sidebar mini tanpa overflow',async({page})=>{
  await page.setViewportSize({width:575,height:893});
  await page.route('**/api/session',r=>r.fulfill({json:{authenticated:true,user:{id:'owner',name:'Pemilik'},rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/state',r=>r.fulfill({json:{roomId:'default',current:null,queue:[],history:[],playback:{connected:false,paused:true,positionMs:0,durationMs:0,updatedAt:Date.now(),volume:70},spotifyPlayback:{current:null,queue:[],observedAt:Date.now(),paused:true,positionMs:0,durationMs:0,volume:70},spotifyConnected:false,spotifyConfigured:true,whatsappConfigured:false}}));
  await page.route('**/api/rooms',r=>r.fulfill({json:{rooms:[{id:'default',name:'Ruang utama',role:'owner',groupId:null}]}}));
  await page.route('**/api/rooms/default/members',r=>r.fulfill({json:{members:[]}}));
  await page.route('**/api/rooms/default/pairing',r=>r.fulfill({json:{code:null,expiresAt:null}}));
  await page.goto('/?room=default&view=settings');
  await expect(page.getByRole('heading',{name:'Pengaturan Ruang utama'})).toBeVisible();
  const bounds=await page.locator('.settings-page-content').evaluate(element=>{const rect=element.getBoundingClientRect();return{x:rect.x,y:rect.y,width:rect.width}});
  expect(bounds).toEqual({x:76,y:0,width:499});
  expect(await page.evaluate(()=>document.elementFromPoint(100,20)?.closest('.settings-page-content')!==null)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
