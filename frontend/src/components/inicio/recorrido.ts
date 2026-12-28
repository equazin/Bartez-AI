// El recorrido de la venta, de la consulta al cobro: junta en cuatro pasos lo
// que ya saben el mapa del negocio, Para aprobar y Facturación.

import type { AccionPendiente, Mapa, NodoMapa } from '../../api/client.ts';
import type { FacturaArca, ResumenArca } from '../../api/arca.ts';
import type { VistaFacturacion } from '../../lib/facturacion.ts';
import { resumenAccion } from '../../lib/acciones.ts';

export type Paso = 'consultas' | 'presupuestos' | 'facturas' | 'cobros';

export interface Boton { etiqueta: string; ir?: 'acciones' | 'cotizador' | 'facturacion' | 'seguimientos' | 'prospeccion'; cotizacion?: string; vista?: VistaFacturacion; pedido?: string; recordar?: string }

export interface Parada {
    id: string;
    paso: Paso;
    nombre: string;
    estado: string;
    monto: string;
    // urgente: está trabado; tuyo: espera algo de la persona; curso: no hace falta nada.
    tono: 'urgente' | 'tuyo' | 'curso';
    que: string;
    historia: NodoMapa['historia'];
    botones: Boton[];
    cliente: string;            // para unir al mismo cliente en dos pasos
}

export interface DatosPaso { id: Paso; nombre: string; paradas: Parada[]; total: number; monto: string }

const usd = (n: number) => `US$ ${Math.round(n).toLocaleString('es-AR')}`;
const pesos = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`;
const fecha = (f: string) => f.slice(0, 10).split('-').reverse().slice(0, 2).join('/');
const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ORDEN = { urgente: 0, tuyo: 1, curso: 2 };
const porUrgencia = (l: Parada[]) => [...l].sort((a, b) => ORDEN[a.tono] - ORDEN[b.tono]);

const ACCIONES_QUE_SIRVEN = new Set(['acciones', 'cotizador', 'seguimientos', 'prospeccion']);
function botonesDe(n: NodoMapa): Boton[] {
    return n.acciones.flatMap((a): Boton[] => {
        if (a.tipo === 'chat') return a.texto ? [{ etiqueta: a.etiqueta, pedido: a.texto }] : [];
        return a.destino && ACCIONES_QUE_SIRVEN.has(a.destino) ? [{ etiqueta: a.etiqueta, ir: a.destino as Boton['ir'], cotizacion: a.cotizacion_id }] : [];
    });
}

const REVISAR: Boton = { etiqueta: 'Revisar y enviar', ir: 'acciones' };

function deNodo(n: NodoMapa, paso: Paso, estado: string, tono: Parada['tono']): Parada {
    return {
        id: n.id, paso, nombre: n.nombre, estado, tono, monto: n.en_juego_usd != null ? usd(n.en_juego_usd) : '',
        que: n.sugerencia, historia: n.historia, botones: botonesDe(n), cliente: plano(n.nombre),
    };
}

function facturaSinEmitir(f: FacturaArca): Parada {
    const [estado, tono, que, etiqueta] = f.estado === 'rechazada'
        ? ['Rechazada por ARCA', 'urgente', f.error ? `ARCA respondió: ${f.error}` : 'ARCA no la aceptó. Hay que corregirla y prepararla de nuevo.', 'Ver la factura'] as const
        : f.estado === 'preparada'
            ? ['Sin emitir', 'tuyo', 'La factura está preparada. Se emite cuando confirmes el importe.', 'Revisar y emitir'] as const
            : ['Falta confirmar', 'urgente', 'No llegó la respuesta de ARCA. Consultala antes de volver a emitir.', 'Consultar en ARCA'] as const;
    return {
        id: `fac:${f.id}`, paso: 'facturas', nombre: f.razon_social, estado, tono, monto: pesos(f.total), que, historia: [],
        botones: [{ etiqueta, ir: 'facturacion', vista: 'emitidas' }], cliente: plano(f.razon_social),
    };
}

function cobro(f: FacturaArca, prueba: boolean, correo: boolean): Parada {
    const dias = f.vence_pago ? Math.floor((Date.now() - Date.parse(`${f.vence_pago.slice(0, 10)}T00:00:00-03:00`)) / 86_400_000) : 0;
    const pagado = f.cobrado > 0 ? `Ya pagó ${pesos(f.cobrado)}. ` : '';
    const registrar: Boton = { etiqueta: 'Registrar cobro', ir: 'facturacion', vista: 'cobranzas' };
    return {
        id: `cob:${f.id}`, paso: 'cobros', nombre: f.razon_social, monto: pesos(f.saldo), historia: [], cliente: plano(f.razon_social),
        tono: f.vencida ? 'urgente' : 'curso',
        estado: correo ? 'Correo para aprobar' : f.vence_pago ? `${f.vencida ? 'Venció' : 'Vence'} el ${fecha(f.vence_pago)}` : 'Sin vencimiento',
        que: correo ? `${pagado}Hay un correo de esta factura escrito, espera tu OK.`
            : f.vencida ? `${pagado}La ${f.nombre} venció hace ${cuantos(Math.max(1, dias), 'día', 'días')}. Conviene mandarle un recordatorio cordial.`
                : `${pagado}La ${f.nombre} está en plazo, no hace falta hacer nada.`,
        botones: correo ? [{ ...REVISAR }, registrar]
            : f.vencida && !prueba ? [{ etiqueta: 'Preparar recordatorio', recordar: f.id }, registrar] : [registrar],
    };
}

export function armarRecorrido(mapa: Mapa | null, acciones: AccionPendiente[], arca: ResumenArca | null): DatosPaso[] {
    const area = (id: string) => mapa?.asistentes.find((a) => a.area === id);
    const nodos = (id: string) => area(id)?.nodos ?? [];
    const mas = (id: string) => area(id)?.mas ?? 0;

    const consultas = [
        ...nodos('correo').map((n) => deNodo(n, 'consultas', cuantos(n.consultas, 'correo', 'correos'), 'curso')),
        ...nodos('prospeccion').map((n) => deNodo(n, 'consultas', mayuscula(n.subtitulo.split(' · ').at(-1) ?? ''), 'curso')),
    ];
    const presupuestos = [
        ...nodos('seguimientos').map((n) => deNodo(n, 'presupuestos', `${cuantos(n.dias_sin_respuesta ?? 0, 'día', 'días')} sin respuesta`, 'urgente')),
        ...nodos('cotizador').map((n) => (n.dias_sin_respuesta == null
            ? deNodo(n, 'presupuestos', 'Falta enviarlo', 'tuyo')
            : deNodo(n, 'presupuestos', n.dias_sin_respuesta ? `Enviado hace ${cuantos(n.dias_sin_respuesta, 'día', 'días')}` : 'Enviado hoy', 'curso'))),
    ];

    // Lo que espera un OK se marca en quien corresponde; si no está en el mapa, entra como consulta.
    const conCorreo = new Set<string>();
    let sueltas = 0;
    for (const a of acciones) {
        const p = a.payload ?? {};
        if (typeof p.factura_arca_id === 'string') { conCorreo.add(p.factura_arca_id); continue; }
        const x = resumenAccion(a);
        const parada = presupuestos.find((n) => n.id === `cot:${p.cotizacion_id}`) ?? [...presupuestos, ...consultas].find((n) => n.id === `cli:${p.clienteId}` || n.cliente === plano(x.destino));
        if (parada) {
            if (parada.tono !== 'urgente') parada.tono = 'tuyo';
            parada.estado = 'Para aprobar';
            parada.que = `La respuesta «${x.titulo}» está escrita y espera tu OK.`;
            parada.botones = [REVISAR, ...parada.botones.filter((b) => b.etiqueta !== REVISAR.etiqueta)].slice(0, 2);
        } else {
            sueltas++;
            consultas.push({ id: `acc:${a.id}`, paso: 'consultas', nombre: x.destino || 'Sin nombre', estado: 'Para aprobar', monto: '', tono: 'tuyo', que: `La respuesta «${x.titulo}» está escrita y espera tu OK.`, historia: [], botones: [REVISAR], cliente: plano(x.destino) });
        }
    }

    const prueba = arca?.ambiente === 'homologacion';
    const facturas = (arca?.pendientes ?? []).map(facturaSinEmitir);
    const cobros = (arca?.por_cobrar ?? []).map((f) => cobro(f, prueba, conCorreo.has(f.id)));

    const prospectos = nodos('prospeccion').length + mas('prospeccion');
    const enJuego = [...nodos('seguimientos'), ...nodos('cotizador')].reduce((s, n) => s + (n.en_juego_usd ?? 0), 0);
    const faltanPresupuestos = mas('seguimientos') + mas('cotizador');
    return [
        { id: 'consultas', nombre: 'Consultas', paradas: porUrgencia(consultas), total: nodos('correo').length + mas('correo') + prospectos + sueltas, monto: prospectos ? cuantos(prospectos, 'prospecto', 'prospectos') : '' },
        // El servidor manda los primeros de cada lista: si hay más, la suma es un piso.
        { id: 'presupuestos', nombre: 'Presupuestos', paradas: porUrgencia(presupuestos), total: presupuestos.length + faltanPresupuestos, monto: enJuego ? `${faltanPresupuestos ? 'más de ' : ''}${usd(enJuego)}` : '' },
        { id: 'facturas', nombre: 'Facturas', paradas: porUrgencia(facturas), total: facturas.length, monto: facturas.length ? pesos((arca?.pendientes ?? []).reduce((s, f) => s + (f.es_nota_credito ? -f.total : f.total), 0)) : '' },
        { id: 'cobros', nombre: 'Cobros', paradas: porUrgencia(cobros), total: cobros.length, monto: arca && cobros.length ? pesos(arca.totales.por_cobrar) : '' },
    ];
}

// El mismo cliente en dos pasos: se unen con una línea punteada.
export function unirClientes(paradas: Parada[]): Array<[string, string]> {
    const pares: Array<[string, string]> = [];
    const ultimo = new Map<string, Parada>();
    for (const p of paradas) {
        if (!p.cliente) continue;
        const antes = ultimo.get(p.cliente);
        if (antes && antes.paso !== p.paso) pares.push([antes.id, p.id]);
        if (!antes || antes.paso !== p.paso) ultimo.set(p.cliente, p);
    }
    return pares;
}
