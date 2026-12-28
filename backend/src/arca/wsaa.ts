// Acceso a los servicios de ARCA (WSAA). El permiso dura 12 horas y ARCA no da
// otro mientras el anterior siga vigente: por eso se guarda en la base.

import { supabase } from '../connectors/supabase.js';
import { cifrar, descifrar, firmarCms } from './certificado.js';
import { claves, type Ambiente } from './config.js';
import { soap } from './soap.js';
import { escapar, leerXml, texto } from './xml.js';

// Solo para probar contra un servidor local.
export function urlDe(variable: string, real: string): string {
    const prueba = process.env[variable];
    return prueba && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(prueba) ? prueba : real;
}
const URL_WSAA = (a: Ambiente) => urlDe('ARCA_PRUEBA_WSAA', a === 'produccion' ? 'https://wsaa.afip.gov.ar/ws/services/LoginCms' : 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms');

export interface Acceso { token: string; sign: string; vence: string }

const fechaAr = (ms: number) => `${new Date(ms - 3 * 3600_000).toISOString().slice(0, 19)}-03:00`;

export function armarTra(servicio: string, ahora = Date.now()): string {
    return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora / 1000)}</uniqueId><generationTime>${fechaAr(ahora - 600_000)}</generationTime><expirationTime>${fechaAr(ahora + 600_000)}</expirationTime></header><service>${servicio}</service></loginTicketRequest>`;
}

const enCurso = new Map<string, Promise<Acceso>>();

export async function acceso(ambiente: Ambiente, servicio = 'wsfe'): Promise<Acceso> {
    const { data } = await supabase.from('arca_tickets').select('datos_cifrados, vence').eq('ambiente', ambiente).eq('servicio', servicio).maybeSingle();
    if (data && new Date(data.vence as string).getTime() - Date.now() > 5 * 60_000) {
        try { return JSON.parse(descifrar(data.datos_cifrados as string)) as Acceso; } catch { /* se pide otro */ }
    }
    const clave = `${ambiente}:${servicio}`;
    let p = enCurso.get(clave);
    if (!p) { p = pedir(ambiente, servicio).finally(() => enCurso.delete(clave)); enCurso.set(clave, p); }
    return p;
}

async function pedir(ambiente: Ambiente, servicio: string): Promise<Acceso> {
    const { clavePem, certPem } = await claves(ambiente);
    const cms = firmarCms(armarTra(servicio), certPem, clavePem);
    const r = leerXml(await soap(URL_WSAA(ambiente), '', `<wsaa:loginCms xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><wsaa:in0>${escapar(cms)}</wsaa:in0></wsaa:loginCms>`));
    const falla = texto(r, 'faultstring');
    if (falla) throw new Error(explicarWsaa(texto(r, 'faultcode') ?? '', falla));
    const ticket = leerXml(texto(r, 'loginCmsReturn') ?? '');
    const token = texto(ticket, 'token'), sign = texto(ticket, 'sign'), vence = texto(ticket, 'expirationTime');
    if (!token || !sign || !vence) throw new Error('ARCA no devolvió el permiso de acceso');
    const a: Acceso = { token, sign, vence: new Date(vence).toISOString() };
    const { error } = await supabase.from('arca_tickets').upsert({ ambiente, servicio, datos_cifrados: cifrar(JSON.stringify(a)), vence: a.vence });
    if (error) throw new Error(`No se pudo guardar el permiso de ARCA: ${error.message}`);
    return a;
}

function explicarWsaa(codigo: string, falla: string): string {
    if (/alreadyAuthenticated/i.test(codigo)) return 'ARCA dice que ya hay un permiso vigente para este certificado, pedido desde otro sistema. Se libera solo en unas horas.';
    if (/notAuthorized/i.test(codigo)) return 'El certificado todavía no está asociado al servicio de factura electrónica en ARCA (Administrador de Relaciones).';
    if (/cert.*(expired|untrusted)|cms\.cert/i.test(codigo)) return `ARCA no acepta el certificado (${falla}). Revisá que sea del ambiente correcto y que no esté vencido.`;
    return `ARCA no dio acceso: ${falla}`;
}
