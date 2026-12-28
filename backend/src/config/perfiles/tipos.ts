export type RGB = [number, number, number];

// Prompts que se reescriben enteros cuando el rubro es otro. Los que faltan usan
// el texto del código, con el nombre de la empresa.
export type ClavePrompt =
    | 'correo' | 'seguimientos' | 'prospeccion' | 'prospeccion_barrido' | 'whatsapp' | 'cotizador' | 'operador'
    | 'clasificador' | 'primer_contacto' | 'evaluacion_primer_contacto';

export interface ProductoPropio {
    slug: string;                   // el mismo de la página del producto en la web
    nombre: string;
    familia: string;
    tipo: string;
    // Dosis de etiqueta. 'ha' = cc por hectárea; 'vv' = % del volumen de agua.
    dosis: { base: 'ha'; min_cc: number; max_cc: number } | { base: 'vv'; pct: number };
    dosis_texto: string;
    envases_l: number[];            // litros de cada presentación; vacío = sin confirmar
    cultivos: string[];
    momento: string;
    registro: string | null;
    advertencia: string | null;
}

export interface ProgramaPropio { nombre: string; cultivo: string; productos: string[]; otros?: string[] }

export interface Perfil {
    id: 'bartez' | 'bioproductos';
    ia: string;                     // cómo se llama el sistema ("Bartez AI")
    nombre: string;                 // nombre con el que firma
    corto: string;                  // cómo se la nombra al pasar
    CORTO: string;
    resumen: string;                // "mayorista de IT en Rosario"
    resumenLargo: string;
    rubroCorreos: string;           // "una empresa de equipamiento IT"
    web: string;                    // dominio que ve el cliente
    dominio: string;                // dominio propio: correos y links que se pueden mandar solos
    urlWeb: string;                 // de dónde se lee qué hace la empresa
    // Quien revisa y aprueba. Tiene que leerse bien después de "de", "a" y "para".
    operador: string;
    Operador: string;                // el mismo, para empezar una oración
    operadorPresentado: string;
    firma: string;                  // firma de los correos que arma el sistema
    correoPorDefecto: string;
    emisorReglas: string;           // cómo reconocer un presupuesto propio
    datos: string;                  // hechos fijos que se suman a los prompts
    empresa: { nombre: string; descripcion: string; titular: string; cuit: string; direccion: string; telefono: string; web: string; localidad: string };
    presupuesto: { nota: string; condiciones: Array<[string, string]>; cierre: string; objeto: string; correo: string; validezDias: number };
    logo: { archivo: string; ancho: number; alto: number };
    colores: { oscuro: RGB; principal: RGB; tabla: RGB };
    asuntoPrimerContacto: (cliente: string) => string;
    asuntoContacto: (cliente: string) => string;
    ejemploTarea: string;
    usoCotizacionProveedor: string; // para qué sirve una cotización de proveedor (" para armarle…")
    datosParaCotizar: string;       // qué se le pide a quien quiere precio sin dar datos
    prospeccion: { barrido: string; focal: string };
    resumenNotion: string;
    prompts: Partial<Record<ClavePrompt, string>>;
    facturacion: 'asimov' | 'arca';
    modulos: { publicidad: boolean; whatsapp: boolean; notion: boolean };
    proveedoresPorApi: boolean;     // false = catálogo propio, se carga por planilla
    catalogo: string;               // cómo se nombra el catálogo en las herramientas
    dominiosProveedores: string[];
    productos: ProductoPropio[];
    programas: ProgramaPropio[];
}
