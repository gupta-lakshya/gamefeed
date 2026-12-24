/* Taskies Games: a full-screen feed of games that live on other people's sites.
 *
 * Two rules drive everything here.
 *
 * 1. ONE game is mounted at a time, ever. Each is a WebGL context and browsers
 *    cap those at roughly 8-16 per tab; past the cap the browser drops the
 *    oldest without warning and those games go black, which reads as our bug.
 *    Four at once was enough to stop a test page rendering at all. So the card
 *    you are on gets an iframe and every other card gets a placeholder, and
 *    scrolling away REMOVES the iframe rather than hiding it: a hidden iframe
 *    keeps both its WebGL context and its audio.
 *
 * 2. We cannot tell whether a game loaded. A cross-origin iframe is opaque:
 *    onload fires for a refusal exactly as it does for a success, and we are not
 *    allowed to look inside. Every entry was checked server-side for
 *    X-Frame-Options and CSP frame-ancestors before being listed, which is the
 *    only reliable test, and if one still shows nothing the card offers its own
 *    site after a few seconds rather than pretending.
 */

const FEED   = document.getElementById('feed');
const TPL    = document.getElementById('card-tpl');
const VISIT  = document.getElementById('visit');
const SETTLE = 320;    // ms of stillness before mounting, so a fast scroll mounts nothing
const STUCK  = 7000;   // ms before offering the way out

let cards = [];
let mounted = null;    // the one card holding a live iframe
let settleTimer = null;

// Ranker comparisons are local test tools. Public visits always use X-style.
const testingRankers=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const prefKey = 'gamefeed.preferences.v1';
let profile = {}, personal = true, storageOK = true;
try {
  profile = JSON.parse(localStorage.getItem(prefKey)) || {};
  personal = !testingRankers || sessionStorage.getItem('gamefeed.testOrder') !== 'original';
} catch { storageOK=false; }
const mode = document.querySelector('#mode');
const heart = document.querySelector('#heart');
mode.textContent = personal ? 'For you' : 'Original';
for(const id of ['testModes','testRankers'])document.getElementById(id).hidden=!testingRankers;
function switchTestOrder() {
  if(!testingRankers)return;
  try { sessionStorage.setItem('gamefeed.testOrder', personal ? 'original' : 'personal'); }
  catch { return; }
  try { if(!panel.hidden)sessionStorage.setItem('gamefeed.reopenDev','1'); } catch {}
  location.reload();
}
function saveProfile() {
  try { localStorage.setItem(prefKey, JSON.stringify(profile)); } catch { storageOK=false; }
}
let catalog = [], frontier = -1, viewing = null;
const lock=bindQueueLock(()=>{
  try { localStorage.setItem('gamefeed.lockNext',String(!!lock.size())); } catch {}
  updateQueue();
  renderPanel();
});
try { lock.set(localStorage.getItem('gamefeed.lockNext')!=='false'); } catch {}
const options={explore:true,adaptive:false,novel:false,diverse:false};
const recentSignals=[];
const seen=new Set(Object.keys(profile).filter(id=>profile[id]?.visited));
let feedPlan, lastChange='Initial ranking', movements=new Map();
const input=id=>document.getElementById(id);
for(const key of Object.keys(options)){
  try {options[key]=JSON.parse(localStorage.getItem('gamefeed.'+key))??options[key]} catch {}
  const field=input(key);
  field.checked=options[key];
  field.onchange=()=>{
    options[key]=field.checked;
    try {localStorage.setItem('gamefeed.'+key,String(field.checked))} catch {}
    input('adaptive').disabled=!options.explore;
    updateQueue(field.parentElement.textContent.trim()+(field.checked?' on':' off'));
  };
}
input('adaptive').disabled=!options.explore;
for(const [id,selected] of [['choosePersonal',personal],['chooseOriginal',!personal]]){
  input(id).setAttribute('aria-pressed',String(selected));
  input(id).onclick=()=>{if(!selected)switchTestOrder()};
}
input('originalNote').hidden=personal;
function remember(action){
  recentSignals.push(action);
  if(recentSignals.length>5)recentSignals.shift();
}
const community=communityClient();
function calculateQueue(){
  const m=community.rank(model(catalog,profile));
  const pending=cards.slice(frontier+1);
  const eligible=new Set(pending.map(c=>c._game));
  const context={games:catalog,historyDemo:profile,persona:'New user',recentSignals,options,seen,
    pool:frontier<0?catalog:catalog.filter(g=>eligible.has(g)),
    current:cards[frontier]?._game,priorGames:frontier>0?[cards[frontier-1]._game]:[],
    queue:pending.map(c=>c._decision),advances:frontier+1,lockSize:lock.size()};
  feedPlan=discoveryPolicy(m,context);
  const ranked=rankGames(m,feedPlan,context);
  if(m.parts)for(const d of ranked)d.parts=m.parts(d.g);
  return ranked;
}
function updateQueue(reason='Queue lock changed'){
  if(!personal || frontier<0)return;
  const original=new Map(cards.map((c,i)=>[c._game,i]));
  const pending=cards.slice(frontier+1);
  const ordered=calculateQueue().map(item=>{
    const c=cards[original.get(item.g)];
    c._decision=item;
    return c;
  });
  movements=new Map();
  ordered.forEach((c,i)=>{
    const diff=original.get(c._game)-frontier-1-i;
    if(diff)movements.set(c,diff);
  });
  lastChange=reason+' · '+movements.size+' moved';
  if(movements.size){
    for(let i=lock.size();i<ordered.length;i++)FEED.appendChild(ordered[i]);
    cards.splice(frontier+1,pending.length,...ordered);
    requestPose();
  }
  renderPanel();
}
function updateHeart(card) {
  const liked = !!profile[card._game.id]?.liked;
  heart.textContent = liked ? '♥' : '♡';
  heart.setAttribute('aria-pressed',String(liked));
  heart.title = (liked?'Unlike ':'Like ')+card._game.title;
}
heart.onclick = () => {
  const card = currentCard();
  if (!card) return;
  const p = profile[card._game.id] ??= {};
  p.liked = !p.liked;
  saveProfile();
  updateHeart(card);
  community.log(card._game,p.liked?'Like':'Unlike');
  remember('like');
  updateQueue(p.liked?'Liked '+card._game.title:'Like removed');
};
const panel = document.querySelector('#metrics');
const toggle = document.querySelector('#debug');
const recent = [];
const seconds = ms => ms == null ? '—' : (ms/1000).toFixed(1)+'s';
function beginView(game,frame) {
  const now = performance.now();
  viewing = {game,frame,decision:community.snapshot(cards.find(c=>c._game===game)),start:now,last:now,load:null,visible:0,effective:0,
    focusTime:0,focuses:0,focused:false,hover:false,weight:0,state:'Loading'};
  frame.addEventListener('pointerenter',()=>{if(viewing?.frame===frame){viewing.hover=true;tickView()}});
  frame.addEventListener('pointerleave',()=>{if(viewing?.frame===frame){viewing.hover=false;tickView()}});
  tickView();
}
function tickView() {
  const v = viewing;
  if (!v) return;
  const now = performance.now();
  // Integrate the previous interval, ignoring long sleep or suspended-tab gaps.
  const dt = Math.min(1000,now-v.last);
  v.last = now;
  if (v.weight) {
    v.visible += dt;
    v.effective += dt*v.weight;
    if (v.focused) v.focusTime += dt;
  }
  const active = !document.hidden && document.hasFocus() && nearTop(mounted)
    && !panel.matches(':hover') && !panel.matches(':focus-within');
  const focus = active && document.activeElement===v.frame && v.load!==null;
  if (focus && !v.focused) v.focuses++;
  if (!focus) v.focusTime=0;
  v.focused=focus;
  const [state,weight] = !active ? ['Paused',0] :
    v.load===null ? ['Loading',0] :
    focus && v.focusTime>=5000 ? ['Sustained focus',0.8] :
    focus ? ['Focused',0.6] : v.hover ? ['Hover',0.2] : ['Visible',0.1];
  v.state=state;
  v.weight=weight;
}
document.addEventListener('visibilitychange',tickView);
window.addEventListener('blur',()=>setTimeout(tickView,0));
window.addEventListener('focus',tickView);
function finishView() {
  const v=viewing;
  if (!v) return;
  tickView();
  const result=outcome(v,personal);
  community.log(v.game,personal?result:outcome(v,true),v.effective,v.decision);
  recent.unshift([v.game.title,result,seconds(v.load),v.focuses,seconds(v.effective)]);
  recent.length=Math.min(20,recent.length);
  viewing=null;
  if (!['Quick skip','Long view','Qualified visit'].includes(result)) return;
  const p=profile[v.game.id] ??= {};
  remember(result==='Quick skip'?'skip':'visit');
  recordVisit(p,result);
  saveProfile();
}
input('resetFeed').onclick=async()=>{
  if(!confirm('Reset this feed and restart from the top? This clears likes, skips and visit history for this site in this browser and any linked community activity. Your mode and ranking settings stay the same.'))return;
  if(community.hasToken()&&!await community.reset())return;
  try {
    localStorage.removeItem(prefKey);
  } catch {
    alert('Browser storage is unavailable. Could not clear saved preferences.');
    return;
  }
  // Do not let pagehide count the game that was open during the reset.
  viewing=null;
  try {sessionStorage.setItem('gamefeed.reopenDev','1')} catch {}
  history.scrollRestoration='manual';
  FEED.scrollTop=0;
  location.reload();
};
// Keep a second open tab from writing the old profile back after a reset.
window.addEventListener('storage',event=>{
  if(event.key!==prefKey || event.newValue!==null)return;
  profile={};
  seen.clear();
  recentSignals.length=0;
  recent.length=0;
  viewing=null; // Discard this in-progress visit without interrupting gameplay.
  const current=cards.find(c=>c._isCurrent);
  if(current)updateHeart(current);
  updateQueue('Profile cleared in another tab');
});
window.addEventListener('pagehide',finishView);
window.addEventListener('pageshow',e=>{
  if(e.persisted && mounted){
    beginView(mounted._game,mounted.querySelector('iframe'));
    viewing.load=0;
  }
});
function rows(id,values) {
  const body=document.getElementById(id);
  body.replaceChildren();
  for(const row of values){
    const tr=body.insertRow();
    for(const value of row) tr.insertCell().textContent=value;
  }
}
function renderPanel(){
  if(panel.hidden)return;
  const v=viewing;
  const put=(key,value)=>document.getElementById(key).textContent=value;
  community.explain();
  put('gameName',v?.game.title || 'Between games');
  put('signal',v ? v.state+' · '+Math.round(v.weight*100)+'%' : 'Idle');
  put('elapsed',v ? seconds(v.load ?? performance.now()-v.start) : '—');
  put('dwell',seconds(v?.visible));
  put('weighted',seconds(v?.effective));
  put('focusCount',v?.focuses ?? 0);
  put('decision',v ? outcome(v,personal) : '—');
  document.getElementById('strength').value=v?.weight||0;
  const {tags,weights,score}=model(catalog,profile);
  const start=cards.findIndex(c=>c._isCurrent)+1;
  const upcoming=cards.slice(start,start+20);
  const found=upcoming.filter(c=>c._decision.discovery).length;
  put('lastChange',personal?lastChange:'Original order · Ranking paused');
  put('feedMix',personal&&feedPlan?'Target '+feedPlan.rate+'% discovery · '+feedPlan.reason+
    ' · '+found+' of '+upcoming.length+' upcoming':'');
  rows('queue',upcoming.map((c,i)=>{
    const pos=start+i+1, d=c._decision;
    const label=d.discovery?'Discovery · '+d.reason:d.trace?.sources||tags(c._game).filter(t=>weights.get(t)).join(', ')||'Baseline';
    const driver=d.parts?.filter(t=>t[1]>0).sort((a,b)=>b[1]-a[1])[0]?.[0];
    const why=!personal?'Original':pos<=frontier+1?'Seen order':(pos<=frontier+1+lock.size()?'Locked · ':'')+(!d.discovery&&driver&&driver!=='Personal'?driver:label);
    const delta=movements.get(c);
    return [pos,c._game.title,why,delta?(delta>0?'↑ ':'↓ ')+Math.abs(delta):'—',personal?d.score.toFixed(2):'—'];
  }));
  put('interests',[...weights].filter(([,w])=>w).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
    .slice(0,8).map(([t,w])=>t+' '+(w>0?'+':'')+w.toFixed(2)).join('   ·   ')||'No signals yet');
  rows('historyRows',recent);
  put('historyNote',recent.length?'Last 20 visits in this tab':'Move to another game to see a visit here.');
  put('storageNote',storageOK?'Preferences saved in this browser':'Storage unavailable · changes in memory only');
}
toggle.onclick=()=>{
  panel.hidden=!panel.hidden;
  document.body.classList.toggle('inspecting',!panel.hidden);
  toggle.setAttribute('aria-expanded',String(!panel.hidden));
  if(!panel.hidden)community.refresh();
  toggle.blur();
  renderPanel();
};
document.querySelector('#dismiss').onclick=()=>{toggle.click();FEED.focus()};
setInterval(()=>{tickView();renderPanel()},500);

init();

async function init() {
  let data;
  try {
    // Root-absolute: the live URL is /games with no trailing slash, so a
    // relative 'games.json' would resolve to /games.json and 404.
    const res = await fetch('/catalog.json', { cache: 'no-cache' });
    data = await res.json();
  } catch (err) {
    FEED.innerHTML = '<div class="empty"><h2>Nothing loaded</h2>'
                   + '<p>Refresh the page, or come back in a minute.</p></div>';
    return;
  }

  catalog = data;
  const decisions=personal?calculateQueue():data.map(g=>({g}));
  const games=decisions.map(d=>d.g);
  if (!games.length) {
    FEED.innerHTML = '<div class="empty"><h2>Nothing here yet</h2></div>';
    return;
  }

  games.forEach(game => FEED.appendChild(buildCard(game)));
  cards = [...FEED.querySelectorAll('.card')];
  cards.forEach((card,i)=>card._decision=decisions[i]);
  frontier = 0;
  markCurrent(cards[0]);

  community.refresh();
  watchScroll();
  wirePager();
  wireWrap();
  try {
    if(sessionStorage.getItem('gamefeed.reopenDev')==='1'){
      sessionStorage.removeItem('gamefeed.reopenDev');
      if(panel.hidden)toggle.click();
    }
  } catch {}
}

/* ── One card ─────────────────────────────────────────────────────────────── */

function buildCard(game) {
  const el = TPL.content.firstElementChild.cloneNode(true);
  el._game = game;

  // Two colours dress the whole card: the stage takes the first, the second
  // lights it. They are the only thing distinguishing one card from another
  // before it starts, now that nothing is written on them.
  const [base, glow] = game.tint || ['#0e0f13', '#2f6df0'];
  el.style.setProperty('--tint-base', base);
  el.style.setProperty('--tint-glow', glow);

  el.querySelector('.play').setAttribute(
    'aria-label', 'Start ' + game.title + ' by ' + (game.creator || 'unknown'));
  el.querySelector('.stuck-link').href = game.site;
  el.querySelector('.play').addEventListener('click', () => mount(el));

  return el;
}

/* ── Mount / unmount, the whole point ─────────────────────────────────────── */

function mount(card) {
  if (mounted === card) return;
  if (mounted) unmount(mounted);

  const game = card._game;

  const frame = document.createElement('iframe');
  frame.sandbox = 'allow-scripts allow-same-origin allow-pointer-lock';
  frame.src = game.url;
  // Nothing on screen names the game, so the accessible name carries it.
  frame.title = game.title + ' by ' + (game.creator || 'unknown');
  frame.setAttribute('allow',
    game.allow || 'autoplay; fullscreen; gamepad; xr-spatial-tracking; accelerometer');
  // No referrer: the creator's logs should not fill with our URL, and some hosts
  // treat an unexpected referrer as hotlinking and serve a placeholder instead.
  frame.setAttribute('referrerpolicy', 'no-referrer');

  card.querySelector('.frame-slot').appendChild(frame);
  card.querySelector('.poster').hidden = true;
  card.querySelector('.loading').hidden = false;

  // onload proves the site ANSWERED, not that it rendered, which is enough to
  // call off the warning below: that warning is for a site that never responds.
  frame.addEventListener('load', () => {
    if (!frame.isConnected) return;
    if (viewing?.frame===frame && viewing.load===null) {
      viewing.load=performance.now()-viewing.start;
      tickView();
    }
    card.querySelector('.stuck').hidden = true;
    clearTimeout(card._stuckTimer);
    card.querySelector('.loading').hidden = true;
  });

  card._stuckTimer = setTimeout(() => {
    card.querySelector('.loading').hidden = true;
    card.querySelector('.stuck').hidden = false;
  }, STUCK);

  mounted = card;
  beginView(game,frame);


  requestPose();
}

function unmount(card) {
  finishView();
  clearTimeout(card._stuckTimer);
  const frame = card.querySelector('iframe');
  // Removing the element is what frees the WebGL context and stops the sound.
  // about:blank first makes the teardown deterministic in Firefox, which
  // otherwise keeps the old document alive for a moment.
  if (frame) { try { frame.src = 'about:blank'; } catch (e) {} frame.remove(); }

  card.querySelector('.poster').hidden = false;
  card.querySelector('.loading').hidden = true;
  card.querySelector('.stuck').hidden = true;

  if (mounted === card) {
    mounted = null;

  }
  requestPose();
}

/* ── Which card is in view ────────────────────────────────────────────────── */

/* Deliberately NOT IntersectionObserver. Its callbacks are delivered by the
 * rendering pipeline, so a tab that is occluded, backgrounded or throttled can
 * stop reporting entirely: on a test machine here it never fired once while the
 * geometry was plainly correct. Measuring on scroll is unconditional. */

function watchScroll() {
  FEED.addEventListener('scroll', onScroll, { passive: true });
  scheduleSettle();
  requestPose();
  window.addEventListener('load', () => { scheduleSettle(); requestPose(); });
  window.addEventListener('resize', () => { scheduleSettle(); requestPose(); });
}

function onScroll() {
  // Carried off screen: tear it down now rather than at the settle, because its
  // audio is already in the wrong place.
  if (mounted && !nearTop(mounted)) unmount(mounted);
  requestPose();
  scheduleSettle();
}

/* ── The pose ─────────────────────────────────────────────────────────────── */
/* Ported from "ScrollTiltedGrid" by ruixen.ui on 21st.dev: a card rises tilted
 * forward, snaps flat and sharp as it takes the screen, and tilts away again as
 * it leaves, all driven by scroll position rather than by a timed animation.
 * Its easeIntoFocus is cubic-bezier(0.22, 1, 0.36, 1), which is already the
 * landing page's rise curve, so the two pages move the same way without being
 * made to.
 *
 * Their version poses a two-column grid of stills, so the horizontal skew and
 * per-column sign are dropped here: one full-screen card has no left or right.
 * What carries over is tilt, depth, blur and brightness against scroll
 * progress, and the rule that the centre is perfectly flat and sharp. */

const MAX_TILT = 11;    // degrees of rotateX at the entry and exit poses
const MAX_Z    = 260;   // px pushed away from the viewer at those poses
const MAX_BLUR = 7;     // px
const MAX_DIM  = 0.72;  // how far brightness falls at the extremes

let poseQueued = false;

function requestPose() {
  if (poseQueued) return;
  poseQueued = true;
  requestAnimationFrame(() => { poseQueued = false; pose(); });
}

function pose() {
  const vh = FEED.clientHeight;
  if (!vh) return;
  const feedTop = FEED.getBoundingClientRect().top;

  for (const card of cards) {
    const rel = card.getBoundingClientRect().top - feedTop;
    // -1 fully above, 0 dead centre, +1 fully below.
    let d = -rel / vh;
    if (d < -1.15 || d > 1.15) {          // far off screen: nothing to paint
      if (card._posed) { card.querySelector('.stage').style.cssText = ''; card._posed = false; }
      continue;
    }
    d = Math.max(-1, Math.min(1, d));

    const live = card === mounted;
    card.classList.toggle('is-live', live);
    if (live) { card.querySelector('.stage').style.cssText = ''; card._posed = false; continue; }

    // Strong ease out, so the card is flat and sharp across most of the centre
    // and does all its moving at the edges. This is their easeIntoFocus in the
    // one form a per-frame calculation can take.
    const k = 1 - Math.pow(1 - Math.abs(d), 3);

    const stage = card.querySelector('.stage');
    stage.style.transform = `translateZ(${(-k * MAX_Z).toFixed(1)}px) `
                          + `rotateX(${(d * MAX_TILT).toFixed(2)}deg)`;
    stage.style.filter = `blur(${(k * MAX_BLUR).toFixed(1)}px) `
                       + `brightness(${(1 - k * MAX_DIM).toFixed(3)})`;
    card._posed = true;
  }
}

function scheduleSettle() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, SETTLE);
}

function settle() {
  const card = currentCard();
  if (!card) return;
  const changed=!card._isCurrent || mounted!==card;
  markCurrent(card);
  if (mounted !== card) mount(card);
  seen.add(card._game.id);
  frontier = Math.max(frontier,cards.indexOf(card));
  if(changed)updateQueue(recent[0]?.[1]||'Initial ranking');
}

/* The chrome belongs to whichever card is in view, so it moves with it. */
function markCurrent(card) {
  if (card._isCurrent) return;
  for (const c of cards) c._isCurrent = false;
  card._isCurrent = true;
  updateHeart(card);

  VISIT.href = card._game.site;
  VISIT.title = 'Open ' + card._game.title + ' on its own site';

}

function currentCard() {
  let best = null, bestGap = Infinity;
  const top = FEED.getBoundingClientRect().top;
  for (const card of cards) {
    const gap = Math.abs(card.getBoundingClientRect().top - top);
    if (gap < bestGap) { bestGap = gap; best = card; }
  }
  // Mid-scroll between two cards counts as neither.
  return bestGap < FEED.clientHeight * 0.25 ? best : null;
}

function nearTop(card) {
  const gap = Math.abs(card.getBoundingClientRect().top - FEED.getBoundingClientRect().top);
  return gap < FEED.clientHeight * 0.5;
}

/* ── Moving through the feed ──────────────────────────────────────────────── */

function wirePager() {
  document.getElementById('prev').addEventListener('click', () => step(-1));
  document.getElementById('next').addEventListener('click', () => step(1));

  document.addEventListener('keydown', ev => {
    if (!panel.hidden && ev.key==='Escape') { toggle.click(); return; }
    // Arrow keys and space are left alone: the games want them, and once one has
    // focus those keys belong to it anyway.
    if (ev.key === 'j' || ev.key === 'J') step(1);
    if (ev.key === 'k' || ev.key === 'K') step(-1);
    if (ev.key === 'Escape' && mounted) { unmount(mounted); FEED.focus(); }
  });
}

/* The feed has no end. Past the last game it starts again at the first, and
 * before the first it lands on the last, so neither control is ever dead. The
 * wrap itself is instant: gliding smoothly back across a dozen screens reads as
 * a glitch, while a jump reads as a loop. */
function step(dir) {
  const here = cards.findIndex(c => c._isCurrent);
  const from = here < 0 ? 0 : here;
  const to   = (from + dir + cards.length) % cards.length;
  const wraps = (dir > 0 && to === 0) || (dir < 0 && to === cards.length - 1);
  cards[to].scrollIntoView({ behavior: wraps ? 'auto' : 'smooth', block: 'start' });
  requestPose();
}

/* Scrolling off either end wraps too, so the wheel behaves like the buttons.
 * Guarded, because one flick of a trackpad fires dozens of wheel events and
 * without the guard the feed would spin through the whole list. */
let wrapAt = 0;
function wireWrap() {
  FEED.addEventListener('wheel', ev => {
    const now = Date.now();
    if (now - wrapAt < 700) return;
    const slack = 4;
    const atEnd   = FEED.scrollTop >= FEED.scrollHeight - FEED.clientHeight - slack;
    const atStart = FEED.scrollTop <= slack;
    if (ev.deltaY > 0 && atEnd)        { wrapAt = now; FEED.scrollTop = 0; }
    else if (ev.deltaY < 0 && atStart) { wrapAt = now; FEED.scrollTop = FEED.scrollHeight; }
  }, { passive: true });
}

/* Every visit: the pager grows big and settles back, with a "Scroll here" note pointing at it,
 * so nobody misses how to reach the next game. It used to show once per browser, and people who
 * came back had forgotten the way. Gone after a few seconds or the first move. */
function showScrollHint() {
  const pager = document.querySelector('.pager');
  if (!pager) return;
  pager.classList.add('hint');
  const note = document.createElement('div');
  note.className = 'scroll-hint';
  note.setAttribute('aria-hidden', 'true');
  note.innerHTML = 'Scroll here <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"/></svg>';
  document.body.append(note);
  let done = false;
  const hide = () => {
    if (done) return;
    done = true;
    note.classList.add('out');
    setTimeout(() => { note.remove(); pager.classList.remove('hint'); }, 600);
  };
  setTimeout(hide, 6500);
  ['wheel', 'keydown', 'touchmove'].forEach(ev => addEventListener(ev, hide, { once: true, passive: true }));
  pager.addEventListener('click', hide, { once: true });
}
showScrollHint();
