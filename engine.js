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
function rank(pool,catalog,history,offset) {
  const {score}=model(catalog,history);
  const sorted = pool.slice().sort((a,b)=>score(b)-score(a));
  // Reserve every fifth position for discovery in the original order.
  return pool.map((_,i)=>{
    const next = (offset+i+1)%5 === 0 ? pool.find(g=>sorted.includes(g)) : sorted[0];
    sorted.splice(sorted.indexOf(next),1);
    return next;
  });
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
