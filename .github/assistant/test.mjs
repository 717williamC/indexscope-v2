import worker from './worker.mjs'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
const db=new DatabaseSync(':memory:')
const env={OWNER_EMAIL:'person@example.org',ACCESS_AUD:'sample',ANTHROPIC_API_KEY:'test-only',CHAT_ENABLED:'yes',BUDGET:{prepare(sql){let q=db.prepare(sql);return {run:()=>q.run(),bind:m=>({first:()=>q.get(m)})}}}}
const origin='https://indexscope-ai.717william.workers.dev',iss='https://silent-poetry-4299.cloudflareaccess.com'
const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify'])
const key=await crypto.subtle.exportKey('jwk',pair.publicKey)
const token=async(extra={})=>{
const b=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
let h=b({alg:'RS256',kid:'a'})+'.'+b({iss,aud:['sample'],email:env.OWNER_EMAIL,exp:Date.now()/1000+900,...extra})
return h+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,Buffer.from(h))).toString('base64url')}
let calls=0
global.fetch=async(url)=>{if(url===iss+'/cdn-cgi/access/certs')return Response.json({keys:[{...key,kid:'a'}]});assert.equal(url,'https://api.anthropic.com/v1/messages');calls++;return Response.json({stop_reason:'end_turn',content:[{text:'OK'}]})}
let jwt=await token()
const req=(t,post=false,site=origin,context='Q')=>worker.fetch(new Request(origin+(post?'/ask':'/'),{headers:{'Cf-Access-Jwt-Assertion':t,origin:site,'content-type':'application/json'},method:post?'POST':'GET',body:post?JSON.stringify({phase:'plan',context}):undefined}),env)
for(let t of ['',jwt+'BAD',await token({exp:1}),await token({email:'different@example.org'}),await token({aud:['other']}),await token({iss:'other'})])assert.equal((await req(t,true)).status,403)
assert.equal((await req(jwt,true,'https://other.org')).status,403)
assert.equal((await req(jwt,true,origin,'a'.repeat(17000))).status,413)
env.CHAT_ENABLED='no';assert.equal((await req(jwt,true)).status,503)
env.CHAT_ENABLED='yes';assert.equal(calls,0)
const page=await req(jwt);assert.equal(page.status,200);fs.writeFileSync('render.json',JSON.stringify({html:await page.text(),headers:Object.fromEntries(page.headers)}))
const checks=await Promise.all(Array.from({length:203},()=>req(jwt,true)))
assert.equal(calls,200);assert.equal(checks.filter(x=>x.status===429).length,3)
console.log('Authorization, disabled, size, origin, monthly cap OK')
