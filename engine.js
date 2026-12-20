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
  const affinity=new Map(remaining.map(g=>[g,m.score(g)]));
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
    selected.push(best);
    prior.push(best.g);
    remaining.splice(remaining.indexOf(best.g),1);
  }
  return selected;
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
