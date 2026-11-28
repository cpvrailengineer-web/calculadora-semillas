# Alertas Propiedades Quito

App web (PWA) que avisa con notificación cuando aparece una propiedad nueva en venta en Quito y muestra los datos del vendedor tal como los publicó en el anuncio (nombre, tipo, teléfono, correo, enlace).

## Uso
    npm start        # http://localhost:3000
Abre la página, pulsa **Activar notificaciones** y déjala abierta (o instálala como app). Filtros por tipo, precio y sector.

## Fuentes de datos
Edita `config.json`. Por defecto usa `demo` (genera propiedades de prueba cada ~45 s).
Para datos reales usa `jsonfeed` apuntando a una API o feed al que tengas acceso/autorización:

    { "type": "jsonfeed", "name": "Mi feed", "url": "https://...", "itemsPath": "data.items",
      "map": { "id":"id","titulo":"title","precio":"price","sector":"zone","tipo":"type","area":"m2",
               "url":"link","fecha":"created","vNombre":"owner.name","vTelefono":"owner.phone","vEmail":"owner.email" } }

Para otros portales añade un adaptador en `sources/` y regístralo en `server.js`. Revisa los términos de uso de cada portal antes de automatizar consultas.

## Limitaciones
Las notificaciones llegan mientras la página/servidor estén activos. Para avisos con la app cerrada haría falta Web Push (VAPID) o Telegram, que es el siguiente paso.
