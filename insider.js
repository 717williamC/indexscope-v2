/* Issuer-level evidence. A joint report is one transaction, never a buyer cluster. */
(() => {
  const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[c]));
  const fmt = (v,n=0) => Number.isFinite(v) ? v.toLocaleString('en-US',{maximumFractionDigits:n}) : '—';
  const usd = (v,n=0) => Number.isFinite(v) ? '$'+fmt(v,n) : '—';
  const pct = v => Number.isFinite(v) ? (v>0?'+':'')+fmt(100*v,1)+'%' : '—';
  const role = t => /\bCEO\b|chief executive/i.test(t)?'CEO':/\bCFO\b|chief financial/i.test(t)?'CFO':t==='Director'?'Director':'Officer';
  function delta(r){
    if (r.joint || !Number.isFinite(r.after) || r.after<r.shares) return '—';
    return r.after===r.shares?'From zero':pct(r.shares/(r.after-r.shares));
  }
  function group(rows,day,windowDays){
    const groups=new Map();
    for(const r of rows){
      const age=(Date.parse(day)-Date.parse(r.filed))/86400000;
      if(!(age>=0 && age<windowDays))continue;
      if(!groups.has(r.cik))groups.set(r.cik,{rows:[],buyers:new Set(),total:0,latest:'',roles:new Set(),tickers:r.tickers});
      const g=groups.get(r.cik);
      g.rows.push(r);
      g.total+=r.shares*r.price;
      if(r.filed>g.latest)g.latest=r.filed;
      if(!r.joint&&r.owners.length===1)g.buyers.add(r.owners[0][0]);
      for(const o of r.owners)g.roles.add(role(o[2]));
    }
    return Array.from(groups.values());
  }
  if(typeof module==='object' && module.exports){module.exports={delta,group,role,safe};return}
  let feedRequest;
  window.drawInsider=async function(D,small){
    const mount=document.getElementById('content');
    const title='<h1>Insider Intelligence</h1>';
    mount.innerHTML=title+'<p role="status">Loading public SEC filings…</p>';
    if(!feedRequest)feedRequest=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='./insiders-'+(small?'small':'large')+'.js?v='+encodeURIComponent(D.technical)+'-'+Math.floor(Date.now()/900000);
      script.onload=()=>resolve(window.insiderFeed);
      script.onerror=reject;
      document.head.append(script);
    });
    let feed;
    try{feed=await feedRequest}catch{feedRequest=null}
    if(location.hash!=='#insiders')return;
    if(!Array.isArray(feed?.rows) || !feed.day || feed.day>D.technical || (feed.universe && feed.universe!==(small?'small':'large'))){
      mount.innerHTML=title+'<p class="warning">Detailed filings unavailable for this snapshot. <a href="#watchlist">Open the original purchase screen →</a></p>';
      return;
    }
    const stocks=D.library.stocks;
    const rank=new Map();
    for(const model of Object.keys(D.experimental.weights)){
      Object.entries(D.experimental.scores).filter(([,v])=>Number.isFinite(v[model]))
        .sort(([t,a],[u,b])=>b[model]-a[model]||t.localeCompare(u)).slice(0,25)
        .forEach(([t],i)=>{
          if(!rank.has(t))rank.set(t,[]);
          rank.get(t).push(model+' #'+(i+1));
        });
    }
    const windows=feed.days||90;
    const stale=feed.day!==D.technical||feed.missing||Date.now()>=Date.parse(D.monitor.current.deadline);
    mount.innerHTML=title+`<p class="sub">${small?'Small':'Large'} Cap · Filed through ${safe(feed.day)} · ${fmt(feed.forms)} original Form 4 filings · ${fmt(feed.issuers)} issuers · Prices and ranks ${safe(D.technical)}</p>
    ${stale?'<p class="warning">Filing coverage is delayed or incomplete. Check dates before comparing prices.</p>':''}
    <section class="ii ${small?"small":""}">
      <div class="iiHero"><div><small>OFFICER &amp; DIRECTOR PURCHASES</small><h2 id="iiLead"></h2><p id="iiSummary"></p></div>
      <div class="iiWindows" aria-label="Calendar days since filing">${[7,30,60,90].filter(n=>n<=windows).map(n=>'<button data-days="'+n+'">'+n+'D</button>').join('')}</div></div>
      <div class="iiChoices" aria-label="Purchase screens">
       <button data-choice="all">All purchases</button><button data-choice="cluster">Cluster buying</button><button data-choice="exec">CEO / CFO</button><button data-choice="under">Below entry</button><button data-choice="agree">Conviction + model agreement</button>
      </div>
      <div class="iiFilters">
       <label>Company or insider<input id="iiSearch" type="search" placeholder="Ticker, name or buyer"></label>
       <label>Sector<select id="iiSector"><option value="">All sectors</option>${[...new Set(Object.values(stocks).map(x=>x.s))].sort().map(x=>'<option>'+safe(x)+'</option>').join('')}</select></label>
       <label>Minimum per issuer<select id="iiMin"><option value="0">Any amount</option><option value="50000">$50,000</option><option value="250000">$250,000</option><option value="1000000">$1 million</option></select></label>
       <label>Order by<select id="iiOrder"><option value="total">Largest purchases</option><option value="latest">Latest filing</option><option value="buyers">Most buyers</option><option value="models">Most top-25 models</option><option value="discount">Furthest below entry</option></select></label>
       <button id="iiClear">Reset</button></div>
      <p id="iiRule" class="muted"></p><small class="muted">Reported purchases can include private transactions. Price gaps exclude split corrections. <a href="#iiMethod" id="iiHow">How to read this</a></small>
      <div class="between"><b id="iiCount" role="status"></b><a href="#watchlist">Original watchlist →</a></div>
      <div id="iiList"></div>
      <details class="panel" id="iiMethod"><summary>How to read these filings</summary>
      <p>Calendar windows include the filing date through the displayed cutoff. A trade may have occurred earlier. Form 4 code P covers open-market and private purchases. Only positive priced, non-derivative acquisitions reported by officers or directors are included. Grants, exercises, sales, amendments and other holders are outside this screen. The separate watchlist has its own filters.</p>
      <p>Totals sum reported shares × price. A cluster requires at least two distinct reporting-owner IDs from single-owner filings. Joint filings contribute dollars once and are excluded from buyer counts. Separate filings can describe overlapping interests. CEO and CFO labels use reported titles.</p>
      <p>Stake change = shares bought ÷ (reported shares after that row − shares bought). This describes the reported holding, including indirect accounts, and may differ from the insider’s total position. From zero means zero implied shares before that row. Missing or ambiguous amounts are withheld.</p>
      <p>Entry is share-weighted. Closing price divided by entry minus one is a price comparison only. Comparisons require one listed ticker and one matching common share title. Splits and other corporate actions can distort comparisons. Check the SEC filing before drawing conclusions.</p>
      <p>Model agreement counts top-25 appearances in the eight current experimental rankings. Factors overlap. No investment recommendation or verified performance is implied.</p></details>
    </section>`;
    const el=id=>document.getElementById('ii'+id);
    el('How').onclick=e=>{e.preventDefault();el('Method').open=true;el('Method').scrollIntoView({block:'start'})};
    let days=Math.min(windows,60),choice='all';
    const descriptions={
      all:'All qualifying purchase filings, including those below the watchlist threshold.',
      cluster:'At least two distinct buyers in separate single-owner reports.',
      exec:'At least one CEO or CFO filing. Totals include the other qualifying buyers at that issuer.',
      under:'Latest close below the share-weighted purchase price. Check for splits and private transactions.',
      agree:'At least two buyers, $50,000 in combined purchases and a top-25 position in at least two models for the same ticker.'
    };
    function entry(g){
      const ts=g.tickers.filter(t=>Object.hasOwn(stocks,t));
      const ticker=ts[0],s=stocks[ticker];
      if(!s)return null;
      const titles=[...new Set(g.rows.map(r=>r.security.toLowerCase().trim()))];
      const comparable=ts.length===1 && titles.length===1 && /common|ordinary/.test(titles[0]) && !/preferred|unit|warrant/.test(titles[0]);
      const avg=comparable?g.total/g.rows.reduce((a,r)=>a+r.shares,0):null;
      const gap=avg&&s.c>0?s.c/avg-1:null;
      const hits=ts.length===1?rank.get(ticker)||[]:[];
      return {...g,s,ts,avg,gap,hits,n:g.buyers.size};
    }
    function trade(r,rows){
      const ambiguous=rows.some(x=>x!==r&&x.acc===r.acc&&x.security===r.security&&x.direct===r.direct&&x.after===r.after);
      const owner=r.owners.map(([,name,title])=>'<b>'+safe(name)+'</b> · '+safe(title)).join('<br>');
      const url='https://www.sec.gov/Archives/edgar/data/'+Number(r.cik)+'/'+r.acc.replace(/-/g,'')+'/'+r.acc+'-index.html';
      return `<div class="iiTrade"><div>${owner}${r.joint?' · Joint filing':''}<br><small>${safe(r.security)} · ${({D:'Direct',I:'Indirect'})[r.direct]||'Basis unavailable'}</small></div>
        <div>${fmt(r.shares,4)} × ${usd(r.price,4)}<br><b>${usd(r.price*r.shares,2)}</b></div>
        <div>Stake ${ambiguous?'—':delta(r)}<br><small>${fmt(r.after,4)} after</small></div>
        <div>Trade ${safe(r.trade)}<br><a href="${safe(url)}" target="_blank" rel="noopener noreferrer">SEC ${safe(r.filed)} ↗</a></div></div>`;
    }
    function card(g){
      const links=g.ts.map(t=>'<a href="#company/'+encodeURIComponent(t)+'">'+safe(t)+'</a>').join(' / ');
      return `<article class="panel iiCard"><div class="iiRow"><div><strong>${links}</strong> · ${safe(g.s.n)}<br><small>${safe(g.s.s)} · Filed ${safe(g.latest)}</small></div>
        <div><small>Purchased</small><b>${usd(g.total)}</b></div><div><small>Buyers</small><b>${g.n||'Joint only'}</b></div>
        <div><small>Avg entry</small><b>${usd(g.avg,2)}</b></div><div><small>Close</small><b>${g.ts.length===1?usd(g.s.c,2):'—'}</b></div>
        <div><small>Close vs entry</small><b>${pct(g.gap)}</b></div></div>
        <div class="iiBadges">${[g.n>=2?'Cluster':'',...['CEO','CFO'].filter(x=>g.roles.has(x)),...g.hits].filter(Boolean).map(x=>'<span>'+safe(x)+'</span>').join('')}</div>
        <details><summary>${g.rows.length} transaction${g.rows.length===1?'':'s'} · buyers, ownership &amp; SEC filings</summary>
        ${g.rows.sort((a,b)=>b.filed.localeCompare(a.filed)).map(r=>trade(r,g.rows)).join('')}</details></article>`;
    }
    function draw(){
      const all=group(feed.rows,feed.day,days).map(entry).filter(Boolean);
      el('Lead').textContent=usd(all.reduce((a,g)=>a+g.total,0))+' across '+all.length+' issuers';
      el('Summary').textContent=days+' calendar days · '+all.filter(g=>g.n>=2).length+' clusters · Before filters';
      mount.querySelectorAll('[data-days],[data-choice]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.days===days||b.dataset.choice===choice)));
      const q=el('Search').value.trim().toLowerCase();
      const order=el('Order').value;
      const groups=all.filter(g=>{
        if(g.total<Number(el('Min').value)||el('Sector').value&&el('Sector').value!==g.s.s)return false;
        if(q&&![...g.ts,g.s.n,...g.rows.flatMap(r=>r.owners.map(o=>o[1]))].join(' ').toLowerCase().includes(q))return false;
        return {all:true,cluster:g.n>=2,exec:g.roles.has('CEO')||g.roles.has('CFO'),under:g.gap!==null&&g.gap<0,agree:g.n>=2&&g.total>=50000&&g.hits.length>=2}[choice];
      });
      groups.sort((a,b)=>({latest:b.latest.localeCompare(a.latest),buyers:b.n-a.n,models:b.hits.length-a.hits.length,discount:(a.gap??Infinity)-(b.gap??Infinity)})[order]||b.total-a.total);
      el('Rule').textContent=descriptions[choice];
      el('Count').textContent=groups.length+' shown · '+usd(groups.reduce((a,g)=>a+g.total,0));
      el('List').innerHTML=groups.map(card).join('')||'<p class="panel">No matching issuers. Try a longer period or reset the filters.</p>';
    }
    mount.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{days=+b.dataset.days;draw()});
    mount.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{choice=b.dataset.choice;draw()});
    for(const id of ['Search','Sector','Min','Order'])el(id).oninput=draw;
    el('Clear').onclick=()=>{days=Math.min(60,windows);choice='all';el('Search').value='';for(const id of ['Sector','Min','Order'])el(id).selectedIndex=0;draw()};
    draw();
  };
})();
