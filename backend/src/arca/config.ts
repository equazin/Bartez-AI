// Datos fiscales, ambiente y credenciales de ARCA de la empresa.

import { supabase } from '../connectors/supabase.js';
import { E } from '../config/perfil.js';
import { cuitValido } from './calculo.js';
import { cifradoListo, cifrar, descifrar, generarPedido, revisarCertificado } from './certificado.js';

export type Ambiente = 'homologacion' | 'produccion';

export interface DatosFiscales {
    cuit: string;
    razon_social: string;
    domicilio: string;
    condicion_iva: 'responsable_inscripto' | '';
    iibb: string;
    inicio_actividades: string;     // AAAA-MM-DD
    punto_venta: number | null;
    dias_pago: number;              // plazo por defecto para calcular vencidas
    tope_consumidor_final: number;  // desde este total hay que identificarlo
    ambiente: Ambiente;
}

const CLAVE = 'arca_datos';

const INICIAL: DatosFiscales = {
    cuit: E.empresa.cuit.replace(/\D/g, ''), razon_social: E.empresa.titular, domicilio: '',
    condicion_iva: '', iibb: '', inicio_actividades: '', punto_venta: null, dias_pago: 30, tope_consumidor_final: 10_000_000, ambiente: 'homologacion',
};

export async function datosFiscales(): Promise<DatosFiscales> {
    const { data, error } = await supabase.from('integraciones_config').select('valor').eq('clave', CLAVE).maybeSingle();
    if (error) throw new Error(error.message);
    try { return { ...INICIAL, ...(data?.valor ? JSON.parse(data.valor as string) as Partial<DatosFiscales> : {}) }; } catch { return INICIAL; }
}

export function faltanDatos(d: DatosFiscales): string[] {
    return [
        !cuitValido(d.cuit) && 'CUIT', !d.razon_social.trim() && 'razón social', !d.domicilio.trim() && 'domicilio comercial',
        d.condicion_iva !== 'responsable_inscripto' && 'confirmar que es Responsable Inscripto', !d.iibb.trim() && 'número de Ingresos Brutos',
        !/^\d{4}-\d{2}-\d{2}$/.test(d.inicio_actividades) && 'inicio de actividades', !d.punto_venta && 'punto de venta',
    ].filter(Boolean) as string[];
}

export async function guardarDatos(cambios: Partial<Omit<DatosFiscales, 'ambiente'>>): Promise<{ ok: true; datos: DatosFiscales } | { ok: false; motivo: string }> {
    const actual = await datosFiscales();
    const d: DatosFiscales = { ...actual, ...cambios, ambiente: actual.ambiente };
    d.cuit = d.cuit.replace(/\D/g, '');
    if (d.cuit && !cuitValido(d.cuit)) return { ok: false, motivo: 'El CUIT no es válido' };
    if (d.punto_venta != null && !(Number.isInteger(d.punto_venta) && d.punto_venta >= 1 && d.punto_venta <= 99998)) return { ok: false, motivo: 'El punto de venta no es válido' };
    if (d.ambiente === 'produccion' && faltanDatos(d).length) return { ok: false, motivo: `Con la facturación real activa no puede quedar vacío: ${faltanDatos(d).join(', ')}` };
    await escribir(d);
    return { ok: true, datos: d };
}

async function escribir(d: DatosFiscales): Promise<void> {
    const { error } = await supabase.from('integraciones_config').upsert({ clave: CLAVE, valor: JSON.stringify(d), actualizado_en: new Date().toISOString() });
    if (error) throw new Error(error.message);
}

// ---------- Credenciales (una por ambiente) ----------

interface FilaCredencial { ambiente: Ambiente; clave_cifrada: string; csr: string; certificado: string | null; vence: string | null; creado_en: string }

async function credencial(ambiente: Ambiente): Promise<FilaCredencial | null> {
    const { data, error } = await supabase.from('arca_credenciales').select('*').eq('ambiente', ambiente).maybeSingle();
    if (error) throw new Error(error.message);
    return data as FilaCredencial | null;
}

// Un pedido nuevo reemplaza la clave: el certificado anterior deja de servir.
export async function crearPedidoCertificado(ambiente: Ambiente, reemplazar: boolean): Promise<{ ok: true; csr: string } | { ok: false; motivo: string }> {
    if (!cifradoListo()) return { ok: false, motivo: 'Falta ARCA_CLAVE_CIFRADO en el servidor' };
    const d = await datosFiscales();
    if (!cuitValido(d.cuit) || !d.razon_social.trim()) return { ok: false, motivo: 'Primero completá el CUIT y la razón social' };
    if (await credencial(ambiente) && !reemplazar) return { ok: false, motivo: 'Ya hay un pedido hecho. Si generás otro, el certificado anterior deja de servir.' };
    const { clavePem, csrPem } = generarPedido({ cuit: d.cuit, razonSocial: d.razon_social, alias: `${E.id}ia` });
    const { error } = await supabase.from('arca_credenciales').upsert({ ambiente, clave_cifrada: cifrar(clavePem), csr: csrPem, certificado: null, vence: null, creado_en: new Date().toISOString() });
    if (error) throw new Error(error.message);
    await supabase.from('arca_tickets').delete().eq('ambiente', ambiente);
    return { ok: true, csr: csrPem };
}

export async function csrGuardado(ambiente: Ambiente): Promise<string | null> {
    return (await credencial(ambiente))?.csr ?? null;
}

export async function cargarCertificado(ambiente: Ambiente, pem: string): Promise<{ ok: true; vence: string } | { ok: false; motivo: string }> {
    if (/PRIVATE KEY/.test(pem)) return { ok: false, motivo: 'Ese archivo es una clave privada, no el certificado. No la compartas con nadie: acá va solo el .crt que da ARCA.' };
    const c = await credencial(ambiente);
    if (!c) return { ok: false, motivo: 'Primero generá el pedido de certificado' };
    const r = revisarCertificado(pem, descifrar(c.clave_cifrada), (await datosFiscales()).cuit);
    if (!r.ok) return r;
    const { error } = await supabase.from('arca_credenciales').update({ certificado: r.pem, vence: r.vence }).eq('ambiente', ambiente);
    if (error) throw new Error(error.message);
    await supabase.from('arca_tickets').delete().eq('ambiente', ambiente);
    return { ok: true, vence: r.vence };
}

export async function claves(ambiente: Ambiente): Promise<{ clavePem: string; certPem: string }> {
    const c = await credencial(ambiente);
    if (!c?.certificado) throw new Error('Falta cargar el certificado de ARCA');
    if (c.vence && new Date(c.vence).getTime() <= Date.now()) throw new Error('El certificado de ARCA está vencido: hay que renovarlo');
    return { clavePem: descifrar(c.clave_cifrada), certPem: c.certificado };
}

export async function estadoCredencial(ambiente: Ambiente): Promise<{ pedido: boolean; certificado: boolean; vence: string | null }> {
    const c = await credencial(ambiente);
    return { pedido: !!c, certificado: !!c?.certificado, vence: c?.vence ?? null };
}

export async function cambiarAmbiente(ambiente: Ambiente): Promise<void> {
    await escribir({ ...(await datosFiscales()), ambiente });
}
