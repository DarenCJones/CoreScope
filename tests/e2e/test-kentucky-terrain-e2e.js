'use strict';
// Local static fixture only. Never targets a production CoreScope instance.
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');
const fixture = pathToFileURL(path.resolve(__dirname,'../fixtures/kentucky-terrain.html')).href;
(async()=>{
  const browser=await chromium.launch({headless:true,channel:process.platform==='win32'&&!process.env.CHROMIUM_PATH?'chrome':undefined,executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
      const page=await browser.newPage({viewport});
      const errors=[]; page.on('pageerror',e=>errors.push(e.message));
      await page.goto(fixture);
      const tool=page.getByTitle('Measure distance and terrain');
      await tool.waitFor(); await tool.click();
      const box=await page.locator('#liveMap').boundingBox();
      await page.mouse.click(box.x+box.width*.30,box.y+box.height*.45);
      await page.mouse.click(box.x+box.width*.70,box.y+box.height*.50);
      await page.locator('[data-ky-a]').waitFor();
      assert.equal(await page.locator('[data-ky-a]').inputValue(),'20');
      const before=await page.locator('.mc-los-chart').last().innerHTML();
      await page.locator('[data-ky-a]').fill('500');
      assert.notEqual(await page.locator('.mc-los-chart').last().innerHTML(),before);
      assert.match(await page.locator('body').innerText(),/A to B Azimuth/);
      await page.getByText('About this analysis',{exact:true}).click();
      assert.match(await page.locator('body').innerText(),/4\/3 effective Earth radius/);
      const request=await page.evaluate(()=>window.fixtureRequests[0]);
      const params=new URL(request).searchParams;
      assert.ok(Number(params.get('sampleCount'))>=10 && Number(params.get('sampleCount'))<=500);
      const panel=page.locator('[data-ky-a]').locator('xpath=ancestor::div[contains(@style,"z-index: 10000")]');
      const rect=await panel.boundingBox();
      assert.ok(rect.x>=0 && rect.x+rect.width<=viewport.width+1,'panel remains inside viewport');
      await page.getByTitle('Close profile').click();
      assert.equal(await page.locator('[data-ky-a]').isVisible(),false);
      await page.getByText('Clear',{exact:true}).click();
      assert.equal(await page.locator('[data-ky-a]').count(),0);
      await page.reload();
      await tool.waitFor();
      await tool.click();
      await page.evaluate(()=>{window.fixtureFailure=true;});
      await page.mouse.click(box.x+box.width*.30,box.y+box.height*.45);
      await page.mouse.click(box.x+box.width*.70,box.y+box.height*.50);
      await page.getByText('Elevation error: Fixture elevation service unavailable <img src=x onerror=alert(1)>',{exact:true}).waitFor();
      assert.equal(await page.locator('.leaflet-popup-content img').count(),0);
      assert.deepEqual(errors,[]);
      console.log(`PASS terrain selection, sampling, recalculation, model note, panel bounds, clear and service errors at ${viewport.width}px`);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
