const {chromium}=require('playwright'), assert=require('node:assert/strict');
const url=process.argv[2], zip=process.argv[3];
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
 try{
 for(const width of [1360,820,375]){
 const p=await b.newPage({viewport:{width,height:900}});
 const errors=[],requests=[];
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>requests.push([r.method(),r.url()]));
 await p.goto(url+'#learn');
 const count=s=>p.locator(s).count(),click=s=>p.locator(s).first().click();
 const route=async h=>{await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(90)};
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+p.url());
 assert.deepEqual(errors,[]);
 assert.equal(await count('.lesson'),8);await fit();
 assert.equal(await p.innerText('#lTotal'),'88.5 / 100');
 const weights=await p.evaluate(()=>JSON.parse(document.querySelector('#snapshot').textContent).experimental.weights);
 for(const [i,[name,w]] of Object.entries(weights).entries()){
  await click('#lesson-'+i+' summary');await fit();
  assert(await p.locator('#lesson-'+i).evaluate(e=>e.open));
  const first=p.locator('#lesson-'+i+' .lInside>div:nth-child(2) .lBar>i').first();
  assert(await first.evaluate((el,w)=>el.clientWidth>90&&Math.abs(el.firstChild.clientWidth/el.clientWidth-w/100)<0.015,Object.values(w)[0]));
  assert((await p.innerText('#lesson-'+i+' h3')).includes('?'));
  await click('#lesson-'+i+' a[href*="calculator"]');
  await p.waitForFunction(n=>document.querySelector('#lSelect').value===n,name);
  const vals=[13,29,44,83];
  await p.locator('#lControls input').evaluateAll((els,vs)=>els.forEach((el,i)=>{el.value=vs[i];el.dispatchEvent(new Event('input',{bubbles:true}))}),vals);
  assert.equal(parseFloat(await p.innerText('#lTotal')),Object.values(w).reduce((s,x,j)=>s+x*vals[j],0)/100);
  await click('#lReset');await fit();
 }
 await p.fill('#lSearch','inflation');assert(await count('#lTerms .lPair')>0);
 await p.selectOption('#lCategory',{index:2});assert.equal(await count('#lTerms .lPair'),0);
 await p.fill('#lSearch','');assert.equal(await count('#lTerms .lPair'),13);
 await p.selectOption('#lCategory',{index:0});assert.equal(await count('#lTerms .lPair'),45);
 for(const r of ['overview','opportunities','technical','fundamentals','sectors','models','lab','record','weekly','watchlist','company/MMM','company/MMM/HON']){
  await route(r);assert.equal(await count('.lHelp'),1,r);
  if(r==='models')assert.equal(await count('.models a[href^="#learn/strategy"]'),8);
  if(r==='opportunities'){await p.selectOption('#group',{index:3});await click('.lHelp');await p.waitForSelector('#lesson-3[open]')}
  else {await click('.lHelp');await p.waitForSelector('#learnBook')}
 }
 assert.deepEqual(errors,[]);console.log(width,'passed');
 if(width===1360){
 await p.goto(url+'rebuild.html#learn');assert.equal(await count('.lesson'),8);
 await p.goto(url+'local.html');requests.length=0;
 await p.setInputFiles('#file',{name:'unknown.zip',mimeType:'application/zip',buffer:Buffer.from('unknown')});
 await p.waitForSelector('#failure:not(:empty)');
 await p.setInputFiles('#file',zip);await p.waitForSelector('#rail a',{state:'attached'});
 await route('learn');assert.equal(await count('.lesson'),8);
 await route('weekly');assert.equal(await count('#wk option'),52);
 assert.deepEqual(requests,[['GET',url+'app.js']]);assert.deepEqual(errors,[]);
 console.log('Rebuild, rejection, private ZIP and no uploads passed');
 }
 await p.close();
 }
 }finally{await b.close()}
})()
