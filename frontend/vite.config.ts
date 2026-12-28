import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Política de seguridad del sitio publicado: solo corre el JavaScript propio del
// panel. Un script inyectado o un link "javascript:" no se ejecutan, así que no
// pueden leer el token de la sesión. Solo en el build: el modo dev de Vite usa
// scripts en línea.
const politicaDeSeguridad: Plugin = {
    name: 'politica-de-seguridad',
    apply: 'build',
    transformIndexHtml: (html) => html.replace(
        '<head>',
        `<head>\n        <meta http-equiv="Content-Security-Policy" content="script-src 'self'; base-uri 'self'; form-action 'self'" />`,
    ),
};

// Panel de otra empresa: VITE_EMPRESA=bioproductos npm run build
const empresa = process.env.VITE_EMPRESA?.trim() || 'bartez';
const MARCAS: Record<string, { titulo: string; color: string; letras: string } | null> = {
    bartez: null, // index.html y styles.css ya son los suyos
    bioproductos: { titulo: 'Bio Productos AI', color: '#00813A', letras: 'Inter:wght@400;500;600;700&family=Urbanist:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600' },
};
if (!Object.hasOwn(MARCAS, empresa)) throw new Error(`VITE_EMPRESA="${empresa}" no existe (hay: ${Object.keys(MARCAS).join(', ')})`);

// Azules de Bartez escritos a mano en el CSS y en el mapa → verdes de Bio Productos.
const VERDES: Array<[RegExp, string]> = [
    [/#5cc8ff/gi, '#7fdf9f'], [/92, 200, 255/g, '127, 223, 159'], [/#3fb2e8/gi, '#45b56c'], [/#37b1ff/gi, '#3fbf6b'], [/55, 177, 255/g, '63, 191, 107'],
    [/#9fd8ff/gi, '#b4ecc6'], [/#e2f6ff/gi, '#e6f8ec'], [/#d6efff/gi, '#d9f3e1'], [/#0d4566/gi, '#0f4a26'], [/#0d47e0/gi, '#00702f'], [/13, 71, 224/g, '0, 112, 47'],
    [/#dbe6ff/gi, '#d9eedf'], [/#e6eeff/gi, '#e2f2e7'], [/#eef3ff/gi, '#ecf6ef'], [/#f2f6ff/gi, '#f0f7f2'], [/#c0cde6/gi, '#c2d6c9'], [/#a3b4d4/gi, '#a6bfae'], [/#97a9c9/gi, '#9ab3a2'],
    [/#26427f/gi, '#24573a'], [/#1f3a72/gi, '#1e4d32'], [/#34507f/gi, '#335f45'], [/10, 26, 64/g, '8, 34, 18'], [/4, 10, 28/g, '4, 20, 10'], [/4, 18, 46/g, '4, 26, 13'],
];
const otraMarca = (m: { titulo: string; color: string; letras: string }): Plugin => ({
    name: 'marca-de-la-empresa',
    enforce: 'pre',
    transformIndexHtml: { order: 'pre', handler: (html) => html
        .replace('<title>Bartez AI</title>', `<title>${m.titulo}</title>`).replace('#0B5CED', m.color)
        .replace(/css2\?family=.*?&display=swap/, `css2?family=${m.letras}&display=swap`)
        .replace('./favicon.png', `/src/marcas/${empresa}/favicon.png`).replace('./apple-touch-icon.png', `/src/marcas/${empresa}/apple-touch-icon.png`) },
    transform: (codigo, id) => (/\/src\/(styles\.css|components\/)/.test(id) ? VERDES.reduce((c, [de, a]) => c.replace(de, a), codigo) : undefined),
});
const m = MARCAS[empresa];

// Rutas relativas: sirve igual en GitHub Pages (/Bartez-AI/) que en local.
export default defineConfig(() => ({
    plugins: [...(m ? [otraMarca(m)] : []), react(), politicaDeSeguridad],
    resolve: { alias: { '@marca': fileURLToPath(new URL(`./src/marcas/${empresa}/index.ts`, import.meta.url)) } },
    base: './',
    server: { port: 5173 },
}));
