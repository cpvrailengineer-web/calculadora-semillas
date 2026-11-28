const http = require('http'), fs = require('fs'), path = require('path');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json')));
const adapters = { demo: require('./sources/demo'), jsonfeed: require('./sources/jsonfeed') };
const DB = path.join(__dirname, 'listings.json');
let listings = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : [];
const seen = new Set(listings.map(l => l.id));
const clients = new Set();

async function poll() {
  for (const src of config.sources) {
    try {
      const items = await adapters[src.type](src);
      for (const it of items) {
        if (seen.has(it.id)) continue;
        seen.add(it.id); it.fuente = src.name; listings.unshift(it);
        for (const c of clients) c.write(`data: ${JSON.stringify(it)}\n\n`);
        console.log('Nueva propiedad:', it.titulo);
      }
    } catch (e) { console.error('Error en fuente', src.name, e.message); }
  }
  listings = listings.slice(0, 500);
  fs.writeFileSync(DB, JSON.stringify(listings));
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  if (req.url === '/api/listings') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(listings)); }
  if (req.url === '/api/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  const f = path.join(__dirname, 'public', req.url === '/' ? 'index.html' : path.normalize(req.url).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('No encontrado'); }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res);
});
if (require.main === module) {
  server.listen(config.port, () => console.log(`Alertas Quito en http://localhost:${config.port}`));
  poll(); setInterval(poll, (process.env.POLL_SECONDS || config.pollSeconds) * 1000);
}
module.exports = { poll, server };
