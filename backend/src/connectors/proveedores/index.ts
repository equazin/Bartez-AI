// Registro de conectores de proveedores, uno por mayorista.
// El conector genérico (generico.ts) queda para la importación manual por CSV.

import { air } from './air.js';
import { elit } from './elit.js';
import { invid } from './invid.js';
import type { AdaptadorProveedor } from './tipos.js';
import { E } from '../../config/perfil.js';

// Lista propia: no hay API, se carga por planilla.
const propia: AdaptadorProveedor = {
    codigo: E.id,
    faltaConfig: () => 'La lista se carga con una planilla',
    traerCatalogo: async () => ({ items: [], completo: false }),
};

export const adaptadores: Record<string, AdaptadorProveedor> = E.proveedoresPorApi ? { elit, air, invid } : { [E.id]: propia };

export type { AdaptadorProveedor, ItemCatalogo } from './tipos.js';
