// PDF de una factura o nota de crédito electrónica, con los datos que tiene que
// llevar impresos: letra y código, datos fiscales de las dos partes, CAE y QR.

import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { E } from '../config/perfil.js';
import type { RGB } from '../config/perfiles/tipos.js';
import { CONDICIONES, cuitConGuiones, DOC, numeroCbte, pesos } from '../arca/calculo.js';
import type { DatosFiscales } from '../arca/config.js';
import type { Factura } from '../arca/facturas.js';

const { oscuro: OSCURO } = E.colores;
const TEXTO: RGB = [30, 30, 30];
const GRIS: RGB = [95, 100, 108];
const LINEA: RGB = [205, 210, 216];
const ROJO: RGB = [200, 40, 45];

const fecha = (f: string | null) => (f ?? '').slice(0, 10).split('-').reverse().join('/');
const n2 = (n: number) => n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TIPO_DOC: Record<number, string> = { [DOC.CUIT]: 'CUIT', [DOC.DNI]: 'DNI', [DOC.SIN_IDENTIFICAR]: 'Doc.' };

// Contenido del QR según la especificación de ARCA.
export function urlQr(f: Factura, cuit: string): string {
    const datos = {
        ver: 1, fecha: f.fecha, cuit: Number(cuit), ptoVta: f.punto_venta, tipoCmp: f.cbte_tipo, nroCmp: f.numero, importe: f.total, moneda: 'PES', ctz: 1,
        ...(f.doc_tipo === DOC.SIN_IDENTIFICAR ? {} : { tipoDocRec: f.doc_tipo, nroDocRec: Number(f.doc_nro) }), tipoCodAut: 'E', codAut: Number(f.cae),
    };
    return `https://www.arca.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

let logoCache: string | null = null;
const logo = () => (logoCache ??= `data:image/png;base64,${readFileSync(new URL(`../../assets/${E.logo.archivo}`, import.meta.url)).toString('base64')}`);

export async function generarFacturaPdf(f: Factura, actual: DatosFiscales): Promise<{ pdf: Buffer; archivo: string }> {
    const emisor = f.emisor ?? actual;
    const autorizada = f.estado === 'autorizada';
    const prueba = f.ambiente === 'homologacion';
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 14, C = W / 2;
    const titulo = f.es_nota_credito ? 'NOTA DE CRÉDITO' : 'FACTURA';
    const PIE = 52; // alto reservado para totales de cierre, QR y CAE

    const encabezado = () => {
        doc.setDrawColor(...LINEA).setLineWidth(0.3).rect(M, 12, W - 2 * M, 44);
        doc.line(C, 28, C, 56);
        doc.setFillColor(255, 255, 255).rect(C - 8, 12, 16, 16, 'FD');
        doc.setFont('helvetica', 'bold').setFontSize(24).setTextColor(...TEXTO).text(f.clase, C, 21, { align: 'center' });
        doc.setFontSize(7).text(`COD. ${String(f.cbte_tipo).padStart(2, '0')}`, C, 26, { align: 'center' });

        doc.addImage(logo(), 'PNG', M + 4, 15, E.logo.ancho, E.logo.alto);
        doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...TEXTO).text(emisor.razon_social, M + 4, 39);
        doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIS);
        doc.text((doc.splitTextToSize(emisor.domicilio || E.empresa.direccion, C - M - 10) as string[]).slice(0, 2), M + 4, 43.5);
        doc.text('IVA Responsable Inscripto', M + 4, 52);

        const x = C + 12;
        doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(...OSCURO).text(titulo, x, 20);
        doc.setFontSize(10.5).setTextColor(...TEXTO).text(f.numero ? `N° ${numeroCbte(f.punto_venta, f.numero)}` : 'Sin emitir', x, 27);
        doc.setFont('helvetica', 'normal').setFontSize(8.5);
        [`Fecha de emisión: ${fecha(f.fecha ?? f.creado_en)}`, `CUIT: ${cuitConGuiones(emisor.cuit)}`, `Ingresos Brutos: ${emisor.iibb || '—'}`, `Inicio de actividades: ${fecha(emisor.inicio_actividades) || '—'}`]
            .forEach((t, i) => doc.text(t, x, 35 + i * 5));
    };
    encabezado();

    // ---- Cliente ----
    const cond = CONDICIONES[f.condicion_iva];
    let y = 63;
    const izq = [`Cliente: ${f.razon_social}`, `Domicilio: ${f.domicilio || '—'}`].flatMap((t) => doc.splitTextToSize(t, 108) as string[]);
    const der = [`${TIPO_DOC[f.doc_tipo] ?? 'Doc.'}: ${f.doc_tipo === DOC.CUIT ? cuitConGuiones(f.doc_nro) : f.doc_tipo === DOC.SIN_IDENTIFICAR ? '—' : f.doc_nro}`, `Condición de IVA: ${cond.texto}`];
    const venta = [`Condición de venta: ${f.condicion_venta || 'Contado'}`, !f.es_nota_credito && f.vence_pago ? `Vencimiento del pago: ${fecha(f.vence_pago)}` : null, f.concepto !== 1 ? `Período facturado: ${fecha(f.serv_desde)} al ${fecha(f.serv_hasta)}` : null].filter(Boolean) as string[];
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...TEXTO);
    izq.forEach((t, i) => doc.text(t, M + 4, y + i * 4.8));
    der.forEach((t, i) => doc.text(t, 134, y + i * 4.8));
    y += Math.max(izq.length, der.length) * 4.8 + 1;
    doc.setTextColor(...GRIS).setFontSize(8.5).text(venta.join('     '), M + 4, y);
    y += 3.5;
    doc.setDrawColor(...LINEA).rect(M, 58, W - 2 * M, y - 58);
    y += 4;

    // ---- Renglones: en la A van netos con el IVA discriminado; en la B, con IVA ----
    const A = f.clase === 'A';
    autoTable(doc, {
        startY: y, margin: { left: M, right: M, top: 62, bottom: 22 },
        head: [A ? ['Cant.', 'Descripción', 'Unitario s/IVA', 'IVA', 'Subtotal s/IVA', 'Subtotal c/IVA'] : ['Cant.', 'Descripción', 'Unitario', 'Subtotal']],
        body: f.renglones.map((r) => (A
            ? [r.cantidad.toLocaleString('es-AR'), r.descripcion, n2(r.unitario), `${r.iva.toLocaleString('es-AR')}%`, n2(r.subtotal), n2(r.subtotal_final)]
            : [r.cantidad.toLocaleString('es-AR'), r.descripcion, n2(r.subtotal_final / r.cantidad), n2(r.subtotal_final)])),
        theme: 'plain',
        styles: { font: 'helvetica', fontSize: 8.8, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }, textColor: TEXTO, lineColor: LINEA, lineWidth: { bottom: 0.15 } },
        headStyles: { textColor: OSCURO, fontStyle: 'bold', lineWidth: { bottom: 0.5 }, lineColor: OSCURO },
        columnStyles: A
            ? { 0: { cellWidth: 14, halign: 'right' }, 2: { cellWidth: 28, halign: 'right' }, 3: { cellWidth: 14, halign: 'right' }, 4: { cellWidth: 30, halign: 'right' }, 5: { cellWidth: 30, halign: 'right' } }
            : { 0: { cellWidth: 16, halign: 'right' }, 2: { cellWidth: 34, halign: 'right' }, 3: { cellWidth: 36, halign: 'right' } },
        didParseCell: (d) => { if (d.section === 'head' && d.column.index !== 1) d.cell.styles.halign = 'right'; },
        didDrawPage: (d) => { if (d.pageNumber > 1) encabezado(); },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

    // ---- Totales ----
    const totales: Array<[string, number]> = A ? [['Neto gravado', f.neto], ...f.alicuotas.map((a): [string, number] => [`IVA ${a.iva.toLocaleString('es-AR')}%`, a.importe]), ['Otros tributos', 0]] : [];
    const leyendas = [
        f.observaciones,
        f.moneda_origen === 'USD' && f.tipo_cambio ? `Precios en dólares convertidos a ${pesos(f.tipo_cambio)} por dólar (equivale a US$ ${n2(f.total / f.tipo_cambio)}).` : null,
        // RG 5003: factura A a un monotributista.
        A && (f.condicion_iva === 'monotributista' || f.condicion_iva === 'monotributo_social') ? 'El crédito fiscal discriminado en el presente comprobante, sólo podrá ser computado a efectos del Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley N° 27.618.' : null,
    ].filter(Boolean) as string[];
    doc.setFont('helvetica', 'normal').setFontSize(8.2);
    const notas = leyendas.flatMap((t) => [...(doc.splitTextToSize(t, 96) as string[]), '']);
    const alto = Math.max(totales.length * 5 + 11, notas.length * 3.8);
    if (y + alto > H - PIE) { doc.addPage(); encabezado(); y = 64; }
    doc.setTextColor(...GRIS).text(notas, M, y + 3);
    let yt = y + 3;
    doc.setFontSize(9.5).setTextColor(...TEXTO);
    for (const [t, v] of totales) { doc.text(t, W - M - 42, yt, { align: 'right' }); doc.text(pesos(v), W - M - 2, yt, { align: 'right' }); yt += 5; }
    doc.setFillColor(...OSCURO).rect(W - M - 86, yt - 1, 86, 9, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(255, 255, 255).text('TOTAL', W - M - 82, yt + 5.1);
    doc.text(pesos(f.total), W - M - 3, yt + 5.1, { align: 'right' });

    // ---- Cierre: QR, transparencia fiscal y CAE ----
    const yp = H - PIE + 6;
    doc.setDrawColor(...LINEA).line(M, yp - 3, W - M, yp - 3);
    let xt = M;
    if (autorizada) {
        const qr = QRCode.create(urlQr(f, emisor.cuit), { errorCorrectionLevel: 'M' }).modules;
        const lado = 30, paso = lado / qr.size;
        doc.setFillColor(0, 0, 0);
        for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++) if (qr.get(r, c)) doc.rect(M + c * paso, yp + r * paso, paso + 0.02, paso + 0.02, 'F');
        xt = M + lado + 5;
    }
    if (f.clase === 'B') {
        // Ley 27.743 (RG 5614): el consumidor ve cuánto IVA está pagando.
        doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...TEXTO).text('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)', xt, yp + 4);
        doc.setFont('helvetica', 'normal').text(`IVA Contenido: ${pesos(f.iva)}`, xt, yp + 9);
        doc.text(`Otros Impuestos Nacionales Indirectos: ${pesos(0)}`, xt, yp + 13.5);
    }
    if (autorizada) {
        doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...TEXTO).text(`CAE N° ${f.cae}`, W - M, yp + 21, { align: 'right' });
        doc.setFont('helvetica', 'normal').setFontSize(9).text(`Vencimiento del CAE: ${fecha(f.cae_vto)}`, W - M, yp + 26, { align: 'right' });
        doc.setFontSize(8).setTextColor(...GRIS).text('Comprobante autorizado', W - M, yp + 30, { align: 'right' });
    }

    const paginas = doc.getNumberOfPages();
    const sello = !autorizada ? 'BORRADOR' : prueba ? 'PRUEBA' : null;
    for (let i = 1; i <= paginas; i++) {
        doc.setPage(i);
        if (sello) {
            doc.saveGraphicsState();
            doc.setGState(new (doc as unknown as { GState: new (o: { opacity: number }) => unknown }).GState({ opacity: 0.09 }) as never);
            doc.setFont('helvetica', 'bold').setFontSize(80).setTextColor(...ROJO).text(sello, C, H / 2 + 25, { align: 'center', angle: 35 });
            doc.restoreGraphicsState();
            doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...ROJO).text(autorizada ? 'COMPROBANTE DE PRUEBA, SIN VALIDEZ FISCAL' : 'DOCUMENTO NO VÁLIDO COMO FACTURA', C, H - 11, { align: 'center' });
        }
        doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...GRIS).text(`Página ${i} de ${paginas}`, W - M, H - 7, { align: 'right' });
    }
    const cliente = f.razon_social.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'cliente';
    const base = `${f.es_nota_credito ? 'Nota_credito' : 'Factura'}_${f.clase}_${f.numero ? numeroCbte(f.punto_venta, f.numero) : 'borrador'}`;
    return { pdf: Buffer.from(doc.output('arraybuffer')), archivo: `${base}_${cliente}.pdf` };
}
