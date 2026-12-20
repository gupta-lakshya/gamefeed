const http = require('node:http');
const fs = require('node:fs');
const routes = {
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
  if(!Object.hasOwn(routes,path)) return res.writeHead(404).end();
  const file=routes[path];
  fs.readFile(__dirname+'/'+file,(err,bytes)=>{
    if(err) return res.writeHead(500).end();
    res.setHeader('Content-Type',mime[file.split('.').pop()]+'; charset=utf-8');
    res.end(bytes);
  });
}).listen(8173,'127.0.0.1',()=>console.log('http://127.0.0.1:8173'));
