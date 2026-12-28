// Factura electrónica de ARCA (WSFEv1): último número, autorizar y consultar.

import type { Alicuota } from './calculo.js';
import { acceso, urlDe } from './wsaa.js';
import type { Ambiente } from './config.js';
import { soap } from './soap.js';
import { buscar, escapar, hijosDe, leerXml, texto, type Nodo } from './xml.js';

const URL_WSFE = (a: Ambiente) => urlDe('ARCA_PRUEBA_WSFE', a === 'produccion' ? 'https://servicios1.afip.gov.ar/wsfev1/service.asmx' : 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx');
const NS = 'http://ar.gov.afip.dif.FEV1/';

export interface Mensaje { codigo: number; texto: string }

// ARCA contestó y dijo que no (distinto de un problema de conexión).
export class ErrorArca extends Error {
    constructor(public readonly mensajes: Mensaje[]) { super(mensajes.map((m) => `${m.texto} (${m.codigo})`).join(' · ') || 'ARCA rechazó el pedido'); }
}

const mensajes = (n: Nodo | undefined, hijo: string): Mensaje[] => hijosDe(n, hijo).map((e) => ({ codigo: Number(texto(e, 'Code') ?? 0), texto: texto(e, 'Msg') ?? '' }));
const fechaWs = (f: string) => f.replace(/-/g, '');
export const fechaIso = (f: string | null) => (f && /^\d{8}/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6, 8)}` : null);
const imp = (n: number) => n.toFixed(2);

async function metodo(ambiente: Ambiente, cuit: string, nombre: string, cuerpo: string): Promise<Nodo> {
    const a = await acceso(ambiente);
    const auth = `<ar:Auth><ar:Token>${escapar(a.token)}</ar:Token><ar:Sign>${escapar(a.sign)}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>`;
    const r = leerXml(await soap(URL_WSFE(ambiente), `${NS}${nombre}`, `<ar:${nombre} xmlns:ar="${NS}">${auth}${cuerpo}</ar:${nombre}>`));
    const falla = texto(r, 'faultstring');
    if (falla) throw new ErrorArca([{ codigo: 0, texto: falla }]);
    const res = buscar(r, `${nombre}Result`);
    if (!res) throw new ErrorArca([{ codigo: 0, texto: 'ARCA contestó algo que no se pudo leer' }]);
    return res;
}

export async function ultimoAutorizado(ambiente: Ambiente, cuit: string, pv: number, tipo: number): Promise<number> {
    const r = await metodo(ambiente, cuit, 'FECompUltimoAutorizado', `<ar:PtoVta>${pv}</ar:PtoVta><ar:CbteTipo>${tipo}</ar:CbteTipo>`);
    const errores = mensajes(buscar(r, 'Errors'), 'Err');
    if (errores.length) throw new ErrorArca(errores);
    const n = Number(texto(r, 'CbteNro') ?? NaN);
    if (!Number.isInteger(n)) throw new ErrorArca([{ codigo: 0, texto: 'ARCA no informó el último número' }]);
    return n;
}

export interface Comprobante {
    punto_venta: number; cbte_tipo: number; numero: number; fecha: string;
    concepto: number; doc_tipo: number; doc_nro: string; condicion_iva_id: number;
    neto: number; iva: number; total: number; alicuotas: Alicuota[];
    serv_desde?: string | null; serv_hasta?: string | null; vence_pago?: string | null;
    asociado?: { tipo: number; punto_venta: number; numero: number; cuit: string; fecha: string } | null;
}

export function xmlSolicitud(c: Comprobante): string {
    const servicio = c.concepto !== 1
        ? `<ar:FchServDesde>${fechaWs(c.serv_desde ?? c.fecha)}</ar:FchServDesde><ar:FchServHasta>${fechaWs(c.serv_hasta ?? c.fecha)}</ar:FchServHasta><ar:FchVtoPago>${fechaWs(c.vence_pago ?? c.fecha)}</ar:FchVtoPago>` : '';
    const asoc = c.asociado
        ? `<ar:CbtesAsoc><ar:CbteAsoc><ar:Tipo>${c.asociado.tipo}</ar:Tipo><ar:PtoVta>${c.asociado.punto_venta}</ar:PtoVta><ar:Nro>${c.asociado.numero}</ar:Nro><ar:Cuit>${c.asociado.cuit}</ar:Cuit><ar:CbteFch>${fechaWs(c.asociado.fecha)}</ar:CbteFch></ar:CbteAsoc></ar:CbtesAsoc>` : '';
    const iva = c.alicuotas.map((a) => `<ar:AlicIva><ar:Id>${a.id}</ar:Id><ar:BaseImp>${imp(a.base)}</ar:BaseImp><ar:Importe>${imp(a.importe)}</ar:Importe></ar:AlicIva>`).join('');
    return `<ar:FeCAEReq><ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${c.punto_venta}</ar:PtoVta><ar:CbteTipo>${c.cbte_tipo}</ar:CbteTipo></ar:FeCabReq><ar:FeDetReq><ar:FECAEDetRequest>`
        + `<ar:Concepto>${c.concepto}</ar:Concepto><ar:DocTipo>${c.doc_tipo}</ar:DocTipo><ar:DocNro>${c.doc_nro}</ar:DocNro><ar:CbteDesde>${c.numero}</ar:CbteDesde><ar:CbteHasta>${c.numero}</ar:CbteHasta><ar:CbteFch>${fechaWs(c.fecha)}</ar:CbteFch>`
        + `<ar:ImpTotal>${imp(c.total)}</ar:ImpTotal><ar:ImpTotConc>0.00</ar:ImpTotConc><ar:ImpNeto>${imp(c.neto)}</ar:ImpNeto><ar:ImpOpEx>0.00</ar:ImpOpEx><ar:ImpTrib>0.00</ar:ImpTrib><ar:ImpIVA>${imp(c.iva)}</ar:ImpIVA>${servicio}`
        + `<ar:MonId>PES</ar:MonId><ar:MonCotiz>1</ar:MonCotiz><ar:CondicionIVAReceptorId>${c.condicion_iva_id}</ar:CondicionIVAReceptorId>${asoc}<ar:Iva>${iva}</ar:Iva>`
        + `</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>`;
}

export interface Autorizacion { cae: string; cae_vto: string | null; observaciones: Mensaje[] }

export async function solicitarCae(ambiente: Ambiente, cuit: string, c: Comprobante): Promise<Autorizacion> {
    const r = await metodo(ambiente, cuit, 'FECAESolicitar', xmlSolicitud(c));
    const det = buscar(r, 'FECAEDetResponse');
    const obs = mensajes(buscar(det, 'Observaciones'), 'Obs');
    const cae = texto(det, 'CAE');
    if (texto(det, 'Resultado') === 'A' && cae) return { cae, cae_vto: fechaIso(texto(det, 'CAEFchVto')), observaciones: obs };
    throw new ErrorArca([...mensajes(buscar(r, 'Errors'), 'Err'), ...obs]);
}

export interface Consultado { cae: string; cae_vto: string | null; total: number; doc_tipo: number; doc_nro: string; fecha: string | null }

// null = ARCA no tiene ese comprobante.
export async function consultar(ambiente: Ambiente, cuit: string, pv: number, tipo: number, numero: number): Promise<Consultado | null> {
    const r = await metodo(ambiente, cuit, 'FECompConsultar', `<ar:FeCompConsReq><ar:CbteTipo>${tipo}</ar:CbteTipo><ar:CbteNro>${numero}</ar:CbteNro><ar:PtoVta>${pv}</ar:PtoVta></ar:FeCompConsReq>`);
    const errores = mensajes(buscar(r, 'Errors'), 'Err');
    if (errores.some((e) => e.codigo === 602)) return null;
    if (errores.length) throw new ErrorArca(errores);
    const g = buscar(r, 'ResultGet');
    const cae = texto(g, 'CodAutorizacion');
    if (!cae) throw new ErrorArca([{ codigo: 0, texto: 'ARCA no devolvió los datos del comprobante' }]);
    return { cae, cae_vto: fechaIso(texto(g, 'FchVto')), total: Number(texto(g, 'ImpTotal') ?? NaN), doc_tipo: Number(texto(g, 'DocTipo') ?? 0), doc_nro: texto(g, 'DocNro') ?? '0', fecha: fechaIso(texto(g, 'CbteFch')) };
}

// Prueba de conexión: servidores en pie y certificado aceptado.
export async function probarConexion(ambiente: Ambiente, cuit: string, pv: number | null): Promise<string> {
    if (!pv) { await acceso(ambiente); return 'ARCA aceptó el certificado. Falta cargar el punto de venta.'; }
    const n = await ultimoAutorizado(ambiente, cuit, pv, 6);
    return n ? `Conectado. La última Factura B del punto de venta ${pv} es la N° ${n}.` : `Conectado. El punto de venta ${pv} todavía no tiene facturas B.`;
}
