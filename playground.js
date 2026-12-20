'use strict';
const $=id=>document.getElementById(id);
const personas={
  'New user':{},
  'Racing enthusiast':{racing:9,driving:4},
  'Competitive gamer':{fps:6,shooter:4,multiplayer:3},
  'Casual gamer':{chill:5,puzzle:4,cosy:3},
  'Explorer':{world:5,exploration:5,adventure:3}
};
let advances=0;
let games,current,historyDemo,persona,seen,queue=[],previousWeights=new Map();
const signed=n=>(n>0?'+':'')+n.toFixed(2);
function log(message){
  const line=document.createElement('div'),time=document.createElement('time');
  time.textContent=new Date().toTimeString().slice(0,8);
  line.append(time,message);
  $('log').prepend(line);
  if($('log').children.length>60)$('log').lastChild.remove();
}
const lock=bindQueueLock(render);
const recentSignals=[];
function policy(m){
  if(!$('explore').checked)return {rate:0,reason:'Discovery off'};
  if(!$('adaptive').checked)return {rate:20,reason:'Fixed split'};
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
function discoveryPick(remaining,m,slot,known){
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
function showMix({rate,reason}){
  const picks=queue.slice(0,20);
  const count=picks.filter(x=>x.discovery).length;
  $('adaptive').disabled=!$('explore').checked;
  $('mix').textContent=(100-rate)+'% recommended · '+rate+'% discovery';
  $('reason').textContent=reason;
  $('actual').textContent='Next 20 · '+(20-count)+' ranked / '+count+' discovery';
  $('slots').replaceChildren(...picks.map(({g,discovery},i)=>{
    const cell=document.createElement('span');
    cell.className=discovery?'discover':'';
    cell.title=(i+1)+' · '+g.title+' · '+(discovery?'Discovery':'Ranked')+(i<lock.size()?' · Locked':'');
    return cell;
  }));
}

function recommend(m,{rate}){
  const known=new Set([...seen].flatMap(id=>m.tags(games.find(g=>g.id===id))));
  for(const [tag,w] of m.weights)if(w>0)known.add(tag);
  const fixed=queue.slice(0,lock.size()).filter(item=>item.g!==current);
  const remaining=games.filter(g=>g!==current);
  const selected=[],prior=[current];
  const affinity=new Map(remaining.map(g=>[g,m.score(g)]));
  while(remaining.length){
    const pinned=fixed[selected.length];
    const position=advances+selected.length+1;
    const slot=Math.floor(position*rate/100);
    const discovery=pinned ? pinned.discovery : slot>Math.floor((position-1)*rate/100);
    const pick=!pinned && discovery && $('adaptive').checked ? discoveryPick(remaining,m,slot,known) : null;
    const reason=pinned?.reason || pick?.reason || 'Catalog order';
    const forced=pinned?.g || pick?.game;
    let best;
    for(const g of forced ? [forced] : remaining){
      const tags=m.tags(g);
      const novelty=$('novel').checked && seen.has(g.id)?-3:0;
      const diversity=$('diverse').checked && affinity.get(g)>0?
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
function render(message){
  const m=model(games,historyDemo,personas[persona]);
  const before=new Map(queue.map(({g},i)=>[g.id,i+1]));
  const plan=policy(m);
  queue=recommend(m,plan);
  showMix(plan);
  const changes=[];
  for(const t of new Set([...previousWeights.keys(),...m.weights.keys()])){
    const diff=(m.weights.get(t)||0)-(previousWeights.get(t)||0);
    if(Math.abs(diff)>0.001)changes.push(t+' '+signed(diff));
  }
  previousWeights=m.weights;
  const moved=queue.filter(({g},i)=>before.has(g.id)&&before.get(g.id)!==i+1).length;
  log([message,plan.rate+"% discovery",...changes,moved?moved+' games moved':''].filter(Boolean).join('  ·  '));
  $('bars').replaceChildren();
  const weights=[...m.weights].filter(([,v])=>Math.abs(v)>0.001).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  if(!weights.length)$('bars').innerHTML='<p class="empty"><b>♡</b>Like a game to give its tags a +5 boost.</p>';
  for(const [tag,value] of weights){
    const bar=document.createElement('div');
    bar.innerHTML='<div class="row"><span></span><b></b></div><div class="track"><div></div></div>';
    bar.querySelector('span').textContent=tag;
    bar.querySelector('b').textContent=signed(value);
    const fill=bar.querySelector('.track div');
    fill.style.width=Math.min(100,Math.abs(value)*10)+'%';
    if(value<0)fill.style.background='#c65d44';
    $('bars').append(bar);
  }
  $('lockNote').textContent=lock.size()?'Ranking changes start at #6.':'Ranking changes start at #1.';
  $('count').textContent=queue.length+' games';
  $('list').replaceChildren();
  $('list').scrollTop=0;
  queue.forEach(({g,score,diversity,novelty,discovery,reason},i)=>{
    const old=before.get(g.id),delta=old-i-1;
    const row=document.createElement('details');
    row.innerHTML='<summary class="ranks"><small></small><b></b><span></span><strong style="font:600 13px system-ui;letter-spacing:0"></strong></summary><p></p><button>Try this game →</button>';
    const [pos,title,change,total]=row.querySelector('summary').children;
    pos.textContent=i+1;
    title.textContent=g.title;
    if(i<lock.size()){
      row.className='locked';
      pos.title='Locked position';
      pos.textContent+=' •';
    }
    if(discovery)title.append(Object.assign(document.createElement('em'),{textContent:'DISCOVERY · '+reason}));
    change.textContent=!old?(before.size?'New':'—'):delta>0?'↑ '+delta:delta<0?'↓ '+(-delta):'—';
    change.className=delta>0?'up':delta<0?'down':'';
    total.textContent=score.toFixed(2);
    const parts=m.tags(g).map(t=>t+' '+signed(m.weights.get(t)||0));
    row.querySelector('p').textContent=(old?'Rank '+old+' → '+(i+1)+'. ':'')+
      (i<lock.size()?'Locked position. Scores still update. ':'')+
      (discovery?reason+' pick regardless of score. ':'')+
      [...parts,'diversity '+signed(diversity),'seen '+signed(novelty)].join(' · ');
    row.querySelector('button').onclick=()=>choose(g,'Selected '+g.title);
    $('list').append(row);
  });
  const p=historyDemo[current.id]||{};
  for(const [key,flag] of [['like',p.liked],['dislike',p.disliked]]){
    document.querySelector('[data-action="'+key+'"]').setAttribute('aria-pressed',String(!!flag));
  }
}
function choose(game,message){
  if(queue.length && game!==current) advances++;
  current=game;
  seen.add(game.id);
  $('stage').querySelector('iframe')?.remove();
  $('poster').hidden=false;
  $('pick').value=game.id;
  $('title').textContent=game.title;
  $('site').href=game.site;
  $('tags').textContent=game.tags.join('  /  ');
  $('poster').style.filter='hue-rotate('+(games.indexOf(game)*37)+'deg)';
  render(message);
}
function reset(name){
  advances=0;
  recentSignals.length=0;
  if(!persona) lock.set(true);
  persona=name;
  historyDemo={};seen=new Set();queue=[];previousWeights=new Map();
  $('log').replaceChildren();
  for(const b of $('personas').children)b.setAttribute('aria-pressed',String(b.textContent===name));
  for(const id of ['novel','diverse','explore'])$(id).checked=true;
  choose(games[0],name+' · Fresh demo');
}
function act(action){
  const p=historyDemo[current.id]??={};
  let message;
  if(action==='next')return choose(queue[0].g,'Next · '+queue[0].g.title);
  recentSignals.push(action);
  if(recentSignals.length>5)recentSignals.shift();
  if(action==='like'||action==='dislike'){
    const positive=action==='like';
    const active=positive?p.liked:p.disliked;
    p.liked=positive&&!active;
    p.disliked=!positive&&!active;
    message=active?'Feedback removed':positive?'Liked':'Not interested';
  }else{
    const duration=action==='skip'?2500:action==='replay'?16000:Number(action)*1000;
    const effective=Math.min(5000,duration)*0.6+Math.max(0,duration-5000)*0.8;
    const result=outcome({load:0,visible:duration,effective,focuses:1});
    if(action==='replay'&&!p.visited)recordVisit(p,result);
    recordVisit(p,result);
    if(action==='skip'){
      const skipped=current.title;
      return choose(queue[0].g,'Skipped '+skipped);
    }
    message=(action==='replay'?'Replay':action+'s focused')+' · '+(effective/1000).toFixed(1)+'s weighted';
  }
  render(message+' · '+current.title);
}
async function boot(){
  games=await (await fetch('/catalog.json')).json();
  for(const name of Object.keys(personas)){
    const b=document.createElement('button');
    b.textContent=name;b.onclick=()=>reset(name);$('personas').append(b);
  }
  for(const g of games)$('pick').add(new Option(g.title,g.id));
  $('pick').onchange=()=>choose(games[$('pick').selectedIndex],'Selected '+$('pick').selectedOptions[0].text);
  $('reset').onclick=()=>{lock.set(true);$('adaptive').checked=false;reset('New user')};
  for(const b of document.querySelectorAll('[data-action]'))b.onclick=()=>act(b.dataset.action);
  for(const input of document.querySelectorAll('input'))input.onchange=()=>render(input.parentElement.textContent.trim()+(input.checked?' on':' off'));
  $('play').onclick=()=>{
    const frame=document.createElement('iframe');
    frame.title=current.title;
    frame.sandbox='allow-scripts allow-same-origin allow-pointer-lock';
    frame.allowFullscreen=true;frame.referrerPolicy='no-referrer';frame.src=current.url;
    $('poster').hidden=true;$('stage').append(frame);
    log('Opened '+current.title+' · manual feedback only');
  };
  reset('New user');
}
boot().catch(e=>{log('Could not load the playground. Refresh to retry.');console.error(e)});
