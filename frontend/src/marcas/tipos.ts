// Lo que cambia en el panel según la empresa. Se elige al compilar con
// VITE_EMPRESA (sin definir = Bartez); el código importa siempre '@marca'.
export interface Marca {
    id: string;
    ia: string;                 // "Bartez AI"
    nombre: string;             // "Bartez Tecnología"
    corto: string;              // "Bartez"
    web: string;
    logoClaro: string;          // para el tema claro
    logoOscuro: string;
    emblema: string;            // el botón redondo del chat y el centro del mapa
    colorPrincipal: string;
    etiquetaAI: boolean;        // muestra "AI" al lado del logo
    // Menú arriba en vez de al costado: estas secciones a la vista y el resto en "Más".
    menuArriba?: Array<{ id: string; label: string }>;
    // 'recorrido': el Inicio es un mapa de la consulta al cobro. Sin definir, el mapa de asistentes.
    inicio?: 'recorrido';
    modulos: { publicidad: boolean; whatsapp: boolean; notion: boolean };
    facturacion: 'asimov' | 'arca';
    proveedoresPorApi: boolean; // false = lista de precios propia
    ejemplosChat: string[];
    cotizador: { bajada: string; ejemplos: string[]; ayuda: string; buscando: string; objeto: string };
    ejemploNota: string;
}
