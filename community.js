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
  const share=input('share'),hybrid=input('hybrid'),status=input('sync');
  const x=input('xRank');
  x.disabled=!personal;
  const key='gamefeed.community';
  let token,data,version=0,timer,resetting=false;
  const session=new Map();
  function read(){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
  function restore(){
    const prefs=read();
    token=prefs?.token;
    share.checked=!!prefs?.enabled;
    x.checked=!!prefs?.x;
    hybrid.checked=!x.checked&&!!prefs?.hybrid;
    hybrid.disabled=!share.checked||!personal;
    share.disabled=!personal;
    data=null;version++;
    status.textContent=!personal?'Paused in Original mode':share.checked?'Connecting…':'Local only';
    input('aggregate').textContent='';
  }
  restore();
  const active=()=>personal&&share.checked&&token&&!resetting;
  const using=()=>active()&&hybrid.checked&&data;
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
    if(!active()||document.hidden)return;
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
  share.onchange=hybrid.onchange=x.onchange=e=>{
    if(e.target===x&&x.checked)hybrid.checked=false;
    if(e.target===hybrid&&hybrid.checked)x.checked=false;
    if(share.checked&&!token)token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
    if(!share.checked)hybrid.checked=false;
    try{localStorage.setItem(key,JSON.stringify({token,enabled:share.checked,hybrid:hybrid.checked,x:x.checked}))}
    catch{restore();status.textContent='Browser storage unavailable';return}
    hybrid.disabled=!share.checked;
    if(viewing&&!share.checked)viewing.decision={skip:true};
    if(!share.checked){restore();session.clear()}
    else if(!data){status.textContent='Connecting…';refresh()}
    updateQueue(x.checked?'X-style ranking':hybrid.checked?'Hybrid ranking':'Personal ranking');
  };
  window.addEventListener('storage',e=>{
    if(e.key===key){restore();session.clear();updateQueue('Community preferences changed');refresh()}
  });
  setInterval(()=>{if(active()&&(hybrid.checked||x.checked))refresh()},60000);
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
    const current=token;
    post('save',event).then(()=>{
      if(!active()||current!==token)return;
      clearTimeout(timer);timer=setTimeout(refresh,900);
    }).catch(()=>{if(active()&&current===token){version++;offline()}});
  }
  function snapshot(card){
    if(!active())return {skip:true};
    return {mode:x.checked?'x-v1':using()?'hybrid':'personal',position:cards.indexOf(card)+1,
      discovery:!!card?._decision.discovery,score:card?._decision.score||0};
  }
  async function reset(){
    if(token){
      resetting=true;version++;
      try{await post('reset');localStorage.setItem(key,JSON.stringify({x:x.checked}));token=null}
      catch{resetting=false;alert('Database reset failed. Your profile is unchanged. Please retry when connected.');return false}
    }
    return true;
  }
  function rank(m){
    const recent=session.size?model(catalog,Object.fromEntries(session)):null;
    if(x.checked)return xRanker(m,profile,active()?data?.games:undefined,recent);
    return using()?blend(m,recent,data):m;
  }
  function explain(){
    const card=cards.slice(frontier+1+lock.size()).find(c=>!c._decision.discovery);
    const d=card?._decision;
    input('scoreTrace').hidden=!personal||(!x.checked&&!share.checked);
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
