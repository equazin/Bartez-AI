import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { calcular, cuitValido, documentoReceptor, r2 } from '../src/arca/calculo.js';
import { xmlSolicitud } from '../src/arca/wsfe.js';
import { buscar, leerXml, texto } from '../src/arca/xml.js';

process.env.ARCA_CLAVE_CIFRADO = 'clave-de-prueba-de-mas-de-32-caracteres';
const { cifrar, descifrar, firmarCms, generarPedido, revisarCertificado } = await import('../src/arca/certificado.js');

test('CUIT: dígito verificador', () => {
    assert.equal(cuitValido('30-71482180-2'), '30714821802');
    assert.equal(cuitValido('30-71482180-3'), null);
    assert.equal(cuitValido('123'), null);
});

test('precios sin IVA: el IVA sale de la base sumada', () => {
    const c = calcular([{ descripcion: 'a', cantidad: 3, precio: 33.33, iva: 21 }, { descripcion: 'b', cantidad: 1, precio: 0.05, iva: 21 }, { descripcion: 'c', cantidad: 2, precio: 100, iva: 10.5 }], { conIva: false });
    assert.deepEqual(c.alicuotas, [{ iva: 10.5, id: 4, base: 200, importe: 21 }, { iva: 21, id: 5, base: 100.04, importe: 21.01 }]);
    assert.equal(c.total, 342.05);
    assert.equal(r2(c.renglones.reduce((s, r) => s + r.subtotal_final, 0)), c.total);
});

test('precios con IVA: el total cobrado se respeta al centavo', () => {
    const c = calcular([{ descripcion: 'a', cantidad: 1, precio: 1000, iva: 21 }, { descripcion: 'b', cantidad: 3, precio: 333.33, iva: 21 }], { conIva: true });
    assert.equal(c.total, 1999.99);
    assert.equal(r2(c.neto + c.iva), c.total);
    assert.equal(r2(c.renglones.reduce((s, r) => s + r.subtotal, 0)), c.neto);
});

test('mil facturas al azar cierran y quedan dentro de la tolerancia de ARCA', () => {
    let s = 7; const azar = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1000; i++) {
        const c = calcular(Array.from({ length: 1 + Math.floor(azar() * 6) }, () => ({ descripcion: 'x', cantidad: 1 + Math.floor(azar() * 40), precio: r2(1 + azar() * 9000), iva: [21, 10.5, 27, 5, 2.5][Math.floor(azar() * 5)]! })), { conIva: azar() > 0.5, tipoCambio: azar() > 0.5 ? r2(1000 + azar() * 900) : null });
        assert.equal(r2(c.neto + c.iva), c.total);
        assert.equal(r2(c.renglones.reduce((t, r) => t + r.subtotal, 0)), c.neto);
        assert.equal(r2(c.renglones.reduce((t, r) => t + r.subtotal_final, 0)), c.total);
        for (const a of c.alicuotas) assert.ok(Math.abs(a.importe - (a.base * a.iva) / 100) <= 0.0101, `${a.base} ${a.iva} ${a.importe}`);
    }
});

test('no se factura sin precio, con cantidad cero ni con una alícuota desconocida', () => {
    for (const mal of [{ precio: 0 }, { cantidad: 0 }, { iva: 0 }, { iva: 19 }, { descripcion: ' ' }]) assert.throws(() => calcular([{ descripcion: 'a', cantidad: 1, precio: 10, iva: 21, ...mal }], { conIva: false }));
});

test('documento del receptor', () => {
    assert.deepEqual(documentoReceptor('consumidor_final', null, 100, 1e7), { ok: true, tipo: 99, nro: '0' });
    assert.equal(documentoReceptor('consumidor_final', null, 1e7, 1e7).ok, false);
    assert.deepEqual(documentoReceptor('consumidor_final', '30.123.456', 100, 1e7), { ok: true, tipo: 96, nro: '30123456' });
    assert.equal(documentoReceptor('responsable_inscripto', null, 100, 1e7).ok, false);
    assert.equal(documentoReceptor('exento', '30123456', 100, 1e7).ok, false);
});

test('XML: escapa lo que se manda y lee lo que vuelve', () => {
    const x = leerXml('<?xml version="1.0"?><s:Envelope xmlns:s="x"><s:Body><R a="1>2"><Msg>Año &amp; &lt;b&gt; &#xF1;</Msg><Vacio/><C><![CDATA[<z>]]></C></R></s:Body></s:Envelope>');
    assert.equal(texto(x, 'Msg'), 'Año & <b> ñ');
    assert.equal(texto(x, 'Vacio'), null);
    assert.equal(texto(buscar(x, 'Body'), 'C'), '<z>');
});

test('solicitud de CAE: orden de campos y nota de crédito asociada', () => {
    const x = xmlSolicitud({ punto_venta: 5, cbte_tipo: 3, numero: 9, fecha: '2026-12-28', concepto: 1, doc_tipo: 80, doc_nro: '30714821802', condicion_iva_id: 1, neto: 100, iva: 21, total: 121, alicuotas: [{ iva: 21, id: 5, base: 100, importe: 21 }], asociado: { tipo: 1, punto_venta: 5, numero: 7, cuit: '30714821802', fecha: '2026-12-01' } });
    const orden = ['Concepto', 'DocTipo', 'DocNro', 'CbteDesde', 'CbteHasta', 'CbteFch', 'ImpTotal', 'ImpTotConc', 'ImpNeto', 'ImpOpEx', 'ImpTrib', 'ImpIVA', 'MonId', 'MonCotiz', 'CondicionIVAReceptorId', 'CbtesAsoc', 'Iva'];
    const lugares = orden.map((t) => x.indexOf(`<ar:${t}>`));
    assert.ok(lugares.every((p, i) => p > 0 && (i === 0 || p > lugares[i - 1]!)), lugares.join());
    assert.match(x, /<ar:CbteFch>20261228<\/ar:CbteFch>/);
});

test('certificado: pedido, revisión, cifrado y firma que openssl acepta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'arca-')); const ruta = (n: string) => join(dir, n);
    const { clavePem, csrPem } = generarPedido({ cuit: '30714821802', razonSocial: 'Bio Productos SRL', alias: 'prueba' });
    writeFileSync(ruta('p.csr'), csrPem); writeFileSync(ruta('k.pem'), clavePem);
    const sujeto = execFileSync('openssl', ['req', '-in', ruta('p.csr'), '-noout', '-subject', '-verify'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    assert.match(sujeto, /CUIT 30714821802/);
    execFileSync('openssl', ['x509', '-req', '-in', ruta('p.csr'), '-signkey', ruta('k.pem'), '-days', '30', '-out', ruta('c.crt')], { stdio: 'ignore' });
    const cert = execFileSync('cat', [ruta('c.crt')], { encoding: 'utf8' });
    assert.equal(revisarCertificado(cert, clavePem, '30714821802').ok, true);
    assert.equal(revisarCertificado(cert, clavePem, '20217744246').ok, false);
    assert.equal(revisarCertificado(cert, generarPedido({ cuit: '30714821802', razonSocial: 'x', alias: 'y' }).clavePem, '30714821802').ok, false);
    const guardada = cifrar(clavePem);
    assert.ok(!guardada.includes('PRIVATE'));
    assert.equal(descifrar(guardada), clavePem);
    writeFileSync(ruta('f.der'), Buffer.from(firmarCms('<hola>ñ</hola>', cert, clavePem), 'base64'));
    assert.equal(execFileSync('openssl', ['cms', '-verify', '-inform', 'DER', '-in', ruta('f.der'), '-noverify', '-binary'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }), '<hola>ñ</hola>');
});
