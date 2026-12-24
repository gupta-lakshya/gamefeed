const {createHash}=require('node:crypto');
const {valid,summarize}=require('../lib/signals.cjs');
let ready,query;
const schema=[
  'CREATE TABLE IF NOT EXISTS gf_players (player text PRIMARY KEY, revoked boolean DEFAULT false)',
  `CREATE TABLE IF NOT EXISTS gf_events (
    seq bigserial PRIMARY KEY, player text REFERENCES gf_players(player), id uuid,
    game text, kind text, ms integer, position integer, mode text, discovery boolean,
    score real, created timestamptz DEFAULT now(), UNIQUE(player,id))`
];
async function initialize(q){for(const sql of schema)await q(sql,[])}
async function handler(req,res,localQuery){
  res.setHeader('Cache-Control','private, no-store');
  const end=(status,data={})=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
  if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/json')||
    req.headers['sec-fetch-site']==='cross-site')return end(403);
  let body=req.body;
  try{
    if(!body){
      let raw='';
      for await(const chunk of req){raw+=chunk;if(raw.length>4096)return end(413)}
      body=JSON.parse(raw);
    }
  }catch{return end(400)}
  if(typeof body?.token!=='string'||!/^[a-f0-9]{64}$/.test(body?.token)||!['read','save','reset'].includes(body.action)||
    (body.action==='save'&&!valid(body.event)))return end(400);
  const player=createHash('sha256').update(body.token).digest('hex');
  try{
    if(!localQuery&&!process.env.DATABASE_URL)return end(503);
    if(!localQuery&&!query){
      const sql=require('@neondatabase/serverless').neon(process.env.DATABASE_URL);
      query=(s,p)=>sql.query(s,p);
    }
    const q=localQuery||query;
    ready??=initialize(q).catch(err=>{ready=null;throw err});
    await ready;
    if(body.action==='reset'){
      await q('INSERT INTO gf_players(player,revoked) VALUES($1,true) ON CONFLICT(player) DO UPDATE SET revoked=true',[player]);
      await q('DELETE FROM gf_events WHERE player=$1',[player]);
      return end(200,{reset:true});
    }
    if(body.action==='save'){
      const e=body.event;
      await q('INSERT INTO gf_players(player) VALUES($1) ON CONFLICT DO NOTHING',[player]);
      await q(`INSERT INTO gf_events(player,id,game,kind,ms,position,mode,discovery,score)
        SELECT player,$2::uuid,$3,$4,$5::integer,$6::integer,$7,$8::boolean,$9::real FROM gf_players
        WHERE player=$1 AND NOT revoked FOR UPDATE ON CONFLICT DO NOTHING`,
        [player,e.id,e.game,e.kind,e.ms,e.position,e.mode,e.discovery,e.score]);
      return end(200,{saved:true});
    }
    const rows=await q(`SELECT player,game,kind,mode,ms,extract(epoch FROM now()-created)/3600 as age
      FROM gf_events WHERE created>now()-interval '30 days' ORDER BY seq DESC LIMIT 5000`,[]);
    end(200,summarize(rows,player));
  }catch{end(503)}
}
module.exports=(req,res)=>handler(req,res);
module.exports.local=handler;
