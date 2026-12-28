// Lo mínimo de XML que usan los servicios de ARCA: armar texto seguro y leer
// respuestas SOAP (sin atributos, que no hacen falta).

export const escapar = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export const desescapar = (v: string) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

export interface Nodo { nombre: string; texto: string; hijos: Nodo[] }

export function leerXml(xml: string): Nodo {
    const raiz: Nodo = { nombre: '', texto: '', hijos: [] };
    const pila = [raiz];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g;
    for (let m = re.exec(xml); m; m = re.exec(xml)) {
        const actual = pila[pila.length - 1]!;
        if (m[1] !== undefined) actual.texto += m[1];
        else if (m[2]) { if (pila.length > 1) pila.pop(); }
        else if (m[3]) {
            const n: Nodo = { nombre: m[3].replace(/^.*:/, ''), texto: '', hijos: [] };
            actual.hijos.push(n);
            if (!m[5]) pila.push(n);
        } else if (m[6] !== undefined) actual.texto += desescapar(m[6]);
    }
    return raiz;
}

// Primer nodo con ese nombre, a cualquier profundidad.
export function buscar(n: Nodo | undefined, nombre: string): Nodo | undefined {
    if (!n) return undefined;
    for (const h of n.hijos) {
        if (h.nombre === nombre) return h;
        const x = buscar(h, nombre);
        if (x) return x;
    }
    return undefined;
}

export const texto = (n: Nodo | undefined, nombre: string): string | null => buscar(n, nombre)?.texto.trim() || null;
export const hijosDe = (n: Nodo | undefined, nombre: string): Nodo[] => n?.hijos.filter((h) => h.nombre === nombre) ?? [];
