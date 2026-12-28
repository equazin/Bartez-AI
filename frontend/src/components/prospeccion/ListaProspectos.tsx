import { useCallback, useEffect, useState } from 'react';
import { actualizarCliente, contactarProspecto, correrSeguimientos, importarCorreosHistoricos, listarProspectos, organizarNotion, registrarCatalogoNotion, Prospecto, urlSegura } from '../../api/client.ts';
import { marca } from '@marca';

type Estado = 'todos' | 'lead' | 'cliente' | 'inactivo' | 'descartado';

const ESTADOS: { id: Estado; label: string }[] = [
    { id: 'todos', label: 'Todos' },
    { id: 'lead', label: 'Leads' },
    { id: 'cliente', label: 'Clientes' },
    { id: 'inactivo', label: 'Inactivos' },
    { id: 'descartado', label: 'Descartados' },
];

export function ListaProspectos() {
    const [prospectos, setProspectos] = useState<Prospecto[]>([]);
    const [filtro, setFiltro] = useState<Estado>('todos');
    const [minIcp, setMinIcp] = useState(0);
    const [expandido, setExpandido] = useState<string | null>(null);
    const [error, setError] = useState<string>();
    const [ocupado, setOcupado] = useState<string | null>(null);
    const [mensaje, setMensaje] = useState<string | null>(null);

    const cargar = useCallback(async () => {
        try {
            setError(undefined);
            const { prospectos } = await listarProspectos(filtro);
            setProspectos(prospectos);
        } catch (e) {
            setError((e as Error).message);
        }
    }, [filtro]);

    useEffect(() => { cargar(); }, [cargar]);

    async function cambiarEstado(p: Prospecto, nuevo: Prospecto['estado']) {
        setOcupado(p.id);
        try {
            await actualizarCliente(p.id, { estado: nuevo });
            await cargar();
        } catch (e) { setError((e as Error).message); }
        finally { setOcupado(null); }
    }

    async function contactar(p: Prospecto) {
        if (!p.email) {
            setError('Este prospecto no tiene email cargado — cargalo primero desde el detalle.');
            return;
        }
        setOcupado(p.id);
        setMensaje(null);
        try {
            const r = await contactarProspecto(p.id, 'correo');
            setMensaje(`✓ ${p.nombre}: ${r.mensaje}`);
        } catch (e) { setError((e as Error).message); }
        finally { setOcupado(null); }
    }

    const filtrados = prospectos.filter((p) => (p.metadata?.puntaje_icp ?? 0) >= minIcp);

    return (
        <div className="panel">
            <div className="lista-toolbar">
                <div className="chips">
                    {ESTADOS.map((e) => (
                        <button
                            key={e.id}
                            type="button"
                            className={filtro === e.id ? 'chip on' : 'chip'}
                            aria-pressed={filtro === e.id}
                            onClick={() => setFiltro(e.id)}
                        >
                            {e.label}
                        </button>
                    ))}
                </div>
                <div className="icp-slider">
                    ICP mín: <strong>{minIcp}</strong>
                    <input
                        type="range"
                        min={0}
                        max={10}
                        value={minIcp}
                        onChange={(e) => setMinIcp(Number(e.target.value))}
                    />
                </div>
                <button className="secundario" onClick={cargar}>Actualizar</button>
                <details className="menu-mas">
                    <summary>Más acciones</summary>
                    <div className="menu-mas-lista">
                <button
                    className="secundario"
                    disabled={ocupado === 'seguimientos'}
                    title="Corre el barrido de seguimientos ahora. Normalmente corre solo a las 9 AM."
                    onClick={async () => {
                        setOcupado('seguimientos');
                        setMensaje(null);
                        try {
                            const { resultado } = await correrSeguimientos();
                            setMensaje(`✓ Barrido: ${resultado.revisados} revisados, ${resultado.generados} follow-ups generados (van a Acciones).`);
                        } catch (e) { setError((e as Error).message); }
                        finally { setOcupado(null); }
                    }}
                >
                    {ocupado === 'seguimientos' ? 'Corriendo…' : 'Correr seguimientos'}
                </button>
                {marca.modulos.notion && <>
                <button
                    className="secundario"
                    disabled={ocupado === 'notion'}
                    title="El asistente de Notion revisa todo, actualiza tareas y notas, y reescribe el tablero."
                    onClick={async () => {
                        setOcupado('notion');
                        setMensaje(null);
                        try {
                            const { resultado } = await organizarNotion();
                            if (!resultado.ok) throw new Error(resultado.detalle ?? 'No se pudo actualizar Notion');
                            setMensaje(`✓ Notion: ${resultado.resumen.slice(0, 200)} (${resultado.cambios} cambios · USD ${resultado.costo_usd.toFixed(4)})`);
                        } catch (e) { setError((e as Error).message); }
                        finally { setOcupado(null); }
                    }}
                >
                    {ocupado === 'notion' ? 'Actualizando Notion…' : 'Actualizar Notion'}
                </button>
                <button
                    className="secundario"
                    disabled={ocupado === 'catalogo'}
                    title="Registrar el database de Notion donde tenés tu catálogo de productos. Se usa cuando el asistente Correo redacta cotizaciones."
                    onClick={async () => {
                        const url = window.prompt(
                            'Pegá la URL o el ID del database "Catálogo" en Notion.\n\n' +
                            `Requisitos: debe tener columna "Nombre" (title) y la integración ${marca.ia} debe estar conectada a él.`,
                        );
                        if (!url) return;
                        // Extraer ID hex de 32 chars de la URL o aceptar el ID directo.
                        const match = url.match(/[0-9a-f]{32}/i);
                        if (!match) {
                            setError('No pude extraer un ID válido de esa URL. Pegá el ID hexadecimal de 32 caracteres.');
                            return;
                        }
                        setOcupado('catalogo');
                        setMensaje(null);
                        try {
                            await registrarCatalogoNotion(match[0]);
                            setMensaje(`✓ Catálogo registrado. Desde ahora el asistente Correo lo consulta al redactar cotizaciones.`);
                        } catch (e) { setError((e as Error).message); }
                        finally { setOcupado(null); }
                    }}
                >
                    Registrar catálogo Notion
                </button>
                </>}
                <button
                    className="secundario"
                    disabled={ocupado === 'import'}
                    title="Trae correos históricos de la casilla Ferozo (INBOX + Enviados) y los vincula por email a los prospectos existentes. Los asistentes usan ese historial como contexto para no repetir cosas ni contradecir cotizaciones anteriores."
                    onClick={async () => {
                        const dias = window.prompt('¿Cuántos días hacia atrás querés importar? (entre 1 y 365)', '90');
                        if (!dias) return;
                        const n = Number(dias);
                        if (!Number.isFinite(n) || n < 1 || n > 365) {
                            setError('Días inválido — usá un número entre 1 y 365.');
                            return;
                        }
                        setOcupado('import');
                        setMensaje('Import arrancado en background. Va a tardar 1-5 min según cantidad de correos y clasificación Haiku…');
                        try {
                            const r = await importarCorreosHistoricos(n, (_estado, elapsed) => {
                                const seg = Math.floor(elapsed / 1000);
                                setMensaje(`Importando… ${Math.floor(seg / 60)}m ${seg % 60}s transcurridos. El proceso sigue aunque cierres esta ventana.`);
                            });
                            if (!r.ok) throw new Error(r.detalle || 'Import falló');
                            const resumen = `✓ Importados ${r.total_nuevos} correos útiles (${r.total_vinculados} vinculados a prospectos). Descartados ${r.total_ruido_saltado} por reglas + ${r.total_ignorables_marcados} marcados como spam/newsletter/informativos por Haiku. Costo clasificador: USD ${r.costo_clasificador_usd.toFixed(4)}.`;
                            const ejemplos = r.ejemplos_descartes?.length > 0
                                ? '\n\nMuestra de descartes por reglas (para auditar):\n' + r.ejemplos_descartes.map((e) => `• ${e.de} — "${e.asunto}" → ${e.motivo}`).join('\n')
                                : '';
                            setMensaje(resumen + ejemplos);
                        } catch (e) { setError((e as Error).message); setMensaje(null); }
                        finally { setOcupado(null); }
                    }}
                >
                    {ocupado === 'import' ? 'Importando (mirá el mensaje)…' : 'Importar histórico correos'}
                </button>
                    </div>
                </details>
            </div>

            {error && <p className="error">{error}</p>}
            {mensaje && <pre className="msg-ok msg-largo">{mensaje}</pre>}

            {filtrados.length === 0 && !error && (
                <p className="vacio">
                    {prospectos.length === 0
                        ? 'Sin prospectos todavía. Andá a "Buscar nuevos" para arrancar.'
                        : 'Ningún prospecto cumple los filtros actuales.'}
                </p>
            )}

            {filtrados.map((p) => {
                const abierto = expandido === p.id;
                const icp = p.metadata?.puntaje_icp ?? 0;
                return (
                    <div key={p.id} className="prosp-item">
                        <div className="prosp-row" onClick={() => setExpandido(abierto ? null : p.id)}>
                            <div className="prosp-name">
                                <strong>{p.nombre}</strong>
                                <span className={`estado-chip estado-${p.estado}`}>{p.estado}</span>
                            </div>
                            <span className={`icp icp-${scoreClass(icp)}`}>ICP {icp}/10</span>
                            <span className="prosp-mail">{p.email ?? '—'}</span>
                            <span className="ts">{new Date(p.creado_en).toLocaleDateString('es-AR')}</span>
                            <span>{abierto ? '▲' : '▼'}</span>
                        </div>

                        {abierto && (
                            <div className="prosp-detalle">
                                {p.metadata?.sitio_web && (
                                    <p>
                                        <strong>Sitio:</strong>{' '}
                                        <a href={urlSegura(p.metadata.sitio_web)} target="_blank" rel="noreferrer" className="prosp-web">
                                            {p.metadata.sitio_web}
                                        </a>
                                    </p>
                                )}
                                {p.metadata?.senial && <p><strong>Señal:</strong> {p.metadata.senial}</p>}
                                {p.metadata?.razon_prospeccion && <p><strong>Encaje ICP:</strong> {p.metadata.razon_prospeccion}</p>}
                                <p><strong>Email:</strong> {p.email ?? <em>sin cargar</em>}</p>
                                {p.whatsapp && <p><strong>WhatsApp:</strong> {p.whatsapp}</p>}

                                <div className="prosp-acciones">
                                    <button
                                        className="accion-primaria"
                                        disabled={!p.email || ocupado === p.id}
                                        onClick={() => contactar(p)}
                                        title={p.email ? 'Genera un primer contacto y lo deja en Acciones para tu aprobación' : 'Falta cargar el email de este prospecto'}
                                    >
                                        {ocupado === p.id ? 'Procesando…' : '✉ Contactar (Correo)'}
                                    </button>
                                    <select
                                        value={p.estado}
                                        disabled={ocupado === p.id}
                                        onChange={(e) => cambiarEstado(p, e.target.value as Prospecto['estado'])}
                                    >
                                        <option value="lead">Lead</option>
                                        <option value="cliente">Cliente</option>
                                        <option value="inactivo">Inactivo</option>
                                        <option value="descartado">Descartar</option>
                                    </select>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

function scoreClass(n: number): 'alta' | 'media' | 'baja' {
    if (n >= 8) return 'alta';
    if (n >= 5) return 'media';
    return 'baja';
}
