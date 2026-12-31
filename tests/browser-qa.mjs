// Optional rendered-browser QA. Uses installed Playwright and axe packages, never a public deployment.
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(path.join(process.env.LWC_QA_PACKAGE_ROOT||process.cwd(),'package.json'));
const {chromium}=require('@playwright/test');const AxeBuilder=require('@axe-core/playwright').default;
const root=path.resolve('dist');const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.md':'text/markdown'};
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost'),rel=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname),filename=path.resolve(root,'.'+rel);if(!filename.startsWith(root+path.sep))throw Error();const body=await readFile(filename);res.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream','Cache-Control':'no-store'});res.end(body);}catch{res.writeHead(404);res.end('Not found');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
assert.equal((await fetch(base)).status,200);await mkdir('.test-tmp/browser',{recursive:true});
let browser;
const results=[];
try{
 // Default to the Chromium Playwright installed for this package rather than a
 // hardcoded /usr/bin/chromium. That path is why this harness had never run: it
 // is absent on macOS and on a GitHub runner, and the one environment that did
 // provide it denied the launch outright ("Operation not permitted" on a
 // required Unix socket). CHROMIUM_PATH still overrides for a system browser.
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 }catch(cause){
  // Rethrown, never swallowed. An unavailable browser must fail this harness
  // loudly; a quiet exit would let "no rendered check ran" read as a pass.
  throw new Error(`Could not launch Chromium for the rendered-browser harness. Install it with \`npx playwright install chromium\`, or set CHROMIUM_PATH to an executable. Underlying failure: ${cause.message}`,{cause});
 }
 const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});const page=await context.newPage();const errors=[],requests=[];
 page.on('pageerror',err=>errors.push(err.message));page.on('request',req=>requests.push(req.url()));
 await page.goto(base);await page.evaluate(()=>window.lwcReady);
 for(const route of ['home','journal','bible','bible/ruth','bible/ruth/ruth-1-1-5','bible/psalms','topics','topic/grief','transfer','import','church','privacy','check','guide','format','deleted','write/sermon','write/topic/grief','write/passage/ruth/ruth-1-1-5','about','support','more']){
  await page.goto(base+'/#'+route);await page.waitForTimeout(80);await page.waitForFunction(()=>document.querySelectorAll('main h1').length===1);if(route.startsWith('bible/ruth/'))await page.waitForFunction(()=>/verses\.$/.test(document.querySelector('#passage-status')?.textContent||''));
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();results.push({route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});
 }
 // Arriving at The Bible must never leave the previous page's heading on
 // screen while the divisions load. Measured on a FRESH load, because the
 // divisions are only slow the first time they are asked for — which is
 // exactly the visit a reader makes once and remembers.
 // The divisions are held back on purpose. Served from memory they arrive in
 // a few milliseconds, and a check that cannot see the delay it is about is
 // a check that passes for the wrong reason.
 let heldOnce=false;
 await page.route('**/sections.js',async r=>{if(!heldOnce){heldOnce=true;await new Promise(done=>setTimeout(done,700));}
  await r.continue().catch(()=>{});});
 await page.goto(base+'/#journal');await page.reload();
 await page.waitForFunction(()=>/My Journal/.test(document.querySelector('main h1')?.textContent||''));
 {const seen=await page.evaluate(()=>new Promise(resolve=>{const seen=[];const started=performance.now();location.hash='#bible';
   const tick=()=>{const h=document.querySelector('main h1')?.textContent?.trim();
    if(h&&seen[seen.length-1]?.h!==h)seen.push({h,at:Math.round(performance.now()-started)});
    if(performance.now()-started>4000||seen.some(x=>x.h==='The Bible'))resolve(seen);else requestAnimationFrame(tick);};tick();}));
  assert.ok(seen.length>0,'no heading was sampled while The Bible loaded, so nothing was measured');
  assert.ok(seen.some(x=>x.h==='The Bible'),`The Bible never arrived: ${JSON.stringify(seen)}`);
  // The previous heading may exist in the frame the tap lands in; what it may
  // not do is stay there while the data loads.
  const stale=seen.filter(x=>x.h==='My Journal');
  const left=seen.find(x=>x.h!=='My Journal')?.at??Infinity;
  assert.ok(stale.length===0||left<=200,`The Bible wore "My Journal" for ${left}ms while loading: ${JSON.stringify(seen)}`);}
 await page.unroute('**/sections.js');
 // The privacy policy is its own document, not a hash route, so the loop above
 // cannot reach it. It is also the one page here that runs no script at all.
 await page.goto(base+'/privacy.html');await page.waitForFunction(()=>document.querySelectorAll('main h1').length===1);
 {const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();results.push({route:'privacy.html',violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});}
 assert.equal(await page.locator('script').count(),0,'the privacy policy page carries a script');
 assert.match(await page.locator('main').textContent(),/We cannot read your journal/,'the privacy policy text did not render');
 assert.ok(await page.locator('a[href="index.html#privacy"]').count()>0,'no way back to Storage & backups');

 // The verses arrive by dynamic import under script-src 'self'. If the policy ever blocked them this would time out, which is the point.
 await page.goto(base+'/#bible/ruth/ruth-1-1-5');await page.waitForFunction(()=>/verses\.$/.test(document.querySelector('#passage-status')?.textContent||''));assert.match(await page.locator('#passage-verses').textContent(),/Bethlehemjudah/,'King James text rendered on the passage page');
 await page.goto(base+'/#topic/grief');await page.waitForFunction(()=>/All \d+ passages loaded/.test(document.querySelector('#passages-status')?.textContent||''));assert.ok((await page.locator('.passage-card .verses').first().textContent()).length>40,'King James text rendered on the topic page');assert.equal(await page.locator('.verses .unavailable').count(),0,'every passage of the topic loaded');
 await page.goto(base+'/#church');await page.waitForSelector('#pack-form');await page.fill('#pack-title','Fictional Sunday outline');await page.fill('#pack-church','Fictional Example Church');await page.fill('#pack-speaker','Fictional Pastor');await page.fill('#pack-scripture','Luke 14:12–14');await page.fill('#pack-body','## A shared table\n\nFictional outline for testing only.');await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Draft saved on this device');await page.click('[data-action="preview-pack"]');await page.waitForSelector('dialog[open]');assert.match(await page.locator('#dialog-body').textContent(),/Fictional Sunday/);await page.keyboard.press('Escape');assert.equal(await page.locator('[data-action="preview-pack"]').evaluate(e=>e===document.activeElement),true);
 const packDownload=page.waitForEvent('download');await page.click('#pack-form [type="submit"]');const pack=await packDownload;await pack.saveAs('.test-tmp/browser/fictional-sermon.json');
 await page.goto(base+'/#import');await page.waitForSelector('[data-action="pick-sermon"]');await page.locator('#file-picker').setInputFiles('.test-tmp/browser/fictional-sermon.json');await page.waitForSelector('[data-action="confirm-sermon"]');await page.click('[data-action="confirm-sermon"]');await page.waitForSelector('#entry-form');assert.equal(await page.inputValue('#notes'),'');assert.equal(await page.inputValue('#reflection'),'');await page.fill('#notes','Fictional notes');await page.fill('#reflection','Fictional private reflection');await page.fill('#prayer','Fictional private prayer');await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Draft saved on this device');await page.reload();await page.waitForSelector('#entry-form');assert.equal(await page.inputValue('#prayer'),'Fictional private prayer');await page.click('#entry-form [type="submit"]');await page.waitForSelector('[data-action="share-entry"]');
 await page.click('[data-action="share-entry"]');assert.equal(await page.isChecked('#share-reflection'),false);assert.equal(await page.isChecked('#share-prayer'),false);assert.ok(!(await page.locator('#share-preview').textContent()).includes('Fictional private'));const readableDownload=page.waitForEvent('download');await page.click('#share-download');await (await readableDownload).saveAs('.test-tmp/browser/fictional-readable.txt');
 // What prints is the shared page and nothing else of the journal, and it is gone once the dialog closes.
 await page.click('[data-action="share-entry"]');await page.evaluate(()=>{window.printed=0;window.print=()=>{window.printed++;};});
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});const wide=await page.evaluate(()=>{const d=document.querySelector('#dialog');return [d.scrollWidth,d.clientWidth];});assert.ok(wide[0]<=wide[1]+1,`the share dialog overflows at ${width}: ${wide}`);}
 {const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();results.push({route:'share dialog',violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});}
 await page.click('#share-print');assert.equal(await page.evaluate(()=>window.printed),1);await page.emulateMedia({media:'print'});
 {const onPaper=await page.evaluate(()=>document.body.innerText);assert.match(onPaper,/Fictional notes/);assert.doesNotMatch(onPaper,/Fictional private|What to include|Edit entry|My Journal/);}
 await page.pdf({path:'.test-tmp/browser/fictional-shared.pdf'});await page.emulateMedia({media:'screen'});
 await page.click('[data-dialog="cancel"]');await page.waitForFunction(()=>!document.querySelector('#print-sheet')&&/My Life With Christ$/.test(document.title));
 await page.goto(base+'/#transfer');await page.waitForSelector('[data-action="export-app"]');await page.click('[data-action="export-app"]');const transferDownload=page.waitForEvent('download');await page.click('#download-confirm');await (await transferDownload).saveAs('.test-tmp/browser/fictional-journey.json');
 await page.goto(base+'/#import');await page.waitForSelector('[data-action="pick-journal"]');await page.locator('#file-picker').setInputFiles('tests/fixtures/protected-v1.lwc');await page.waitForSelector('#unlock-password');const fixture=JSON.parse(await readFile('tests/fixtures/protected-v1.metadata.json','utf8'));await page.fill('#unlock-password',fixture.password);await page.click('#unlock-form [type="submit"]');await page.waitForSelector('[data-action="confirm-import"]');await page.click('[data-action="confirm-import"]');await page.waitForFunction(()=>document.querySelector('#main').textContent.includes('1 entries saved'));await page.goto(base+'/#import');await page.locator('#file-picker').setInputFiles('tests/fixtures/protected-v1.journey.json');await page.waitForSelector('[data-action="confirm-import"]');await page.click('[data-action="confirm-import"]');await page.waitForFunction(()=>document.querySelector('#main').textContent.includes('0 entries saved'));
 // Every kind, so the journal's tab row is wider than a phone: the squeeze
 // check below can only see an overlap on a row that has to slide.
 await page.goto(base+'/#home');await page.evaluate(()=>new Promise((resolve,reject)=>{const mk=(id,kind,title,date)=>({id,kind,title,date,notes:kind==='sermon'?'Fictional notes':'',reflection:'',prayer:'',tags:[],scriptureRefs:[],links:[],anchors:[],forDescendants:false,visibility:'private',createdAt:date+'T10:00:00.000Z',updatedAt:date+'T10:00:00.000Z'});const open=indexedDB.open('lwc-web-companion');open.onerror=()=>reject(open.error);open.onsuccess=()=>{const tx=open.result.transaction(['entries'],'readwrite');for(const row of [mk('qa-s','sermon','Fictional sermon','2026-12-01'),mk('qa-p','prayer','Fictional prayer','2026-12-10'),mk('qa-r','reflection','Fictional reflection','2026-12-15'),{...mk('qa-d','reflection','Fictional deleted entry','2026-12-16'),deletedAt:new Date(Date.now()-3*864e5).toISOString()},{...mk('qa-s2','reflection','Fictional follow-up with a rather long title, as real ones have','2026-12-17'),continues:'qa-s'},{...mk('qa-s3','prayer','Another follow-up','2026-12-18'),continues:'qa-s'},{...mk('qa-s4','reflection','After a deleted one','2026-12-19'),continues:'qa-d'}])tx.objectStore('entries').put(row);tx.oncomplete=()=>{open.result.close();resolve();};tx.onerror=()=>reject(tx.error);};}));
 // Check my backup, with an answer on the page rather than only the empty one.
 await page.goto(base+'/#check');await page.waitForSelector('#check-file');await page.setInputFiles('#check-file','tests/fixtures/protected-v1.journey.json');await page.waitForSelector('#check-verdict');
 {const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();results.push({route:'check, answered',violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});}
 // Continue this story: the pages that show a link, once there are entries to link.
 for(const route of ['entry/qa-s','entry/qa-s2','entry/qa-s4','write/edit/qa-s2','write/continue/qa-s']){
  await page.goto(base+'/#'+route);await page.waitForSelector('#story-links');
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();results.push({route,violations:result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))});
 }
 for(const width of [1280,390,320]){await page.setViewportSize({width,height:900});for(const route of ['#home','#journal','#bible','#bible/ruth','#bible/ruth/ruth-1-1-5','#topics','#topic/grief','#transfer','#church','#privacy','#bible/psalms','#check','#deleted','#more','#about','#support','#entry/qa-s','#entry/qa-s2','#write/edit/qa-s2','#write/edit/qa-s4','#write/continue/qa-s','privacy.html']){await page.goto(base+'/'+route);await page.waitForTimeout(80);const dimensions=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,inner:innerWidth}));assert.ok(dimensions.scroll<=dimensions.inner+1,`${route} overflows at ${width}: ${JSON.stringify(dimensions)}`);if(route==='#journal'&&width===390){const {tabs,row}=await page.evaluate(()=>({row:document.querySelector('.tabs')?.clientWidth??0,tabs:[...document.querySelectorAll('.tabs a')].map(a=>({label:a.textContent.trim(),width:a.getBoundingClientRect().width,content:a.scrollWidth,top:Math.round(a.getBoundingClientRect().top)}))}));assert.ok(tabs.length>=4,`the journal tabs did not render, so nothing was measured (${tabs.length} found)`);assert.ok(tabs.reduce((sum,tab)=>sum+tab.content,0)>row,`the tab row fits on a phone without sliding, so a squeeze could not show: ${JSON.stringify({row,tabs})}`);for(const tab of tabs)assert.ok(tab.width+0.5>=tab.content,`journal tab "${tab.label}" is squeezed narrower than its own text (${tab.width} < ${tab.content}), so it overlaps the next one`);assert.equal(new Set(tabs.map(t=>t.top)).size,1,`the journal tabs wrapped onto more than one line: ${JSON.stringify(tabs)}`);const fade=await page.evaluate(()=>{const row=document.querySelector('.tabs.one-line');if(!row)return null;const cs=getComputedStyle(row);return {image:cs.backgroundImage,attach:cs.backgroundAttachment,scrollable:row.scrollWidth>row.clientWidth+1};});assert.ok(fade&&fade.scrollable,`the tab row does not slide at 390px, so a cue would mean nothing: ${JSON.stringify(fade)}`);assert.ok(fade.image&&fade.image!=='none'&&fade.image.split('linear-gradient').length-1>=4,`the sliding tab row shows no fade at its edges: ${JSON.stringify(fade)}`);assert.match(fade.attach,/local/,`the fade does not ride the content, so it would show at the end of the row too: ${fade.attach}`);}}
  if(width!==320){await page.goto(base+'/privacy.html');await page.waitForTimeout(80);await page.screenshot({path:`.test-tmp/browser/privacy-policy-${width}.png`,fullPage:true});}await page.goto(base+'/#home');await page.waitForTimeout(80);await page.screenshot({path:`.test-tmp/browser/home-${width}.png`,fullPage:true});}
 await page.setViewportSize({width:1280,height:900});await page.goto(base+'/#transfer');await page.waitForTimeout(80);await page.screenshot({path:'.test-tmp/browser/transfer-desktop.png',fullPage:true});
 assert.deepEqual(errors,[]);assert.ok(requests.every(url=>url.startsWith(base)||url.startsWith('blob:')), 'Unexpected external runtime request');
 console.log(JSON.stringify({chromium:browser.version(),checks:['twenty routes plus the privacy policy page, axe WCAG tags','King James text rendered on a passage page and a topic page','pastor preview/download','provided-notes import','autosave/reload','readable privacy defaults','browser journal download','protected fixture unlock','repeat import receipt','fourteen routes and the privacy policy page at 1280/390/320px reflow','the journal tabs on one line at 390px, none squeezed under its own text','a fade at the edges of the sliding tab row','The Bible never shows the previous page\u2019s heading while it loads','dialog Escape/focus restoration','no page errors','no external runtime requests'],accessibility:results},null,2));
 const violations=results.flatMap(r=>r.violations.map(v=>({...v,route:r.route})));assert.equal(violations.length,0,'Axe violations: '+JSON.stringify(violations));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
