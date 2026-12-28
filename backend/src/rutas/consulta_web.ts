// Formulario de contacto de la web. Se activa con WEB_ORIGENES (las direcciones
// del sitio, separadas por coma). La consulta queda guardada en la ficha del
// cliente al instante; después el asistente prepara la respuesta, que siempre
// espera la aprobación de una persona.

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { emailNormal, supabase } from '../connectors/supabase.js';
import { casillaCorreo } from '../connectors/ferozo.js';
import { procesarCorreoEntrante } from '../inbound/correo.js';
import { registrarCorreoEnHistoria } from '../inbound/registro_correos.js';
import { telefonoCanonico } from '../orchestrator/clientes.js';
import { crearNota } from '../orchestrator/memoria.js';

export const RUTA_CONSULTA = '/publico/consulta';
export const origenesWeb = () => (process.env.WEB_ORIGENES ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter((s) => /^https?:\/\//.test(s));

const Consulta = z.object({
    nombre: z.string().trim().min(2).max(120),
    email: z.string().trim().max(200).regex(/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i),
    telefono: z.string().trim().max(40).optional(),
    mensaje: z.string().trim().min(5).max(5000),
    botcheck: z.unknown().optional(),
});

// Freno: 5 por persona cada 10 minutos y 150 por día en total (cada una usa la IA).
const VENTANA = 10 * 60_000, POR_IP = 5, POR_DIA = 150;
const porIp = new Map<string, number[]>();
let dia = { fecha: '', n: 0 };

export function pasaFreno(ip: string, ahora = Date.now()): boolean {
    const fecha = new Date(ahora).toISOString().slice(0, 10);
    if (dia.fecha !== fecha) dia = { fecha, n: 0 };
    const previas = (porIp.get(ip) ?? []).filter((t) => ahora - t < VENTANA);
    if (previas.length >= POR_IP || dia.n >= POR_DIA) return false;
    if (porIp.size > 2000) for (const [k, v] of porIp) if (v.every((t) => ahora - t >= VENTANA)) porIp.delete(k);
    porIp.set(ip, [...previas, ahora]);
    dia.n++;
    return true;
}

async function guardar(c: { nombre: string; email: string; telefono: string | null; mensaje: string }, messageId: string): Promise<void> {
    const { data } = await supabase.from('clientes').select('id').eq('email', c.email).limit(1);
    let id = data?.[0]?.id as string | undefined;
    if (!id) {
        const { data: nuevo, error } = await supabase.from('clientes').insert({ nombre: c.nombre, email: c.email, whatsapp: c.telefono, origen: 'web', estado: 'lead' }).select('id').single();
        if (error) throw new Error(error.message);
        id = nuevo.id as string;
    }
    // Quien escribe puede poner cualquier email: a una ficha que ya existía solo se le suma una nota.
    await crearNota(id, `Consulta desde el formulario de la web, a nombre de ${c.nombre}${c.telefono ? `, tel. ${c.telefono}` : ''}: ${c.mensaje}`.slice(0, 1500));
    await registrarCorreoEnHistoria({ direccion: 'entrante', de: c.email, deNombre: c.nombre, para: casillaCorreo, asunto: 'Consulta desde la web', cuerpo: c.mensaje, messageId, clienteId: id, categoria: 'lead_web', carpeta: 'Web' });
}

export function registrarConsultaWeb(app: FastifyInstance): void {
    if (!origenesWeb().length) return;
    app.post(RUTA_CONSULTA, { bodyLimit: 32 * 1024 }, async (req, res) => {
        if (!origenesWeb().includes(String(req.headers.origin ?? ''))) return res.status(403).send({ success: false });
        const p = Consulta.safeParse(req.body ?? {});
        if (!p.success) return res.status(400).send({ success: false, error: 'Revisá los datos' });
        if (p.data.botcheck) return { success: true }; // trampa para bots
        if (!pasaFreno(req.ip)) return res.status(429).send({ success: false, error: 'Demasiadas consultas seguidas' });

        const c = { nombre: p.data.nombre.replace(/\s+/g, ' '), email: emailNormal(p.data.email), telefono: (p.data.telefono && telefonoCanonico(p.data.telefono)) || null, mensaje: p.data.mensaje };
        const messageId = `web-${randomUUID()}`;
        try { await guardar(c, messageId); } catch (err) {
            req.log.error({ err }, '[web] no se pudo guardar la consulta');
            return res.status(503).send({ success: false });
        }
        void procesarCorreoEntrante({ uid: 0, messageId, de: c.email, deNombre: c.nombre, asunto: 'Consulta desde la web', cuerpo: `${c.mensaje}${c.telefono ? `\n\nTeléfono: ${c.telefono}` : ''}`, fecha: new Date(), desdeWeb: true })
            .catch((err) => req.log.error({ err }, '[web] no se pudo preparar la respuesta'));
        return { success: true };
    });
}
