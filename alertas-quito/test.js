const assert = require('assert'); const http = require('http');
process.env.POLL_SECONDS = 3600;
const { poll, server } = require('./server');
server.listen(0, async () => {
  const port = server.address().port;
  await poll();
  http.get(`http://localhost:${port}/api/listings`, res => { let b=''; res.on('data',d=>b+=d); res.on('end',()=>{
    const l = JSON.parse(b); assert(l.length>=1); assert(l[0].vendedor.nombre && l[0].vendedor.telefono);
    http.get(`http://localhost:${port}/`, r => { assert.equal(r.statusCode,200);
      http.get(`http://localhost:${port}/..%2fserver.js`, r2 => { assert.equal(r2.statusCode,404); console.log('OK'); server.close(); process.exit(0); }); }); }); });
});
