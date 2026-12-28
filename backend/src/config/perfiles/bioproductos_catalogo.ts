// Portfolio 2026 de Bio Productos: lo que publica la web (repo bioproductos-web,
// src/content/productos). Si cambia una dosis o un envase allá, se cambia acá.
// Los precios y el IVA NO van en el código: se cargan por planilla en el panel.

import type { ProductoPropio, ProgramaPropio } from './tipos.js';

const EXTENSIVOS_E_INTENSIVOS = ['Soja', 'Maíz', 'Trigo', 'Hortalizas', 'Frutales', 'Vid', 'Algodón'];
const EN_TRAMITE = 'En trámite';

export const PRODUCTOS_BIO: ProductoPropio[] = [
    {
        slug: 'bioboll-coadyuvante', nombre: 'BioBoll', familia: 'Coadyuvantes', tipo: 'Coadyuvante no iónico multipropósito',
        dosis: { base: 'ha', min_cc: 150, max_cc: 150 }, dosis_texto: '150 cc/ha', envases_l: [1, 5],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En todas las aplicaciones, durante todo el ciclo.', registro: null, advertencia: null,
    },
    {
        slug: 'bioboll-coadyuvante-inverso', nombre: 'BioBoll+', familia: 'Coadyuvantes', tipo: 'Coadyuvante no iónico microencapsulado',
        dosis: { base: 'ha', min_cc: 300, max_cc: 300 }, dosis_texto: '300 cc/ha, para hasta 1.000 cc/ha de activo', envases_l: [1, 5],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'Desde presiembra o emergencia hasta el llenado de granos o frutos.', registro: null, advertencia: null,
    },
    {
        slug: 'bioboll-drone', nombre: 'BioBoll Drone', familia: 'Coadyuvantes', tipo: 'Coadyuvante no iónico especial para aplicaciones con drones',
        dosis: { base: 'ha', min_cc: 100, max_cc: 100 }, dosis_texto: '100 cc/ha', envases_l: [1, 5],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En aplicaciones con drones, durante todo el ciclo.', registro: null, advertencia: null,
    },
    {
        slug: 'bioboll-cf', nombre: 'BioBoll CF', familia: 'Biocontrol y estímulo', tipo: 'Curafrutal, insecticida y acaricida de origen vegetal',
        dosis: { base: 'vv', pct: 1 }, dosis_texto: '1 % v/v (10 mL por litro de agua)', envases_l: [20, 200],
        cultivos: ['Hortalizas', 'Frutales', 'Vid', 'Algodón'], momento: 'Prevención y control en brotación, floración y cuaje.', registro: EN_TRAMITE,
        advertencia: 'Aplicar en horas de baja radiación solar. No aplicar sobre floración avanzada.',
    },
    {
        slug: 'biofungi', nombre: 'BioFungi', familia: 'Biocontrol y estímulo', tipo: 'Biofungicida y bioestimulante de amplio espectro',
        dosis: { base: 'ha', min_cc: 1000, max_cc: 2000 }, dosis_texto: '1 – 2 L/ha', envases_l: [1, 5, 20, 200],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'Preventivo, desde emergencia o brotación y durante todo el ciclo.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'biocontrol', nombre: 'BioControl', familia: 'Biocontrol y estímulo', tipo: 'Biocontrol y bioestimulante de amplio espectro',
        dosis: { base: 'ha', min_cc: 1000, max_cc: 2000 }, dosis_texto: '1 – 2 L/ha', envases_l: [1, 5, 20],
        cultivos: ['Soja', 'Maíz', 'Hortalizas', 'Frutales', 'Vid', 'Algodón'], momento: 'Desde las primeras plagas hasta precosecha.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'bioforte-b4', nombre: 'BioForte B4', familia: 'Biocontrol y estímulo', tipo: 'Bioestimulante y biofertilizante de amplio espectro',
        dosis: { base: 'ha', min_cc: 1000, max_cc: 2000 }, dosis_texto: '1 – 2 L/ha', envases_l: [1, 5, 20],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'Desde el crecimiento vegetativo hasta el llenado de granos o frutos.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'biofruit', nombre: 'BioFruit', familia: 'Biocontrol y estímulo', tipo: 'Bioestimulante y mejorador de calidad de amplio espectro',
        dosis: { base: 'vv', pct: 1 }, dosis_texto: '1 % v/v (1 L cada 100 L de agua)', envases_l: [1, 5, 20],
        cultivos: ['Hortalizas', 'Frutales', 'Vid', 'Algodón'], momento: 'Antes de la floración, en floración y en cuaje.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'microcap-bio', nombre: 'MicroCap Bio', familia: 'Bioprotector', tipo: 'Bioprotector y biopotenciador de activos biológicos',
        dosis: { base: 'ha', min_cc: 100, max_cc: 200 }, dosis_texto: '100 – 200 cc/ha', envases_l: [1, 5, 20],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En mezcla con biológicos, en cualquier etapa.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'nano-root-forte-bio', nombre: 'Nano Root Forte Bio (P)', familia: 'Nanonutrición', tipo: 'Nanonutrición selectiva para máximo enraizamiento y vigor',
        dosis: { base: 'ha', min_cc: 200, max_cc: 300 }, dosis_texto: '200 – 300 cc/ha', envases_l: [],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En siembra o trasplante y primeras etapas.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'nano-root-z-bio', nombre: 'Nano Root Z Bio', familia: 'Nanonutrición', tipo: 'Nanonutrición selectiva para máximo enraizamiento y vigor',
        dosis: { base: 'ha', min_cc: 200, max_cc: 300 }, dosis_texto: '200 – 300 cc/ha', envases_l: [],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En siembra o trasplante y desarrollo inicial.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'nano-root-b-bio', nombre: 'Nano Root B Bio', familia: 'Nanonutrición', tipo: 'Nanonutrición selectiva para máximo enraizamiento y vigor',
        dosis: { base: 'ha', min_cc: 200, max_cc: 300 }, dosis_texto: '200 – 300 cc/ha', envases_l: [],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'En siembra o trasplante y crecimiento inicial.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'nano-nutrifull-bio', nombre: 'Nano NutriFull Bio', familia: 'Nanonutrición', tipo: 'Biofertilizante líquido de alta eficiencia',
        dosis: { base: 'ha', min_cc: 100, max_cc: 500 }, dosis_texto: '100 – 500 cc según cultivo', envases_l: [1, 5],
        cultivos: EXTENSIVOS_E_INTENSIVOS, momento: 'Desde el crecimiento vegetativo hasta el llenado o la maduración.', registro: EN_TRAMITE, advertencia: null,
    },
    {
        slug: 'nano-z-bio-power', nombre: 'Nano Z Bio Power', familia: 'Nanonutrición', tipo: 'Nanonutrición foliar con zinc, manganeso, boro y calcio',
        dosis: { base: 'ha', min_cc: 100, max_cc: 200 }, dosis_texto: '100 – 200 cc/ha (foliar), según cultivo y recomendación técnica', envases_l: [],
        cultivos: [], momento: 'V3 – V6 y prefloración.', registro: null, advertencia: null,
    },
];

export const PROGRAMAS_BIO: ProgramaPropio[] = [
    { nombre: 'Trigo · Macollaje', cultivo: 'Trigo', productos: ['bioboll-coadyuvante', 'bioforte-b4', 'nano-root-z-bio'] },
    { nombre: 'Trigo Fungi CS', cultivo: 'Trigo', productos: ['bioboll-coadyuvante', 'biofungi', 'nano-nutrifull-bio'] },
    { nombre: 'Power CS', cultivo: 'Trigo y maíz semilla', productos: ['bioboll-coadyuvante', 'bioforte-b4', 'nano-nutrifull-bio'] },
    { nombre: 'Seed Soja 2.0', cultivo: 'Soja', productos: ['nano-root-z-bio', 'nano-root-b-bio', 'biocontrol'], otros: ['Consorcio B4 + BSP', 'Bradyrhizobium'] },
];
