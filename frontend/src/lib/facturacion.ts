// Entrar a Facturación directo en una sección (por ejemplo, desde el Inicio).
export type VistaFacturacion = 'emitidas' | 'cobranzas' | 'config';

let pedida: VistaFacturacion | null = null;

export function abrirFacturacion(vista: VistaFacturacion): void { pedida = vista; }

export function vistaPedida(): VistaFacturacion { return pedida ?? 'emitidas'; }

export function olvidarVistaPedida(): void { pedida = null; }
