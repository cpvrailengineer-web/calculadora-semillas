// Fuente genérica: lee un JSON (API/feed autorizado) y lo mapea a nuestro formato.
// Config: { type:"jsonfeed", name, url, itemsPath:"data.items", map:{ id:"id", titulo:"title", precio:"price", ... } }
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
module.exports = async function jsonfeed(src) {
  const r = await fetch(src.url, { headers: src.headers || {} });
  if (!r.ok) throw new Error(`${src.name}: HTTP ${r.status}`);
  const data = await r.json();
  const items = src.itemsPath ? get(data, src.itemsPath) : data;
  const m = src.map;
  return (items || []).map(it => ({
    id: String(get(it, m.id)), titulo: get(it, m.titulo), sector: m.sector && get(it, m.sector),
    tipo: m.tipo && get(it, m.tipo), precio: Number(get(it, m.precio)) || null, area: m.area && get(it, m.area),
    url: m.url && get(it, m.url), fecha: (m.fecha && get(it, m.fecha)) || new Date().toISOString(),
    vendedor: { nombre: m.vNombre && get(it, m.vNombre), telefono: m.vTelefono && get(it, m.vTelefono),
      email: m.vEmail && get(it, m.vEmail), tipo: m.vTipo && get(it, m.vTipo) },
  }));
};
