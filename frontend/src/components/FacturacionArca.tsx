// Facturación directa con ARCA: lo preparado (en el chat o acá), lo emitido, las
// cobranzas y la configuración fiscal. Emitir siempre pide confirmar el importe.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
    borrarCobroArca, cobrarArca, cobrosArca, configArca, correoArca, descartarArca, emitirArca, notaCreditoArca, pdfArca, prepararArca, resumenArca, ventasArca, verificarArca,
    type CobroArca, type ConfigArca, type FacturaArca, type PedidoArca, type ResumenArca,
} from '../api/arca.ts';
import { ErrorApi } from '../api/client.ts';
import { olvidarVistaPedida, vistaPedida, type VistaFacturacion } from '../lib/facturacion.ts';
import { ConfigFiscal } from './arca/ConfigFiscal.tsx';

type Vista = VistaFacturacion;
const VISTAS: Array<[Vista, string]> = [['emitidas', 'Facturas'], ['cobranzas', 'Cobranzas'], ['config', 'Datos y ARCA']];
const ALICUOTAS = [21, 10.5, 27, 5, 2.5];

const plata = (n: number) => `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (f: string | null) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '—');
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const numero = (v: string) => {
    const s = v.trim().replace(/[^\d,.]/g, '');
    return s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : Number(s || NaN);
};
const finDeMes = (mes: string) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a!, m!, 0)).toISOString().slice(0, 10); };
const nombreMes = (mes: string) => new Date(`${mes}-15T12:00:00`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
const ultimosMeses = () => Array.from({ length: 13 }, (_, i) => { const [a, m] = hoy().split('-').map(Number); return new Date(Date.UTC(a!, m! - 1 - i, 1)).toISOString().slice(0, 7); });

const ESTADO: Record<string, { texto: string; clase: string }> = {
    preparada: { texto: 'Lista para emitir', clase: 'medio' }, emitiendo: { texto: 'Emitiendo…', clase: 'medio' },
    dudosa: { texto: 'Falta confirmar', clase: 'mal' }, rechazada: { texto: 'Rechazada por ARCA', clase: 'mal' }, autorizada: { texto: 'Autorizada', clase: 'ok' },
};

export function FacturacionArca() {
    const [vista, setVista] = useState<Vista>(vistaPedida);
    useEffect(olvidarVistaPedida, []);
    const [mes, setMes] = useState(() => hoy().slice(0, 7));
    const [r, setR] = useState<ResumenArca | null>(null);
    const [cfg, setCfg] = useState<ConfigArca | null>(null);
    const [error, setError] = useState<string>();
    const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
    const [ocupado, setOcupado] = useState('');
    const [buscar, setBuscar] = useState('');
    const [nueva, setNueva] = useState(false);
    const [emitir, setEmitir] = useState<FacturaArca | null>(null);
    const [detalle, setDetalle] = useState<FacturaArca | null>(null);
    const [cobro, setCobro] = useState<FacturaArca | null>(null);
    const [nota, setNota] = useState<FacturaArca | null>(null);

    const cargar = useCallback(async () => {
        setError(undefined);
        try {
            const [a, b] = await Promise.all([resumenArca(`${mes}-01`, finDeMes(mes)), configArca()]);
            setR(a); setCfg(b);
        } catch (e) { setError((e as Error).message); }
    }, [mes]);
    useEffect(() => { void cargar(); }, [cargar]);

    // Hace algo con una factura, avisa cómo salió y refresca.
    const hacer = async (id: string, f: () => Promise<string | void>) => {
        setOcupado(id); setAviso(null);
        try { const texto = await f(); if (texto) setAviso({ ok: true, texto }); } catch (e) { setAviso({ ok: false, texto: (e as Error).message }); }
        await cargar(); setOcupado('');
    };
    const verPdf = (f: FacturaArca) => { pdfArca(f.id).catch((e) => setAviso({ ok: false, texto: (e as Error).message })); };

    const q = buscar.trim().toLowerCase();
    const coincide = (f: FacturaArca) => !q || f.razon_social.toLowerCase().includes(q) || f.nombre.toLowerCase().includes(q);
    const prueba = r?.ambiente === 'homologacion';
    const vencidas = r?.por_cobrar.filter((f) => f.vencida).length ?? 0;
    const lista = !!cfg && cfg.faltan.length === 0 && cfg.credenciales[cfg.datos.ambiente].certificado;

    return (
        <section className="facturacion">
            <header className="fac-cab">
                <div>
                    <h2>Facturación</h2>
                    <p className="sub">Facturas y notas de crédito directo con ARCA. Pedilas en el chat o armalas acá: se emiten recién cuando confirmás el importe.</p>
                </div>
                <nav className="segmentos" aria-label="Secciones de Facturación">
                    {VISTAS.map(([id, etq]) => (
                        <button key={id} className={vista === id ? 'on' : ''} aria-current={vista === id ? 'page' : undefined} onClick={() => setVista(id)}>
                            {etq}{id === 'cobranzas' && vencidas > 0 ? <span className="cab-num">{vencidas}</span> : null}
                        </button>
                    ))}
                </nav>
                <div className="fac-botones"><button className="pub-primario" onClick={() => setNueva(true)} disabled={!cfg}>+ Nueva factura</button></div>
            </header>

            {error && <p className="error" role="alert">Error: {error}</p>}
            {aviso && <p className={`pub-aviso ${aviso.ok ? 'ok' : 'mal'}`} role="status">{aviso.texto} <button className="enlace" onClick={() => setAviso(null)}>Cerrar</button></p>}
            {prueba && (
                <p className="pub-aviso arca-prueba"><strong>Modo prueba.</strong> Lo que emitas acá no tiene validez fiscal.{' '}
                    {vista !== 'config' && <button className="enlace" onClick={() => setVista('config')}>{lista ? 'Pasar a facturación real' : 'Ver qué falta para facturar'}</button>}
                </p>
            )}

            {vista === 'config' && cfg && <ConfigFiscal cfg={cfg} recargar={cargar} />}

            {vista !== 'config' && r && (
                <div className="fac-kpis">
                    <div><span>Facturado en {nombreMes(mes)}</span><strong>{plata(r.totales.facturado)}</strong><small>{r.totales.cantidad} {r.totales.cantidad === 1 ? 'comprobante' : 'comprobantes'} · IVA {plata(r.totales.iva)}</small></div>
                    <div className={r.pendientes.length ? 'atencion' : ''}><span>Sin emitir</span><strong>{r.pendientes.length}</strong><small>{r.pendientes.length ? (r.pendientes.length === 1 ? 'espera tu confirmación' : 'esperan tu confirmación') : 'nada pendiente'}</small></div>
                    <div><span>Por cobrar</span><strong>{plata(r.totales.por_cobrar)}</strong><small>{r.por_cobrar.length} {r.por_cobrar.length === 1 ? 'factura' : 'facturas'}</small></div>
                    <div className={r.totales.vencido ? 'mal' : ''}><span>Vencido</span><strong>{plata(r.totales.vencido)}</strong><small>{vencidas} {vencidas === 1 ? 'factura' : 'facturas'}</small></div>
                </div>
            )}

            {vista === 'emitidas' && r && r.pendientes.length > 0 && (
                <section className="fac-preparadas" aria-labelledby="arca-pend">
                    <h3 id="arca-pend">Sin emitir <small>({r.pendientes.length})</small></h3>
                    <ul>
                        {r.pendientes.map((f) => (
                            <li key={f.id}>
                                <div className="fac-prep-dato">
                                    <strong>{f.nombre} · {f.razon_social}</strong>
                                    <span>{plata(f.total)} · {f.renglones.length === 1 ? f.renglones[0]!.descripcion : `${f.renglones.length} renglones`} <span className={`pub-estado ${ESTADO[f.estado]?.clase ?? ''}`}>{ESTADO[f.estado]?.texto ?? f.estado}</span></span>
                                    {f.error && <span className="arca-error">{f.error}</span>}
                                </div>
                                <div className="fac-prep-botones">
                                    <button className="boton-fantasma" onClick={() => verPdf(f)}>Ver PDF</button>
                                    {f.estado === 'preparada' && <button className="pub-primario" disabled={!!ocupado} onClick={() => setEmitir(f)}>Emitir</button>}
                                    {f.estado === 'dudosa' && <button className="pub-primario" disabled={!!ocupado} onClick={() => void hacer(f.id, async () => `Autorizada: ${(await verificarArca(f.id)).factura.nombre ?? 'listo'}`)}>{ocupado === f.id ? 'Consultando…' : 'Consultar en ARCA'}</button>}
                                    {(f.estado === 'preparada' || f.estado === 'rechazada') && <button className="boton-fantasma peligro" disabled={!!ocupado} onClick={() => void hacer(f.id, async () => { await descartarArca(f.id); })}>Descartar</button>}
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {vista !== 'config' && r && (
                <div className="fac-filtros">
                    <label className="solo-lector" htmlFor="arca-buscar">Buscar</label>
                    <input id="arca-buscar" type="search" placeholder="Buscar cliente o número…" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
                    {vista === 'emitidas' && (
                        <>
                            <label className="solo-lector" htmlFor="arca-mes">Mes</label>
                            <select id="arca-mes" value={mes} onChange={(e) => setMes(e.target.value)}>{ultimosMeses().map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
                            <button className="boton-fantasma" disabled={!r.emitidas.length} onClick={() => { ventasArca(mes).catch((e) => setError((e as Error).message)); }}>Descargar para el contador</button>
                        </>
                    )}
                </div>
            )}

            {vista === 'emitidas' && r && (r.emitidas.filter(coincide).length === 0 ? <p className="fac-vacio">No hay facturas emitidas {q ? 'con ese filtro' : `en ${nombreMes(mes)}`}.</p> : (
                <div className="fac-tabla" role="table" aria-label="Facturas emitidas">
                    <div className="fac-fila fac-titulos" role="row">{['Fecha', 'Comprobante', 'Cliente', 'CAE'].map((t) => <span key={t} role="columnheader">{t}</span>)}<span role="columnheader" className="num">Total</span><span role="columnheader" className="num">Saldo</span></div>
                    {r.emitidas.filter(coincide).map((f) => (
                        <button key={f.id} className="fac-fila" role="row" onClick={() => setDetalle(f)}>
                            <span role="cell">{fecha(f.fecha)}</span><span role="cell" className="fac-nro">{f.nombre}</span><span role="cell" className="fac-cliente">{f.razon_social}</span>
                            <span role="cell" className="arca-cae">{f.cae}</span><span role="cell" className="num">{f.es_nota_credito ? '− ' : ''}{plata(f.total)}</span>
                            <span role="cell" className="num">{f.es_nota_credito ? '—' : f.saldo > 0 ? plata(f.saldo) : f.acreditado >= f.total ? <span className="fac-nota">Anulada</span> : <span className="fac-cobrada">Cobrada</span>}</span>
                        </button>
                    ))}
                </div>
            ))}

            {vista === 'cobranzas' && r && (r.por_cobrar.filter(coincide).length === 0 ? <p className="fac-vacio">No hay facturas con saldo pendiente.</p> : (
                <div className="fac-tabla" role="table" aria-label="Cobranzas">
                    <div className="fac-fila fac-titulos fac-cobr" role="row">{['Cliente', 'Factura', 'Vence'].map((t) => <span key={t} role="columnheader">{t}</span>)}<span role="columnheader" className="num">Saldo</span><span role="columnheader" /></div>
                    {r.por_cobrar.filter(coincide).map((f) => (
                        <div key={f.id} className={`fac-fila fac-cobr ${f.vencida ? 'vencida' : ''}`} role="row">
                            <span role="cell" className="fac-cliente">{f.razon_social}</span>
                            <span role="cell"><button className="enlace" onClick={() => setDetalle(f)}>{f.nombre}</button><small>{fecha(f.fecha)}{f.dias > 0 && `, hace ${f.dias} ${f.dias === 1 ? 'día' : 'días'}`}</small></span>
                            <span role="cell">{fecha(f.vence_pago)} {f.vencida && <span className="pub-estado mal">Vencida</span>}</span>
                            <span role="cell" className="num">{plata(f.saldo)}{f.saldo < f.total && <small>de {plata(f.total)}</small>}</span>
                            <span role="cell" className="fac-accion arca-dos">
                                <button className="boton-fantasma" onClick={() => setCobro(f)} disabled={!!ocupado}>Registrar cobro</button>
                                <button className="boton-fantasma" disabled={!!ocupado || prueba} title={prueba ? 'En modo prueba no se escribe a clientes' : undefined} onClick={() => void hacer(f.id, async () => (await correoArca(f.id, 'recordatorio')).detalle)}>Recordar</button>
                            </span>
                        </div>
                    ))}
                </div>
            ))}

            {nueva && cfg && <NuevaFactura cfg={cfg} cerrar={() => setNueva(false)} lista={(f) => { setNueva(false); setVista('emitidas'); void cargar(); setEmitir(f); }} />}
            {emitir && <Emitir f={emitir} prueba={!!prueba} faltan={cfg?.faltan ?? []} cerrar={() => setEmitir(null)} verPdf={() => verPdf(emitir)} termino={(ok, texto) => { setEmitir(null); setAviso({ ok, texto }); void cargar(); }} />}
            {cobro && <Cobro f={cobro} cerrar={() => setCobro(null)} listo={(t) => { setCobro(null); setAviso({ ok: true, texto: t }); void cargar(); }} />}
            {nota && <NotaCredito f={nota} cerrar={() => setNota(null)} lista={(f) => { setNota(null); setDetalle(null); setVista('emitidas'); void cargar(); setEmitir(f); }} />}
            {detalle && !nota && (
                <Detalle f={detalle} prueba={!!prueba} cerrar={() => setDetalle(null)} verPdf={() => verPdf(detalle)} anular={() => setNota(detalle)} cambio={() => void cargar()}
                    mandar={() => { const f = detalle; setDetalle(null); void hacer(f.id, async () => (await correoArca(f.id, 'factura')).detalle); }} />
            )}
        </section>
    );
}

function Ventana({ titulo, cerrar, ocupado, angosta, children }: { titulo: string; cerrar: () => void; ocupado?: boolean; angosta?: boolean; children: ReactNode }) {
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado) cerrar(); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [cerrar, ocupado]);
    return (
        <div className="pub-modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) cerrar(); }}>
            <div className={`pub-modal fac-nueva ${angosta ? 'arca-angosta' : ''}`} role="dialog" aria-modal="true" aria-labelledby="arca-ventana">
                <div className="gen-cab"><h2 id="arca-ventana">{titulo}</h2><button className="pub-cerrar" onClick={cerrar} aria-label="Cerrar" disabled={ocupado}>✕</button></div>
                {children}
            </div>
        </div>
    );
}

function Renglones({ f }: { f: FacturaArca }) {
    return (
        <>
            <div className="fac-renglones-wrap">
                <table className="fac-renglones">
                    <thead><tr><th>Descripción</th><th className="num">Cant.</th><th className="num">Unitario s/IVA</th><th className="num">IVA</th><th className="num">Subtotal</th></tr></thead>
                    <tbody>{f.renglones.map((x, i) => <tr key={i}><td>{x.descripcion}</td><td className="num">{x.cantidad.toLocaleString('es-AR')}</td><td className="num">{plata(x.unitario)}</td><td className="num">{x.iva.toLocaleString('es-AR')}%</td><td className="num">{plata(x.subtotal)}</td></tr>)}</tbody>
                </table>
            </div>
            <dl className="fac-totales">
                <div><dt>Neto</dt><dd>{plata(f.neto)}</dd></div>
                {f.alicuotas.map((a) => <div key={a.iva}><dt>IVA {a.iva.toLocaleString('es-AR')}%</dt><dd>{plata(a.importe)}</dd></div>)}
                <div className="total"><dt>Total</dt><dd>{plata(f.total)}</dd></div>
            </dl>
        </>
    );
}

function Emitir({ f, prueba, faltan, cerrar, verPdf, termino }: { f: FacturaArca; prueba: boolean; faltan: string[]; cerrar: () => void; verPdf: () => void; termino: (ok: boolean, texto: string) => void }) {
    const [ocupado, setOcupado] = useState(false);
    const [confirmo, setConfirmo] = useState(false);
    const nombre = `${f.es_nota_credito ? 'Nota de crédito' : 'Factura'} ${f.clase}`;
    async function mandar() {
        setOcupado(true);
        try { const r = await emitirArca(f.id, f.total); termino(true, `${nombre} emitida${prueba ? ' en modo prueba' : ''}. CAE ${r.factura.cae}.`); } catch (e) { termino(false, (e as Error).message); }
    }
    return (
        <Ventana titulo={`Emitir ${nombre}`} cerrar={cerrar} ocupado={ocupado}>
            <div className="fac-vista">
                <div className="fac-vista-cab"><strong>{f.razon_social}</strong><span>{f.doc_nro === '0' ? 'Consumidor final sin identificar' : `CUIT o DNI ${f.doc_nro}`}</span></div>
                <Renglones f={f} />
                {f.condicion_venta && <p className="fac-obs">{f.condicion_venta}{f.vence_pago && !f.es_nota_credito ? `, vence el ${fecha(f.vence_pago)}` : ''}</p>}
                {f.observaciones && <p className="fac-obs">{f.observaciones}</p>}
                {f.avisos.map((a) => <p key={a} className="gen-aviso">{a}</p>)}
            </div>
            {faltan.length > 0 ? <p className="pub-aviso mal">Antes de emitir falta: {faltan.join(', ')}. Se completa en Datos y ARCA; la factura queda guardada.</p> : (
                <label className="arca-confirmo"><input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
                    <span>{prueba ? <>Emitir de prueba por <strong>{plata(f.total)}</strong>, sin validez fiscal.</> : <>Los datos están bien. Emitir por <strong>{plata(f.total)}</strong>: es un comprobante fiscal y no se puede borrar.</>}</span>
                </label>
            )}
            <div className="fac-vista-acciones">
                <button className="pub-primario" onClick={() => void mandar()} disabled={ocupado || !confirmo || faltan.length > 0}>{ocupado ? 'Pidiendo el CAE a ARCA…' : 'Emitir'}</button>
                <button className="boton-fantasma" onClick={verPdf} disabled={ocupado}>Ver borrador en PDF</button>
                <button className="boton-fantasma" onClick={cerrar} disabled={ocupado}>Dejar para después</button>
            </div>
        </Ventana>
    );
}

function Detalle({ f, prueba, cerrar, verPdf, anular, mandar, cambio }: { f: FacturaArca; prueba: boolean; cerrar: () => void; verPdf: () => void; anular: () => void; mandar: () => void; cambio: () => void }) {
    const [cobros, setCobros] = useState<CobroArca[]>([]);
    const [error, setError] = useState<string>();
    const cargar = useCallback(() => { cobrosArca(f.id).then((r) => setCobros(r.cobros)).catch(() => undefined); }, [f.id]);
    useEffect(() => { cargar(); }, [cargar]);
    async function borrar(c: CobroArca) {
        if (!window.confirm(`¿Borrar el cobro de ${plata(c.importe)} del ${fecha(c.fecha)}? La factura vuelve a figurar con ese saldo.`)) return;
        try { await borrarCobroArca(c.id); cargar(); cambio(); } catch (e) { setError((e as Error).message); }
    }
    return (
        <Ventana titulo={f.nombre} cerrar={cerrar}>
            <div className="fac-vista">
                <div className="fac-vista-cab"><strong>{f.razon_social}</strong><span>{fecha(f.fecha)}</span></div>
                <Renglones f={f} />
                <dl className="fac-datos">
                    <div><dt>CAE</dt><dd>{f.cae} (vence {fecha(f.cae_vto)})</dd></div>
                    {!f.es_nota_credito && <div><dt>Vencimiento</dt><dd>{fecha(f.vence_pago)}</dd></div>}
                    {f.acreditado > 0 && <div><dt>Notas de crédito</dt><dd>{plata(f.acreditado)}</dd></div>}
                    {f.observaciones && <div><dt>Observaciones</dt><dd>{f.observaciones}</dd></div>}
                </dl>
                {cobros.length > 0 && <ul className="arca-cobros">{cobros.map((c) => <li key={c.id}><span>Cobrado {plata(c.importe)} el {fecha(c.fecha)}{c.medio ? `, ${c.medio}` : ''}</span><button className="enlace" onClick={() => void borrar(c)}>Borrar</button></li>)}</ul>}
                {error && <p className="error" role="alert">{error}</p>}
            </div>
            <div className="fac-vista-acciones">
                <button className="pub-primario" onClick={verPdf}>Ver PDF</button>
                <button className="boton-fantasma" onClick={mandar} disabled={prueba} title={prueba ? 'En modo prueba no se escribe a clientes' : undefined}>Mandar por correo</button>
                {!f.es_nota_credito && f.acreditado < f.total && <button className="boton-fantasma peligro" onClick={anular}>Hacer nota de crédito</button>}
            </div>
        </Ventana>
    );
}

function NotaCredito({ f, cerrar, lista }: { f: FacturaArca; cerrar: () => void; lista: (f: FacturaArca) => void }) {
    const disponible = Math.round((f.total - f.acreditado) * 100) / 100;
    const [todo, setTodo] = useState(true);
    const [importe, setImporte] = useState('');
    const [motivo, setMotivo] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [error, setError] = useState<string>();
    async function preparar() {
        const n = numero(importe);
        if (!todo && !(n > 0)) { setError('Poné el importe.'); return; }
        setOcupado(true); setError(undefined);
        try { lista((await notaCreditoArca(f.id, todo ? null : n, motivo.trim())).factura); } catch (e) { setError((e as Error).message); setOcupado(false); }
    }
    return (
        <Ventana titulo={`Nota de crédito de ${f.nombre}`} cerrar={cerrar} ocupado={ocupado} angosta>
            <div className="fac-form">
                <label className="fac-check"><input type="radio" name="nc" checked={todo} onChange={() => setTodo(true)} /> Por todo: {plata(disponible)}</label>
                <label className="fac-check"><input type="radio" name="nc" checked={!todo} onChange={() => setTodo(false)} /> Por una parte</label>
                {!todo && <label htmlFor="nc-importe">Importe con IVA<input id="nc-importe" inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} /></label>}
                <label htmlFor="nc-motivo">Motivo (sale impreso)<input id="nc-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: devolución de 2 bidones" /></label>
                {error && <p className="error" role="alert">{error}</p>}
                <button className="pub-primario" onClick={() => void preparar()} disabled={ocupado}>{ocupado ? 'Preparando…' : 'Preparar nota de crédito'}</button>
            </div>
        </Ventana>
    );
}

function Cobro({ f, cerrar, listo }: { f: FacturaArca; cerrar: () => void; listo: (t: string) => void }) {
    const [importe, setImporte] = useState(f.saldo.toLocaleString('es-AR', { minimumFractionDigits: 2 }));
    const [dia, setDia] = useState(hoy());
    const [medio, setMedio] = useState('Transferencia');
    const [ocupado, setOcupado] = useState(false);
    const [error, setError] = useState<string>();
    async function guardar() {
        setOcupado(true); setError(undefined);
        try { const r = await cobrarArca(f.id, { importe: numero(importe), fecha: dia, medio: medio || null }); listo(r.saldo > 0 ? `Cobro registrado. Quedan ${plata(r.saldo)} de ${f.razon_social}.` : `${f.nombre} de ${f.razon_social}: cobrada.`); } catch (e) { setError((e as Error).message); setOcupado(false); }
    }
    return (
        <Ventana titulo="Registrar cobro" cerrar={cerrar} ocupado={ocupado} angosta>
            <div className="fac-form">
                <p className="fac-obs">{f.nombre} de {f.razon_social}. Saldo: {plata(f.saldo)}.</p>
                <div className="fac-form-fila">
                    <label htmlFor="cob-importe">Importe<input id="cob-importe" inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} /></label>
                    <label htmlFor="cob-fecha">Fecha<input id="cob-fecha" type="date" max={hoy()} value={dia} onChange={(e) => setDia(e.target.value)} /></label>
                    <label htmlFor="cob-medio">Medio<select id="cob-medio" value={medio} onChange={(e) => setMedio(e.target.value)}>{['Transferencia', 'Cheque', 'Echeq', 'Efectivo', 'Tarjeta', 'Otro'].map((m) => <option key={m}>{m}</option>)}</select></label>
                </div>
                {error && <p className="error" role="alert">{error}</p>}
                <button className="pub-primario" onClick={() => void guardar()} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar cobro'}</button>
            </div>
        </Ventana>
    );
}

interface FilaRenglon { descripcion: string; cantidad: string; precio: string; iva: string }
const vacio = (): FilaRenglon => ({ descripcion: '', cantidad: '1', precio: '', iva: '' });
type Candidato = { id: string; nombre: string; cuit: string | null; email: string | null };

function NuevaFactura({ cfg, cerrar, lista }: { cfg: ConfigArca; cerrar: () => void; lista: (f: FacturaArca) => void }) {
    const [origen, setOrigen] = useState<'renglones' | 'presupuesto'>('renglones');
    const [presupuesto, setPresupuesto] = useState('');
    const [cliente, setCliente] = useState('');
    const [elegido, setElegido] = useState<string | null>(null);
    const [fiscal, setFiscal] = useState({ razon_social: '', documento: '', condicion_iva: '', domicilio: '', email: '' });
    const [verFiscal, setVerFiscal] = useState(false);
    const [moneda, setMoneda] = useState<'ARS' | 'USD'>('ARS');
    const [conIva, setConIva] = useState(false);
    const [dolar, setDolar] = useState('');
    const [filas, setFilas] = useState<FilaRenglon[]>([vacio()]);
    const [dias, setDias] = useState(String(cfg.datos.dias_pago));
    const [obs, setObs] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [error, setError] = useState<string>();
    const [candidatos, setCandidatos] = useState<Candidato[]>([]);
    const cambiar = (i: number, k: keyof FilaRenglon, v: string) => setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, [k]: v } : f)));

    async function preparar() {
        setError(undefined); setCandidatos([]);
        const d: PedidoArca = {
            cliente: elegido ?? cliente.trim(),
            datos_cliente: Object.fromEntries(Object.entries(fiscal).map(([k, v]) => [k, v.trim() || null])),
            dias_pago: /^\d+$/.test(dias.trim()) ? Number(dias) : null, observaciones: obs.trim() || null,
        };
        if (origen === 'presupuesto') {
            if (!presupuesto.trim()) { setError('Poné el número de presupuesto.'); return; }
            d.cotizacion = presupuesto.trim();
        } else {
            if (!d.cliente && !fiscal.razon_social.trim()) { setError('Poné el cliente.'); return; }
            const rs = filas.filter((f) => f.descripcion.trim() || f.precio.trim());
            if (!rs.length || rs.some((f) => !f.descripcion.trim() || !(numero(f.cantidad) > 0) || !(numero(f.precio) > 0))) { setError('Cada renglón necesita descripción, cantidad y precio.'); return; }
            if (rs.some((f) => !f.iva)) { setError('Elegí el IVA de cada renglón.'); return; }
            d.renglones = rs.map((f) => ({ descripcion: f.descripcion.trim(), cantidad: numero(f.cantidad), precio_unitario: numero(f.precio), iva_pct: Number(f.iva) }));
            d.moneda = moneda; d.precios_con_iva = conIva;
        }
        if (numero(dolar) > 0) d.tipo_cambio = numero(dolar);
        setOcupado(true);
        try { lista((await prepararArca(d)).factura); } catch (e) {
            setError((e as Error).message); setOcupado(false);
            const c = e instanceof ErrorApi ? e.datos.candidatos : null;
            if (Array.isArray(c)) setCandidatos(c as Candidato[]);
            else if (/CUIT|condición de IVA|no está en Clientes|identificar/i.test((e as Error).message)) setVerFiscal(true);
        }
    }

    return (
        <Ventana titulo="Nueva factura" cerrar={cerrar} ocupado={ocupado}>
            <div className="fac-form">
                <div className="segmentos fac-modo" role="group" aria-label="De dónde sale la factura">
                    <button className={origen === 'renglones' ? 'on' : ''} aria-pressed={origen === 'renglones'} onClick={() => setOrigen('renglones')}>Producto por producto</button>
                    <button className={origen === 'presupuesto' ? 'on' : ''} aria-pressed={origen === 'presupuesto'} onClick={() => setOrigen('presupuesto')}>Desde un presupuesto</button>
                </div>
                <div className="fac-form-fila">
                    {origen === 'presupuesto' && <label htmlFor="nf-pres">Presupuesto N°<input id="nf-pres" value={presupuesto} onChange={(e) => setPresupuesto(e.target.value)} placeholder="Ej.: 12" /></label>}
                    <label htmlFor="nf-cliente" className="fac-ancho">Cliente{origen === 'presupuesto' ? ' (vacío: el del presupuesto)' : ''}
                        <input id="nf-cliente" value={cliente} onChange={(e) => { setCliente(e.target.value); setElegido(null); }} placeholder="Nombre, email o CUIT, como está en Clientes" />
                    </label>
                    <label htmlFor="nf-dias">Plazo de pago (días)<input id="nf-dias" inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value)} /></label>
                </div>
                {candidatos.length > 0 && <div className="fac-candidatos">{candidatos.map((c) => <button key={c.id} className="chip" onClick={() => { setCliente(c.nombre); setElegido(c.id); setCandidatos([]); setError(undefined); }}>{c.nombre}{c.cuit ? `, ${c.cuit}` : c.email ? `, ${c.email}` : ''}</button>)}</div>}

                <details className="arca-fiscal" open={verFiscal} onToggle={(e) => setVerFiscal(e.currentTarget.open)}>
                    <summary>Datos fiscales del cliente (solo si faltan en su ficha; quedan guardados)</summary>
                    <div className="fac-form-fila">
                        <label htmlFor="nf-rs" className="fac-ancho">Razón social<input id="nf-rs" value={fiscal.razon_social} onChange={(e) => setFiscal({ ...fiscal, razon_social: e.target.value })} /></label>
                        <label htmlFor="nf-doc">CUIT o DNI<input id="nf-doc" inputMode="numeric" value={fiscal.documento} onChange={(e) => setFiscal({ ...fiscal, documento: e.target.value })} /></label>
                        <label htmlFor="nf-cond">Condición de IVA<select id="nf-cond" value={fiscal.condicion_iva} onChange={(e) => setFiscal({ ...fiscal, condicion_iva: e.target.value })}><option value="">La de su ficha</option>{cfg.condiciones.map((c) => <option key={c.id} value={c.id}>{c.texto} (factura {c.clase})</option>)}</select></label>
                        <label htmlFor="nf-dom" className="fac-ancho">Domicilio<input id="nf-dom" value={fiscal.domicilio} onChange={(e) => setFiscal({ ...fiscal, domicilio: e.target.value })} /></label>
                        <label htmlFor="nf-mail">Email<input id="nf-mail" type="email" value={fiscal.email} onChange={(e) => setFiscal({ ...fiscal, email: e.target.value })} /></label>
                    </div>
                </details>

                {origen === 'renglones' && (
                    <>
                        <div className="fac-form-fila">
                            <label htmlFor="nf-moneda">Precios en<select id="nf-moneda" value={moneda} onChange={(e) => setMoneda(e.target.value as 'ARS' | 'USD')}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
                            <label htmlFor="nf-iva">Los precios son<select id="nf-iva" value={conIva ? 'con' : 'mas'} onChange={(e) => setConIva(e.target.value === 'con')}><option value="mas">Sin IVA (más IVA)</option><option value="con">Con IVA incluido</option></select></label>
                            {moneda === 'USD' && <label htmlFor="nf-dolar">Dólar<input id="nf-dolar" inputMode="decimal" value={dolar} onChange={(e) => setDolar(e.target.value)} placeholder="Oficial del día" /></label>}
                        </div>
                        <div className="fac-items arca-items" role="group" aria-label="Renglones">
                            <div className="fac-item fac-item-tit" aria-hidden="true"><span>Descripción</span><span>Cant.</span><span>Precio unitario</span><span>IVA</span><span /></div>
                            {filas.map((f, i) => (
                                <div key={i} className="fac-item">
                                    <input aria-label={`Descripción del renglón ${i + 1}`} value={f.descripcion} onChange={(e) => cambiar(i, 'descripcion', e.target.value)} placeholder="BioFungi x 20 L" />
                                    <input aria-label={`Cantidad del renglón ${i + 1}`} inputMode="decimal" value={f.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value)} />
                                    <input aria-label={`Precio del renglón ${i + 1}`} inputMode="decimal" value={f.precio} onChange={(e) => cambiar(i, 'precio', e.target.value)} placeholder={moneda === 'USD' ? 'US$' : '$'} />
                                    <select aria-label={`IVA del renglón ${i + 1}`} value={f.iva} onChange={(e) => cambiar(i, 'iva', e.target.value)}><option value="">Elegir</option>{ALICUOTAS.map((a) => <option key={a} value={a}>{String(a).replace('.', ',')}%</option>)}</select>
                                    <button className="fac-quitar" onClick={() => setFilas((fs) => (fs.length > 1 ? fs.filter((_, j) => j !== i) : [vacio()]))} aria-label={`Quitar renglón ${i + 1}`}>✕</button>
                                </div>
                            ))}
                            <button className="boton-fantasma fac-sumar" onClick={() => setFilas((fs) => [...fs, vacio()])}>+ Agregar renglón</button>
                        </div>
                    </>
                )}
                <label htmlFor="nf-obs" className="fac-ancho">Observaciones (salen en la factura)<input id="nf-obs" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ej.: orden de compra 4512" /></label>
                {error && <p className="error" role="alert">{error}</p>}
                <button className="pub-primario" onClick={() => void preparar()} disabled={ocupado}>{ocupado ? 'Preparando…' : 'Preparar factura'}</button>
            </div>
        </Ventana>
    );
}
