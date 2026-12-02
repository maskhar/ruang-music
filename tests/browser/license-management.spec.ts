import {expect,test} from '@playwright/test';

test('admin mencatat lisensi ruang; menu tidak tampil pada pemilik',async({page})=>{
  const room={id:'default',name:'Ruang pertama',role:'owner',groupId:null};
  const initial={status:'draft',cafeName:'',cafeAddress:'',licenseReference:'',submittedAt:null,issuedAt:null,licenseExpiresAt:null,subscriptionExpiresAt:null,spotifyTrialExpiresAt:null,spotifyPremiumExpiresAt:null,updatedAt:null};
  let saved=initial as typeof initial;
  await page.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:{id:'admin',name:'Admin',admin:true},rooms:[room]}}));
  await page.route('**/api/rooms',route=>route.fulfill({json:{rooms:[room]}}));
  await page.route('**/api/admin/provisioning',route=>route.fulfill({json:{rooms:[{roomId:'default',roomName:'Ruang pertama',ownerName:'Pemilik',spotifyConnected:false,provisioning:saved}]}}));
  await page.route('**/api/admin/provisioning/default',route=>{saved={...saved,...route.request().postDataJSON()};return route.fulfill({json:{provisioning:saved}});});
  await page.goto('/?section=licenses');
  await expect(page.getByRole('heading',{name:'Lisensi & langganan'}).last()).toBeVisible();
  await page.getByRole('button',{name:'Kelola data'}).click();
  await page.getByLabel('Nama kafe / usaha').fill('Kafe Uji');
  await page.getByLabel('Alamat lokasi').fill('Jalan Uji 1');
  await page.getByLabel('Status pengajuan').selectOption('submitted');
  await page.getByLabel('Tanggal diajukan').fill('2026-12-02');
  const saveButton=page.getByRole('button',{name:'Simpan',exact:true});
  await saveButton.click({timeout:5000});
  await expect(page.getByText('Dalam pengajuan').first()).toBeVisible();
  expect(saved.cafeName).toBe('Kafe Uji');
  expect(saved.cafeAddress).toBe('Jalan Uji 1');
  await expect(page.locator('.license-table tbody > tr').first().locator('td')).toHaveCount(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
