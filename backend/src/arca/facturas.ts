// Facturas y notas de crédito con ARCA. La IA (o el panel) solo PREPARA: arma el
// comprobante y lo deja a la vista. Emitir lo hace una persona desde el panel,
// confirmando el importe. Ninguna herramienta del chat puede emitir.

import { supabase } from '../connectors/supabase.js';
import { E } from '../config/perfil.js';
import { tipoDeCambio } from '../orchestrator/catalogo_proveedores.js';
import {
    calcular, CONDICIONES, cuitConGuiones, cuitValido, DOC, documentoReceptor, esCondicion, hoyAr, numeroCbte, pesos, r2, TIPO_CBTE,
    type Alicuota, type Calculo, type Clase, type Condicion, type Renglon, type RenglonPedido,
} from './calculo.js';
import { datosFiscales, faltanDatos, type Ambiente, type DatosFiscales } from './config.js';
import { ErrorRed } from './soap.js';
import { consultar, ErrorArca, solicitarCae, ultimoAutorizado, type Comprobante, type Mensaje } from './wsfe.js';

export type Estado = 'preparada' | 'emitiendo' | 'dudosa' | 'autorizada' | 'rechazada' | 'descartada';

export interface Factura {
    id: string; estado: Estado; ambiente: Ambiente; clase: Clase; es_nota_credito: boolean; asociada_id: string | null;
    cbte_tipo: number; punto_venta: number; numero: number | null; fecha: string | null;
    cliente_id: string | null; razon_social: string; doc_tipo: number; doc_nro: string; condicion_iva: Condicion; domicilio: string | null; email: string | null;
    concepto: number; serv_desde: string | null; serv_hasta: string | null; moneda_origen: 'ARS' | 'USD'; tipo_cambio: number | null;
    neto: number; iva: number; total: number; alicuotas: Alicuota[]; renglones: Renglon[];
    condicion_venta: string | null; vence_pago: string | null; observaciones: string | null; avisos: string[];
    emisor: DatosFiscales | null; cae: string | null; cae_vto: string | null; observaciones_arca: Mensaje[] | null; error: string | null;
    cotizacion_id: string | null; pedido: string | null; intento_en: string | null; emitida_en: string | null; creado_en: string;
}

const aFactura = (f: Record<string, unknown>): Factura => ({
    ...(f as unknown as Factura), neto: Number(f.neto), iva: Number(f.iva), total: Number(f.total),
    tipo_cambio: f.tipo_cambio == null ? null : Number(f.tipo_cambio),
});

export const nombreCbte = (f: Pick<Factura, 'clase' | 'es_nota_credito' | 'punto_venta' | 'numero'>) =>
    `${f.es_nota_credito ? 'Nota de crédito' : 'Factura'} ${f.clase}${f.numero ? ` ${numeroCbte(f.punto_venta, f.numero)}` : ''}`;

export async function factura(id: string): Promise<Factura | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const { data, error } = await supabase.from('facturas_arca').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? aFactura(data) : null;
}

async function cambiar(id: string, cambios: Record<string, unknown>): Promise<void> {
    const { error } = await supabase.from('facturas_arca').update({ ...cambios, actualizado_en: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- preparar

export interface PedidoFactura {
    cliente: string;                    // id, nombre, email o CUIT de la ficha
    datos_cliente?: { razon_social?: string | null; documento?: string | null; condicion_iva?: string | null; domicilio?: string | null; email?: string | null } | null;
    renglones?: Array<{ codigo?: string | null; descripcion: string; cantidad: number; precio_unitario: number; iva_pct?: number | null }>;
    cotizacion?: string | null;         // id o número de un presupuesto
    moneda?: 'ARS' | 'USD';
    precios_con_iva?: boolean;
    tipo_cambio?: number | null;
    concepto?: 'productos' | 'servicios' | 'ambos';
    serv_desde?: string | null;
    serv_hasta?: string | null;
    condicion_venta?: string | null;
    dias_pago?: number | null;
    observaciones?: string | null;
    pedido?: string | null;
}

export type Preparada =
    | { ok: true; factura: Factura }
    | { ok: false; motivo: string; candidatos?: Array<{ id: string; nombre: string; email: string | null; cuit: string | null }> };

interface FichaCliente { id: string; nombre: string; email: string | null; metadata: Record<string, unknown> | null }
const cuitDeFicha = (c: FichaCliente) => cuitValido((c.metadata ?? {}).cuit);
const CAMPOS = 'id, nombre, email, metadata';

async function buscarFicha(q: string): Promise<FichaCliente[]> {
    const t = q.trim();
    if (!t) return [];
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(t)) {
        const { data } = await supabase.from('clientes').select(CAMPOS).eq('id', t);
        return (data ?? []) as FichaCliente[];
    }
    const cuit = cuitValido(t);
    if (cuit) {
        const { data } = await supabase.from('clientes').select(CAMPOS).in('metadata->>cuit', [cuit, cuitConGuiones(cuit)]).limit(5);
        return (data ?? []) as FichaCliente[];
    }
    const seguro = t.replace(/[%_,()"\\*]/g, ' ').trim();
    if (seguro.length < 2) return [];
    const { data } = await supabase.from('clientes').select(CAMPOS).or(`nombre.ilike.%${seguro}%,email.ilike.%${seguro}%`).limit(8);
    const filas = (data ?? []) as FichaCliente[];
    const exactas = filas.filter((c) => c.nombre.trim().toLowerCase() === t.toLowerCase() || c.email?.toLowerCase() === t.toLowerCase());
    return exactas.length === 1 ? exactas : filas;
}

interface LineaGuardada { cantidad: number; elegido: { sku: string; descripcion: string; precio_unit_usd: number; iva_pct: number } | null }

async function deCotizacion(ref: string): Promise<{ ok: true; id: string; cliente_id: string | null; renglones: RenglonPedido[]; tc: number | null } | { ok: false; motivo: string }> {
    const numero = Number(ref.replace(/^\s*(n[°º.]?\s*)?(\d{4}-)?/i, ''));
    const consulta = supabase.from('cotizaciones').select('id, numero, items, resultado, cliente_id, origen');
    const { data } = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(ref) ? await consulta.eq('id', ref).limit(1) : Number.isInteger(numero) && numero > 0 ? await consulta.eq('numero', numero).limit(1) : { data: [] };
    const c = data?.[0];
    if (!c) return { ok: false, motivo: `No encontré el presupuesto ${ref}` };
    if (c.origen === 'documento') return { ok: false, motivo: 'Ese presupuesto se cargó desde un archivo: decime los productos, cantidades y precios' };
    const { data: ya } = await supabase.from('facturas_arca').select('id, clase, punto_venta, numero, estado').eq('cotizacion_id', c.id).eq('es_nota_credito', false).in('estado', ['preparada', 'emitiendo', 'dudosa', 'autorizada']).eq('ambiente', (await datosFiscales()).ambiente);
    if (ya?.length) return { ok: false, motivo: `Ese presupuesto ya tiene una factura ${ya[0]!.estado}${ya[0]!.numero ? ` (${numeroCbte(ya[0]!.punto_venta as number, ya[0]!.numero as number)})` : ''}` };
    const lineas = (((c.resultado as { lineas?: LineaGuardada[] } | null)?.lineas ?? c.items ?? []) as LineaGuardada[]);
    if (lineas.some((l) => !l.elegido)) return { ok: false, motivo: 'El presupuesto tiene renglones sin producto elegido: resolvelos en el Cotizador antes de facturar' };
    return {
        ok: true, id: c.id as string, cliente_id: (c.cliente_id as string | null) ?? null, tc: null,
        renglones: lineas.map((l) => ({ codigo: null, descripcion: l.elegido!.descripcion, cantidad: l.cantidad, precio: Number(l.elegido!.precio_unit_usd), iva: Number(l.elegido!.iva_pct) })),
    };
}

const esFecha = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const sumarDias = (f: string, d: number) => new Date(Date.parse(`${f}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

export async function prepararFactura(p: PedidoFactura): Promise<Preparada> {
    const cfg = await datosFiscales();
    const avisos: string[] = [];

    // 1. Qué se factura.
    let moneda: 'ARS' | 'USD' = p.moneda === 'USD' ? 'USD' : 'ARS';
    let conIva = p.precios_con_iva === true;
    let cotizacionId: string | null = null;
    let clienteId: string | null = null;
    let renglones: RenglonPedido[];
    if (p.cotizacion?.trim()) {
        if (p.renglones?.length) return { ok: false, motivo: 'Pasame el presupuesto o los renglones, no las dos cosas' };
        const c = await deCotizacion(p.cotizacion.trim());
        if (!c.ok) return c;
        renglones = c.renglones; cotizacionId = c.id; clienteId = c.cliente_id; moneda = 'USD'; conIva = false;
    } else {
        renglones = [];
        for (const r of p.renglones ?? []) {
            const iva = r.iva_pct ?? await ivaDeLista(r.descripcion, r.codigo ?? null);
            if (iva == null) return { ok: false, motivo: `¿Qué IVA lleva "${r.descripcion}"? No está en la lista de precios.` };
            renglones.push({ codigo: r.codigo ?? null, descripcion: r.descripcion, cantidad: Number(r.cantidad), precio: Number(r.precio_unitario), iva: Number(iva) });
        }
        if (!renglones.length) return { ok: false, motivo: 'Falta qué facturar: productos, cantidades y precios' };
    }

    // 2. A quién.
    const nuevos = p.datos_cliente ?? {};
    const consulta = p.cliente?.trim() || clienteId || nuevos.razon_social || '';
    const fichas = await buscarFicha(consulta);
    if (fichas.length > 1) return { ok: false, motivo: 'Hay varios clientes que coinciden. ¿Cuál es?', candidatos: fichas.map((c) => ({ id: c.id, nombre: c.nombre, email: c.email, cuit: cuitDeFicha(c) })) };
    const ficha = fichas[0] ?? null;
    const meta = (ficha?.metadata ?? {}) as { razon_social?: string; cuit?: string; condicion_iva?: string; domicilio?: string };
    const razonSocial = (nuevos.razon_social ?? meta.razon_social ?? ficha?.nombre ?? '').trim();
    const condicion = nuevos.condicion_iva ?? meta.condicion_iva;
    if (!razonSocial) return { ok: false, motivo: `"${consulta}" no está en Clientes. Pasame razón social, CUIT, condición de IVA y domicilio.` };
    if (!esCondicion(condicion)) return { ok: false, motivo: `¿Cuál es la condición de IVA de ${razonSocial}? (${Object.values(CONDICIONES).map((c) => c.texto).join(', ')})` };

    // 3. Importes, siempre en pesos.
    let tc: number | null = null;
    if (moneda === 'USD') {
        if (p.tipo_cambio && p.tipo_cambio > 0) tc = p.tipo_cambio;
        else { const t = await tipoDeCambio(); tc = t.valor; avisos.push(`Dólar a ${pesos(tc)} (${t.fuente}).`); }
    }
    let cuenta: Calculo;
    try { cuenta = calcular(renglones, { conIva, tipoCambio: tc }); } catch (err) { return { ok: false, motivo: (err as Error).message }; }

    const doc = documentoReceptor(condicion, nuevos.documento ?? meta.cuit, cuenta.total, cfg.tope_consumidor_final);
    if (!doc.ok) return { ok: false, motivo: doc.motivo };
    if (doc.tipo === DOC.CUIT && doc.nro === cfg.cuit) return { ok: false, motivo: 'El CUIT del cliente es el de la propia empresa' };
    const domicilio = (nuevos.domicilio ?? meta.domicilio ?? '').trim() || null;
    if (!domicilio && condicion !== 'consumidor_final') avisos.push('Falta el domicilio del cliente: va impreso en la factura.');

    const concepto = p.concepto === 'servicios' ? 2 : p.concepto === 'ambos' ? 3 : 1;
    const hoy = hoyAr();
    if (concepto !== 1 && (!esFecha(p.serv_desde) || !esFecha(p.serv_hasta) || p.serv_desde > p.serv_hasta)) return { ok: false, motivo: 'Para facturar servicios hace falta el período: desde y hasta qué fecha' };
    const dias = p.dias_pago ?? cfg.dias_pago;
    const clase = CONDICIONES[condicion].clase;

    const { data, error } = await supabase.from('facturas_arca').insert({
        estado: 'preparada', ambiente: cfg.ambiente, clase, cbte_tipo: TIPO_CBTE.factura[clase], punto_venta: cfg.punto_venta ?? 0,
        cliente_id: ficha?.id ?? null, razon_social: razonSocial, doc_tipo: doc.tipo, doc_nro: doc.nro, condicion_iva: condicion, domicilio,
        email: (nuevos.email ?? ficha?.email ?? '').trim() || null, concepto, serv_desde: concepto === 1 ? null : p.serv_desde, serv_hasta: concepto === 1 ? null : p.serv_hasta,
        moneda_origen: moneda, tipo_cambio: tc, neto: cuenta.neto, iva: cuenta.iva, total: cuenta.total, alicuotas: cuenta.alicuotas, renglones: cuenta.renglones,
        condicion_venta: p.condicion_venta?.trim() || (dias > 0 ? `Cuenta corriente, ${dias} días` : 'Contado'), vence_pago: sumarDias(hoy, Math.max(0, dias)),
        observaciones: p.observaciones?.trim().slice(0, 500) || null, avisos, cotizacion_id: cotizacionId, pedido: p.pedido?.slice(0, 1000) ?? null,
    }).select('*').single();
    if (error) throw new Error(error.message);

    // Los datos fiscales nuevos quedan en la ficha para la próxima.
    if (ficha) {
        const suma: Record<string, unknown> = { condicion_iva: condicion };
        if (doc.tipo === DOC.CUIT && !cuitDeFicha(ficha)) suma.cuit = cuitConGuiones(doc.nro);
        if (nuevos.razon_social?.trim()) suma.razon_social = nuevos.razon_social.trim();
        if (nuevos.domicilio?.trim()) suma.domicilio = nuevos.domicilio.trim();
        await supabase.from('clientes').update({ metadata: { ...(ficha.metadata ?? {}), ...suma } }).eq('id', ficha.id);
    }
    return { ok: true, factura: aFactura(data) };
}

// IVA de la lista de precios propia: solo si todos los que coinciden llevan el mismo.
async function ivaDeLista(descripcion: string, codigo: string | null): Promise<number | null> {
    const { data } = await supabase.rpc('buscar_catalogo', { q: codigo?.trim() || descripcion, limite: 6, solo_stock: false });
    const filas = ((data ?? []) as Array<{ sku: string; descripcion: string; iva_pct: number | string | null }>)
        .filter((f) => (codigo ? f.sku.toLowerCase() === codigo.trim().toLowerCase() : descripcion.toLowerCase().includes(f.descripcion.toLowerCase().replace(/ x [\d,]+ l$/, ''))));
    const tasas = new Set(filas.map((f) => (f.iva_pct == null ? null : Number(f.iva_pct))));
    return tasas.size === 1 ? [...tasas][0] ?? null : null;
}

// Nota de crédito: por el total o por un importe (con IVA) de la factura.
export async function prepararNotaCredito(facturaId: string, o: { importe?: number | null; motivo?: string | null }): Promise<Preparada> {
    const f = await factura(facturaId);
    if (!f || f.es_nota_credito) return { ok: false, motivo: 'No encontré esa factura' };
    if (f.estado !== 'autorizada') return { ok: false, motivo: 'Solo se hace nota de crédito de una factura autorizada' };
    const { data: otras } = await supabase.from('facturas_arca').select('total, estado').eq('asociada_id', f.id).in('estado', ['preparada', 'emitiendo', 'dudosa', 'autorizada']);
    if (otras?.some((x) => x.estado !== 'autorizada')) return { ok: false, motivo: 'Esa factura ya tiene una nota de crédito sin terminar' };
    const disponible = r2(f.total - (otras ?? []).reduce((s, x) => s + Number(x.total), 0));
    if (disponible <= 0) return { ok: false, motivo: 'Esa factura ya está anulada por completo' };
    const importe = o.importe == null ? disponible : r2(o.importe);
    if (!(importe > 0) || importe > disponible) return { ok: false, motivo: `El importe tiene que estar entre $ 0,01 y ${pesos(disponible)}` };

    let cuenta: Calculo;
    if (importe === f.total) cuenta = { renglones: f.renglones, alicuotas: f.alicuotas, neto: f.neto, iva: f.iva, total: f.total };
    else {
        // Se reparte entre las alícuotas de la factura, en proporción.
        const motivo = o.motivo?.trim() || 'Bonificación';
        const finales = f.alicuotas.map((a) => r2(((a.base + a.importe) / f.total) * importe));
        finales[finales.length - 1] = r2(importe - finales.slice(0, -1).reduce((s, x) => s + x, 0));
        const partes = f.alicuotas.map((a, i) => ({ descripcion: `${motivo} s/ ${nombreCbte(f)}`, cantidad: 1, precio: finales[i]!, iva: a.iva })).filter((x) => x.precio > 0);
        try { cuenta = calcular(partes, { conIva: true }); } catch (err) { return { ok: false, motivo: (err as Error).message }; }
    }
    const { data, error } = await supabase.from('facturas_arca').insert({
        estado: 'preparada', ambiente: f.ambiente, clase: f.clase, es_nota_credito: true, asociada_id: f.id, cbte_tipo: TIPO_CBTE.nota_credito[f.clase], punto_venta: f.punto_venta,
        cliente_id: f.cliente_id, razon_social: f.razon_social, doc_tipo: f.doc_tipo, doc_nro: f.doc_nro, condicion_iva: f.condicion_iva, domicilio: f.domicilio, email: f.email,
        concepto: f.concepto, serv_desde: f.serv_desde, serv_hasta: f.serv_hasta, moneda_origen: 'ARS', neto: cuenta.neto, iva: cuenta.iva, total: cuenta.total, alicuotas: cuenta.alicuotas, renglones: cuenta.renglones,
        condicion_venta: f.condicion_venta, vence_pago: hoyAr(), observaciones: [`Anula ${importe === f.total ? '' : 'en parte '}la ${nombreCbte(f)}`, o.motivo?.trim()].filter(Boolean).join('. ').slice(0, 500),
    }).select('*').single();
    if (error) throw new Error(error.message);
    return { ok: true, factura: aFactura(data) };
}

export async function descartar(id: string): Promise<boolean> {
    const { data } = await supabase.from('facturas_arca').update({ estado: 'descartada', actualizado_en: new Date().toISOString() }).eq('id', id).in('estado', ['preparada', 'rechazada']).select('id');
    return !!data?.length;
}

// ---------------------------------------------------------------- emitir

export type Emision = { ok: true; factura: Factura } | { ok: false; motivo: string; estado: Estado | null };

// De a una por vez: los números tienen que salir seguidos.
let cola: Promise<unknown> = Promise.resolve();
const enCola = <T>(f: () => Promise<T>): Promise<T> => { const r = cola.then(f, f); cola = r.catch(() => {}); return r; };

const comprobante = (f: Factura, numero: number, fecha: string, asociada: Factura | null, cfg: DatosFiscales): Comprobante => ({
    punto_venta: f.punto_venta, cbte_tipo: f.cbte_tipo, numero, fecha, concepto: f.concepto, doc_tipo: f.doc_tipo, doc_nro: f.doc_nro,
    condicion_iva_id: CONDICIONES[f.condicion_iva].id, neto: f.neto, iva: f.iva, total: f.total, alicuotas: f.alicuotas,
    serv_desde: f.serv_desde, serv_hasta: f.serv_hasta, vence_pago: f.vence_pago && f.vence_pago > fecha ? f.vence_pago : fecha,
    asociado: asociada ? { tipo: asociada.cbte_tipo, punto_venta: asociada.punto_venta, numero: asociada.numero!, cuit: cfg.cuit, fecha: asociada.fecha! } : null,
});

export function emitir(id: string, totalConfirmado: number): Promise<Emision> {
    return enCola(() => emitirAhora(id, totalConfirmado));
}

async function emitirAhora(id: string, totalConfirmado: number): Promise<Emision> {
    const f = await factura(id);
    if (!f) return { ok: false, motivo: 'No encontré ese comprobante', estado: null };
    if (f.estado === 'autorizada') return { ok: true, factura: f };
    if (f.estado !== 'preparada' && f.estado !== 'rechazada') return { ok: false, motivo: f.estado === 'dudosa' || f.estado === 'emitiendo' ? 'Este comprobante ya se mandó y falta confirmar el resultado. Tocá "Consultar en ARCA".' : 'Este comprobante está descartado', estado: f.estado };
    if (r2(totalConfirmado) !== f.total) return { ok: false, motivo: 'El importe que confirmaste no es el de la factura. Actualizá la pantalla.', estado: f.estado };

    const cfg = await datosFiscales();
    if (f.ambiente !== cfg.ambiente) return { ok: false, motivo: `Se preparó en modo ${f.ambiente === 'produccion' ? 'real' : 'prueba'} y ahora está activo el otro. Preparala de nuevo.`, estado: f.estado };
    const faltan = faltanDatos(cfg);
    if (faltan.length) return { ok: false, motivo: `Faltan datos fiscales de la empresa: ${faltan.join(', ')}`, estado: f.estado };
    const pv = cfg.punto_venta!;

    // Con uno sin confirmar, el próximo número no se conoce.
    await recuperarColgadas();
    const { data: trabada } = await supabase.from('facturas_arca').select('id').eq('ambiente', f.ambiente).eq('punto_venta', pv).eq('cbte_tipo', f.cbte_tipo).in('estado', ['emitiendo', 'dudosa']).limit(1);
    if (trabada?.length) return { ok: false, motivo: 'Hay otro comprobante del que falta saber si ARCA lo autorizó. Consultalo antes de emitir otro.', estado: f.estado };

    const asociada = f.asociada_id ? await factura(f.asociada_id) : null;
    if (f.asociada_id && asociada?.estado !== 'autorizada') return { ok: false, motivo: 'La factura original no está autorizada', estado: f.estado };
    const fecha = hoyAr();

    // Se marca antes de llamar a ARCA; si dos personas tocan a la vez, sigue una sola.
    const { data: tomada } = await supabase.from('facturas_arca').update({ estado: 'emitiendo', numero: null, punto_venta: pv, fecha, error: null, emisor: cfg, intento_en: new Date().toISOString(), actualizado_en: new Date().toISOString() })
        .eq('id', id).in('estado', ['preparada', 'rechazada']).select('*').maybeSingle();
    if (!tomada) return { ok: false, motivo: 'Otra persona la está emitiendo', estado: 'emitiendo' };
    const lista = aFactura(tomada);

    let numero: number;
    try {
        numero = await ultimoAutorizado(f.ambiente, cfg.cuit, pv, f.cbte_tipo) + 1;
        await cambiar(id, { numero });
    } catch (err) {
        // Todavía no se pidió nada: vuelve a estar lista.
        await cambiar(id, { estado: 'preparada', numero: null, fecha: null, error: mensaje(err) });
        return { ok: false, motivo: mensaje(err), estado: 'preparada' };
    }

    try {
        const a = await solicitarCae(f.ambiente, cfg.cuit, comprobante(lista, numero, fecha, asociada, cfg));
        return await autorizar(id, a);
    } catch (err) {
        if (err instanceof ErrorArca && !err.mensajes.some((m) => m.codigo < 600)) {
            await cambiar(id, { estado: 'rechazada', numero: null, fecha: null, error: mensaje(err) });
            return { ok: false, motivo: `ARCA la rechazó: ${mensaje(err)}`, estado: 'rechazada' };
        }
        if (err instanceof ErrorRed && !err.llego) {
            await cambiar(id, { estado: 'preparada', numero: null, fecha: null, error: mensaje(err) });
            return { ok: false, motivo: `No se pudo conectar con ARCA, no se emitió nada: ${mensaje(err)}`, estado: 'preparada' };
        }
        await cambiar(id, { estado: 'dudosa', error: mensaje(err) });
        return verificarAhora(id);
    }
}

const mensaje = (err: unknown) => (err as Error).message.slice(0, 900);

async function autorizar(id: string, a: { cae: string; cae_vto: string | null; observaciones?: Mensaje[] }): Promise<Emision> {
    await cambiar(id, { estado: 'autorizada', cae: a.cae, cae_vto: a.cae_vto, observaciones_arca: a.observaciones?.length ? a.observaciones : null, error: null, emitida_en: new Date().toISOString() });
    const f = (await factura(id))!;
    if (f.cotizacion_id && !f.es_nota_credito && f.ambiente === 'produccion') await supabase.from('cotizaciones').update({ estado: 'ganada', cerrada_en: new Date().toISOString() }).eq('id', f.cotizacion_id).in('estado', ['abierta', 'enviada']);
    return { ok: true, factura: f };
}

// Le pregunta a ARCA qué pasó con un comprobante que quedó sin respuesta.
export const verificar = (id: string): Promise<Emision> => enCola(async () => { await recuperarColgadas(); return verificarAhora(id); });

async function verificarAhora(id: string): Promise<Emision> {
    const f = await factura(id);
    if (!f) return { ok: false, motivo: 'No encontré ese comprobante', estado: null };
    if (f.estado === 'autorizada') return { ok: true, factura: f };
    if (f.estado !== 'dudosa') return { ok: false, motivo: 'Este comprobante no tiene nada para consultar', estado: f.estado };
    const cuit = f.emisor?.cuit ?? (await datosFiscales()).cuit;
    if (!f.numero) { await cambiar(id, { estado: 'preparada', fecha: null }); return { ok: false, motivo: 'No se llegó a pedir la autorización. Ya podés emitirla de nuevo.', estado: 'preparada' }; }
    let c;
    try { c = await consultar(f.ambiente, cuit, f.punto_venta, f.cbte_tipo, f.numero); } catch (err) {
        return { ok: false, motivo: `Se mandó a ARCA y no se sabe si quedó autorizada. No la vuelvas a hacer: consultala en unos minutos. (${mensaje(err)})`, estado: 'dudosa' };
    }
    if (c && Math.abs(c.total - f.total) < 0.005 && c.doc_tipo === f.doc_tipo && Number(c.doc_nro) === Number(f.doc_nro)) return autorizar(id, c);
    // ARCA no la tiene. Si se mandó recién, puede estar procesándola.
    if (!c && Date.now() - new Date(f.intento_en ?? 0).getTime() < 120_000) return { ok: false, motivo: 'ARCA todavía no la tiene registrada. Volvé a consultarla en un par de minutos.', estado: 'dudosa' };
    await cambiar(id, { estado: 'preparada', numero: null, fecha: null, error: c ? `El número ${f.numero} lo usó otro comprobante` : 'ARCA no la registró' });
    return { ok: false, motivo: 'ARCA no la autorizó. Ya podés emitirla de nuevo.', estado: 'preparada' };
}

// Si el servidor se reinició en medio de una emisión, no se sabe cómo terminó.
export async function recuperarColgadas(): Promise<void> {
    await supabase.from('facturas_arca').update({ estado: 'dudosa', error: 'Se cortó antes de recibir la respuesta de ARCA', actualizado_en: new Date().toISOString() })
        .eq('estado', 'emitiendo').lt('intento_en', new Date(Date.now() - 180_000).toISOString());
}

// ---------------------------------------------------------------- resumen y cobros

export interface FacturaFila extends Omit<Factura, 'emisor'> { nombre: string; acreditado: number; cobrado: number; saldo: number; vencida: boolean; dias: number }

export async function resumen(o: { desde?: string; hasta?: string } = {}) {
    const cfg = await datosFiscales();
    const hoy = hoyAr();
    const desde = esFecha(o.desde) ? o.desde : `${hoy.slice(0, 7)}-01`;
    const hasta = esFecha(o.hasta) ? o.hasta : hoy;
    const { data, error } = await supabase.from('facturas_arca').select('*').eq('ambiente', cfg.ambiente).neq('estado', 'descartada').order('creado_en', { ascending: false }).limit(3000);
    if (error) throw new Error(error.message);
    const todas = (data ?? []).map(aFactura);
    const { data: cobros } = await supabase.from('cobros').select('factura_id, importe').limit(10_000);
    const cobrado = new Map<string, number>();
    for (const c of cobros ?? []) cobrado.set(c.factura_id as string, r2((cobrado.get(c.factura_id as string) ?? 0) + Number(c.importe)));
    const acreditado = new Map<string, number>();
    for (const f of todas) if (f.es_nota_credito && f.estado === 'autorizada' && f.asociada_id) acreditado.set(f.asociada_id, r2((acreditado.get(f.asociada_id) ?? 0) + f.total));

    const filas: FacturaFila[] = todas.map(({ emisor: _e, ...f }) => {
        const cob = cobrado.get(f.id) ?? 0, acr = acreditado.get(f.id) ?? 0;
        const saldo = f.estado === 'autorizada' && !f.es_nota_credito ? r2(f.total - cob - acr) : 0;
        return { ...f, nombre: nombreCbte(f), cobrado: cob, acreditado: acr, saldo, vencida: saldo > 0 && !!f.vence_pago && f.vence_pago < hoy, dias: f.fecha ? Math.round((Date.parse(hoy) - Date.parse(f.fecha)) / 86_400_000) : 0 };
    });
    const emitidas = filas.filter((f) => f.estado === 'autorizada' && f.fecha! >= desde && f.fecha! <= hasta).sort((a, b) => b.fecha!.localeCompare(a.fecha!) || (b.numero ?? 0) - (a.numero ?? 0));
    const porCobrar = filas.filter((f) => f.saldo > 0).sort((a, b) => Number(b.vencida) - Number(a.vencida) || b.dias - a.dias);
    const signo = (f: FacturaFila) => (f.es_nota_credito ? -1 : 1);
    const suma = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));
    return {
        ambiente: cfg.ambiente, desde, hasta,
        pendientes: filas.filter((f) => f.estado !== 'autorizada'), emitidas, por_cobrar: porCobrar,
        totales: {
            facturado: suma(emitidas.map((f) => signo(f) * f.total)), iva: suma(emitidas.map((f) => signo(f) * f.iva)), cantidad: emitidas.length,
            por_cobrar: suma(porCobrar.map((f) => f.saldo)), vencido: suma(porCobrar.filter((f) => f.vencida).map((f) => f.saldo)),
        },
    };
}

export async function registrarCobro(facturaId: string, c: { importe: number; fecha?: string | null; medio?: string | null; nota?: string | null }): Promise<{ ok: true; saldo: number } | { ok: false; motivo: string }> {
    const f = (await resumen()).por_cobrar.find((x) => x.id === facturaId);
    if (!f) return { ok: false, motivo: 'Esa factura no tiene saldo pendiente' };
    const importe = r2(c.importe);
    if (!(importe > 0) || importe > f.saldo) return { ok: false, motivo: `El importe tiene que estar entre $ 0,01 y ${pesos(f.saldo)}` };
    const fecha = c.fecha ?? hoyAr();
    if (!esFecha(fecha) || fecha > hoyAr()) return { ok: false, motivo: 'La fecha del cobro no es válida' };
    const { error } = await supabase.from('cobros').insert({ factura_id: facturaId, importe, fecha, medio: c.medio?.trim().slice(0, 60) || null, nota: c.nota?.trim().slice(0, 300) || null });
    if (error) throw new Error(error.message);
    return { ok: true, saldo: r2(f.saldo - importe) };
}

export async function cobrosDe(facturaId: string) {
    const { data } = await supabase.from('cobros').select('*').eq('factura_id', facturaId).order('fecha', { ascending: false });
    return (data ?? []).map((c) => ({ ...c, importe: Number(c.importe) }));
}

export async function borrarCobro(id: string): Promise<boolean> {
    const { data } = await supabase.from('cobros').delete().eq('id', id).select('id');
    return !!data?.length;
}

const fechaCorta = (f: string | null) => (f ?? '').split('-').reverse().join('/');

// Correos con la factura adjunta. Van a "Para aprobar": salen cuando alguien los aprueba.
export async function proponerCorreo(id: string, tipo: 'factura' | 'recordatorio', para?: string | null): Promise<{ ok: boolean; detalle: string }> {
    const f = await factura(id);
    if (!f || f.estado !== 'autorizada') return { ok: false, detalle: 'Solo se manda un comprobante autorizado' };
    if (f.ambiente !== 'produccion') return { ok: false, detalle: 'Es un comprobante de prueba: no se le manda a un cliente' };
    const email = (para ?? f.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, detalle: `${f.razon_social} no tiene email cargado` };
    const { data: ya } = await supabase.from('acciones_pendientes').select('id').eq('estado', 'pendiente').eq('accion', 'enviar_correo').contains('payload', { factura_arca_id: id }).limit(1);
    if (ya?.length) return { ok: false, detalle: 'Ya hay un correo de esta factura esperando en Para aprobar' };
    let cuerpo: string[];
    if (tipo === 'factura') cuerpo = ['Hola, ¿cómo están?', '', `Les adjunto la ${nombreCbte(f).replace(/^./, (x) => x.toLowerCase())} del ${fechaCorta(f.fecha)}, por ${pesos(f.total)}.`, ...(f.es_nota_credito || !f.vence_pago ? [] : [`Vence el ${fechaCorta(f.vence_pago)}.`])];
    else {
        const fila = (await resumen()).por_cobrar.find((x) => x.id === id);
        if (!fila) return { ok: false, detalle: 'Esa factura no tiene saldo pendiente' };
        cuerpo = ['Hola, ¿cómo están?', '', `Les escribo por la ${nombreCbte(f).replace(/^./, (x) => x.toLowerCase())} del ${fechaCorta(f.fecha)}, por ${pesos(f.total)}.`,
            fila.saldo < f.total ? `Según nuestros registros queda un saldo de ${pesos(fila.saldo)}.` : 'Según nuestros registros todavía figura pendiente de pago.',
            '', '¿Nos confirman cuándo tienen previsto el pago? Si ya lo hicieron, mándennos el comprobante así lo registramos.'];
    }
    const { error } = await supabase.from('acciones_pendientes').insert({
        accion: 'enviar_correo', estado: 'pendiente',
        payload: { para: email, asunto: `${nombreCbte(f)} — ${E.nombre}`, cuerpo: [...cuerpo, '', 'Saludos,', E.firma].join('\n'), clienteId: f.cliente_id, nombreCliente: f.razon_social, factura_arca_id: id, adjunto: { tipo: 'factura', total: f.total } },
        respuesta: { por: 'sistema', origen: tipo === 'factura' ? 'facturacion' : 'cobranzas' },
    });
    if (error) return { ok: false, detalle: error.message };
    return { ok: true, detalle: 'El correo quedó en Para aprobar' };
}

// Ventas del mes para el contador, una fila por comprobante y alícuota.
export async function ventasCsv(mes: string): Promise<string> {
    const cfg = await datosFiscales();
    const [a, m] = mes.split('-').map(Number);
    const fin = new Date(Date.UTC(a!, m!, 0)).toISOString().slice(0, 10);
    const { data, error } = await supabase.from('facturas_arca').select('*').eq('ambiente', cfg.ambiente).eq('estado', 'autorizada').gte('fecha', `${mes}-01`).lte('fecha', fin).order('fecha').order('cbte_tipo').order('numero').limit(5000);
    if (error) throw new Error(error.message);
    const n = (x: number) => x.toFixed(2).replace('.', ',');
    // Un nombre que empieza con = o @ no se tiene que ejecutar como fórmula en Excel.
    const t = (x: string) => `"${(/^[=+\-@\t]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`;
    const filas = (data ?? []).map(aFactura).flatMap((f) => f.alicuotas.map((al, i) => {
        const s = f.es_nota_credito ? -1 : 1;
        return [fechaCorta(f.fecha), t(`${f.es_nota_credito ? 'Nota de crédito' : 'Factura'} ${f.clase}`), numeroCbte(f.punto_venta, f.numero!), t(f.razon_social), f.doc_nro === '0' ? '' : f.doc_nro, t(CONDICIONES[f.condicion_iva].texto), n(s * al.base), String(al.iva).replace('.', ','), n(s * al.importe), i === 0 ? n(s * f.total) : '', `'${f.cae}`].join(';');
    }));
    return `\uFEFF${['Fecha;Comprobante;Número;Cliente;Documento;Condición de IVA;Neto gravado;IVA %;IVA;Total comprobante;CAE', ...filas].join('\r\n')}\r\n`;
}
