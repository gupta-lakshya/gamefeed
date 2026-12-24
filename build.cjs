const fs = require('node:fs');
const files = [
  'x-algorithm-LICENSE.txt', 'index.html', 'app.js', 'community.js', 'engine.js', 'catalog.json',
  'playground.html', 'playground.js', 'playground.css'
];
fs.mkdirSync('dist', { recursive: true });
for (const file of files) fs.copyFileSync(file, 'dist/' + file);
