// Ejecutor de acciones: sabe cómo llevar a cabo cada tipo de acción propuesta.
// Usado tanto por el router (cuando el asistente autoresponde) como por
// /acciones/:id/aprobar (cuando la aprueba un humano).

import { casillaCorreo, enviarCorreo, envioPorApi, ferozoConfigurado } from '../connectors/ferozo.js';
import { registrarCorreoEnHistoria } from '../inbound/registro_correos.js';
import { enviarPlantillaWa, enviarWhatsapp } from './whatsapp.js';
import { supabase } from '../connectors/supabase.js';
import { urlWeb } from './clientes.js';
import { ejecutarAnuncio, ejecutarPausa } from './anuncios.js';
import { ejecutarCampania } from './campanias.js';
import { numeroPresupuesto, obtenerCotizacion } from './cotizador.js';
import { generarPresupuestoPdf } from '../pdf/presupuesto.js';
import { actualizarProspectoEnNotion, crearNotaEnNotion, crearProspectoEnNotion, crearTareaEnNotion, TareaNueva } from './notion_sync.js';
import { E } from '../config/perfil.js';
import { datosFiscales } from '../arca/config.js';
import { factura } from '../arca/facturas.js';
import { generarFacturaPdf } from '../pdf/factura.js';

const CATEGORIAS_A_NOTA = new Set(['queja', 'cotizacion_detalle', 'soporte']);

export interface AccionAEjecutar {
    accion: string;
    payload: Record<string, unknown>;
}

export interface ResultadoEjecucion {
    ok: boolean;
    detalle?: string;
    resultado?: Record<string, unknown>;
}

export async function ejecutarAccion(a: AccionAEjecutar): Promise<ResultadoEjecucion> {
    try {
        // Google Ads: crear un anuncio (queda pausado) o pausar uno.
        if (a.accion === 'ads_anuncio') return await ejecutarAnuncio(a.payload);
        if (a.accion === 'ads_pausar_anuncio') return await ejecutarPausa(a.payload);
        if (a.accion === 'ads_campania') return await ejecutarCampania(a.payload);

        if (a.accion === 'enviar_whatsapp') {
            const p = a.payload;
            const waId = String(p.waId ?? '');
            const cuerpo = String(p.cuerpo ?? '').trim();
            if (!waId || !cuerpo) return { ok: false, detalle: 'payload sin waId/cuerpo' };
            const plantilla = p.plantilla as { nombre: string; idioma: string; parametros: string[] } | undefined;
            const r = plantilla?.nombre
                ? await enviarPlantillaWa(waId, plantilla, cuerpo, (p.clienteId as string | null | undefined) ?? null)
                : await enviarWhatsapp(waId, cuerpo, (p.clienteId as string | null | undefined) ?? null);
            return r.ok ? { ok: true, resultado: { mensaje_id: r.id } } : { ok: false, detalle: r.detalle };
        }

        if (a.accion === 'enviar_correo') {
            const p = a.payload;
            const para = String(p.para ?? '');
            const asunto = String(p.asunto ?? 'Re:');
            const cuerpo = String(p.cuerpo ?? '');
            if (!para || !cuerpo) return { ok: false, detalle: 'payload sin para/cuerpo' };
            const clienteId = (p.clienteId as string | undefined) ?? null;

            // Presupuesto adjunto: el PDF se genera recién al enviar, con número
            // definitivo (y el presupuesto pasa a "enviada").
            const adjuntos: Array<{ nombre: string; contenido: Buffer }> = [];
            const cotizacionId = typeof p.cotizacion_id === 'string' ? p.cotizacion_id : null;
            if (cotizacionId) {
                const q = await obtenerCotizacion(cotizacionId);
                if (!q) return { ok: false, detalle: 'El presupuesto adjunto ya no existe (¿se borró?)' };
                const numero = await numeroPresupuesto(cotizacionId);
                const { pdf, archivo } = generarPresupuestoPdf(q, numero);
                adjuntos.push({ nombre: archivo, contenido: pdf });
            }
            // Factura o nota de crédito adjunta: solo si está autorizada.
            const facturaId = typeof p.factura_arca_id === 'string' ? p.factura_arca_id : null;
            if (facturaId) {
                const f = await factura(facturaId);
                if (f?.estado !== 'autorizada' || f.ambiente !== 'produccion') return { ok: false, detalle: 'La factura adjunta no está autorizada por ARCA' };
                const { pdf, archivo } = await generarFacturaPdf(f, await datosFiscales());
                adjuntos.push({ nombre: archivo, contenido: pdf });
            }

            let messageId: string | undefined;
            if (!ferozoConfigurado && !envioPorApi) {
                messageId = 'simulado';
            } else {
                const info = await enviarCorreo({
                    para,
                    asunto,
                    cuerpo,
                    inReplyTo: p.inReplyTo as string | undefined,
                    references: p.references as string | undefined,
                    adjuntos,
                });
                messageId = info.messageId;
                // Queda en la línea de tiempo del cliente al instante.
                await registrarCorreoEnHistoria({
                    direccion: 'saliente', de: casillaCorreo, para, asunto, cuerpo, messageId,
                    clienteId, carpeta: `Enviados por ${E.ia}`,
                });
            }

            // Trackeo de contacto: si sabemos qué cliente es (viene de Contactar o
            // de Seguimientos), actualizamos ultimo_contacto_en y sumamos 1 al
            // contador de intentos. Sirve para que el asistente de Seguimientos
            // decida cuándo volver a insistir.
            if (clienteId) {
                const { data: actual } = await supabase
                    .from('clientes')
                    .select('intentos_contacto')
                    .eq('id', clienteId)
                    .maybeSingle();
                const nuevos = (actual?.intentos_contacto ?? 0) + 1;
                await supabase
                    .from('clientes')
                    .update({ ultimo_contacto_en: new Date().toISOString(), intentos_contacto: nuevos })
                    .eq('id', clienteId);
                // Best-effort sync a Notion (no bloqueante).
                actualizarProspectoEnNotion(clienteId).catch(() => {});
            }

            // Tareas detectadas por el asistente en el correo: se crean en Notion Tareas
            // best-effort. Si el modelo no detectó nada, el array está vacío.
            const tareas = Array.isArray(p.tareas) ? (p.tareas as TareaNueva[]) : [];
            const nombreCliente = (p.nombreCliente as string | undefined) ?? undefined;
            for (const t of tareas) {
                if (!t?.titulo) continue;
                crearTareaEnNotion({
                    titulo: t.titulo,
                    fecha_limite: t.fecha_limite ?? null,
                    contexto: t.contexto,
                    cliente: nombreCliente,
                }).catch(() => {});
            }

            // Fase 3C — nota de caso complejo: si la categoría del correo entrante
            // fue queja / cotización con detalle / soporte, dejamos un snapshot en
            // Notion Notas con el contexto (texto entrante recortado + qué se
            // respondió). Sirve para tener referencia después.
            const categoria = p.categoria as 'queja' | 'cotizacion_detalle' | 'soporte' | undefined;
            if (categoria && CATEGORIAS_A_NOTA.has(categoria)) {
                const asunto = String(p.asunto ?? 'Caso');
                const textoEntrante = String(p.textoEntrante ?? '');
                const motivo = p.motivoClasif ? `\nMotivo (clasificador): ${p.motivoClasif}\n` : '\n';
                const contextoNota = `Correo entrante:\n${textoEntrante.slice(0, 800)}\n${motivo}\nRespuesta enviada:\n${cuerpo.slice(0, 800)}`;
                crearNotaEnNotion({
                    titulo: `${categoria} — ${asunto.slice(0, 100)}`,
                    categoria,
                    contexto: contextoNota,
                    cliente: nombreCliente,
                }).catch(() => {});
            }

            return {
                ok: true,
                detalle: !ferozoConfigurado ? 'ferozo sin configurar — envío simulado' : undefined,
                resultado: !ferozoConfigurado
                    ? { messageId, para, simulado: true, tareasCreadas: tareas.length, adjuntos: adjuntos.map((a) => a.nombre) }
                    : { messageId, para, tareasCreadas: tareas.length, adjuntos: adjuntos.map((a) => a.nombre) },
            };
        }
        if (a.accion === 'otra' && a.payload.subtipo === 'prospectos_propuestos') {
            return await ejecutarProspectos(a.payload);
        }

        return { ok: true, detalle: `tipo "${a.accion}" sin ejecutor` };
    } catch (err) {
        return { ok: false, detalle: (err as Error).message };
    }
}

interface ProspectoRaw {
    nombre: string;
    email?: string | null;
    telefono?: string | null;
    sitio_web?: string;
    fuente_email?: string;
    razon?: string;
    señal?: string;
    puntaje_icp?: number;
    propuesta_contacto?: string;
}

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function ejecutarProspectos(payload: Record<string, unknown>): Promise<ResultadoEjecucion> {
    const prospectos = Array.isArray(payload.prospectos) ? (payload.prospectos as ProspectoRaw[]) : [];
    if (prospectos.length === 0) return { ok: false, detalle: 'no hay prospectos en el payload' };

    let creados = 0;
    let existentes = 0;
    let saltados = 0;
    let sin_email = 0;

    for (const p of prospectos) {
        if (!p.nombre) { saltados++; continue; }

        // Email preferencial, no excluyente: si viene, validamos formato y usamos para dedupe.
        const emailRaw = p.email?.trim().toLowerCase();
        const email = emailRaw && RE_EMAIL.test(emailRaw) ? emailRaw : null;
        if (!email) sin_email++;

        // Dedupe: por email si hay, sino por nombre.
        const filtro = email ? { email } : { nombre: p.nombre };
        const { data: existente } = await supabase
            .from('clientes')
            .select('id')
            .match(filtro)
            .maybeSingle();

        if (existente) { existentes++; continue; }

        const { data: nuevo, error } = await supabase
            .from('clientes')
            .insert({
                nombre: p.nombre,
                email,
                origen: 'prospeccion',
                estado: 'lead',
                metadata: {
                    sitio_web: urlWeb(p.sitio_web),
                    fuente_email: p.fuente_email,
                    telefono: p.telefono,
                    senial: p.señal,
                    razon_prospeccion: p.razon,
                    puntaje_icp: p.puntaje_icp,
                    propuesta_contacto: p.propuesta_contacto,
                },
            })
            .select('id')
            .single();
        if (error || !nuevo) { saltados++; continue; }
        creados++;
        // Best-effort sync a Notion (no bloqueante).
        crearProspectoEnNotion(nuevo.id).catch(() => {});
    }

    return {
        ok: true,
        resultado: { creados, existentes, saltados, sin_email, total: prospectos.length },
    };
}
