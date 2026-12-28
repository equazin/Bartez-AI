import type { Marca } from '../tipos.ts';
import emblema from './emblema.webp';
import logoClaro from './logo-claro.webp';
import logoOscuro from './logo-oscuro.webp';
import './tema.css';

export const marca: Marca = {
    id: 'bioproductos', ia: 'Bio Productos AI', nombre: 'Bio Productos', corto: 'Bio Productos', web: 'bioproductos.com.ar',
    logoClaro, logoOscuro, emblema, colorPrincipal: '#00813A', etiquetaAI: true,
    menuArriba: [
        { id: 'home', label: 'Inicio' }, { id: 'acciones', label: 'Aprobar' }, { id: 'cotizador', label: 'Cotizador' },
        { id: 'facturacion', label: 'Facturación' }, { id: 'seguimientos', label: 'Clientes' },
    ],
    inicio: 'recorrido',
    modulos: { publicidad: false, whatsapp: false, notion: false }, facturacion: 'arca', proveedoresPorApi: false,
    ejemplosChat: [
        '¿Qué tengo pendiente hoy?',
        'Cotizame BioFungi para 300 hectáreas de trigo',
        '¿Quién me debe facturas vencidas?',
        'Buscá prospectos: agronomías en el sur de Santa Fe',
    ],
    cotizador: {
        bajada: 'Pedí por producto, por hectáreas o por programa: el asistente calcula las dosis, elige los envases y arma el presupuesto con tu lista de precios.',
        ejemplos: [
            'BioFungi para 300 hectáreas de trigo',
            'Programa Trigo Fungi CS para 500 ha',
            '10 bidones de 20 L de BioForte B4 y 5 de BioControl',
        ],
        ayuda: 'ej: MicroCap Bio y BioBoll+ para 250 hectáreas de soja, entrega en Venado Tuerto',
        buscando: 'Calculando dosis y envases… suele tardar entre 20 y 60 segundos.',
        objeto: 'Provisión de bioinsumos según detalle',
    },
    ejemploNota: 'ej: me llamó ayer, siembra 400 ha de soja en noviembre y paga a cosecha.',
};
