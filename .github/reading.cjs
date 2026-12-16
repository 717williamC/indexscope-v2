const assert=require('node:assert/strict');
(async()=>{const b=await require('playwright').chromium.launch({executablePath:'/usr/bin/chromium'})
try{for(const width of [390,1440]){
 const p=await b.newPage({ignoreHTTPSErrors:true,viewport:{width,height:900}}),errors=[]
 p.on("pageerror",e=>{errors.push(e.message);console.log(e.message)})
 p.setDefaultTimeout(5500)
 await p.goto(process.argv[2])
 const check=async sel=>{await p.waitForSelector(sel);assert.deepEqual(errors,[]);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),p.url())}
 await check('#morning')
 console.log(width,await p.innerText('#morning'))
 console.log(await p.evaluate(()=>D.equities.filter(r=>/NaN|undefined|Infinity/.test(companyReading(r.t))).map(x=>x.t)))
 await p.click('#readerHelp');await check('dialog[open]');await p.click('#close')
 await p.locator('#morning a[href^="#company/"]').first().click()
 await check('.companyRead')
 console.log((await p.innerText('.companyRead')).slice(0,480))
 await p.locator('.companyRead summary').click()
 await p.locator('.companyRead a').click()
 await check('#readingPath')
 assert.equal(await p.locator('#readingPath details').count(),10)
 for(const [h,s] of [['company/XOM/SKYD','.companyRead'],['compare/DHR/ACN','#dailyPlot svg'],['lab','#deepChoice'],['overview','#morning']]){
 await p.evaluate(h=>location.hash=h,h);await check(s)}
 await p.close()
}}finally{await b.close()}})()
