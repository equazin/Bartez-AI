// Qué empresa atiende esta instancia. El código es uno solo; cada empresa corre
// en su propio servidor, con su propia base, su casilla y su panel. Se elige con
// la variable EMPRESA (sin definir = Bartez, como siempre).
//
// Todo lo que cambia entre empresas vive en su perfil: datos fiscales, tono,
// prompts, catálogo, módulos encendidos y con qué se factura.

import type { Perfil } from './perfiles/tipos.js';
import { bartez } from './perfiles/bartez.js';
import { bioproductos } from './perfiles/bioproductos.js';

const PERFILES: Record<string, Perfil> = { bartez, bioproductos };

export function perfilDe(id: string | undefined): Perfil {
    const clave = (id ?? '').trim().toLowerCase() || 'bartez';
    const p = PERFILES[clave];
    // Un error de tipeo no puede terminar mandando correos como otra empresa.
    if (!p) throw new Error(`EMPRESA="${id}" no existe. Opciones: ${Object.keys(PERFILES).join(', ')}`);
    return p;
}

export const E: Perfil = perfilDe(process.env.EMPRESA);
export type { Perfil } from './perfiles/tipos.js';
