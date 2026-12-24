function blend(m,session,data){
  const base=m.score;
  const bounded=x=>10*Math.tanh(x/10);
  m.parts=g=>{
    const s=data.games[g.id]?.count>=2?data.games[g.id]:null;
    const terms=[['Personal',40,bounded(base(g))],['Peers',25,s?.peer==null?null:s.peer*10],
      ['Popular',15,s?s.global*10:null],['Session',10,session?bounded(session.score(g)):null],
      ['Trend',10,s?.trend==null?null:s.trend*10]].filter(t=>t[2]!=null);
    if(terms.length===1)return [['Personal',base(g)]];
    const total=terms.reduce((a,t)=>a+t[1],0);
    return terms.map(([key,w,x])=>[key,x*w/total]);
  };
  m.score=g=>m.parts(g).reduce((a,t)=>a+t[1],0);
  return m;
}
function communityClient(){
  const hybrid=input('hybrid'),status=input('sync');
  const x=input('xRank');
  const key='gamefeed.community';
  let token,data,version=0,timer,resetting=false;
  const session=new Map();
  function read(){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
  const newToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  function persist(){
    try{localStorage.setItem(key,JSON.stringify({token}))}
    catch{storageOK=false}
  }
  function restore(){
    const prefs=read();
    token=/^[a-f0-9]{64}$/.test(prefs?.token)?prefs.token:newToken();
    let testMode;
    if(testingRankers)try{testMode=sessionStorage.getItem('gamefeed.testRanker')}catch{}
    x.checked=!['personal','hybrid'].includes(testMode);
    hybrid.checked=testMode==='hybrid';
    hybrid.disabled=x.disabled=!testingRankers||!personal;
    if(token!==prefs?.token||['enabled','x','hybrid'].some(k=>Object.hasOwn(prefs||{},k)))persist();
    data=null;version++;
    status.textContent='Connecting…';
    input('aggregate').textContent='';
  }
  restore();
  const active=()=>!!token&&!resetting;
  const notice=input('trackingNotice');
  try{notice.hidden=localStorage.getItem('gamefeed.notice.v1')==='seen'}catch{}
  input('hideNotice').onclick=()=>{
    notice.hidden=true;
    try{localStorage.setItem('gamefeed.notice.v1','seen')}catch{}
  };
  const using=()=>personal&&active()&&hybrid.checked&&data;
  async function post(action,event){
    const r=await fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token,action,event}),keepalive:action==='save',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw Error('Unavailable');
    return r.json();
  }
  function offline(){
    data=null;status.textContent='Database unavailable · local signals only';
    input('aggregate').textContent='';
    updateQueue('Community offline');
  }
  async function refresh(){
    if(!active()||document.hidden||(panel.hidden&&!(personal&&(hybrid.checked||x.checked))))return;
    const id=++version;
    try{
      const next=await post('read');
      if(id!==version||!active())return;
      const changed=JSON.stringify(next.games)!==JSON.stringify(data?.games);
      data=next;
      status.textContent='Connected · '+data.players+' other profiles · '+Object.keys(data.games).length+' games with multiple votes';
      input('aggregate').textContent='Estimated plays / visits over 30 days (latest 5,000 events) · '+
        Object.entries(data.stats).map(([name,s])=>name+' '+s.plays+'/'+s.visits).join(' · ');
      if(changed&&(using()||x.checked))updateQueue('Community updated');
    }catch{if(id===version)offline()}
  }
  hybrid.onchange=x.onchange=e=>{
    if(e.target===x&&x.checked)hybrid.checked=false;
    if(e.target===hybrid&&hybrid.checked)x.checked=false;
    if(testingRankers)try{
      sessionStorage.setItem('gamefeed.testRanker',x.checked?'x-v1':hybrid.checked?'hybrid':'personal');
    }catch{}
    if(!data){status.textContent='Connecting…';refresh()}
    updateQueue(x.checked?'X-style ranking':hybrid.checked?'Hybrid ranking':'Personal ranking');
  };
  window.addEventListener('storage',e=>{
    if(e.key===key){
      const previous=token;
      restore();
      if(previous!==token){discard();session.clear();if(viewing)viewing.decision={skip:true}}
      updateQueue('Community preferences changed');refresh();
    }
  });
  setInterval(refresh,60000);
  // Replay transient failures with the same event IDs. The server deduplicates them.
  const pendingKey='gamefeed.pending.v1';
  let sending=false,retry,delay=1500;
  const pending=new Map();
  try{
    const saved=JSON.parse(sessionStorage.getItem(pendingKey));
    if(saved?.token===token)for(const event of saved.events.slice(-100))pending.set(event.id,event);
  }catch{}
  function checkpoint(){
    try{
      if(!pending.size)sessionStorage.removeItem(pendingKey);
      else sessionStorage.setItem(pendingKey,JSON.stringify({token,events:[...pending.values()]}));
    }catch{}
    input('pending').textContent=pending.size?pending.size+' events waiting to sync':'';
  }
  function discard(){
    clearTimeout(retry);pending.clear();checkpoint();
  }
  async function flush(){
    if(sending||!active()||!pending.size)return;
    sending=true;
    clearTimeout(retry);
    const current=token;
    try{
      while(active()&&current===token&&pending.size){
        const event=pending.values().next().value;
        await post('save',event);
        pending.delete(event.id);checkpoint();delay=1500;
      }
      clearTimeout(timer);timer=setTimeout(refresh,900);
    }catch{
      if(active()&&current===token){
        version++;offline();
        retry=setTimeout(flush,delay);delay=Math.min(60000,delay*2);
      }
    }finally{sending=false}
  }
  window.addEventListener('online',flush);
  window.addEventListener('pageshow',flush);
  queueMicrotask(()=>{checkpoint();flush()});
  function log(game,kind,ms=0,decision){
    if(!active()||decision?.skip)return;
    const card=cards.find(c=>c._game===game);
    const d=decision||snapshot(card);
    const event={game:game.id,kind,id:crypto.randomUUID(),ms:Math.min(30000,Math.round(ms)),...d};
    if(['Like','Unlike','Quick skip','Long view','Qualified visit'].includes(kind)){
      session.delete(game.id);
      if(kind!=='Unlike')session.set(game.id,kind==='Quick skip'?{skips:1}:{liked:true});
      if(session.size>5)session.delete(session.keys().next().value);
    }
    if(pending.size>=100)pending.delete(pending.keys().next().value);
    pending.set(event.id,event);checkpoint();flush();
  }
  function snapshot(card){
    if(!active())return {skip:true};
    return {mode:!personal?'original':!testingRankers||x.checked?'x-v1':using()?'hybrid':'personal',position:cards.indexOf(card)+1,
      discovery:!!card?._decision.discovery,score:card?._decision.score||0};
  }
  async function reset(){
    if(token){
      resetting=true;version++;
      try{await post('reset');discard();token=newToken();persist()}
      catch{resetting=false;flush();alert('Database reset failed. Your profile is unchanged. Please retry when connected.');return false}
    }
    return true;
  }
  function rank(m){
    const recent=session.size?model(catalog,Object.fromEntries(session)):null;
    if(!testingRankers||x.checked)return xRanker(m,profile,active()?data?.games:undefined,recent);
    return using()?blend(m,recent,data):m;
  }
  function explain(){
    input('rankerName').textContent=!personal?'Original order':x.checked?'X-style ranking':
      hybrid.checked?(using()?'Hybrid ranking':'Hybrid · using personal signals until connected'):'Personal ranking';
    const card=cards.slice(frontier+1+lock.size()).find(c=>!c._decision.discovery);
    const d=card?._decision;
    input('scoreTrace').hidden=!personal||(!x.checked&&!hybrid.checked);
    if(d?.trace){
      input('breakdown').textContent=card._game.title+' · '+xExplain(d.trace)+
        ' · diversity '+d.diversity+' · seen '+d.novelty+' · final '+d.score.toFixed(2);
      return;
    }
    input('breakdown').textContent=!personal?'Ranking paused':!card?'No remaining picks':
      card._game.title+' · '+[...(d.parts||[['Personal',d.score-d.novelty-d.diversity]]),
        ['Diversity',d.diversity],['Seen',d.novelty]].filter(([,v],i)=>i===0||v)
        .map(([name,v])=>name+' '+v.toFixed(2)).join(' · ')+' = '+d.score.toFixed(2);
  }
  return {refresh,log,rank,explain,reset,snapshot,hasToken:()=>!!token};
}
