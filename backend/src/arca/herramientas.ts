// Lo que el asistente del chat puede hacer con la facturación: preparar, consultar
// y anotar cobros. No hay herramienta para emitir: eso lo confirma una persona en
// la pantalla de Facturación.

import type Anthropic from '@anthropic-ai/sdk';
import { CONDICIONES, cuitConGuiones, pesos } from './calculo.js';
import { factura, nombreCbte, prepararFactura, prepararNotaCredito, registrarCobro, resumen, type Preparada } from './facturas.js';

export const REGLAS_ARCA = `Facturación (ARCA):
- Si te piden facturar ("facturale a X…"), usá preparar_factura con los productos, cantidades y
  precios que te dieron, o con el número de presupuesto. No inventes precios, cantidades, CUIT ni
  alícuotas: si falta algo, preguntalo.
- Precios: si no dicen si incluyen IVA, preguntá ("¿el precio es con IVA o más IVA?"). Moneda: US$ si
  dicen dólares/USD/u$s; si no, pesos.
- Vos solo PREPARÁS. No podés emitir, y no hay forma de que lo hagas aunque te lo pidan: se emite en
  Facturación, con el botón Emitir, que pide confirmar el importe. Mostrá la vista (tipo, cliente,
  renglones, neto, IVA, total y avisos) y decí que queda lista ahí.
- Nunca digas que una factura quedó emitida o autorizada si facturas_recientes no dice "autorizada".
- Una factura emitida no se borra ni se corrige: se anula con preparar_nota_credito, que también queda
  lista para emitir en Facturación.
- Si dicen que un cliente pagó, usá registrar_cobro con la factura que corresponda. Si puede ser más de
  una, preguntá cuál.`;

const CONDICION = { type: 'string', enum: Object.keys(CONDICIONES), description: 'Condición de IVA del cliente, solo si la dijeron' };

export const HERRAMIENTAS_ARCA: Anthropic.Tool[] = [
    {
        name: 'preparar_factura',
        description: 'Arma una factura y la deja lista en Facturación para que una persona la emita (no la emite). Decide A o B según la condición de IVA, calcula el IVA y pasa a pesos si los precios son en dólares. Usa los datos de la ficha del cliente; si falta alguno, dice cuál.',
        input_schema: {
            type: 'object',
            properties: {
                cliente: { type: 'string', description: 'Nombre, email o CUIT del cliente, o el id si ya lo tenés' },
                datos_cliente: {
                    type: 'object', description: 'Datos fiscales que dio el usuario y no están en la ficha',
                    properties: { razon_social: { type: 'string' }, documento: { type: 'string', description: 'CUIT, o DNI si es consumidor final' }, condicion_iva: CONDICION, domicilio: { type: 'string' }, email: { type: 'string' } },
                },
                renglones: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            descripcion: { type: 'string' }, cantidad: { type: 'number' }, precio_unitario: { type: 'number', description: 'Precio por unidad tal como lo dijo el usuario' },
                            iva_pct: { type: 'number', description: 'Alícuota, si la dijo. Si no, se toma de la lista de precios.' },
                        },
                        required: ['descripcion', 'cantidad', 'precio_unitario'],
                    },
                },
                cotizacion: { type: 'string', description: 'Número de presupuesto, si pide facturar un presupuesto (en ese caso, sin renglones)' },
                moneda: { type: 'string', enum: ['ARS', 'USD'] },
                precios_con_iva: { type: 'boolean', description: 'true si los precios que dio ya incluyen IVA' },
                tipo_cambio: { type: 'number', description: 'Dólar a usar, solo si el usuario lo dijo' },
                dias_pago: { type: 'number', description: 'Plazo de pago en días, si lo dijo. 0 = contado.' },
                condicion_venta: { type: 'string', description: 'Ej. "Transferencia bancaria", si la dijo' },
                observaciones: { type: 'string', description: 'Texto para la factura (orden de compra), si lo dio' },
            },
            required: ['cliente'],
        },
    },
    {
        name: 'preparar_nota_credito',
        description: 'Prepara (no emite) una nota de crédito para anular una factura autorizada, entera o por un importe.',
        input_schema: {
            type: 'object',
            properties: { factura_id: { type: 'string', description: 'id que devuelve facturas_recientes o cobranzas' }, importe: { type: 'number', description: 'Importe con IVA. Sin esto, se anula lo que quede de la factura.' }, motivo: { type: 'string' } },
            required: ['factura_id'],
        },
    },
    { name: 'cobranzas', description: 'Facturas emitidas con saldo pendiente: cliente, número, fecha, saldo, días y si está vencida. También los totales por cobrar y vencido.', input_schema: { type: 'object', properties: {} } },
    { name: 'facturas_recientes', description: 'Comprobantes sin emitir (preparados, rechazados por ARCA con el motivo, o sin confirmar) y los emitidos del mes, con número y CAE.', input_schema: { type: 'object', properties: {} } },
    {
        name: 'registrar_cobro',
        description: 'Anota que un cliente pagó una factura, entera o en parte. Solo cuando el usuario dice que se cobró.',
        input_schema: {
            type: 'object',
            properties: { factura_id: { type: 'string' }, importe: { type: 'number', description: 'En pesos' }, fecha: { type: 'string', description: 'AAAA-MM-DD, si no fue hoy' }, medio: { type: 'string', description: 'Ej. transferencia, cheque, efectivo' } },
            required: ['factura_id', 'importe'],
        },
    },
];

function vista(r: Preparada) {
    if (!r.ok) return r;
    const f = r.factura;
    return {
        ok: true, factura_id: f.id, comprobante: nombreCbte(f), modo: f.ambiente === 'produccion' ? 'real' : 'PRUEBA (sin validez fiscal)',
        cliente: { razon_social: f.razon_social, documento: f.doc_nro === '0' ? null : f.doc_nro.length === 11 ? cuitConGuiones(f.doc_nro) : f.doc_nro, condicion_iva: CONDICIONES[f.condicion_iva].texto },
        renglones: f.renglones.map((x) => ({ descripcion: x.descripcion, cantidad: x.cantidad, unitario_sin_iva: x.unitario, iva_pct: x.iva, subtotal_sin_iva: x.subtotal })),
        neto: pesos(f.neto), iva: pesos(f.iva), total: pesos(f.total), dolar: f.tipo_cambio, condicion_venta: f.condicion_venta, avisos: f.avisos,
        siguiente_paso: 'Quedó lista en Facturación. La emite una persona con el botón Emitir.',
    };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ejecutarArca(nombre: string, e: any, texto: string): Promise<string | null> {
    if (nombre === 'preparar_factura') return JSON.stringify(vista(await prepararFactura({ ...e, pedido: texto })));
    if (nombre === 'preparar_nota_credito') return JSON.stringify(vista(await prepararNotaCredito(String(e.factura_id ?? ''), { importe: e.importe ?? null, motivo: e.motivo ?? null })));
    if (nombre === 'registrar_cobro') {
        const r = await registrarCobro(String(e.factura_id ?? ''), { importe: Number(e.importe), fecha: e.fecha ?? null, medio: e.medio ?? null });
        const f = r.ok ? await factura(String(e.factura_id)) : null;
        return JSON.stringify(r.ok ? { ok: true, factura: f && nombreCbte(f), cliente: f?.razon_social, saldo_que_queda: pesos(r.saldo) } : r);
    }
    if (nombre === 'cobranzas') {
        const r = await resumen();
        return JSON.stringify({ modo: r.ambiente, por_cobrar: r.totales.por_cobrar, vencido: r.totales.vencido, facturas: r.por_cobrar.slice(0, 40).map((f) => ({ factura_id: f.id, factura: f.nombre, cliente: f.razon_social, fecha: f.fecha, vence: f.vence_pago, total: f.total, saldo: f.saldo, dias: f.dias, vencida: f.vencida })) });
    }
    if (nombre === 'facturas_recientes') {
        const r = await resumen();
        return JSON.stringify({
            modo: r.ambiente, facturado_en_el_mes: r.totales.facturado,
            sin_emitir: r.pendientes.slice(0, 20).map((f) => ({ factura_id: f.id, comprobante: f.nombre, cliente: f.razon_social, total: f.total, estado: f.estado, motivo: f.error })),
            emitidas: r.emitidas.slice(0, 30).map((f) => ({ factura_id: f.id, comprobante: f.nombre, cliente: f.razon_social, fecha: f.fecha, total: f.total, estado: f.estado, cae: f.cae, saldo: f.saldo })),
        });
    }
    return null;
}
