const http = require('node:http');
const fs = require('node:fs');
const local=process.env.EMBEDDED_DB==='1';
if(!local&&fs.existsSync(__dirname+'/.env'))process.loadEnvFile(__dirname+'/.env');
let db;
const embeddedQuery=async(sql,args)=>{
  db??=new (require('@electric-sql/pglite').PGlite)(process.env.TEST_DB||__dirname+'/.gamefeed-db');
  return (await db.query(sql,args)).rows;
};
const routes = {
  '/x-algorithm-LICENSE.txt':'x-algorithm-LICENSE.txt',
  '/community.js':'community.js',
  '/': 'index.html',
  '/playground': 'playground.html',
  '/playground.js': 'playground.js',
  '/playground.css': 'playground.css',
  '/engine.js': 'engine.js',
  '/app.js': 'app.js',
  '/catalog.json': 'catalog.json'
};
const mime = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json'};
http.createServer((req,res)=>{
  const path=req.url.split('?')[0];
  if(path==='/api/community')return require('./api/community').local(req,res,local?embeddedQuery:null);
  if(!Object.hasOwn(routes,path)) return res.writeHead(404).end();
  const file=routes[path];
  fs.readFile(__dirname+'/'+file,(err,bytes)=>{
    if(err) return res.writeHead(500).end();
    res.setHeader('Content-Type',mime[file.split('.').pop()]+'; charset=utf-8');
    res.end(bytes);
  });
}).listen(Number(process.env.PORT||8173),'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port)});
