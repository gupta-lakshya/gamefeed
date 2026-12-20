const types={'/':'text/html','/app.js':'text/javascript','/catalog.json':'application/json'}
require('node:http').createServer((req,res)=>{
 if(!Object.hasOwn(types,req.url))return res.writeHead(404).end()
 res.setHeader('Content-Type',types[req.url]+'; charset=utf-8')
 require('node:fs').createReadStream(__dirname+(req.url==='/'?'/index.html':req.url)).pipe(res)
}).listen(8173,'127.0.0.1',()=>console.log('http://127.0.0.1:8173'))
