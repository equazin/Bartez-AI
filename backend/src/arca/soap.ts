// Llamadas SOAP a ARCA. Lo importante es saber, cuando algo falla, si el pedido
// pudo haber llegado o no: de eso depende si se puede reintentar una factura.

import http from 'node:http';
import https from 'node:https';

export class ErrorRed extends Error {
    // llego = el pedido pudo haber llegado a ARCA (no se sabe qué hizo con él).
    constructor(mensaje: string, public readonly llego: boolean) { super(mensaje); }
}

function llamar(url: string, accion: string, cuerpo: string, ms: number, ciphers?: string): Promise<{ estado: number; texto: string }> {
    return new Promise((ok, mal) => {
        const u = new URL(url);
        let conectado = false;
        const req = (u.protocol === 'http:' ? http : https).request(u, {
            method: 'POST', agent: false, ...(ciphers ? { ciphers } : {}),
            headers: { 'content-type': 'text/xml; charset=utf-8', soapaction: `"${accion}"`, 'content-length': Buffer.byteLength(cuerpo) },
        }, (res) => {
            const partes: Buffer[] = [];
            res.on('data', (d: Buffer) => partes.push(d));
            res.on('end', () => { clearTimeout(reloj); ok({ estado: res.statusCode ?? 0, texto: Buffer.concat(partes).toString('utf8') }); });
            res.on('error', (e) => { clearTimeout(reloj); mal(new ErrorRed(`se cortó la respuesta (${e.message})`, true)); });
        });
        const reloj = setTimeout(() => req.destroy(new Error(`no respondió en ${Math.round(ms / 1000)} segundos`)), ms);
        req.on('socket', (s) => s.once(u.protocol === 'http:' ? 'connect' : 'secureConnect', () => { conectado = true; }));
        req.on('error', (e: NodeJS.ErrnoException) => {
            clearTimeout(reloj);
            const err = new ErrorRed(e.message, conectado);
            (err as ErrorRed & { code?: string }).code = e.code;
            mal(err);
        });
        req.end(cuerpo);
    });
}

export async function soap(url: string, accion: string, cuerpo: string, ms = 45_000): Promise<string> {
    const sobre = `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;
    let r: { estado: number; texto: string };
    try {
        r = await llamar(url, accion, sobre, ms);
    } catch (err) {
        // Algunos servidores de ARCA negocian claves cortas que OpenSSL 3 rechaza.
        // El saludo falló antes de mandar nada, así que se puede repetir.
        if (err instanceof ErrorRed && !err.llego && /dh key too small|DH_KEY_TOO_SMALL|handshake failure/i.test(err.message)) {
            r = await llamar(url, accion, sobre, ms, 'DEFAULT@SECLEVEL=1');
        } else throw err;
    }
    // Un "fault" llega con HTTP 500 y cuerpo XML: lo interpreta quien llamó.
    if (!/<[^>]*Envelope/i.test(r.texto)) throw new ErrorRed(`ARCA contestó HTTP ${r.estado} sin datos`, true);
    return r.texto;
}
