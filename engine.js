// Stable upcoming positions, independent of how many frames are loaded.
const QUEUE_LOCK = 5;
function bindQueueLock(onChange) {
  const button=document.getElementById('lockNext');
  function set(enabled){
    button.setAttribute('aria-pressed',String(enabled));
    button.textContent='Lock next 5 · '+(enabled?'On':'Off');
  }
  const size=()=>button.getAttribute('aria-pressed')==='true'?QUEUE_LOCK:0;
  button.onclick=()=>{set(!size());onChange(button.textContent)};
  return {size,set};
}

function model(catalog, history, prior={}) {
  const tags = g => g.tags.filter(t => !['three.js','3d','webassembly'].includes(t))
    .map(t => ({sport:'sports',explore:'exploration'}[t] || t));
  const weights = new Map(Object.entries(prior));
  for (const game of catalog) {
    const p = history[game.id];
    if (!p) continue;
    const interest = (p.disliked ? -5 : p.liked ? 5 : 0) + Math.min(3,p.long || 0)
      + Math.min(2,p.returns || 0) - Math.min(1,(p.skips || 0)*0.35);
    for (const tag of tags(game)) weights.set(tag,(weights.get(tag)||0)+interest);
  }
  const score = g => tags(g).reduce((sum,t)=>sum+(weights.get(t)||0),0);
  return {tags,weights,score};
}
function discoveryPolicy(m,{games,historyDemo,persona,recentSignals,options}){
  if(!options.explore)return {rate:0,reason:'Discovery off'};
  if(!options.adaptive)return {rate:20,reason:'Fixed split'};
  const entries=games.filter(g=>{
    const p=historyDemo[g.id];
    return p && (p.liked||p.disliked||p.visited||p.skips);
  });
  const n=entries.length;
  const seeded=persona!=='New user';
  const skips=recentSignals.filter(a=>a==='skip').length;
  if(!seeded && !n)return {rate:60,reason:'New profile'};
  if((seeded||n>=4) && skips>=3)return {rate:40,reason:'Frequent skips · '+skips+' of last '+recentSignals.length};
  if(!seeded && n<4)return {rate:40,reason:'Learning · '+n+' of 4 games rated or played'};
  const positive=entries.filter(g=>{
    const p=historyDemo[g.id];
    return !p.disliked && (p.liked||p.visited);
  });
  const consistent=positive.length>=8 && [...m.weights.keys()].some(t=>
    positive.filter(g=>m.tags(g).includes(t)).length>=positive.length*0.6);
  if(consistent)return {rate:15,reason:'Consistent interests'};
  return {rate:20,reason:seeded?'Preset interests':'Established profile'};
}
// Use a repeatable shuffle so switching modes back and forth is comparable.
function discoveryPick(remaining,m,slot,known,seen,historyDemo){
  const unseen=remaining.filter(g=>!seen.has(g.id)&&!historyDemo[g.id]?.disliked);
  const pool=unseen.length?unseen:remaining;
  const adjacent=pool.filter(g=>m.tags(g).some(t=>m.weights.get(t)>0)&&m.tags(g).some(t=>!known.has(t)));
  const fresh=pool.filter(g=>m.tags(g).every(t=>!known.has(t)));
  const type=slot%3;
  let choices=pool,reason='Wildcard';
  if(type===1 && adjacent.length){choices=adjacent;reason='Related interest'}
  else if(type!==0 && fresh.length){choices=fresh;reason='New tags'}
  const index=Math.floor(((Math.imul(slot,2654435761)>>>0)/4294967296)*choices.length);
  return {game:choices[index],reason};
}
function rankGames(m,{rate},{games,historyDemo,options,seen,current,queue,advances,lockSize,pool=games,priorGames=[]}){
  const known=new Set(games.filter(g=>seen.has(g.id)).flatMap(m.tags));
  for(const [tag,w] of m.weights)if(w>0)known.add(tag);
  const fixed=queue.slice(0,lockSize).filter(item=>item.g!==current);
  const remaining=pool.filter(g=>g!==current);
  const selected=[],prior=current?[...priorGames,current]:[];
  const traces=m.evaluatePool?.(remaining);
  const affinity=new Map(remaining.map(g=>[g,traces?traces.get(g).value:m.score(g)]));
  while(remaining.length){
    const pinned=fixed[selected.length];
    const position=advances+selected.length+1;
    const slot=Math.floor(position*rate/100);
    const discovery=pinned ? pinned.discovery : slot>Math.floor((position-1)*rate/100);
    const pick=!pinned && discovery && options.adaptive ? discoveryPick(remaining,m,slot,known,seen,historyDemo) : null;
    const reason=pinned?.reason || pick?.reason || 'Catalog order';
    const forced=pinned?.g || pick?.game;
    let best;
    for(const g of forced ? [forced] : remaining){
      const tags=m.tags(g);
      const novelty=options.novel && seen.has(g.id)?-3:0;
      const diversity=options.diverse && affinity.get(g)>0?
        prior.slice(-2).reverse().reduce((sum,p,i)=>sum-(m.tags(p).some(t=>tags.includes(t)) ? (i===0?4:2) : 0),0):0;
      const score=affinity.get(g)+novelty+diversity;
      if(!best||score>best.score)best={g,score,diversity,novelty,discovery,reason};
      if(discovery)break;
    }
    if(traces)best.trace=traces.get(best.g);
    selected.push(best);
    prior.push(best.g);
    remaining.splice(remaining.indexOf(best.g),1);
  }
  return selected;
}

// Adapted from xai-org/x-algorithm 7e15606, xai-value-model/scoring.rs.
// Apache-2.0, see /x-algorithm-LICENSE.txt. JS port with Gamefeed actions,
// priors, weights and a bounded negative range. No Phoenix checkpoint required.
function xValue(p){
  const engagement=0.5+6*p.like+4*p.play+3*p.replay-5*p.negative;
  const skipFactor=Math.pow(Math.max(1e-6,p.skip+1),-2);
  const timeFactor=1+0.8*p.dwell;
  const raw=engagement<0?engagement:engagement*skipFactor*timeFactor;
  const value=raw<0?(raw+5)/18*0.001:raw+0.001;
  return {engagement,skipFactor,timeFactor,value};
}
function xRanker(m,history,community={},session){
  const clamp=x=>Math.min(1,Math.max(0,x));
  const predict=g=>{
    const signals=community[g.id]||{},r=signals.rates;
    const h=history[g.id]||{};
    const taste=Math.tanh(m.score(g)/10);
    const recent=session?Math.tanh(session.score(g)/10):0;
    const peer=signals.peer??0;
    const quality=signals.global??0;
    const affinity=0.55*taste+0.2*peer+0.1*recent+0.1*quality+0.05*(signals.trend||0);
    // Shrink observed rates toward shared priors for small samples.
    const rate=(key,prior)=>r?(r.n*r[key]+8*prior)/(r.n+8):prior;
    const p={
      like:clamp(rate('like',.08)+.32*affinity),
      play:clamp(rate('play',.35)+.52*affinity),
      replay:clamp(rate('replay',.06)+.17*affinity+.08*Math.min(2,h.returns||0)),
      skip:clamp(rate('skip',.32)-.38*affinity+.12*Math.min(3,h.skips||0)),
      dwell:clamp(rate('dwell',.3)+.45*affinity),
      negative:h.disliked?1:0
    };
    const sources=[taste?'Tags':'',peer?'Peers':'',recent?'Session':'',r||quality?'Activity':'',signals.trend?'Trend':''].filter(Boolean);
    return {g,p,sources:sources.join(' + ')||'Prior',...xValue(p)};
  };
  m.evaluatePool=pool=>{
    const ordered=pool.map(predict).sort((a,b)=>b.value-a.value);
    const counts=new Map(),results=new Map();
    for(const t of ordered){
      const creator=t.g.creator||t.g.id;
      const k=counts.get(creator)||0;
      counts.set(creator,k+1);
      t.creatorFactor=.5+.5*Math.pow(.6,k);
      t.value*=t.creatorFactor;
      results.set(t.g,t);
    }
    return results;
  };
  return m;
}
function xExplain(t){
  const fmt=v=>v.toFixed(2);
  const actions=Object.entries(t.p).map(([name,v])=>name+' '+Math.round(v*100)+'%');
  return 'X-style · '+t.sources+' · estimates · '+actions.join(' · ')+
    ' | (engagement '+fmt(t.engagement)+(t.engagement<0?' · negative offset':
    ' × skip '+fmt(t.skipFactor)+' × time '+fmt(t.timeFactor)+' + 0.001')+
    ') × creator '+fmt(t.creatorFactor)+' = '+fmt(t.value);
}
function outcome(v,personal=true) {
  if (!personal) return 'Original mode';
  if (v.load===null || v.visible<1200) return 'Ignored';
  if (v.visible<5000) return 'Quick skip';
  if (!v.focuses) return 'No focus';
  if (v.effective>=20000) return 'Long view';
  if (v.effective>=10000) return 'Qualified visit';
  return 'Short view';
}
function recordVisit(p,result) {
  if (result==='Quick skip') p.skips=(p.skips||0)+1;
  else {
    if (result==='Long view') p.long=(p.long||0)+1;
    if (p.visited) p.returns=(p.returns||0)+1;
    p.visited=true;
  }
}
