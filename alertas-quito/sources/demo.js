// Fuente de prueba: genera una propiedad nueva cada ~45 s para probar notificaciones.
const sectores = ['La Carolina', 'Cumbayá', 'González Suárez', 'Quito Tenis', 'La Floresta', 'Iñaquito', 'Conocoto'];
const tipos = ['Casa', 'Departamento', 'Terreno', 'Suite'];
const vendedores = [
  { nombre: 'María Andrade (demo)', telefono: '+593 99 000 0001', email: 'maria.demo@example.com', tipo: 'Propietario' },
  { nombre: 'Inmobiliaria Andes (demo)', telefono: '+593 2 000 0002', email: 'ventas.demo@example.com', tipo: 'Inmobiliaria' },
];
let n = 0, last = 0;
module.exports = async function demo() {
  const now = Date.now();
  if (n === 0 || now - last > 45000) {
    n++; last = now;
    const s = sectores[n % sectores.length], t = tipos[n % tipos.length], v = vendedores[n % 2];
    return [{ id: 'demo-' + n, titulo: `${t} en ${s}`, sector: s, tipo: t,
      precio: 60000 + (n * 7919) % 240000, area: 50 + (n * 13) % 250,
      url: 'https://example.com/propiedad/' + n, fecha: new Date().toISOString(), vendedor: v }];
  }
  return [];
};
