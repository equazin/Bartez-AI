# Bio Productos AI: puesta en marcha

Usa el mismo código que Bartez AI con otro perfil (`EMPRESA=bioproductos`), en una instancia propia: otra base, otro
servidor, otra casilla y otro panel. No comparte datos con Bartez.

## Qué hace

- **Consultas:** lee la casilla y el formulario de la web, arma la respuesta y la deja para aprobar.
- **Presupuestos:** calcula litros por hectárea con las dosis de las fichas, elige los envases y arma el PDF.
- **Facturas A y B y notas de crédito:** directo con ARCA, con CAE, QR y PDF.
- **Cobranzas:** saldos, vencidos, cobros parciales y recordatorios para aprobar.
- **Clientes, seguimientos y prospección,** como en Bartez.

El asistente prepara las facturas pero no puede emitirlas. Se emiten en el panel, confirmando el importe.

## 1. Base de datos (Supabase)

1. Crear un proyecto nuevo, en la región São Paulo.
2. En esta carpeta: `sh db/armar.sh bioproductos > instalar.sql`
3. Pegar `instalar.sql` en el **SQL Editor** y ejecutarlo. Se puede correr de nuevo sin perder datos.

El plan gratis alcanza para empezar, pero pausa el proyecto si pasa una semana sin uso y no guarda copias de
seguridad. Con facturas reales conviene el plan pago, o bajar una copia seguido.

## 2. Servidor (Railway)

Igual que en [DEPLOY-RAILWAY.md](DEPLOY-RAILWAY.md) (raíz `backend`, 1 réplica), con estas variables. Se cargan en
Railway, nunca por chat ni en el repositorio.

| Variable | Valor |
| --- | --- |
| `EMPRESA` | `bioproductos` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Las del proyecto nuevo, no las de Bartez |
| `ANTHROPIC_API_KEY` | Una clave propia, para ver aparte lo que gasta |
| `PANEL_PASSWORD` | Contraseña del panel |
| `AUTH_SECRET` | Texto largo al azar |
| `ARCA_CLAVE_CIFRADO` | Otro texto al azar, de 32 letras o más. Guardarlo: sin él hay que sacar el certificado de nuevo |
| `FRONTEND_ORIGINS` | Dirección del panel, sin barra al final |
| `WEB_ORIGENES` | Direcciones del sitio, separadas por coma |
| `FEROZO_*`, `CORREO_REMITENTE`, `RESEND_API_KEY` | La casilla de Bio Productos (cualquiera con IMAP y SMTP) |

Railway Hobby no deja salir correo por SMTP: hace falta Resend con el dominio verificado, como en Bartez.

## 3. Panel (Vercel)

Proyecto nuevo con este repositorio, raíz `frontend`, comando `npm run build`, salida `dist` y dos variables:
`VITE_EMPRESA=bioproductos` y `VITE_BACKEND_URL` (la dirección de Railway, sin barra al final).
El menú de Bio Productos va arriba (`menuArriba` en `frontend/src/marcas/bioproductos/index.ts`) y su aspecto está en `tema.css`; el de Bartez sigue al costado.
Su Inicio (`inicio: 'recorrido'`) es el mapa de la consulta al cobro; lo ganado y el año mes a mes están en Rendimiento.

## 4. Formulario de la web

En `bioproductos-web` (rama `consultas-ia`): agregar el dominio del servidor a `connect-src` en `vercel.json` y cargar
`PUBLIC_CONSULTAS_URL=https://…/publico/consulta`. Si el servidor no responde, la consulta sale por Web3Forms cuando su
clave está cargada.

## 5. Lista de precios

**Cotizador → Lista de precios → Descargar planilla.** Ya trae los productos con sus envases. Se completa precio sin IVA,
moneda, IVA y stock, se guarda como CSV y se sube. Lo que quede sin precio no se cotiza.

## 6. ARCA

En **Facturación → Datos y ARCA** están los pasos con sus botones. Los hace la empresa, con clave fiscal nivel 3:

1. Un punto de venta nuevo para factura electrónica por web services. No sirve el que se usa en Comprobantes en línea.
2. El certificado, subiendo a ARCA el pedido que genera el panel. La clave privada queda cifrada en la base de datos.
3. Asociar el certificado al servicio de facturación electrónica en el Administrador de Relaciones.

Arranca en modo prueba. Para pasar a facturación real pide los datos fiscales completos, una conexión correcta con el
certificado real y escribir `FACTURAR EN SERIO`.

## Límites de esta versión

- Solo para emisor Responsable Inscripto.
- Facturas en pesos: los precios en dólares se convierten al cargar y el PDF muestra el tipo de cambio.
- No agrega percepciones ni otros tributos. Si Bio Productos es agente de percepción, hay que sumarlo antes de facturar.
- No emite Factura de Crédito MiPyME (la que ciertos clientes grandes están obligados a recibir). ARCA rechaza la común
  y el panel muestra el motivo.
- No factura renglones exentos o con IVA 0 %.
- No completa los datos del cliente desde el padrón: se cargan una vez y quedan en su ficha.
- Faltan los envases de Nano Root (tres versiones) y Nano Z Bio Power: la planilla no los trae hasta confirmarlos.

## Probado y sin probar

Probado con un ARCA simulado que revisa firma, importes y numeración: emisión A y B, nota de crédito, doble clic, cortes de
conexión antes y después de autorizar, rechazo y cobros. **Falta la prueba contra ARCA**, que necesita el certificado, y
medir las respuestas del asistente con consultas reales.

```bash
cd backend && npm test
```
