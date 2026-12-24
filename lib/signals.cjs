const catalog=require('../catalog.json');
const ids=new Set(catalog.map(g=>g.id));
const kinds=['Like','Unlike','Quick skip','Qualified visit','Long view','Short view','No focus','Ignored'];
function valid(e){
  return e && typeof e.id==='string' && ids.has(e.game) && kinds.includes(e.kind) &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(e.id) && Number.isInteger(e.ms) && e.ms>=0 && e.ms<=30000 &&
    Number.isInteger(e.position) && e.position>=1 && e.position<=catalog.length &&
    ['personal','hybrid','x-v1','original'].includes(e.mode) && typeof e.discovery==='boolean' &&
    Number.isFinite(e.score) && Math.abs(e.score)<10000;
}
// Rows newest first. One bounded vote per player and game in each window.
function votes(rows){
  const byPlayer=new Map();
  for(const {player,game,kind} of rows){
    if(!kinds.slice(0,5).includes(kind))continue;
    if(!byPlayer.has(player))byPlayer.set(player,new Map());
    const games=byPlayer.get(player);
    if(!games.has(game))games.set(game,{});
    const v=games.get(game);
    if(kind==='Like'||kind==='Unlike')v.liked??=kind==='Like';
    else v.play??=kind==='Quick skip'?-.35:kind==='Long view'?.8:.5;
  }
  for(const games of byPlayer.values())for(const [id,v] of games){
    if(v.liked||v.play!=null)games.set(id,v.liked?1:v.play);
    else games.delete(id);
  }
  return byPlayer;
}
// One record per other player/game. Ignore loading and passive waits.
function actions(rows,me){
  const groups=new Map();
  for(const {player,game,kind,ms} of rows){
    if(player===me||['Ignored','No focus'].includes(kind))continue;
    if(!groups.has(game))groups.set(game,new Map());
    const group=groups.get(game);
    if(!group.has(player))group.set(player,{plays:0});
    const record=group.get(player);
    if(kind==='Like'||kind==='Unlike')record.liked??=kind==='Like';
    else{
      record.visit??={kind,ms};
      if(['Long view','Qualified visit'].includes(kind))record.plays++;
    }
  }
  const result={};
  for(const [id,group] of groups){
    const people=[...group.values()].filter(r=>r.visit);
    if(people.length<2)continue;
    const mean=fn=>people.reduce((n,r)=>n+Number(fn(r)),0)/people.length;
    result[id]={n:people.length,like:mean(r=>!!r.liked),play:mean(r=>r.plays>0),
      replay:mean(r=>r.plays>1),skip:mean(r=>r.visit.kind==='Quick skip'),
      dwell:mean(r=>Math.min(1,(r.visit.ms||0)/30000))};
  }
  return result;
}
function summarize(rows,me){
  const rates=actions(rows,me);
  const all=votes(rows), own=all.get(me)||new Map();
  all.delete(me);
  const recent=votes(rows.filter(r=>r.age<24)),prior=votes(rows.filter(r=>r.age>=24&&r.age<48));
  recent.delete(me);prior.delete(me);
  const positive=m=>[...m].filter(([,v])=>v>0).map(([id])=>id);
  const mine=positive(own);
  const peers=[...all.values()].map(games=>{
    const likes=positive(games);
    return {games,n:likes.length,shared:mine.filter(id=>games.get(id)>0).length};
  });
  const games={};
  for(const {id} of catalog){
    let count=0,total=0,weight=0,sum=0,matches=0;
    for(const p of peers){
      if(!p.games.has(id))continue;
      const v=p.games.get(id);
      count++;total+=v;
      const a=Number(own.get(id)>0),b=Number(v>0);
      const shared=p.shared-a*b;
      if(shared<2)continue;
      const similarity=shared/Math.sqrt((mine.length-a)*(p.n-b));
      weight+=similarity;sum+=v*similarity;matches++;
    }
    if(count<2){
      if(rates[id])games[id]={count:0,rates:rates[id]};
      continue;
    }
    const period=m=>[...m.values()].filter(x=>x.has(id)).map(x=>x.get(id));
    const now=period(recent),before=period(prior);
    const avg=a=>a.reduce((x,y)=>x+y,0)/(a.length+5);
    games[id]={count,rates:rates[id],global:total/(count+5),
      peer:matches>=2?sum/(weight+2):null,
      trend:now.length>=2&&before.length>=2?avg(now)-avg(before):null};
  }
  const stats={};
  for(const mode of ['personal','hybrid','x-v1','original']){
    const visits=rows.filter(r=>r.mode===mode&&!['Like','Unlike','Ignored'].includes(r.kind));
    stats[mode]={visits:visits.length,plays:visits.filter(r=>['Long view','Qualified visit'].includes(r.kind)).length};
  }
  return {games,players:[...all.values()].filter(g=>g.size).length,stats};
}
module.exports={summarize,valid};
