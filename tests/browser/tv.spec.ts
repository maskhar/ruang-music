import {test,expect} from '@playwright/test';

const token='T'.repeat(43);
test('tampilan TV tanpa login menampilkan nama request, antrean realtime, tanpa player atau nomor WhatsApp',async({page},info)=>{
  const requests:string[]=[];let socket:any;
  if(info.project.name==='desktop')await page.setViewportSize({width:1920,height:1080});
  const track=(title:string)=>({title,artist:'Red Valley',image:'',requester:'Rina Wijaya',durationMs:180000});
  await page.route('**/api/**',route=>{requests.push(route.request().url());if(route.request().url().endsWith(`/api/tv/${token}`))return route.fulfill({json:{roomName:'Cafe Senja',current:track('Marah'),queue:[track('Merah')],playback:{paused:false,positionMs:30000,durationMs:180000,updatedAt:Date.now()}}});return route.fulfill({status:403,json:{error:'No access'}});});
  await page.routeWebSocket('**/tv/ws**',ws=>{socket=ws;ws.send(JSON.stringify({type:'tv_snapshot',data:{roomName:'Cafe Senja',current:track('Marah'),queue:[track('Merah')],playback:{paused:false,positionMs:30000,durationMs:180000,updatedAt:Date.now()}}}));});
  await page.goto(`/tv/${token}`);
  await expect(page.getByRole('heading',{name:'Marah'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Lagu sedang diputar'}).getByText('Diminta oleh Rina Wijaya')).toBeVisible();
  await expect(page.getByText('Merah')).toBeVisible();
  await expect(page.getByText('Nama peminta ditampilkan')).toHaveCount(0);
  await page.screenshot({path:`test-results/tv-${info.project.name}.png`,fullPage:true});
  expect(requests.every(url=>url.endsWith(`/api/tv/${token}`))).toBe(true);
  await expect(page.getByRole('button',{name:'Layar penuh'})).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(1);
  socket.send(JSON.stringify({type:'tv_snapshot',data:{roomName:'Cafe Senja',current:null,queue:[],playback:null}}));
  await expect(page.getByRole('heading',{name:'Hari ini, dengar apa?'})).toBeVisible();
  await expect(page.getByText('Belum ada request berikutnya.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  if(info.project.name==='desktop')expect(await page.evaluate(()=>document.documentElement.scrollHeight<=window.innerHeight)).toBe(true);
});

test('fullscreen button enters/exits and announces unsupported browser state',async({page})=>{
  await page.route(`**/api/tv/${token}`,route=>route.fulfill({json:{roomName:'Cafe Senja',current:null,queue:[],playback:null}}));
  await page.routeWebSocket('**/tv/ws**',ws=>ws.send(JSON.stringify({type:'tv_snapshot',data:{roomName:'Cafe Senja',current:null,queue:[],playback:null}})));
  await page.goto(`/tv/${token}`);
  const button=page.getByRole('button',{name:'Layar penuh'});
  await page.evaluate(()=>{
    const screen=document.querySelector('.tv-screen') as HTMLElement;
    Object.defineProperty(document,'fullscreenElement',{configurable:true,value:null});
    Object.defineProperty(screen,'requestFullscreen',{configurable:true,value:async()=>{
      Object.defineProperty(document,'fullscreenElement',{configurable:true,value:screen});
      document.dispatchEvent(new Event('fullscreenchange'));
    }});
    Object.defineProperty(document,'exitFullscreen',{configurable:true,value:async()=>{
      Object.defineProperty(document,'fullscreenElement',{configurable:true,value:null});
      document.dispatchEvent(new Event('fullscreenchange'));
    }});
  });
  await button.click();
  await expect(page.getByRole('button',{name:'Keluar layar penuh'})).toBeVisible();
  await page.getByRole('button',{name:'Keluar layar penuh'}).click();
  await expect(page.getByRole('button',{name:'Layar penuh'})).toBeVisible();
  await page.evaluate(()=>Object.defineProperty(document.querySelector('.tv-screen'),'requestFullscreen',{configurable:true,value:async()=>{throw new Error('Fullscreen denied');}}));
  await button.click();
  await expect(page.getByRole('alert')).toContainText('Browser tidak mengizinkan layar penuh');
});

test('TV fits varied desktop sizes and resizes without clipping main panels',async({page},info)=>{
  test.skip(info.project.name!=='desktop','Desktop viewport sizing test');
  const track={title:'Judul yang cukup panjang untuk membungkus dua baris',artist:'Penyanyi dan teman-temannya',image:'',requester:'Rina Wijaya',durationMs:180000};
  await page.route(`**/api/tv/${token}`,route=>route.fulfill({json:{roomName:'Cafe Senja',current:track,queue:Array.from({length:4},()=>track),queueCount:4,playback:{paused:false,positionMs:30000,durationMs:180000,updatedAt:Date.now()}}}));
  await page.routeWebSocket('**/tv/ws**',ws=>ws.send(JSON.stringify({type:'tv_snapshot',data:{roomName:'Cafe Senja',current:track,queue:Array.from({length:4},()=>track),queueCount:4,playback:{paused:false,positionMs:30000,durationMs:180000,updatedAt:Date.now()}}})));
  for(const {width,height} of [{width:1579,height:893},{width:1366,height:768},{width:1280,height:720},{width:1152,height:600},{width:1920,height:1080}]){
    await page.setViewportSize({width,height});
    await page.goto(`/tv/${token}`);
    await expect(page.getByRole('heading',{name:track.title})).toBeVisible();
    const dimensions=await page.evaluate(()=>{
      const screen=document.querySelector('.tv-screen')!.getBoundingClientRect();
      const queue=document.querySelector('.tv-queue')!.getBoundingClientRect();
      const art=document.querySelector('.tv-art')!.getBoundingClientRect();
      const footer=document.querySelector('.tv-footer')!.getBoundingClientRect();
      return {documentWidth:document.documentElement.scrollWidth,documentHeight:document.documentElement.scrollHeight,screenBottom:screen.bottom,queueBottom:queue.bottom,artBottom:art.bottom,footerBottom:footer.bottom};
    });
    expect(dimensions.documentWidth).toBeLessThanOrEqual(width);
    expect(dimensions.documentHeight).toBeLessThanOrEqual(height);
    expect(Math.max(dimensions.screenBottom,dimensions.queueBottom,dimensions.artBottom,dimensions.footerBottom)).toBeLessThanOrEqual(height+1);
  }
});

test('TV shows up to 10 requests and auto-scrolls a long desktop queue',async({page},info)=>{
  test.skip(info.project.name!=='desktop','Queue auto-scroll is desktop-only');
  const requests=Array.from({length:10},(_,index)=>({title:`Track ${index+1}`,artist:'Red Valley',image:'',requester:'Rina Wijaya',durationMs:180000}));
  const data={roomName:'Cafe Senja',current:{...requests[0],title:'Now Playing'},queue:requests,queueCount:requests.length,playback:{paused:false,positionMs:30000,durationMs:180000,updatedAt:Date.now()}};
  await page.route(`**/api/tv/${token}`,route=>route.fulfill({json:data}));
  await page.routeWebSocket('**/tv/ws**',ws=>ws.send(JSON.stringify({type:'tv_snapshot',data})));
  await page.setViewportSize({width:1280,height:720});
  await page.goto(`/tv/${token}`);
  const list=page.locator('.tv-queue ol');
  await expect(page.locator('.tv-queue li')).toHaveCount(10);
  await expect(page.getByRole('img',{name:'Visualisasi musik bergerak saat lagu diputar'})).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await list.evaluate(el=>el.scrollTop)).toBeLessThan(40);
  await expect.poll(()=>list.evaluate(el=>el.scrollTop),{timeout:10000}).toBeGreaterThan(0);
});

test('TV visualizer stays still while paused and respects reduced motion',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const current={title:'Marah',artist:'Red Valley',image:'',requester:'Rina Wijaya',durationMs:180000};
  const data={roomName:'Cafe Senja',current,queue:[],queueCount:0,playback:{paused:true,positionMs:30000,durationMs:180000,updatedAt:Date.now()}};
  await page.route(`**/api/tv/${token}`,route=>route.fulfill({json:data}));
  await page.routeWebSocket('**/tv/ws**',ws=>ws.send(JSON.stringify({type:'tv_snapshot',data})));
  await page.goto(`/tv/${token}`);
  await expect(page.getByRole('img',{name:'Visualisasi musik diam'})).toBeVisible();
  expect(await page.locator('.tv-spectrum i').first().evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
});
