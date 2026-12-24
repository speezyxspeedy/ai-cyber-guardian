import {expect,test} from '@playwright/test'
import {resolve} from 'node:path'

test('all workspace routes load and reports download',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Command Center'})).toBeVisible()
  await expect(page.getByText('No flow activity yet')).toBeVisible()
  await page.getByRole('button',{name:'Risk level'}).click()
  await expect(page.getByText('No severity levels yet')).toBeVisible()
  for(const [label,heading] of [
    ['Traffic Monitor','Traffic Monitor'],['Detection Lab','Detection Lab'],
    ['Traffic Replay','Recorded Traffic Replay'],['Investigations','Threat Investigations'],
    ['Explainable AI','Explainable AI'],['Model Intelligence','Model Intelligence'],
    ['Dataset Explorer','Dataset Explorer'],['Failure Inspector','Failure Inspector'],
    ['Security Assistant','Security Assistant'],['Settings','Settings and System Health'],
    ['Incident Reports','Incident Reports']
  ]){
    await page.getByRole('navigation').getByRole('link',{name:label,exact:true}).click()
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible()
  }
  await page.getByRole('button',{name:'Generate report'}).click()
  await expect(page.getByText(/Report .* generated/)).toBeVisible()
  const download=page.waitForEvent('download')
  await page.getByRole('link',{name:'PDF',exact:true}).first().click()
  expect((await download).suggestedFilename()).toMatch(/guardian-.*\.pdf$/)
  expect(errors).toEqual([])
})

test('mobile navigation remains keyboard accessible',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/')
  const menu=page.getByRole('button',{name:'Open navigation'})
  await menu.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('navigation').getByRole('link',{name:'Traffic Monitor',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Traffic Monitor'})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('an API error is visible without hiding the workspace navigation',async({page})=>{
  await page.route('**/api/dashboard',route=>route.fulfill({
    status:503,contentType:'application/json',body:'{"detail":"Dashboard service unavailable."}'
  }))
  await page.goto('/')
  await expect(page.getByRole('alert')).toHaveText('Dashboard service unavailable.')
  await page.getByRole('navigation').getByRole('link',{name:'Detection Lab'}).click()
  await expect(page.getByRole('heading',{name:'Detection Lab'})).toBeVisible()
})

test('trained workspace validates, analyzes and replays held-out rows',async({page})=>{
  test.skip(!process.env.GUARDIAN_TEST_SAMPLE,'Requires a trained model and authorized held-out CSV.')
  test.setTimeout(60000)
  await page.goto('/lab')
  await page.locator('input[type=file]').setInputFiles(resolve(process.env.GUARDIAN_TEST_SAMPLE!))
  await page.getByRole('button',{name:'Validate CSV'}).click()
  await expect(page.getByText('Valid rows',{exact:true})).toBeVisible({timeout:15000})
  await page.getByRole('button',{name:'Run inference'}).click()
  await expect(page.getByRole('link',{name:'Inspect results'})).toBeVisible()
  await expect(page.getByText('Complete',{exact:true})).toBeVisible({timeout:20000})
  await page.getByRole('link',{name:'Inspect results'}).click()
  await page.getByRole('button',{name:'Inspect',exact:true}).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('heading',{name:'Prediction explanation'})).toBeVisible()
  await page.getByRole('button',{name:'Open investigation'}).click()
  await expect(page.getByText(/Investigation .* is open/)).toBeVisible()
  await page.getByRole('button',{name:'Close flow details'}).click()
  await page.getByRole('navigation').getByRole('link',{name:'Traffic Replay'}).click()
  await page.getByRole('combobox',{name:'Recorded dataset'}).selectOption({index:1})
  await page.getByRole('button',{name:'Start',exact:true}).click()
  await expect(page.getByText('Running',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  await expect(page.getByText('Paused',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Resume',exact:true}).click()
  await expect(page.getByText('Running',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Stop',exact:true}).click()
  await expect(page.getByText('Stopped',{exact:true})).toBeVisible()
})
