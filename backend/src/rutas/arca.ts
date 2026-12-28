// Rutas de facturación con ARCA. Solo se registran si la empresa factura así.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CONDICIONES } from '../arca/calculo.js';
import { cambiarAmbiente, cargarCertificado, crearPedidoCertificado, csrGuardado, datosFiscales, estadoCredencial, faltanDatos, guardarDatos } from '../arca/config.js';
import { cifradoListo } from '../arca/certificado.js';
import { borrarCobro, cobrosDe, descartar, emitir, factura, nombreCbte, prepararFactura, prepararNotaCredito, proponerCorreo, recuperarColgadas, registrarCobro, resumen, ventasCsv, verificar, type Factura } from '../arca/facturas.js';
import { probarConexion } from '../arca/wsfe.js';
import { generarFacturaPdf } from '../pdf/factura.js';

const Uuid = z.object({ id: z.string().uuid() });
const Ambiente = z.enum(['homologacion', 'produccion']);
const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Datos = z.object({
    cuit: z.string().max(20), razon_social: z.string().max(150), domicilio: z.string().max(200), condicion_iva: z.enum(['responsable_inscripto', '']),
    iibb: z.string().max(40), inicio_actividades: Fecha.or(z.literal('')), punto_venta: z.number().int().nullable(),
    dias_pago: z.number().int().min(0).max(365), tope_consumidor_final: z.number().positive(),
}).partial();

const Pedido = z.object({
    cliente: z.string().max(200),
    datos_cliente: z.object({
        razon_social: z.string().max(150).nullish(), documento: z.string().max(20).nullish(), condicion_iva: z.enum(Object.keys(CONDICIONES) as [string, ...string[]]).nullish(),
        domicilio: z.string().max(200).nullish(), email: z.string().max(200).nullish(),
    }).nullish(),
    renglones: z.array(z.object({ codigo: z.string().max(60).nullish(), descripcion: z.string().min(1).max(300), cantidad: z.number().positive(), precio_unitario: z.number().positive(), iva_pct: z.number().nullish() })).max(100).optional(),
    cotizacion: z.string().max(60).nullish(),
    moneda: z.enum(['ARS', 'USD']).optional(), precios_con_iva: z.boolean().optional(), tipo_cambio: z.number().positive().nullish(),
    concepto: z.enum(['productos', 'servicios', 'ambos']).optional(), serv_desde: Fecha.nullish(), serv_hasta: Fecha.nullish(),
    condicion_venta: z.string().max(100).nullish(), dias_pago: z.number().int().min(0).max(365).nullish(), observaciones: z.string().max(500).nullish(),
});

export function registrarArca(app: FastifyInstance): void {
    const mal = (motivo: string, extra: object = {}) => ({ error: motivo, ...extra });
    const bien = (f: Factura) => ({ ok: true, factura: { ...f, nombre: nombreCbte(f) } });

    app.get('/arca/config', async () => {
        const datos = await datosFiscales();
        const [homologacion, produccion] = await Promise.all([estadoCredencial('homologacion'), estadoCredencial('produccion')]);
        return { datos, faltan: faltanDatos(datos), credenciales: { homologacion, produccion }, cifrado_listo: cifradoListo(), condiciones: Object.entries(CONDICIONES).map(([id, c]) => ({ id, texto: c.texto, clase: c.clase })) };
    });

    app.put('/arca/config', async (req, res) => {
        const p = Datos.safeParse(req.body ?? {});
        if (!p.success) return res.status(400).send(mal('Hay un dato con un formato que no sirve'));
        const r = await guardarDatos(p.data);
        return r.ok ? { datos: r.datos, faltan: faltanDatos(r.datos) } : res.status(400).send(mal(r.motivo));
    });

    app.post('/arca/certificado/pedido', async (req, res) => {
        const p = z.object({ ambiente: Ambiente, reemplazar: z.boolean().optional() }).safeParse(req.body);
        if (!p.success) return res.status(400).send(mal('Falta el ambiente'));
        const r = await crearPedidoCertificado(p.data.ambiente, p.data.reemplazar === true);
        return r.ok ? r : res.status(409).send(mal(r.motivo));
    });

    app.get('/arca/certificado/pedido/:ambiente', async (req, res) => {
        const a = Ambiente.safeParse((req.params as { ambiente?: string }).ambiente);
        const csr = a.success ? await csrGuardado(a.data) : null;
        if (!csr) return res.status(404).send(mal('Todavía no hay un pedido de certificado'));
        return res.header('content-type', 'application/pkcs10').header('content-disposition', 'attachment; filename="pedido-certificado.csr"').send(csr);
    });

    app.post('/arca/certificado', async (req, res) => {
        const p = z.object({ ambiente: Ambiente, certificado: z.string().min(50).max(20_000) }).safeParse(req.body);
        if (!p.success) return res.status(400).send(mal('Falta el certificado'));
        const r = await cargarCertificado(p.data.ambiente, p.data.certificado);
        return r.ok ? r : res.status(400).send(mal(r.motivo));
    });

    const probar = async (ambiente: 'homologacion' | 'produccion') => {
        const d = await datosFiscales();
        try { return { ok: true as const, detalle: await probarConexion(ambiente, d.cuit, d.punto_venta) }; } catch (err) { return { ok: false as const, detalle: (err as Error).message }; }
    };
    app.post('/arca/probar', async (req, res) => {
        const p = z.object({ ambiente: Ambiente }).safeParse(req.body);
        return p.success ? probar(p.data.ambiente) : res.status(400).send(mal('Falta el ambiente'));
    });

    // Pasar a facturación real: datos completos, certificado que ande y una
    // confirmación escrita. A partir de ahí cada factura emitida vale.
    app.post('/arca/ambiente', async (req, res) => {
        const p = z.object({ ambiente: Ambiente, confirmacion: z.string().optional() }).safeParse(req.body);
        if (!p.success) return res.status(400).send(mal('Falta el ambiente'));
        if (p.data.ambiente === 'produccion') {
            if (p.data.confirmacion?.trim().toUpperCase() !== 'FACTURAR EN SERIO') return res.status(400).send(mal('Escribí FACTURAR EN SERIO para confirmar'));
            const faltan = faltanDatos(await datosFiscales());
            if (faltan.length) return res.status(400).send(mal(`Faltan datos: ${faltan.join(', ')}`));
            const r = await probar('produccion');
            if (!r.ok) return res.status(400).send(mal(`ARCA no responde bien con el certificado real: ${r.detalle}`));
        }
        await cambiarAmbiente(p.data.ambiente);
        return { ok: true, ambiente: p.data.ambiente };
    });

    app.get('/arca/facturas', async (req) => { await recuperarColgadas(); return resumen((req.query ?? {}) as { desde?: string; hasta?: string }); });

    app.post('/arca/facturas', async (req, res) => {
        const p = Pedido.safeParse(req.body ?? {});
        if (!p.success) return res.status(400).send(mal(`Revisá los datos: ${p.error.issues[0]?.path.join('.') ?? ''}`));
        const r = await prepararFactura(p.data);
        return r.ok ? bien(r.factura) : res.status(400).send(mal(r.motivo, { candidatos: r.candidatos }));
    });

    app.get('/arca/facturas/:id/pdf', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        const f = p.success ? await factura(p.data.id) : null;
        if (!f) return res.status(404).send(mal('No encontré ese comprobante'));
        const { pdf, archivo } = await generarFacturaPdf(f, await datosFiscales());
        return res.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="${archivo}"`).send(pdf);
    });

    app.post('/arca/facturas/:id/emitir', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        const b = z.object({ total: z.number().positive() }).safeParse(req.body);
        if (!p.success || !b.success) return res.status(400).send(mal('Falta confirmar el importe'));
        const r = await emitir(p.data.id, b.data.total);
        return r.ok ? bien(r.factura) : res.status(409).send(mal(r.motivo, { estado: r.estado }));
    });

    app.post('/arca/facturas/:id/verificar', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        if (!p.success) return res.status(400).send(mal('id inválido'));
        const r = await verificar(p.data.id);
        return r.ok ? bien(r.factura) : res.status(409).send(mal(r.motivo, { estado: r.estado }));
    });

    app.post('/arca/facturas/:id/descartar', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        return p.success && await descartar(p.data.id) ? { ok: true } : res.status(409).send(mal('Ese comprobante no se puede descartar'));
    });

    app.post('/arca/facturas/:id/nota-credito', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        const b = z.object({ importe: z.number().positive().nullish(), motivo: z.string().max(200).nullish() }).safeParse(req.body ?? {});
        if (!p.success || !b.success) return res.status(400).send(mal('El importe no es válido'));
        const r = await prepararNotaCredito(p.data.id, b.data);
        return r.ok ? bien(r.factura) : res.status(400).send(mal(r.motivo));
    });

    app.post('/arca/facturas/:id/correo', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        const b = z.object({ tipo: z.enum(['factura', 'recordatorio']), para: z.string().max(200).nullish() }).safeParse(req.body ?? {});
        if (!p.success || !b.success) return res.status(400).send(mal('Falta el tipo de correo'));
        const r = await proponerCorreo(p.data.id, b.data.tipo, b.data.para);
        return r.ok ? r : res.status(400).send(mal(r.detalle));
    });

    app.get('/arca/facturas/:id/cobros', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        return p.success ? { cobros: await cobrosDe(p.data.id) } : res.status(400).send(mal('id inválido'));
    });

    app.post('/arca/facturas/:id/cobros', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        const b = z.object({ importe: z.number().positive(), fecha: Fecha.nullish(), medio: z.string().max(60).nullish(), nota: z.string().max(300).nullish() }).safeParse(req.body ?? {});
        if (!p.success || !b.success) return res.status(400).send(mal('El importe no es válido'));
        const r = await registrarCobro(p.data.id, b.data);
        return r.ok ? r : res.status(400).send(mal(r.motivo));
    });

    app.delete('/arca/cobros/:id', async (req, res) => {
        const p = Uuid.safeParse(req.params);
        return p.success && await borrarCobro(p.data.id) ? { ok: true } : res.status(404).send(mal('Ese cobro no existe'));
    });

    app.get('/arca/ventas.csv', async (req, res) => {
        const mes = String((req.query as { mes?: string }).mes ?? '');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return res.status(400).send(mal('El mes no es válido'));
        return res.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="ventas-${mes}.csv"`).send(await ventasCsv(mes));
    });
}
