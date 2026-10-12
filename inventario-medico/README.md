# Inventario Médico

App web (PWA) para registrar productos con foto, precio y cantidad, y vender con solo tomar una foto.

- **Nuevo**: foto + nombre + precio + cantidad.
- **Vender**: foto → la app sugiere el producto (código de barras si lo detecta; si no, parecido visual con MobileNet/TensorFlow.js; respaldo por color) → eliges cantidad → "Confirmar venta" descuenta el stock.
- **Inventario**: stock por producto, valor total, avisos de stock bajo, editar, añadir más fotos de referencia.
- **Ventas**: historial, total de hoy / del mes, anular venta (devuelve el stock).
- **Datos**: CSV de inventario y ventas, respaldo/restauración en JSON. Todo se guarda en el dispositivo (IndexedDB).

## Uso en el celular
La cámara exige HTTPS: publica la carpeta (p. ej. GitHub Pages), ábrela en el celular y usa "Añadir a pantalla de inicio".
La primera vez necesita internet para descargar el modelo de reconocimiento; después queda en caché.

Para probar en local: `python3 -m http.server` desde la raíz del repo y abrir `/inventario-medico/`.
