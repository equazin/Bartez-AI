// Clave privada y certificado digital de la empresa. La clave se genera acá, se
// guarda cifrada y no sale nunca: a ARCA solo va el pedido de certificado (CSR).

import { createCipheriv, createDecipheriv, createHash, generateKeyPairSync, randomBytes, X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import forge from 'node-forge';

function llave(): Buffer {
    const k = (process.env.ARCA_CLAVE_CIFRADO ?? '').trim();
    if (k.length < 32) throw new Error('Falta ARCA_CLAVE_CIFRADO en el servidor (un texto al azar de 32 caracteres o más)');
    return createHash('sha256').update(`arca:${k}`).digest();
}
export const cifradoListo = () => (process.env.ARCA_CLAVE_CIFRADO ?? '').trim().length >= 32;

export function cifrar(texto: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', llave(), iv);
    const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), datos.toString('base64')].join('.');
}

export function descifrar(guardado: string): string {
    const [v, iv, tag, datos] = guardado.split('.');
    if (v !== 'v1' || !iv || !tag || !datos) throw new Error('Dato cifrado con un formato desconocido');
    try {
        const d = createDecipheriv('aes-256-gcm', llave(), Buffer.from(iv, 'base64'));
        d.setAuthTag(Buffer.from(tag, 'base64'));
        return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]).toString('utf8');
    } catch (err) {
        if (/ARCA_CLAVE_CIFRADO/.test((err as Error).message)) throw err;
        throw new Error('No se pudo abrir la clave guardada: ¿cambió ARCA_CLAVE_CIFRADO? Hay que generar un pedido de certificado nuevo.');
    }
}

export function generarPedido(o: { cuit: string; razonSocial: string; alias: string }): { clavePem: string; csrPem: string } {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const clavePem = privateKey.export({ type: 'pkcs1', format: 'pem' }) as string;
    const clave = forge.pki.privateKeyFromPem(clavePem);
    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = forge.pki.setRsaPublicKey(clave.n, clave.e);
    const utf8 = forge.asn1.Type.UTF8 as unknown as forge.asn1.Class;
    csr.setSubject([
        { shortName: 'C', value: 'AR' },
        { shortName: 'O', value: o.razonSocial, valueTagClass: utf8 },
        { shortName: 'CN', value: o.alias, valueTagClass: utf8 },
        { type: '2.5.4.5', value: `CUIT ${o.cuit}` },
    ]);
    csr.sign(clave, forge.md.sha256.create());
    return { clavePem, csrPem: forge.pki.certificationRequestToPem(csr) };
}

export function revisarCertificado(certPem: string, clavePem: string, cuit: string): { ok: true; pem: string; vence: string } | { ok: false; motivo: string } {
    let x: X509Certificate;
    try { x = new X509Certificate(certPem.trim()); } catch { return { ok: false, motivo: 'El archivo no es un certificado válido (tiene que ser el .crt que da ARCA)' }; }
    const publica = createPublicKey(createPrivateKey(clavePem)).export({ type: 'spki', format: 'der' }) as Buffer;
    if (!publica.equals(x.publicKey.export({ type: 'spki', format: 'der' }) as Buffer)) return { ok: false, motivo: 'Este certificado no corresponde al último pedido que se generó acá' };
    const del = /CUIT\s*(\d{11})/.exec(x.subject)?.[1];
    if (del && del !== cuit) return { ok: false, motivo: `El certificado es del CUIT ${del}, no del ${cuit}` };
    const vence = new Date(x.validTo);
    if (vence.getTime() <= Date.now()) return { ok: false, motivo: `El certificado venció el ${vence.toLocaleDateString('es-AR')}` };
    return { ok: true, pem: x.toString(), vence: vence.toISOString() };
}

// Firma CMS (PKCS#7) del pedido de acceso, en base64, como la espera el WSAA.
export function firmarCms(contenido: string, certPem: string, clavePem: string): string {
    const p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(contenido, 'utf8');
    const cert = forge.pki.certificateFromPem(certPem);
    p7.addCertificate(cert);
    p7.addSigner({
        key: forge.pki.privateKeyFromPem(clavePem), certificate: cert, digestAlgorithm: forge.pki.oids.sha256!,
        authenticatedAttributes: [
            { type: forge.pki.oids.contentType!, value: forge.pki.oids.data! },
            { type: forge.pki.oids.messageDigest! },
            { type: forge.pki.oids.signingTime!, value: new Date() as unknown as string },
        ],
    });
    p7.sign();
    return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}
