import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bioproductos } from '../src/config/perfiles/bioproductos.js';
import { buscarProducto, litrosNecesarios, mejorCombinacion, presentacionDeSku, skuDe } from '../src/orchestrator/dosis.js';

const P = bioproductos.productos;
const p = (n: string) => { const x = buscarProducto(n, P); assert.ok(x, n); return x; };

test('encuentra cada producto por su nombre, también los que se parecen', () => {
    for (const x of P) { assert.equal(p(x.nombre).slug, x.slug); assert.equal(p(x.slug).slug, x.slug); }
    assert.equal(p('BioBoll').nombre, 'BioBoll');
    assert.equal(p('BioBoll+ x 5 L').nombre, 'BioBoll+');
    assert.equal(p('bio boll drone').nombre, 'BioBoll Drone');
    assert.equal(p('necesito biofungi para trigo').nombre, 'BioFungi');
    assert.equal(buscarProducto('glifosato', P), null);
});

test('los programas nombran productos que existen', () => {
    for (const g of bioproductos.programas) for (const s of g.productos) assert.ok(P.some((x) => x.slug === s), `${g.nombre}: ${s}`);
});

test('litros por hectárea: usa la mínima y avisa la máxima', () => {
    const r = litrosNecesarios({ producto: p('BioFungi'), hectareas: 300 });
    assert.ok(r.ok); assert.equal(r.litros, 300); assert.equal(r.litros_maximo, 600);
    const b = litrosNecesarios({ producto: p('BioBoll'), hectareas: 500 });
    assert.ok(b.ok); assert.equal(b.litros, 75); assert.equal(b.litros_maximo, null);
});

test('dosis fuera de la ficha avisa; en % v/v pide el agua', () => {
    const r = litrosNecesarios({ producto: p('BioFungi'), hectareas: 10, dosis_cc_ha: 5000 });
    assert.ok(r.ok); assert.ok(r.avisos.some((a) => /fuera de la ficha/.test(a)));
    assert.equal(litrosNecesarios({ producto: p('BioFruit'), hectareas: 10 }).ok, false);
    const v = litrosNecesarios({ producto: p('BioFruit'), hectareas: 10, agua_l_ha: 1000 });
    assert.ok(v.ok); assert.equal(v.litros, 100);
    assert.equal(litrosNecesarios({ producto: p('BioFungi') }).ok, false);
});

test('envases: cubre los litros al menor precio', () => {
    const ops = [{ catalogo_id: 1, litros: 1, precio: 12 }, { catalogo_id: 5, litros: 5, precio: 55 }, { catalogo_id: 20, litros: 20, precio: 200 }, { catalogo_id: 200, litros: 200, precio: 1800 }];
    const c = mejorCombinacion(300, ops)!;
    assert.deepEqual(c.envases.map((e) => [e.litros, e.cantidad]), [[200, 1], [20, 5]]);
    assert.equal(c.sobra, 0); assert.equal(c.precio, 2800);
    // Un litro de más conviene si el envase grande sale menos.
    const d = mejorCombinacion(19, ops)!; assert.deepEqual(d.envases.map((e) => [e.litros, e.cantidad]), [[20, 1]]); assert.equal(d.sobra, 1);
});

test('envases: siempre alcanza y no sobra más que un envase', () => {
    const ops = [{ catalogo_id: 1, litros: 1, precio: 10 }, { catalogo_id: 2, litros: 5, precio: 48 }, { catalogo_id: 3, litros: 20, precio: 180 }];
    for (const l of [0.3, 1, 7.5, 33, 99.9, 1234, 4999, 5001, 20_000, 123_456]) {
        const c = mejorCombinacion(l, ops)!;
        assert.ok(c.litros >= l && c.sobra < 20, `${l}: ${JSON.stringify(c)}`);
    }
    assert.equal(mejorCombinacion(10, []), null);
});

test('sku de ida y vuelta', () => {
    for (const x of P) for (const l of x.envases_l) { const r = presentacionDeSku(skuDe(x, l), P); assert.equal(r?.producto.slug, x.slug); assert.equal(r?.litros, l); }
});
