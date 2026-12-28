// Lista de precios propia: se baja la planilla con los productos ya puestos, se
// completa y se vuelve a subir. Reemplaza a la anterior.

import { useState } from 'react';
import { bajarPlantillaPrecios, importarCsvProveedor, type Proveedor } from '../api/client.ts';

export function ListaPrecios({ prov, recargar }: { prov: Proveedor | undefined; recargar: () => Promise<void> }) {
    const [ocupado, setOcupado] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; texto: string; avisos: string[] } | null>(null);

    async function subir(archivo: File) {
        if (!prov) return;
        setOcupado(true); setMsg(null);
        try {
            // Excel en español suele guardar el CSV en Windows-1252.
            const bytes = await archivo.arrayBuffer();
            let texto: string;
            try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { texto = new TextDecoder('windows-1252').decode(bytes); }
            const { resultado: r } = await importarCsvProveedor(prov.codigo, texto, 'USD');
            setMsg({ ok: r.ok, texto: r.ok ? `Lista cargada: ${r.items} ${r.items === 1 ? 'presentación' : 'presentaciones'} con precio.` : r.detalle ?? 'No se pudo cargar', avisos: r.avisos ?? [] });
            await recargar();
        } catch (e) { setMsg({ ok: false, texto: (e as Error).message, avisos: [] }); }
        setOcupado(false);
    }

    return (
        <div className="arca-caja lista-precios">
            <div>
                <h3>Lista de precios</h3>
                <p className="sub">{prov?.items_sincronizados ? `${prov.items_sincronizados} presentaciones cargadas${prov.ultima_sync ? ` el ${new Date(prov.ultima_sync).toLocaleDateString('es-AR')}` : ''}.` : 'Todavía no hay precios cargados: sin lista no se puede cotizar.'}</p>
            </div>
            <ol>
                <li>Descargá la planilla: ya trae los productos y sus envases.</li>
                <li>Completá precio sin IVA, moneda (USD o ARS), IVA y, si querés, el stock. Lo que quede sin precio no se cotiza.</li>
                <li>Guardala como CSV y subila. Reemplaza a la lista anterior.</li>
            </ol>
            <div className="lista-precios-btns">
                <button className="boton-fantasma" onClick={() => { bajarPlantillaPrecios().catch((e) => setMsg({ ok: false, texto: (e as Error).message, avisos: [] })); }}>Descargar planilla</button>
                <label className={`pub-primario arca-archivo ${ocupado ? 'apagado' : ''}`}>{ocupado ? 'Cargando…' : 'Subir lista'}
                    <input type="file" accept=".csv,text/csv" disabled={ocupado || !prov} onChange={(e) => { const a = e.target.files?.[0]; if (a) void subir(a); e.target.value = ''; }} />
                </label>
            </div>
            {msg && <div className={`pub-aviso ${msg.ok ? 'ok' : 'mal'}`} role="status">{msg.texto}{msg.avisos.length > 0 && <ul className="avisos">{msg.avisos.slice(0, 20).map((a) => <li key={a}>{a}</li>)}</ul>}</div>}
        </div>
    );
}
