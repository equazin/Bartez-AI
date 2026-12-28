// De hectáreas a envases. La IA nunca hace esta cuenta: elige el producto y pasa
// la superficie, y este código calcula los litros con la dosis de la ficha y qué
// envases de la lista de precios conviene llevar.

import { E } from '../config/perfil.js';
import type { ProductoPropio } from '../config/perfiles/tipos.js';

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
const normal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ').trim();

// Producto por nombre o slug. Con nombres que son prefijo de otro (BioBoll,
// BioBoll Drone) gana el más largo que coincida entero.
export function buscarProducto(texto: string, productos: ProductoPropio[] = E.productos): ProductoPropio | null {
    const t = normal(texto);
    const exacto = productos.find((p) => normal(p.nombre) === t || normal(p.slug) === t);
    if (exacto) return exacto;
    const pegado = t.replace(/ /g, '');
    return [...productos].sort((a, b) => b.nombre.length - a.nombre.length)
        .find((p) => ` ${t} `.includes(` ${normal(p.nombre)} `) || pegado.includes(normal(p.nombre).replace(/ /g, ''))) ?? null;
}

// SKU de cada presentación: "biofungi-20L". Es lo que une la lista de precios con la ficha.
export const skuDe = (p: ProductoPropio, litros: number) => `${p.slug}-${String(litros).replace('.', ',')}L`;

export function presentacionDeSku(sku: string, productos: ProductoPropio[] = E.productos): { producto: ProductoPropio; litros: number } | null {
    const m = /^(.+)-(\d+(?:[.,]\d+)?)L$/i.exec(sku.trim());
    const producto = m && productos.find((p) => p.slug === m[1]!.toLowerCase());
    const litros = m ? Number(m[2]!.replace(',', '.')) : 0;
    return producto && litros > 0 ? { producto, litros } : null;
}

export interface PedidoDosis {
    producto: ProductoPropio;
    hectareas?: number;
    dosis_cc_ha?: number;   // la que pidió el cliente; sin esto, la mínima de la ficha
    agua_l_ha?: number;     // para los productos en % v/v
    aplicaciones?: number;
    litros?: number;        // si ya pidió litros, no se usa la superficie
}

export type Necesidad =
    | { ok: true; litros: number; litros_maximo: number | null; cuenta: string; avisos: string[] }
    | { ok: false; falta: string };

const pos = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export function litrosNecesarios(p: PedidoDosis): Necesidad {
    const avisos = p.producto.advertencia ? [p.producto.advertencia] : [];
    if (pos(p.litros)) return { ok: true, litros: r2(p.litros), litros_maximo: null, cuenta: `${num(p.litros)} L pedidos`, avisos };
    if (!pos(p.hectareas)) return { ok: false, falta: 'cuántas hectáreas (o cuántos litros) necesita' };
    const veces = pos(p.aplicaciones) ? Math.round(p.aplicaciones) || 1 : 1;
    const porVeces = veces > 1 ? ` × ${veces} aplicaciones` : '';
    const d = p.producto.dosis;

    if (d.base === 'vv') {
        if (!pos(p.agua_l_ha)) return { ok: false, falta: `los litros de agua por hectárea (${p.producto.nombre} se dosifica al ${num(d.pct)} % del volumen de agua)` };
        if (pos(p.dosis_cc_ha)) avisos.push(`La ficha de ${p.producto.nombre} da la dosis en % del agua, no en cc/ha: se usó el ${num(d.pct)} % de la ficha.`);
        return {
            ok: true, litros: r2(p.hectareas * p.agua_l_ha * (d.pct / 100) * veces), litros_maximo: null, avisos,
            cuenta: `${num(p.hectareas)} ha × ${num(p.agua_l_ha)} L de agua/ha × ${num(d.pct)} %${porVeces}`,
        };
    }

    const cc = pos(p.dosis_cc_ha) ? p.dosis_cc_ha : d.min_cc;
    if (cc < d.min_cc || cc > d.max_cc) avisos.push(`${num(cc)} cc/ha está fuera de la ficha (${p.producto.dosis_texto}): lo tiene que confirmar el equipo técnico.`);
    const conDosis = (x: number) => r2((p.hectareas! * x * veces) / 1000);
    const rango = !pos(p.dosis_cc_ha) && d.max_cc > d.min_cc;
    if (rango) avisos.push(`Calculado con la dosis mínima de la ficha (${p.producto.dosis_texto}). Con la máxima serían ${num(conDosis(d.max_cc))} L.`);
    return {
        ok: true, litros: conDosis(cc), litros_maximo: rango ? conDosis(d.max_cc) : null, avisos,
        cuenta: `${num(p.hectareas)} ha × ${num(cc)} cc/ha${porVeces}`,
    };
}

export interface Presentacion { catalogo_id: number; litros: number; precio: number }
export interface Combinacion { envases: Array<{ catalogo_id: number; litros: number; cantidad: number }>; litros: number; sobra: number; precio: number }

// Tope para la cuenta exacta. Por encima se llenan primero envases grandes.
const MAX_LITROS_EXACTO = 5000;

// Envases que cubren los litros al menor precio; a igual precio, los menos posibles.
export function mejorCombinacion(litros: number, opciones: Presentacion[]): Combinacion | null {
    const ops = opciones.filter((o) => o.litros > 0 && o.precio > 0);
    if (!pos(litros) || ops.length === 0) return null;
    // Se trabaja en unidades enteras: litros, o décimas si hay envases fraccionados.
    const escala = ops.every((o) => Number.isInteger(o.litros)) ? 1 : 10;
    const objetivo = Math.ceil(litros * escala - 1e-9);
    const tam = ops.map((o) => Math.max(1, Math.round(o.litros * escala)));
    const cant = new Map<number, number>();
    let resto = objetivo;

    if (objetivo > MAX_LITROS_EXACTO * escala) {
        // El de menor precio por litro cubre el grueso; el final se resuelve exacto.
        const i = ops.map((o, k) => ({ k, x: o.precio / tam[k]! })).sort((a, b) => a.x - b.x || tam[b.k]! - tam[a.k]!)[0]!.k;
        const n = Math.floor((objetivo - (MAX_LITROS_EXACTO * escala) / 2) / tam[i]!);
        cant.set(i, n);
        resto = objetivo - n * tam[i]!;
    }

    const costo = new Array<number>(resto + 1).fill(Infinity);
    const envases = new Array<number>(resto + 1).fill(0);
    const usado = new Array<number>(resto + 1).fill(-1);
    costo[0] = 0;
    for (let v = 1; v <= resto; v++) {
        for (let i = 0; i < ops.length; i++) {
            const antes = Math.max(0, v - tam[i]!);
            const c = costo[antes]! + ops[i]!.precio;
            const e = envases[antes]! + 1;
            if (c < costo[v]! - 1e-6 || (Math.abs(c - costo[v]!) <= 1e-6 && e < envases[v]!)) { costo[v] = c; envases[v] = e; usado[v] = i; }
        }
    }
    for (let v = resto; v > 0;) { const i = usado[v]!; cant.set(i, (cant.get(i) ?? 0) + 1); v = Math.max(0, v - tam[i]!); }

    const lista = [...cant].filter(([, n]) => n > 0).map(([i, n]) => ({ catalogo_id: ops[i]!.catalogo_id, litros: ops[i]!.litros, cantidad: n, precio: ops[i]!.precio }))
        .sort((a, b) => b.litros - a.litros);
    const total = lista.reduce((s, x) => s + x.litros * x.cantidad, 0);
    return {
        envases: lista.map(({ catalogo_id, litros: l, cantidad }) => ({ catalogo_id, litros: l, cantidad })),
        litros: r2(total), sobra: r2(total - litros), precio: r2(lista.reduce((s, x) => s + x.precio * x.cantidad, 0)),
    };
}
