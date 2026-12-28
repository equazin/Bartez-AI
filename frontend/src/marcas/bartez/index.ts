import type { Marca } from '../tipos.ts';
import emblema from './emblema.webp';
import logoClaro from './logo-claro.webp';
import logoOscuro from './logo-oscuro.webp';

export const marca: Marca = {
    id: 'bartez', ia: 'Bartez AI', nombre: 'Bartez Tecnología', corto: 'Bartez', web: 'bartez.com.ar',
    logoClaro, logoOscuro, emblema, colorPrincipal: '#0B5CED', etiquetaAI: true,
    modulos: { publicidad: true, whatsapp: true, notion: true }, facturacion: 'asimov', proveedoresPorApi: true,
    ejemplosChat: [
        '¿Qué tengo pendiente hoy?',
        'Cotizame 10 notebooks i5 16 GB y 10 monitores de 24"',
        '¿Qué hablamos con…?',
        'Buscá prospectos: estudios contables en Rosario',
    ],
    cotizador: {
        bajada: 'Pedí en lenguaje natural: el asistente busca en Elit, Air e Invid y arma el presupuesto con tu margen + IVA.',
        ejemplos: [
            '10 notebooks i5 16 GB SSD 512 y 10 monitores de 24"',
            '2 switches de 24 bocas gigabit administrables',
            '5 PCs de oficina i3 8 GB con monitor, teclado y mouse',
        ],
        ayuda: 'ej: 10 notebooks i5 con 16GB y SSD 512 para oficina, 2 switches de 24 puertos gigabit y 10 monitores de 24 pulgadas',
        buscando: 'Buscando en Elit, Air e Invid… suele tardar entre 20 y 60 segundos.',
        objeto: 'Provisión de equipamiento IT según detalle',
    },
    ejemploNota: 'ej: me llamó ayer, quiere 10 notebooks para el 15/10 y paga a 30 días.',
};
