'use strict';
/* Inventario Médico — PWA sin servidor. Datos en IndexedDB (en este dispositivo). */

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cur = '$';
try { cur = localStorage.getItem('cur') || '$'; } catch (e) {}
const money = n => cur + ' ' + (Math.round(n * 100) / 100).toLocaleString('es', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const LOW = 3;               // stock <= LOW se marca como bajo
const MATCH_MIN = 0.55;      // similitud mínima para sugerir un producto

/* ---------- Base de datos ---------- */
let db;
const dbOpen = () => new Promise((res, rej) => {
  const r = indexedDB.open('inv-medico', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('products', {keyPath: 'id'}); r.result.createObjectStore('sales', {keyPath: 'id'}); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s);
  t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
  t.onerror = () => rej(t.error);
});
const all = store => tx(store, 'readonly', s => s.getAll());
const put = (store, v) => tx(store, 'readwrite', s => s.put(v));
const del = (store, id) => tx(store, 'readwrite', s => s.delete(id));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let products = [], sales = [];
const reload = async () => { products = await all('products'); sales = (await all('sales')).sort((a, b) => b.date - a.date); };

/* ---------- Reconocimiento de imagen ---------- */
// 1) Código de barras (si el navegador lo soporta)  2) Embedding MobileNet (TensorFlow.js)  3) Histograma de color (respaldo)
let mobilenet = null, mlState = 'cargando';
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
(async () => {
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js');
    mobilenet = await window.mobilenet.load({version: 2, alpha: 1.0});
    mlState = 'listo';
  } catch (e) { mlState = 'no disponible'; }
  updateMl();
})();
function updateMl() {
  const el = $('mlStatus');
  if (el) el.textContent = 'Reconocimiento visual: ' + (mobilenet ? 'IA activa ✅' : mlState === 'cargando' ? 'cargando modelo…' : 'modo básico por color (sin conexión al cargar el modelo)') +
    ('BarcodeDetector' in window ? ' · Códigos de barras: sí' : ' · Códigos de barras: no soportado en este navegador');
}

const loadImg = file => new Promise((res, rej) => {
  const url = URL.createObjectURL(file), im = new Image();
  im.onload = () => { URL.revokeObjectURL(url); res(im); };
  im.onerror = rej;
  im.src = url;
});
function toCanvas(im, max) {
  const k = Math.min(1, max / Math.max(im.naturalWidth || im.width, im.naturalHeight || im.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((im.naturalWidth || im.width) * k)); c.height = Math.max(1, Math.round((im.naturalHeight || im.height) * k));
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c;
}
function histogram(canvas) {          // 2x2 zonas × 4x4x4 colores = 256 dimensiones
  const s = toCanvas(canvas, 64), g = s.getContext('2d'), {width: w, height: h} = s, d = g.getImageData(0, 0, w, h).data;
  const v = new Float32Array(256);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, z = (y >= h / 2 ? 2 : 0) + (x >= w / 2 ? 1 : 0);
    v[z * 64 + (d[i] >> 6) * 16 + (d[i + 1] >> 6) * 4 + (d[i + 2] >> 6)]++;
  }
  return norm(v);
}
function norm(v) { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return Array.from(v, x => x / n); }
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

async function fingerprint(canvas) {
  const fp = {hist: histogram(canvas)};
  if (mobilenet) {
    try { const t = mobilenet.infer(toCanvas(canvas, 224), true); fp.emb = norm(await t.data()); t.dispose(); } catch (e) {}
  }
  return fp;
}
async function readBarcode(canvas) {
  if (!('BarcodeDetector' in window)) return null;
  try { const r = await new BarcodeDetector().detect(canvas); return r[0] ? r[0].rawValue : null; } catch (e) { return null; }
}
// Procesa una foto: miniatura para guardar + huella visual + código de barras
async function processPhoto(file) {
  const im = await loadImg(file), full = toCanvas(im, 800);
  const [fp, barcode] = await Promise.all([fingerprint(full), readBarcode(toCanvas(im, 1280))]);
  return {img: toCanvas(im, 360).toDataURL('image/jpeg', 0.8), ...fp, barcode};
}
function rank(fp, barcode) {
  const out = products.map(p => {
    let best = 0;
    for (const ph of p.photos) {
      const s = (fp.emb && ph.emb) ? dot(fp.emb, ph.emb) : dot(fp.hist, ph.hist) * 0.8;  // el histograma es menos fiable
      if (s > best) best = s;
    }
    if (barcode && p.barcode === barcode) best = 2;
    return {p, score: best};
  });
  return out.sort((a, b) => b.score - a.score);
}


/* ---------- Diálogo de confirmación propio (los visores embebidos bloquean el confirm nativo) ---------- */
const VOID_PASS = '96311';
function ask(msg, needPass) {
  return new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = `<h2>${esc(msg)}</h2>${needPass ? '<label>Contraseña</label><input id="askPw" type="password" inputmode="numeric" autocomplete="off"><div class="mut" id="askErr" style="color:var(--bad);min-height:1.2em"></div>' : ''}
      <div class="row"><button class="btn" id="askOk">${needPass ? 'Anular venta' : 'Aceptar'}</button><button class="btn sec" id="askNo">Cancelar</button></div>`;
    document.body.appendChild(d); d.showModal();
    const end = v => { d.close(); d.remove(); res(v); };
    $('askNo').onclick = () => end(false);
    d.addEventListener('cancel', () => end(false));
    $('askOk').onclick = () => {
      if (needPass && $('askPw').value !== VOID_PASS) { $('askErr').textContent = 'Contraseña incorrecta'; $('askPw').value = ''; return; }
      end(true);
    };
    if (needPass) $('askPw').focus();
  });
}

/* ---------- UI general ---------- */
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hide'), 2600); }
function show(v) {
  for (const s of ['sell', 'inv', 'new', 'hist']) $('v-' + s).classList.toggle('hide', s !== v);
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  render(); window.scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.v));

let camCb = null;
function takePhoto(cb) { camCb = cb; $('cam').value = ''; $('cam').click(); }
$('cam').onchange = async e => {
  const f = e.target.files[0]; if (!f || !camCb) return;
  const cb = camCb; camCb = null;
  toast('Analizando foto…');
  try { await cb(await processPhoto(f)); } catch (err) { console.error(err); toast('No se pudo leer la foto'); }
};

const stockPill = n => n <= 0 ? '<span class="pill zero">Agotado</span>' : n <= LOW ? `<span class="pill low">Quedan ${n}</span>` : `<span class="pill ok">${n} en stock</span>`;
const thumb = p => p.photos[0] ? `<img src="${p.photos[0].img}" alt="">` : '<div class="ph"></div>';

/* ---------- Vender ---------- */
let sellState = null;   // {photo, ranked, chosen, qty}
$('sellShot').onclick = () => {
  if (!products.length) return toast('Primero registra productos');
  takePhoto(async ph => { sellState = {photo: ph, ranked: rank(ph, ph.barcode), chosen: null, qty: 1}; renderSell(); });
};
$('sellSearch').oninput = renderSellList;
function renderSellList() {
  const q = $('sellSearch').value.trim().toLowerCase();
  const list = products.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30);
  $('sellList').innerHTML = list.length ? list.map(p => `<div class="item"><div class="info"><div class="name">${esc(p.name)}</div><div class="mut">${money(p.price)} · ${stockPill(p.stock)}</div></div><button class="btn sm" data-pick="${p.id}">Vender</button></div>`).join('') : '<p class="mut">Sin productos.</p>';
  $('sellList').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { sellState = {photo: null, ranked: [], chosen: b.dataset.pick, qty: 1}; renderSell(); window.scrollTo(0, 0); });
}
function renderSell() {
  const box = $('sellResult');
  if (!sellState) { box.classList.add('hide'); return; }
  const s = sellState, good = s.ranked.filter(r => r.score >= MATCH_MIN).slice(0, 3);
  if (!s.chosen && good.length) s.chosen = good[0].p.id;
  const p = products.find(x => x.id === s.chosen);
  let html = '';
  if (s.photo) html += `<img class="preview" src="${s.photo.img}" alt="">`;
  if (p) {
    const sc = (s.ranked.find(r => r.p.id === p.id) || {}).score;
    const conf = sc >= 2 ? 'código de barras' : sc ? Math.round(Math.min(sc, 1) * 100) + '% de parecido' : 'selección manual';
    html += `<div class="card match"><div class="item" style="border:0"><div class="ph" style="background:none">${thumb(p)}</div><div class="info"><div class="name">${esc(p.name)}</div><div class="mut">${money(p.price)} · ${stockPill(p.stock)} · ${conf}</div></div></div>
      <div class="qty"><button id="qm">−</button><b id="qv">${s.qty}</b><button id="qp">+</button></div>
      <button class="btn" id="sellOk">Confirmar venta · ${money(p.price * s.qty)}</button></div>`;
  } else {
    html += '<div class="card"><b>No reconocí este producto.</b><p class="mut">Elígelo abajo en la lista o regístralo como nuevo.</p></div>';
  }
  const others = (good.length ? good : s.ranked.slice(0, 3)).filter(r => !p || r.p.id !== p.id);
  if (others.length) html += '<div class="card"><div class="mut">¿Es otro producto?</div>' + others.map(r => `<div class="item"><div class="ph" style="background:none">${thumb(r.p)}</div><div class="info"><div class="name">${esc(r.p.name)}</div><div class="mut">${Math.round(Math.min(r.score, 1) * 100)}% de parecido</div></div><button class="btn sec sm" data-alt="${r.p.id}">Este</button></div>`).join('') + '</div>';
  html += '<button class="btn sec" id="sellCancel">Cancelar</button>';
  box.innerHTML = html; box.classList.remove('hide');
  if (p) {
    $('qm').onclick = () => { s.qty = Math.max(1, s.qty - 1); renderSell(); };
    $('qp').onclick = () => { s.qty++; renderSell(); };
    $('sellOk').onclick = () => confirmSale(p, s.qty);
  }
  box.querySelectorAll('[data-alt]').forEach(b => b.onclick = () => { s.chosen = b.dataset.alt; renderSell(); });
  $('sellCancel').onclick = () => { sellState = null; renderSell(); };
}
async function confirmSale(p, qty) {
  if (p.stock < qty && !(await ask(`Solo tienes ${p.stock} en inventario. ¿Vender ${qty} de todos modos? (el stock quedará en 0)`))) return;
  p.stock = Math.max(0, p.stock - qty);
  // si la foto de venta es nueva y reconocida con seguridad, ayuda a mejorar el reconocimiento futuro
  const ph = sellState.photo;
  if (ph && p.photos.length < 6 && !ph.barcode) p.photos.push({img: ph.img, hist: ph.hist, emb: ph.emb});
  if (ph && ph.barcode && !p.barcode) p.barcode = ph.barcode;
  await put('products', p);
  await put('sales', {id: uid(), productId: p.id, name: p.name, price: p.price, qty, date: Date.now()});
  toast(`Vendido: ${qty} × ${p.name}${p.stock <= LOW ? ' · ⚠ quedan ' + p.stock : ''}`);
  sellState = null; await reload(); render();
}

/* ---------- Nuevo producto ---------- */
let newPhoto = null;
$('newShot').onclick = () => takePhoto(async ph => {
  newPhoto = ph; $('newPrev').src = ph.img; $('newPrev').classList.remove('hide');
  const n = $('barcodeNote');
  if (ph.barcode) { n.textContent = 'Código de barras detectado: ' + ph.barcode; n.classList.remove('hide'); } else n.classList.add('hide');
  const dup = rank(ph, ph.barcode)[0];
  if (dup && dup.score >= 0.92) toast('⚠ Parece que ya registraste: ' + dup.p.name);
  else toast('Foto lista');
});
$('newSave').onclick = async () => {
  const name = $('newName').value.trim(), price = parseFloat($('newPrice').value), stock = parseInt($('newStock').value || '0', 10);
  if (!newPhoto) return toast('Toma una foto del producto');
  if (!name) return toast('Escribe el nombre');
  if (!(price >= 0)) return toast('Escribe el precio');
  if (!(stock >= 0)) return toast('Cantidad inválida');
  await put('products', {id: uid(), name, price, stock, barcode: newPhoto.barcode || null, created: Date.now(), photos: [{img: newPhoto.img, hist: newPhoto.hist, emb: newPhoto.emb}]});
  newPhoto = null; $('newPrev').classList.add('hide'); $('barcodeNote').classList.add('hide');
  $('newName').value = ''; $('newPrice').value = ''; $('newStock').value = '';
  toast('Producto guardado ✅'); await reload(); show('inv');
};

/* ---------- Inventario ---------- */
$('invSearch').oninput = renderInv;
function renderInv() {
  const q = $('invSearch').value.trim().toLowerCase();
  $('stProd').textContent = products.length;
  $('stUnits').textContent = products.reduce((a, p) => a + p.stock, 0);
  $('stVal').textContent = money(products.reduce((a, p) => a + p.stock * p.price, 0));
  const list = products.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));
  $('invList').innerHTML = list.length ? list.map(p => `<div class="item" data-edit="${p.id}" style="cursor:pointer">${thumb(p)}<div class="info"><div class="name">${esc(p.name)}</div><div class="mut">${money(p.price)} c/u</div></div>${stockPill(p.stock)}</div>`).join('') : '<p class="mut">Aún no hay productos. Ve a “Nuevo”.</p>';
  $('invList').querySelectorAll('[data-edit]').forEach(e => e.onclick = () => editProduct(e.dataset.edit));
}
function editProduct(id) {
  const p = products.find(x => x.id === id), d = $('dlg');
  d.innerHTML = `<h2>${esc(p.name)}</h2>
    <label>Nombre</label><input id="eName" value="${esc(p.name)}">
    <div class="row"><div><label>Precio</label><input id="ePrice" type="number" inputmode="decimal" step="0.01" value="${p.price}"></div>
    <div><label>Stock actual</label><input id="eStock" type="number" inputmode="numeric" step="1" value="${p.stock}"></div></div>
    <label>Fotos de referencia (${p.photos.length}) — más fotos = mejor reconocimiento</label>
    <div class="row" style="margin:6px 0 12px;flex-wrap:wrap;justify-content:flex-start">${p.photos.map(f => `<img src="${f.img}" style="width:56px;height:56px;border-radius:8px;object-fit:cover;flex:none" alt="">`).join('')}</div>
    <button class="btn sec" id="eAddPh" style="margin-bottom:8px">📷 Añadir otra foto</button>
    <div class="row"><button class="btn" id="eSave">Guardar</button><button class="btn sec" id="eClose">Cerrar</button></div>
    <button class="btn bad" id="eDel" style="margin-top:10px">Eliminar producto</button>`;
  d.showModal();
  $('eClose').onclick = () => d.close();
  $('eAddPh').onclick = () => { d.close(); takePhoto(async ph => { p.photos.push({img: ph.img, hist: ph.hist, emb: ph.emb}); if (ph.barcode && !p.barcode) p.barcode = ph.barcode; await put('products', p); toast('Foto añadida'); await reload(); render(); editProduct(id); }); };
  $('eSave').onclick = async () => {
    const price = parseFloat($('ePrice').value), stock = parseInt($('eStock').value, 10), name = $('eName').value.trim();
    if (!name || !(price >= 0) || !(stock >= 0)) return toast('Revisa los datos');
    Object.assign(p, {name, price, stock}); await put('products', p); d.close(); toast('Actualizado'); await reload(); render();
  };
  $('eDel').onclick = async () => { if (await ask('¿Eliminar "' + p.name + '"? Las ventas pasadas se conservan.')) { await del('products', id); d.close(); await reload(); render(); } };
}

/* ---------- Historial ---------- */
function renderHist() {
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const sum = from => sales.filter(s => s.date >= from).reduce((a, s) => a + s.price * s.qty, 0);
  $('hToday').textContent = money(sum(d0)); $('hMonth').textContent = money(sum(m0)); $('hCount').textContent = sales.length;
  $('histList').innerHTML = sales.length ? sales.slice(0, 100).map(s => `<div class="item"><div class="info"><div class="name">${s.qty} × ${esc(s.name)}</div><div class="mut">${new Date(s.date).toLocaleString('es')}</div></div><b>${money(s.price * s.qty)}</b><button class="btn sec sm" data-undo="${s.id}">Anular</button></div>`).join('') : '<p class="mut">Todavía no hay ventas.</p>';
  $('histList').querySelectorAll('[data-undo]').forEach(b => b.onclick = async () => {
    const s = sales.find(x => x.id === b.dataset.undo); if (!(await ask('Anular esta venta y devolver las unidades al inventario', true))) return;
    const p = products.find(x => x.id === s.productId); if (p) { p.stock += s.qty; await put('products', p); }
    await del('sales', s.id); toast('Venta anulada'); await reload(); render();
  });
  $('cur').value = cur; updateMl();
}
$('cur').onchange = () => { cur = $('cur').value.trim() || '$'; try { localStorage.setItem('cur', cur); } catch (e) {} render(); };

/* ---------- Exportar / respaldo ---------- */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const csv = rows => '﻿' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
$('expInv').onclick = () => download('inventario.csv', csv([['Producto', 'Precio', 'Stock', 'Valor']].concat(products.map(p => [p.name, p.price, p.stock, p.price * p.stock]))), 'text/csv');
$('expSales').onclick = () => download('ventas.csv', csv([['Fecha', 'Producto', 'Cantidad', 'Precio', 'Total']].concat(sales.map(s => [new Date(s.date).toISOString(), s.name, s.qty, s.price, s.price * s.qty]))), 'text/csv');
$('expJson').onclick = () => download('respaldo-inventario-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({products, sales}), 'application/json');
$('impJson').onclick = () => $('jsonIn').click();
$('jsonIn').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.products) || !Array.isArray(data.sales)) throw 0;
    if (!(await ask('Esto reemplazará los datos actuales. ¿Continuar?'))) return;
    for (const p of products) await del('products', p.id);
    for (const s of sales) await del('sales', s.id);
    for (const p of data.products) await put('products', p);
    for (const s of data.sales) await put('sales', s);
    await reload(); render(); toast('Respaldo restaurado');
  } catch (err) { toast('Archivo de respaldo inválido'); }
};

/* ---------- Render + arranque ---------- */
function render() {
  $('sub').textContent = `${products.length} productos · ${products.reduce((a, p) => a + p.stock, 0)} unidades`;
  renderSellList(); renderSell(); renderInv(); renderHist();
}
(async () => {
  db = await dbOpen();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await reload(); render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
