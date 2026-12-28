// Facturación con ARCA (backend/src/rutas/arca.ts).
import { bajarArchivo, pedirJson } from './client.ts';

export type Ambiente = 'homologacion' | 'produccion';
export type EstadoFactura = 'preparada' | 'emitiendo' | 'dudosa' | 'autorizada' | 'rechazada';

export interface FacturaArca {
    id: string; estado: EstadoFactura; nombre: string; clase: 'A' | 'B'; es_nota_credito: boolean; asociada_id: string | null;
    numero: number | null; fecha: string | null; razon_social: string; doc_nro: string; email: string | null; condicion_iva: string;
    neto: number; iva: number; total: number; renglones: Array<{ descripcion: string; cantidad: number; iva: number; unitario: number; subtotal: number }>;
    alicuotas: Array<{ iva: number; base: number; importe: number }>;
    condicion_venta: string | null; vence_pago: string | null; observaciones: string | null; avisos: string[]; tipo_cambio: number | null;
    cae: string | null; cae_vto: string | null; error: string | null; creado_en: string;
    acreditado: number; cobrado: number; saldo: number; vencida: boolean; dias: number;
}
export interface ResumenArca {
    ambiente: Ambiente; desde: string; hasta: string; pendientes: FacturaArca[]; emitidas: FacturaArca[]; por_cobrar: FacturaArca[];
    totales: { facturado: number; iva: number; cantidad: number; por_cobrar: number; vencido: number };
}
export interface DatosFiscales {
    cuit: string; razon_social: string; domicilio: string; condicion_iva: 'responsable_inscripto' | ''; iibb: string; inicio_actividades: string;
    punto_venta: number | null; dias_pago: number; tope_consumidor_final: number; ambiente: Ambiente;
}
export interface Credencial { pedido: boolean; certificado: boolean; vence: string | null }
export interface ConfigArca {
    datos: DatosFiscales; faltan: string[]; credenciales: Record<Ambiente, Credencial>; cifrado_listo: boolean;
    condiciones: Array<{ id: string; texto: string; clase: 'A' | 'B' }>;
}
export interface PedidoArca {
    cliente: string;
    datos_cliente?: { razon_social?: string | null; documento?: string | null; condicion_iva?: string | null; domicilio?: string | null; email?: string | null } | null;
    renglones?: Array<{ descripcion: string; cantidad: number; precio_unitario: number; iva_pct: number }>;
    cotizacion?: string | null; moneda?: 'ARS' | 'USD'; precios_con_iva?: boolean; tipo_cambio?: number | null;
    dias_pago?: number | null; condicion_venta?: string | null; observaciones?: string | null;
}
export interface CobroArca { id: string; fecha: string; importe: number; medio: string | null; nota: string | null }

const post = <T,>(ruta: string, d: unknown = {}) => pedirJson<T>(ruta, 'POST', d);

export const configArca = () => pedirJson<ConfigArca>('/arca/config');
export const guardarConfigArca = (d: Partial<DatosFiscales>) => pedirJson<{ datos: DatosFiscales; faltan: string[] }>('/arca/config', 'PUT', d);
export const pedirCertificado = (ambiente: Ambiente, reemplazar: boolean) => post<{ ok: true }>('/arca/certificado/pedido', { ambiente, reemplazar });
export const bajarPedidoCertificado = (ambiente: Ambiente) => bajarArchivo(`/arca/certificado/pedido/${ambiente}`, 'pedido-certificado.csr');
export const subirCertificado = (ambiente: Ambiente, certificado: string) => post<{ ok: true; vence: string }>('/arca/certificado', { ambiente, certificado });
export const probarArca = (ambiente: Ambiente) => post<{ ok: boolean; detalle: string }>('/arca/probar', { ambiente });
export const cambiarAmbienteArca = (ambiente: Ambiente, confirmacion?: string) => post<{ ok: true }>('/arca/ambiente', { ambiente, confirmacion });

export const resumenArca = (desde: string, hasta: string) => pedirJson<ResumenArca>(`/arca/facturas?desde=${desde}&hasta=${hasta}`);
export const prepararArca = (d: PedidoArca) => post<{ ok: true; factura: FacturaArca }>('/arca/facturas', d);
export const emitirArca = (id: string, total: number) => post<{ ok: true; factura: FacturaArca }>(`/arca/facturas/${id}/emitir`, { total });
export const verificarArca = (id: string) => post<{ ok: true; factura: FacturaArca }>(`/arca/facturas/${id}/verificar`);
export const descartarArca = (id: string) => post<{ ok: true }>(`/arca/facturas/${id}/descartar`);
export const notaCreditoArca = (id: string, importe: number | null, motivo: string) => post<{ ok: true; factura: FacturaArca }>(`/arca/facturas/${id}/nota-credito`, { importe, motivo: motivo || null });
export const correoArca = (id: string, tipo: 'factura' | 'recordatorio') => post<{ ok: true; detalle: string }>(`/arca/facturas/${id}/correo`, { tipo });
export const cobrosArca = (id: string) => pedirJson<{ cobros: CobroArca[] }>(`/arca/facturas/${id}/cobros`);
export const cobrarArca = (id: string, d: { importe: number; fecha: string; medio: string | null }) => post<{ ok: true; saldo: number }>(`/arca/facturas/${id}/cobros`, d);
export const borrarCobroArca = (id: string) => pedirJson<{ ok: true }>(`/arca/cobros/${id}`, 'DELETE');
export const pdfArca = (id: string) => bajarArchivo(`/arca/facturas/${id}/pdf`, 'Factura.pdf', true);
export const ventasArca = (mes: string) => bajarArchivo(`/arca/ventas.csv?mes=${mes}`, `ventas-${mes}.csv`);
