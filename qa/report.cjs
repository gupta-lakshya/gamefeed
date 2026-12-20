const fs=require('fs'),games=require('../catalog.json')
const notes={
4:'Astrocade landing screen with another play control',
9:'Game directory',
11:'Start opens game data and filesystem setup',
15:'Sign-in promotion overlays the game page',
21:'Demo or local game data selection',
23:'Console showcase with cartridge selection',
30:'Studio page with separate launch control',
34:'Download directory',
38:'Game setup screen with separate play options'
}
Object.assign(notes,{49:'Email required',54:'Game selection and data setup',60:'Username prompt. Race start unverified',61:'Disc image prompt',70:'Embed warning with Continue option'})
const failed={
58:'HTTP 503. Netlify usage limits.',
62:'Shows an Open on sael.net page instead of the museum.',
69:'Moved to Wavedash. Only a link is shown.',
12:'HTTP 503. Netlify paused the site for exceeding usage limits.',
13:'Chrome refused the embed. X-Frame-Options is SAMEORIGIN.',
19:'Game reports missing COOP/COEP isolation. SharedArrayBuffer transfer failed. Also prompts for a disc image.',
22:'HTTP 503. Netlify paused the site for exceeding usage limits.',
42:'Play reports that AudioWorklet and SharedArrayBuffer are required for WASM audio.'
}
const check=Object.fromEntries([1,10,36,43,46,51,53,56,64,65,66,67].map(n=>[n,n===67?'Start click timed out':'Intro or loading screen observed. Gameplay unconfirmed.']))
const rows=games.map((g,i)=>{
 const n=i+1,r=require('./'+n+'.json')
 const status=failed[n]?'Blocked or failed':check[n]?'Unconfirmed':notes[n]?'Extra step or directory':'Screen rendered'
 return [n,g.title,status,failed[n]||check[n]||notes[n]||'Gameplay not fully verified',r.status||'',r.clicked??'',g.url]
})
console.log(rows.reduce((a,r)=>(a[r[2]]=(a[r[2]]||0)+1,a),{}))
rows.unshift(['Position','Title','Result','Observation','HTTP','Control tested','Embed URL'])
fs.writeFileSync('qa/report.csv','\uFEFF'+rows.map(row=>row.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n'))
