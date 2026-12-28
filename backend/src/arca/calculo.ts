// Reglas y cuentas de una factura electrónica (sin red ni base): clase según el
// cliente, documento del receptor, IVA por alícuota y totales. Los importes van
// siempre en pesos; si el precio está en dólares se convierte acá.

export type Clase = 'A' | 'B';

// Códigos de ARCA para la condición de IVA del receptor.
export const CONDICIONES = {
    responsable_inscripto: { id: 1, texto: 'Responsable Inscripto', clase: 'A' },
    monotributista: { id: 6, texto: 'Responsable Monotributo', clase: 'A' },
    monotributo_social: { id: 13, texto: 'Monotributista Social', clase: 'A' },
    exento: { id: 4, texto: 'IVA Sujeto Exento', clase: 'B' },
    consumidor_final: { id: 5, texto: 'Consumidor Final', clase: 'B' },
    no_alcanzado: { id: 15, texto: 'IVA No Alcanzado', clase: 'B' },
} as const satisfies Record<string, { id: number; texto: string; clase: Clase }>;
export type Condicion = keyof typeof CONDICIONES;
export const esCondicion = (v: unknown): v is Condicion => typeof v === 'string' && Object.hasOwn(CONDICIONES, v);

// Id de alícuota de ARCA por porcentaje.
export const ALICUOTA_ID: Record<string, number> = { '2.5': 9, '5': 8, '10.5': 4, '21': 5, '27': 6 };
export const ALICUOTAS = Object.keys(ALICUOTA_ID).map(Number).sort((a, b) => a - b);

export const TIPO_CBTE = { factura: { A: 1, B: 6 }, nota_credito: { A: 3, B: 8 } } as const;
export const DOC = { CUIT: 80, DNI: 96, SIN_IDENTIFICAR: 99 } as const;

// Redondeo a centavos sin los errores de los decimales binarios (1.005 → 1.01).
export const r2 = (n: number) => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toFixed(6))) / 100;

const soloDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

export function cuitValido(v: unknown): string | null {
    const c = soloDigitos(v);
    if (c.length !== 11) return null;
    const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
    const resto = pesos.reduce((s, p, i) => s + p * Number(c[i]), 0) % 11;
    const dv = resto === 0 ? 0 : 11 - resto;
    return dv === Number(c[10]) ? c : null;
}

export const cuitConGuiones = (c: string) => (c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c);

// Documento del receptor. A un consumidor final se le puede vender sin
// identificarlo hasta el tope vigente; al resto siempre se le pide el CUIT.
export function documentoReceptor(condicion: Condicion, documento: string | null | undefined, total: number, tope: number): { ok: true; tipo: number; nro: string } | { ok: false; motivo: string } {
    const d = soloDigitos(documento);
    if (d) {
        const cuit = cuitValido(d);
        if (cuit) return { ok: true, tipo: DOC.CUIT, nro: cuit };
        if (condicion === 'consumidor_final' && (d.length === 7 || d.length === 8)) return { ok: true, tipo: DOC.DNI, nro: d };
        return { ok: false, motivo: `El ${condicion === 'consumidor_final' ? 'DNI o CUIT' : 'CUIT'} "${documento}" no es válido` };
    }
    if (condicion !== 'consumidor_final') return { ok: false, motivo: `Falta el CUIT del cliente (${CONDICIONES[condicion].texto})` };
    if (total >= tope) return { ok: false, motivo: `Desde ${pesos(tope)} hay que identificar al consumidor final con su DNI o CUIT` };
    return { ok: true, tipo: DOC.SIN_IDENTIFICAR, nro: '0' };
}

export const pesos = (n: number) => `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface RenglonPedido { codigo?: string | null; descripcion: string; cantidad: number; precio: number; iva: number }

export interface Renglon {
    codigo: string | null;
    descripcion: string;
    cantidad: number;
    iva: number;            // alícuota, en %
    unitario: number;       // neto, en pesos
    subtotal: number;       // neto, en pesos
    subtotal_final: number; // con IVA, en pesos
}

export interface Alicuota { iva: number; id: number; base: number; importe: number }

export interface Calculo { renglones: Renglon[]; alicuotas: Alicuota[]; neto: number; iva: number; total: number }

// Reparte un total entre partes sin perder centavos: la diferencia va a la mayor.
function ajustar(partes: number[], total: number): number[] {
    const dif = r2(total - partes.reduce((s, x) => s + x, 0));
    if (!dif || !partes.length) return partes;
    const mayor = partes.indexOf(Math.max(...partes));
    return partes.map((x, i) => (i === mayor ? r2(x + dif) : x));
}

// Con precios netos, el IVA sale de la base sumada. Con precios finales, el
// total que se cobró se respeta al centavo y el neto se despeja.
export function calcular(pedido: RenglonPedido[], o: { conIva: boolean; tipoCambio?: number | null }): Calculo {
    if (!pedido.length) throw new Error('La factura no tiene renglones');
    const tc = o.tipoCambio ?? 1;
    if (!(tc > 0)) throw new Error('El tipo de cambio no es válido');
    for (const p of pedido) {
        if (!p.descripcion.trim()) throw new Error('Hay un renglón sin descripción');
        if (!(p.cantidad > 0) || !Number.isFinite(p.cantidad)) throw new Error(`"${p.descripcion}": la cantidad tiene que ser mayor a cero`);
        if (!(p.precio > 0) || !Number.isFinite(p.precio)) throw new Error(`"${p.descripcion}": falta el precio`);
        if (!ALICUOTA_ID[String(p.iva)]) throw new Error(`"${p.descripcion}": IVA ${p.iva}% no se puede facturar desde acá (alícuotas: ${ALICUOTAS.join(', ')})`);
    }
    const importes = pedido.map((p) => r2(p.cantidad * p.precio * tc));
    if (importes.some((x) => x <= 0)) throw new Error('Hay un renglón que da menos de un centavo');

    const renglones: Renglon[] = new Array(pedido.length);
    const alicuotas: Alicuota[] = [];
    for (const iva of [...new Set(pedido.map((p) => p.iva))].sort((a, b) => a - b)) {
        const idx = pedido.map((_, i) => i).filter((i) => pedido[i]!.iva === iva);
        const suma = r2(idx.reduce((s, i) => s + importes[i]!, 0));
        const base = o.conIva ? r2(suma / (1 + iva / 100)) : suma;
        const importe = o.conIva ? r2(suma - base) : r2((base * iva) / 100);
        const netos = o.conIva ? ajustar(idx.map((i) => r2(importes[i]! / (1 + iva / 100))), base) : idx.map((i) => importes[i]!);
        const finales = o.conIva ? idx.map((i) => importes[i]!) : ajustar(netos.map((n) => r2(n * (1 + iva / 100))), r2(base + importe));
        idx.forEach((i, k) => {
            const p = pedido[i]!;
            renglones[i] = {
                codigo: p.codigo?.trim() || null, descripcion: p.descripcion.trim(), cantidad: p.cantidad, iva,
                unitario: r2(netos[k]! / p.cantidad), subtotal: netos[k]!, subtotal_final: finales[k]!,
            };
        });
        alicuotas.push({ iva, id: ALICUOTA_ID[String(iva)]!, base, importe });
    }
    const neto = r2(alicuotas.reduce((s, a) => s + a.base, 0));
    const ivaTotal = r2(alicuotas.reduce((s, a) => s + a.importe, 0));
    return { renglones, alicuotas, neto, iva: ivaTotal, total: r2(neto + ivaTotal) };
}

export const numeroCbte = (pv: number, n: number) => `${String(pv).padStart(5, '0')}-${String(n).padStart(8, '0')}`;

// Hoy en Argentina, AAAA-MM-DD.
export const hoyAr = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
