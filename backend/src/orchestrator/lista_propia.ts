// Lista de precios propia (empresas que fabrican lo que venden). Se carga con una
// planilla: el panel la da armada con cada producto y envase, y solo hay que
// completar precio, IVA y stock. Nada se cotiza sin precio ni sin IVA.

import { supabase } from '../connectors/supabase.js';
import { E } from '../config/perfil.js';
import { buscarProducto, litrosNecesarios, mejorCombinacion, presentacionDeSku, skuDe, type Combinacion } from './dosis.js';
import { tipoDeCambio } from './catalogo_proveedores.js';
import type { ItemCatalogo } from '../connectors/proveedores/tipos.js';

export const listaPropia = !E.proveedoresPorApi;
export const IVA_VALIDOS = [0, 2.5, 5, 10.5, 21, 27];

const r2 = (n: number) => Math.round(n * 100) / 100;

export function plantillaCsv(): string {
    const filas = E.productos.flatMap((p) => (p.envases_l.length ? p.envases_l : ['']).map((l) => [p.nombre, l, '', 'USD', '', '']));
    const celda = (v: unknown) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    return `\uFEFF${[['producto', 'envase_litros', 'precio_sin_iva', 'moneda', 'iva', 'stock'], ...filas].map((f) => f.map(celda).join(';')).join('\r\n')}\r\n`;
}

// "1.234,56", "1234.56", "1.234" (miles) y "12,5".
export function numeroAr(v: string | undefined): number | null {
    const s = (v ?? '').replace(/[^\d,.-]/g, '');
    if (!s) return null;
    const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s);
    return Number.isFinite(n) ? n : null;
}

// Filas de la planilla → artículos. Devuelve también qué no se pudo cargar y por qué.
export function leerListaPropia(filas: Array<Record<string, string>>, monedaDefault: 'USD' | 'ARS'): { items: ItemCatalogo[]; avisos: string[] } {
    const items: ItemCatalogo[] = [];
    const avisos: string[] = [];
    filas.forEach((f, i) => {
        const donde = `Fila ${i + 2}`;
        const nombre = (f.producto ?? f.descripcion ?? f.nombre ?? '').trim();
        const precioTexto = f.precio_sin_iva ?? f.precio ?? '';
        const precio = numeroAr(precioTexto);
        if (!nombre || !precioTexto.trim()) return; // renglón sin completar
        const producto = buscarProducto(nombre);
        if (!producto) { avisos.push(`${donde}: no conozco el producto "${nombre}".`); return; }
        const litros = numeroAr(f.envase_litros ?? f.envase ?? f.litros);
        if (!litros || litros <= 0) { avisos.push(`${donde} (${producto.nombre}): falta el envase en litros.`); return; }
        if (!precio || precio <= 0) { avisos.push(`${donde} (${producto.nombre} ${litros} L): el precio "${precioTexto}" no es válido.`); return; }
        const iva = numeroAr(f.iva ?? f.iva_pct);
        if (iva == null || !IVA_VALIDOS.includes(iva)) { avisos.push(`${donde} (${producto.nombre} ${litros} L): falta el IVA o no es una alícuota válida (${IVA_VALIDOS.map((x) => String(x).replace('.', ',')).join(', ')}).`); return; }
        const m = (f.moneda ?? '').trim().toUpperCase();
        const moneda = /ARS|PESO|^\$$/.test(m) ? 'ARS' : /USD|U\$S|US\$|DOLAR|DÓLAR/.test(m) ? 'USD' : monedaDefault;
        items.push({
            sku: skuDe(producto, litros), descripcion: `${producto.nombre} x ${String(litros).replace('.', ',')} L`,
            marca: E.corto, categoria: producto.familia, precio, moneda, iva_pct: iva, stock: numeroAr(f.stock), raw: f,
        });
    });
    return { items, avisos };
}

interface FilaLista { id: number; sku: string; descripcion: string; precio: number | string | null; moneda: string; iva_pct: number | string | null; stock: number | null }

export interface EnvasesCalculados {
    producto: string;
    ok: boolean;
    falta?: string;             // dato que hay que pedirle al cliente
    cuenta?: string;            // "300 ha × 1.000 cc/ha"
    litros?: number;
    litros_con_dosis_maxima?: number;
    llevar?: Array<{ catalogo_id: number; descripcion: string; cantidad: number; precio_unitario_usd: number; iva_pct: number; stock: number | null }>;
    alternativa?: Array<{ catalogo_id: number; descripcion: string; cantidad: number }>;
    litros_a_llevar?: number;
    sobran_l?: number;
    total_sin_iva_usd?: number;
    avisos: string[];
}

export async function calcularEnvases(e: { producto: string; hectareas?: number; dosis_cc_ha?: number; agua_l_ha?: number; aplicaciones?: number; litros?: number }): Promise<EnvasesCalculados> {
    const producto = buscarProducto(e.producto);
    if (!producto) return { producto: e.producto, ok: false, falta: `No hay un producto llamado "${e.producto}". Los que hay: ${E.productos.map((p) => p.nombre).join(', ')}.`, avisos: [] };
    const n = litrosNecesarios({ ...e, producto });
    if (!n.ok) return { producto: producto.nombre, ok: false, falta: `Falta saber ${n.falta}.`, avisos: [] };
    const base = { producto: producto.nombre, cuenta: n.cuenta, litros: n.litros, ...(n.litros_maximo ? { litros_con_dosis_maxima: n.litros_maximo } : {}) };

    const { data, error } = await supabase.from('catalogo_proveedores').select('id, sku, descripcion, precio, moneda, iva_pct, stock').like('sku', `${producto.slug}-%`);
    if (error) throw new Error(error.message);
    const filas = ((data ?? []) as FilaLista[]).filter((f) => presentacionDeSku(f.sku)?.producto.slug === producto.slug && Number(f.precio) > 0 && f.iva_pct != null);
    if (filas.length === 0) return { ...base, ok: false, falta: `${producto.nombre} no tiene precio cargado en la lista.`, avisos: n.avisos };

    const tc = filas.some((f) => f.moneda === 'ARS') ? (await tipoDeCambio()).valor : 1;
    const usd = (f: FilaLista) => (f.moneda === 'ARS' ? Number(f.precio) / tc : Number(f.precio));
    const opciones = filas.map((f) => ({ catalogo_id: f.id, litros: presentacionDeSku(f.sku)!.litros, precio: usd(f) }));
    const mejor = mejorCombinacion(n.litros, opciones)!;
    const otra = filas.length > 1
        ? mejorCombinacion(n.litros, opciones.filter((o) => o.catalogo_id !== mejor.envases[0]!.catalogo_id))
        : null;
    const fila = (id: number) => filas.find((f) => f.id === id)!;
    const listar = (c: Combinacion) => c.envases.map((x) => ({ catalogo_id: x.catalogo_id, descripcion: fila(x.catalogo_id).descripcion, cantidad: x.cantidad }));
    const avisos = [...n.avisos];
    for (const x of mejor.envases) {
        const f = fila(x.catalogo_id);
        if (f.stock != null && f.stock < x.cantidad) avisos.push(`${f.descripcion}: hay ${f.stock} en stock y se necesitan ${x.cantidad}.`);
    }
    return {
        ...base, ok: true, avisos,
        llevar: listar(mejor).map((x) => { const f = fila(x.catalogo_id); return { ...x, precio_unitario_usd: r2(usd(f)), iva_pct: Number(f.iva_pct), stock: f.stock }; }),
        litros_a_llevar: mejor.litros, sobran_l: mejor.sobra, total_sin_iva_usd: mejor.precio,
        ...(otra ? { alternativa: listar(otra) } : {}),
    };
}

export const HERRAMIENTA_ENVASES = {
    name: 'calcular_envases',
    description: 'Calcula cuántos litros y qué envases de un producto propio hacen falta para una superficie, con la dosis de la ficha y los precios de la lista. Devuelve los envases a llevar (catalogo_id y cantidad), otra combinación posible y la cuenta hecha. Si falta un dato, dice cuál.',
    input_schema: {
        type: 'object' as const,
        properties: {
            producto: { type: 'string', description: 'Nombre del producto, ej. "BioFungi"' },
            hectareas: { type: 'number' },
            dosis_cc_ha: { type: 'number', description: 'Solo si el cliente dijo una dosis. En cc por hectárea (1 L/ha = 1000).' },
            agua_l_ha: { type: 'number', description: 'Litros de agua por hectárea. Hace falta en los productos que van en % v/v.' },
            aplicaciones: { type: 'number', description: 'Cantidad de aplicaciones, si dijo más de una' },
            litros: { type: 'number', description: 'Si pidió directamente litros en vez de hectáreas' },
        },
        required: ['producto'],
    },
};
