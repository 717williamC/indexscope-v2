const {delta,group,role,safe}=require('../insider.js');
const assert=require('node:assert/strict');
const r={cik:1,shares:100,price:50,after:500,owners:[[42,'Example','Chief Executive Officer']],filed:'2026-12-29'};
assert.equal(delta(r),'+25%');
assert.equal(delta({...r,after:100}),'From zero');
assert.equal(delta({...r,after:null}),'—');
assert.equal(delta({...r,joint:true}),'—');
assert.equal(role('President & Chief Executive Officer'),'CEO');
assert.equal(role('SVP, CFO'),'CFO');
assert.equal(safe('<script>'),'&lt;script&gt;');
let data=[r,r,{...r,owners:[[23,'A','CFO']],filed:'2026-12-23'},{...r,joint:true,owners:[[2,'B','Director']]},{...r,filed:'2026-12-22'},{...r,filed:'2026-12-30'}]
let [g]=group(data,r.filed,7);
assert.equal(g.buyers.size,2);
assert.equal(g.total,20000);
assert.equal(group(data,r.filed,30)[0].total,25000)
