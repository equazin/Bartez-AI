// Inicio de Bio Productos: el recorrido de la venta es el mapa. Los cuatro pasos
// hacen de eje y cada cliente cuelga del paso en que está. Se arrastra, se acerca
// y al tocar un cliente aparece qué conviene hacer.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaReact, type PointerEvent as PunteroReact } from 'react';
import { listarAcciones, listarEnviosFallidos, mapaNegocio, resumenHoy, type AccionPendiente, type Mapa, type ResumenHoy } from '../../api/client.ts';
import { correoArca, resumenArca, type ResumenArca } from '../../api/arca.ts';
import { preguntarABartez } from '../../lib/bartez.ts';
import { abrirEnCotizador } from '../../lib/cotizador.ts';
import { abrirFacturacion } from '../../lib/facturacion.ts';
import { armarRecorrido, unirClientes, type Boton, type DatosPaso, type Parada, type Paso } from './recorrido.ts';

type IrA = (t: 'acciones' | 'cotizador' | 'facturacion' | 'seguimientos' | 'prospeccion') => void;
type Punto = [number, number];

const TZ = 'America/Argentina/Buenos_Aires';
const POR_PASO = 4;             // cuántos cuelgan de cada paso; el resto está en la lista del paso
const CHICO = 640;
const QUIETA = { k: 1, x: 0, y: 0 };
// En el mapa va el nombre corto, sin la aclaración entre paréntesis; el detalle lo muestra completo.
const corto = (s: string, n: number) => { const x = s.replace(/\s*\([^)]*\)$/, '') || s; return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };
const diaCorto = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { timeZone: TZ, day: 'numeric', month: 'numeric' });

// Dónde va cada uno. Ancho: el eje es horizontal y los clientes van arriba y abajo.
// Celular: el eje baja por la izquierda y los clientes salen a la derecha.
function ubicar(pasos: DatosPaso[], W: number): { H: number; ejes: Punto[]; lugar: Map<string, Punto>; chico: boolean } {
    const lugar = new Map<string, Punto>();
    const chico = W < CHICO;
    if (chico) {
        let y = 0;
        const ejes = pasos.map((p): Punto => {
            const n = Math.min(p.paradas.length, POR_PASO), alto = Math.max(n * 58, 100) + 34;
            p.paradas.slice(0, POR_PASO).forEach((c, i) => lugar.set(c.id, [W * 0.44, y + alto / 2 + (i - (n - 1) / 2) * 58 - 10]));
            y += alto;
            return [54, y - alto / 2 - 10];
        });
        return { H: y, ejes, lugar, chico };
    }
    const H = 480, eje = 222, lado = Math.min(58, W * 0.06);
    const ejes = pasos.map((_, i): Punto => [W * (0.14 + i * 0.24), eje]);
    const puestos: Punto[][] = [[], [[0, 72]], [[0, 72], [lado, 366]], [[0, 72], [-lado, 410], [lado, 350]], [[-lado, 62], [lado, 128], [-lado, 410], [lado, 350]]];
    pasos.forEach((p, i) => {
        const l = p.paradas.slice(0, POR_PASO);
        l.forEach((c, j) => { const [dx, y] = puestos[l.length]![j]!; lugar.set(c.id, [Math.min(W - 84, Math.max(84, ejes[i]![0] + dx)), y]); });
    });
    return { H, ejes, lugar, chico };
}

function MapaRecorrido({ pasos, sel, paso, elegir, elegirPaso, soloUrgente, cambiarUrgente }: {
    pasos: DatosPaso[]; sel: string | null; paso: Paso | null; elegir: (id: string | null) => void; elegirPaso: (p: Paso | null) => void;
    soloUrgente: boolean; cambiarUrgente: () => void;
}) {
    const caja = useRef<HTMLDivElement>(null);
    const [W, setW] = useState(960);
    const [cam, setCam] = useState(QUIETA);
    const [arrastrando, setArrastrando] = useState(false);
    const inicio = useRef<{ x: number; y: number; cx: number; cy: number; movio: boolean } | null>(null);

    useLayoutEffect(() => {
        const el = caja.current;
        if (!el) return;
        const medir = () => { if (el.clientWidth) setW(Math.round(el.clientWidth)); };
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const { H, ejes, lugar, chico } = useMemo(() => ubicar(pasos, W), [pasos, W]);
    const visibles = useMemo(() => pasos.flatMap((p) => p.paradas.slice(0, POR_PASO)), [pasos]);
    const uniones = useMemo(() => unirClientes(visibles), [visibles]);

    // Al elegir, la cámara se arrima sin mostrar el vacío de los bordes. Un refresco de datos no la mueve.
    useEffect(() => {
        const p = sel ? lugar.get(sel) : undefined;
        if (!p || chico) { setCam(QUIETA); return; }
        const k = 1.3, tope = (v: number, total: number) => Math.min(0, Math.max(total - total * k, v));
        setCam({ k, x: tope(W / 2 - p[0] * k, W), y: tope(H / 2 - p[1] * k, H) });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sel, paso, W, chico]);

    const elegida = visibles.find((p) => p.id === sel);
    const iguales = new Set(elegida?.cliente ? visibles.filter((p) => p.cliente === elegida.cliente).map((p) => p.id) : sel ? [sel] : []);
    const apagada = (p: Parada) => (!!paso && p.paso !== paso) || (soloUrgente && p.tono !== 'urgente') || (!!elegida && !iguales.has(p.id));
    const pasoApagado = (d: DatosPaso) => (!!paso || soloUrgente || !!elegida) && d.id !== paso && !d.paradas.some((p) => visibles.includes(p) && !apagada(p));

    const zoom = (f: number) => setCam((c) => { const k = Math.min(2.5, Math.max(0.7, c.k * f)), r = k / c.k; return { k, x: W / 2 - (W / 2 - c.x) * r, y: H / 2 - (H / 2 - c.y) * r }; });
    const alApretar = (e: PunteroReact) => { inicio.current = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, movio: false }; };
    const alMover = (e: PunteroReact<SVGSVGElement>) => {
        const i = inicio.current;
        // Con el dedo solo se arrastra si está acercado: si no, se corre la página.
        if (!i || (e.pointerType === 'mouse' && !e.buttons) || (e.pointerType === 'touch' && cam.k <= 1)) return;
        const dx = e.clientX - i.x, dy = e.clientY - i.y;
        if (!i.movio && Math.hypot(dx, dy) < 5) return;
        if (!i.movio) { i.movio = true; setArrastrando(true); e.currentTarget.setPointerCapture?.(e.pointerId); }
        setCam((c) => ({ ...c, x: i.cx + dx, y: i.cy + dy }));
    };
    const soltar = () => setArrastrando(false);
    // Un toque sin moverse elige; si se arrastró, no.
    const tocar = (hacer: () => void) => () => { const movio = inicio.current?.movio; inicio.current = null; if (!movio) hacer(); };
    const tecla = (hacer: () => void) => (e: TeclaReact) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); hacer(); } };

    const quieta = cam.k === 1 && !cam.x && !cam.y;
    const hayUrgente = pasos.some((p) => p.paradas.some((x) => x.tono === 'urgente'));
    const linea = (a: Punto, b: Punto) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;

    return (
        <div className={`rec-mapa ${arrastrando ? 'arrastrando' : ''}`}>
            <div className="rec-lienzo" ref={caja}>
                <svg
                    viewBox={`0 0 ${W} ${H}`} style={{ height: H, touchAction: cam.k > 1 ? 'none' : 'pan-y' }} role="group" aria-label="Mapa de la consulta al cobro"
                    onPointerDown={alApretar} onPointerMove={alMover} onPointerUp={soltar} onPointerCancel={() => { soltar(); inicio.current = null; }}
                    onClick={tocar(() => { elegir(null); elegirPaso(null); })}
                >
                    <rect width={W} height={H} fill="transparent" />
                    <g className="rec-camara" style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})` }}>
                        {ejes.slice(1).map((e, i) => (
                            <g key={i}><path className="rec-tramo" d={linea(ejes[i]!, e)} /><path className="rec-pulso" d={linea(ejes[i]!, e)} /></g>
                        ))}
                        {visibles.map((p) => (
                            <path key={p.id} className={`rec-hilo ${apagada(p) ? 'tenue' : ''}`} d={linea(ejes[pasos.findIndex((x) => x.id === p.paso)]!, lugar.get(p.id)!)} />
                        ))}
                        {uniones.map(([a, b]) => {
                            const [ax, ay] = lugar.get(a)!, [bx, by] = lugar.get(b)!;
                            const curva = chico ? `C${ax - 46} ${ay + 30} ${bx - 46} ${by - 30}` : `C${ax + W * 0.07} ${ay + (by - ay) * 0.45} ${bx - W * 0.06} ${by - (by - ay) * 0.3}`;
                            const fuera = [a, b].some((id) => apagada(visibles.find((p) => p.id === id)!));
                            return <path key={`${a}${b}`} className={`rec-hilo igual ${fuera ? 'tenue' : ''}`} d={`M${ax} ${ay}${curva} ${bx} ${by}`} />;
                        })}
                        {/* Tapa las líneas detrás de cada paso, también cuando está atenuado. */}
                        {pasos.map((d, i) => (
                            <g key={d.id} className="rec-fondo">
                                <circle cx={ejes[i]![0]} cy={ejes[i]![1]} r={34} />
                                {d.total > 0 && <rect x={ejes[i]![0] - 50} y={ejes[i]![1] + 30} width={100} height={(d.monto ? 38 : 20) + (d.total > Math.min(d.paradas.length, POR_PASO) ? 16 : 0)} />}
                            </g>
                        ))}
                        {visibles.map((p) => {
                            const [x, y] = lugar.get(p.id)!;
                            const arriba = !chico && y < ejes[0]![1];
                            const tx = chico ? x + 22 : x, ty = chico ? y - 2 : arriba ? y - 38 : y + 30;
                            const hacer = () => elegir(p.id === sel ? null : p.id);
                            return (
                                <g key={p.id} data-parada={p.id} className={`rec-pieza ${p.tono} ${chico ? 'al-lado' : ''} ${p.id === sel ? 'sel' : ''} ${apagada(p) ? 'tenue' : ''}`} role="button" tabIndex={0} aria-pressed={p.id === sel}
                                    aria-label={`${p.nombre}: ${p.estado}${p.monto ? `, ${p.monto}` : ''}`} onKeyDown={tecla(hacer)} onClick={(e) => { e.stopPropagation(); tocar(hacer)(); }}>
                                    <title>{p.nombre}</title>
                                    {chico ? <rect x={x - 24} y={y - 26} width={W - x + 24} height={52} fill="transparent" /> : <circle cx={x} cy={y} r={28} fill="transparent" />}
                                    <circle className="rec-aro" cx={x} cy={y} r={16} />
                                    <circle className="rec-bola" cx={x} cy={y} r={11} />
                                    <text x={tx} y={ty}>{corto(p.nombre, chico ? Math.floor((W - tx) / 8.2) : W < 900 ? 18 : 22)}</text>
                                    <text className="chi" x={tx} y={ty + 17}>{p.estado}</text>
                                </g>
                            );
                        })}
                        {pasos.map((d, i) => {
                            const [x, y] = ejes[i]!, mal = d.paradas.some((p) => p.tono === 'urgente'), resto = d.total - Math.min(d.paradas.length, POR_PASO);
                            const hacer = () => { elegir(null); elegirPaso(paso === d.id ? null : d.id); };
                            return (
                                <g key={d.id} data-paso={d.id} className={`rec-pieza rec-paso ${mal ? 'mal' : ''} ${d.total ? '' : 'vacio'} ${paso === d.id ? 'sel' : ''} ${pasoApagado(d) ? 'tenue' : ''}`} role="button" tabIndex={0} aria-pressed={paso === d.id}
                                    aria-label={`${d.nombre}: ${d.total}${d.monto ? `, ${d.monto}` : ''}`} onKeyDown={tecla(hacer)} onClick={(e) => { e.stopPropagation(); tocar(hacer)(); }}>
                                    <circle cx={x} cy={y} r={34} fill="transparent" />
                                    <circle className="rec-aro" cx={x} cy={y} r={30} />
                                    <circle className="rec-num" cx={x} cy={y} r={24} />
                                    <text className="num" x={x} y={y + 8}>{d.total > 999 ? '999+' : d.total}</text>
                                    <text className="nombre" x={x} y={y + 46}>{d.nombre}</text>
                                    {d.monto && !(chico && d.monto.length > 15) && <text className="chi" x={x} y={y + 63}>{d.monto}</text>}
                                    {resto > 0 && <text className="chi mas" x={x} y={y + (d.monto && !(chico && d.monto.length > 15) ? 79 : 63)}>y {resto} más</text>}
                                </g>
                            );
                        })}
                    </g>
                </svg>
            </div>
            <div className="rec-pie">
                <p className="rec-leyenda"><span className="urgente">Trabado</span><span className="tuyo">Espera algo tuyo</span><span className="curso">En curso</span></p>
                <div className="rec-herr">
                    <button className="rec-boton" aria-pressed={soloUrgente} onClick={cambiarUrgente} disabled={!hayUrgente && !soloUrgente}>Solo lo urgente</button>
                    <button className="rec-boton" onClick={() => zoom(1.25)} aria-label="Acercar">+</button>
                    <button className="rec-boton" onClick={() => zoom(0.8)} aria-label="Alejar">−</button>
                    {!quieta && <button className="rec-boton" onClick={() => { setCam(QUIETA); elegir(null); }}>Ver todo</button>}
                </div>
            </div>
        </div>
    );
}

function Detalle({ parada, paso, elegir, usar, ocupado }: { parada: Parada | null; paso: DatosPaso | null; elegir: (id: string) => void; usar: (b: Boton) => void; ocupado: boolean }) {
    const [historia, setHistoria] = useState(false);
    useEffect(() => setHistoria(false), [parada?.id]);
    if (parada) {
        return (
            <>
                <h2>{parada.nombre}</h2>
                <p>{parada.monto && <><strong>{parada.monto}</strong> · </>}<span className={parada.tono === 'urgente' ? 'rec-rojo' : undefined}>{parada.estado}</span></p>
                <p className="rec-que">{parada.que}</p>
                <div className="rec-acciones">
                    {parada.botones.map((b, i) => <button key={b.etiqueta} className={i === 0 ? 'btn-primario' : 'enlace'} disabled={ocupado} onClick={() => usar(b)}>{b.etiqueta}</button>)}
                    {parada.historia.length > 0 && <button className="enlace" aria-expanded={historia} onClick={() => setHistoria((v) => !v)}>{historia ? 'Ocultar historia' : 'Ver historia'}</button>}
                </div>
                {historia && <ol className="rec-historia">{parada.historia.map((h, i) => <li key={i}><span>{diaCorto(h.fecha)}</span>{h.texto}</li>)}</ol>}
            </>
        );
    }
    if (paso) {
        const resto = paso.total - paso.paradas.length;
        return (
            <>
                <h2>{paso.nombre}</h2>
                {paso.paradas.length === 0 ? <p className="rec-que">No hay nada en este paso.</p> : (
                    <ul className="rec-lista">
                        {paso.paradas.map((p) => <li key={p.id}><button className="rec-fila" onClick={() => elegir(p.id)}><strong>{p.nombre}</strong><span className={p.tono === 'urgente' ? 'rec-rojo' : undefined}>{p.estado}</span><span>{p.monto}</span></button></li>)}
                    </ul>
                )}
                {resto > 0 && <p className="rec-que">Hay {resto} más que no entran acá: están en {paso.id === 'presupuestos' ? 'Cotizador' : 'Clientes'}.</p>}
            </>
        );
    }
    return <p className="rec-que">Tocá un cliente o un paso y acá aparece qué conviene hacer.</p>;
}

export function InicioRecorrido({ irA }: { irA: IrA }) {
    const [datos, setDatos] = useState<{ mapa: Mapa | null; acciones: AccionPendiente[]; arca: ResumenArca | null; hoy: ResumenHoy | null } | null>(null);
    const [fallas, setFallas] = useState<string[]>([]);
    const [fallidos, setFallidos] = useState(0);
    const [cargando, setCargando] = useState(false);
    const [sel, setSel] = useState<string | null>(null);
    const [paso, setPaso] = useState<Paso | null>(null);
    const [soloUrgente, setSoloUrgente] = useState(false);
    const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
    const [ocupado, setOcupado] = useState(false);
    const detalle = useRef<HTMLElement>(null);

    // Cada parte se pide por separado: si una falla, el resto del recorrido se ve igual.
    const cargar = useCallback(async (forzar = false) => {
        setCargando(true);
        const hoy = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
        const [mapa, acciones, arca, dia, sinSalir] = await Promise.allSettled([mapaNegocio(forzar), listarAcciones('pendiente'), resumenArca(`${hoy.slice(0, 8)}01`, hoy), resumenHoy(forzar), listarEnviosFallidos()]);
        const mal: string[] = [];
        const leer = <T,>(r: PromiseSettledResult<T>, que: string): T | null => { if (r.status === 'fulfilled') return r.value; if (que) mal.push(que); return null; };
        const m = leer(mapa, 'las consultas y los presupuestos');
        const a = leer(acciones, 'lo que espera tu OK');
        const f = leer(arca, 'las facturas');
        setDatos({ mapa: m && Array.isArray(m.asistentes) ? m : null, acciones: a?.acciones ?? [], arca: f && Array.isArray(f.pendientes) ? f : null, hoy: leer(dia, '') });
        setFallidos(leer(sinSalir, '')?.acciones.length ?? 0);
        setFallas(mal);
        setCargando(false);
    }, []);
    useEffect(() => {
        void cargar();
        const t = setInterval(() => void cargar(), 60_000);
        return () => clearInterval(t);
    }, [cargar]);

    const pasos = useMemo(() => (datos ? armarRecorrido(datos.mapa, datos.acciones, datos.arca) : null), [datos]);
    const parada = pasos?.flatMap((p) => p.paradas).find((p) => p.id === sel) ?? null;
    // Si lo elegido ya no está al refrescar (se emitió, se cobró), se suelta.
    useEffect(() => { if (sel && pasos && !parada) setSel(null); }, [sel, pasos, parada]);
    useEffect(() => {
        const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSel(null); setPaso(null); } };
        window.addEventListener('keydown', tecla);
        return () => window.removeEventListener('keydown', tecla);
    }, []);

    // El detalle queda abajo del mapa: si no entra en la pantalla, se baja lo justo.
    const bajar = () => { setTimeout(() => detalle.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60); };
    const elegir = (id: string | null) => { setSel(id); setAviso(null); if (id) { setPaso(null); setSoloUrgente(false); bajar(); } };
    const elegirPaso = (p: Paso | null) => { setPaso(p); if (p) { setSoloUrgente(false); bajar(); } };

    const usar = async (b: Boton) => {
        if (b.pedido) { preguntarABartez(b.pedido); return; }
        if (b.recordar) {
            setOcupado(true);
            try { setAviso({ ok: true, texto: (await correoArca(b.recordar, 'recordatorio')).detalle }); await cargar(true); } catch (e) { setAviso({ ok: false, texto: (e as Error).message }); }
            setOcupado(false);
            return;
        }
        if (b.cotizacion) abrirEnCotizador(b.cotizacion);
        if (b.vista) abrirFacturacion(b.vista);
        if (b.ir) irA(b.ir);
    };

    const entraron = datos?.hoy?.linea.entra.total ?? 0;
    const esperan = datos?.acciones.length ?? 0;
    const vacio = pasos?.every((p) => !p.total);

    return (
        <section className="recorrido">
            <header className="rec-cab">
                <h1>De la consulta al cobro</h1>
                <button className={`icono-btn ${cargando ? 'girando' : ''}`} onClick={() => void cargar(true)} disabled={cargando} aria-label="Actualizar ahora" title="Actualizar ahora">↻</button>
            </header>
            {datos && (entraron > 0 || esperan > 0) && (
                <p className="rec-sub">
                    {entraron > 0 && `${entraron === 1 ? 'Entró 1 consulta' : `Entraron ${entraron} consultas`} hoy`}
                    {entraron > 0 && esperan > 0 && ' · '}
                    {esperan > 0 && <button className="enlace" onClick={() => irA('acciones')}>{esperan} {esperan === 1 ? 'respuesta espera' : 'respuestas esperan'} tu OK</button>}
                </p>
            )}
            {fallidos > 0 && <p className="error" role="alert">{fallidos === 1 ? 'Un envío aprobado no salió.' : `${fallidos} envíos aprobados no salieron.`} <button className="enlace" onClick={() => irA('acciones')}>Revisar</button></p>}
            {fallas.length > 0 && <p className="error" role="alert">No pude leer {fallas.join(' ni ')}. <button className="enlace" onClick={() => void cargar(true)}>Probar de nuevo</button></p>}

            {!pasos ? <p className="rec-que" aria-busy="true">Armando el recorrido…</p> : (
                <>
                    <MapaRecorrido pasos={pasos} sel={sel} paso={paso} elegir={elegir} elegirPaso={elegirPaso} soloUrgente={soloUrgente} cambiarUrgente={() => { setSoloUrgente((v) => !v); setSel(null); setPaso(null); }} />
                    <section className="rec-detalle" ref={detalle} aria-live="polite" aria-label="Detalle">
                        {aviso && <p className={`pub-aviso ${aviso.ok ? 'ok' : 'mal'}`} role="status">{aviso.texto}</p>}
                        {vacio && !fallas.length ? <p className="rec-que">Todavía no hay nada en el recorrido. Cuando entre la primera consulta, aparece acá.</p>
                            : <Detalle parada={parada} paso={pasos.find((p) => p.id === paso) ?? null} elegir={elegir} usar={(b) => void usar(b)} ocupado={ocupado} />}
                    </section>
                </>
            )}
        </section>
    );
}
