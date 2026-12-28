// Datos fiscales de la empresa, certificado de ARCA y paso de prueba a real.

import { useState } from 'react';
import {
    bajarPedidoCertificado, cambiarAmbienteArca, guardarConfigArca, pedirCertificado, probarArca, subirCertificado,
    type Ambiente, type ConfigArca, type DatosFiscales,
} from '../../api/arca.ts';

const fecha = (f: string) => new Date(f).toLocaleDateString('es-AR');

export function ConfigFiscal({ cfg, recargar }: { cfg: ConfigArca; recargar: () => Promise<void> }) {
    const [d, setD] = useState<DatosFiscales>(cfg.datos);
    const [ocupado, setOcupado] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
    const poner = <K extends keyof DatosFiscales>(k: K, v: DatosFiscales[K]) => setD((x) => ({ ...x, [k]: v }));

    async function guardar() {
        setOcupado(true); setMsg(null);
        try {
            const { ambiente: _a, ...datos } = d;
            const r = await guardarConfigArca(datos);
            setMsg({ ok: true, texto: r.faltan.length ? `Guardado. Falta: ${r.faltan.join(', ')}.` : 'Guardado. Los datos están completos.' });
            await recargar();
        } catch (e) { setMsg({ ok: false, texto: (e as Error).message }); }
        setOcupado(false);
    }

    return (
        <div className="arca-config">
            <section className="arca-caja" aria-labelledby="cf-datos">
                <h3 id="cf-datos">1. Datos fiscales</h3>
                <p className="sub">Van impresos en cada factura. Confirmalos con el contador.</p>
                <div className="fac-form">
                    <div className="fac-form-fila">
                        <label htmlFor="cf-rs" className="fac-ancho">Razón social<input id="cf-rs" value={d.razon_social} onChange={(e) => poner('razon_social', e.target.value)} /></label>
                        <label htmlFor="cf-cuit">CUIT<input id="cf-cuit" inputMode="numeric" value={d.cuit} onChange={(e) => poner('cuit', e.target.value)} /></label>
                        <label htmlFor="cf-iibb">Ingresos Brutos N°<input id="cf-iibb" value={d.iibb} onChange={(e) => poner('iibb', e.target.value)} /></label>
                    </div>
                    <div className="fac-form-fila">
                        <label htmlFor="cf-dom" className="fac-ancho">Domicilio comercial<input id="cf-dom" value={d.domicilio} onChange={(e) => poner('domicilio', e.target.value)} placeholder="Calle, localidad, provincia" /></label>
                        <label htmlFor="cf-ini">Inicio de actividades<input id="cf-ini" type="date" value={d.inicio_actividades} onChange={(e) => poner('inicio_actividades', e.target.value)} /></label>
                    </div>
                    <div className="fac-form-fila">
                        <label htmlFor="cf-pv">Punto de venta<input id="cf-pv" inputMode="numeric" value={d.punto_venta ?? ''} onChange={(e) => poner('punto_venta', /^\d+$/.test(e.target.value) ? Number(e.target.value) : null)} placeholder="El nuevo, para web services" /></label>
                        <label htmlFor="cf-dias">Plazo de pago habitual (días)<input id="cf-dias" inputMode="numeric" value={d.dias_pago} onChange={(e) => poner('dias_pago', Number(e.target.value.replace(/\D/g, '') || 0))} /></label>
                    </div>
                    <label className="fac-check"><input type="checkbox" checked={d.condicion_iva === 'responsable_inscripto'} onChange={(e) => poner('condicion_iva', e.target.checked ? 'responsable_inscripto' : '')} /> La empresa es Responsable Inscripto en IVA</label>
                    {msg && <p className={`pub-aviso ${msg.ok ? 'ok' : 'mal'}`} role="status">{msg.texto}</p>}
                    <button className="pub-primario" onClick={() => void guardar()} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar datos'}</button>
                </div>
            </section>

            {!cfg.cifrado_listo && <p className="pub-aviso mal">Falta cargar <code>ARCA_CLAVE_CIFRADO</code> en el servidor. Sin eso no se puede guardar el certificado.</p>}
            <Certificado cfg={cfg} ambiente="produccion" recargar={recargar} />
            <Activar cfg={cfg} recargar={recargar} />
            <details className="arca-caja arca-homo">
                <summary>Certificado de prueba (opcional)</summary>
                <p className="sub">ARCA tiene un ambiente aparte para probar sin emitir de verdad. Lleva su propio certificado, que se saca en WSASS con la clave fiscal de una persona.</p>
                <Certificado cfg={cfg} ambiente="homologacion" recargar={recargar} />
            </details>
        </div>
    );
}

function Certificado({ cfg, ambiente, recargar }: { cfg: ConfigArca; ambiente: Ambiente; recargar: () => Promise<void> }) {
    const c = cfg.credenciales[ambiente];
    const [ocupado, setOcupado] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
    const hacer = async (f: () => Promise<{ ok: boolean; texto: string } | void>) => {
        setOcupado(true); setMsg(null);
        try { const m = await f(); await recargar(); if (m) setMsg(m); } catch (e) { setMsg({ ok: false, texto: (e as Error).message }); }
        setOcupado(false);
    };
    const pedir = () => hacer(async () => {
        if (c.pedido && !window.confirm('Si generás otro pedido, el certificado que ya tenés deja de servir y hay que subir uno nuevo. ¿Seguir?')) return;
        await pedirCertificado(ambiente, c.pedido); await bajarPedidoCertificado(ambiente);
        return { ok: true, texto: 'Pedido generado y descargado. Ahora subilo en ARCA.' };
    });
    const subir = (archivo: File) => hacer(async () => { const r = await subirCertificado(ambiente, await archivo.text()); return { ok: true, texto: `Certificado cargado. Vence el ${fecha(r.vence)}.` }; });
    const real = ambiente === 'produccion';
    return (
        <section className={real ? 'arca-caja' : ''} aria-label={real ? 'Certificado de ARCA' : 'Certificado de prueba'}>
            {real && <h3>2. Certificado de ARCA</h3>}
            {real && <p className="sub">Lo hace quien tiene la clave fiscal de la empresa (nivel 3). La clave privada se genera en el servidor, queda cifrada y no hay que mandársela a nadie.</p>}
            <ol className="arca-pasos">
                <li className={c.pedido ? 'hecho' : ''}>
                    <span>Generar el pedido y descargarlo.</span>
                    <span className="arca-pasos-btn">
                        <button className="boton-fantasma" onClick={() => void pedir()} disabled={ocupado || !cfg.cifrado_listo}>{c.pedido ? 'Generar otro' : 'Generar pedido'}</button>
                        {c.pedido && <button className="boton-fantasma" onClick={() => void hacer(() => bajarPedidoCertificado(ambiente))} disabled={ocupado}>Descargar de nuevo</button>}
                    </span>
                </li>
                <li className={c.certificado ? 'hecho' : ''}><span>{real ? 'En ARCA, "Administración de Certificados Digitales": agregar un alias, subir ese archivo y descargar el certificado (.crt).' : 'En WSASS: crear un certificado con ese pedido y descargarlo.'}</span></li>
                <li className={c.certificado ? 'hecho' : ''}>
                    <span>Subir el certificado acá.{c.vence && ` Cargado, vence el ${fecha(c.vence)}.`}</span>
                    <label className={`boton-fantasma arca-archivo ${!c.pedido || ocupado ? 'apagado' : ''}`}>{c.certificado ? 'Cambiar' : 'Subir .crt'}
                        <input type="file" accept=".crt,.pem,.cer" disabled={!c.pedido || ocupado} onChange={(e) => { const a = e.target.files?.[0]; if (a) void subir(a); e.target.value = ''; }} />
                    </label>
                </li>
                <li>
                    <span>{real ? 'En ARCA, "Administrador de Relaciones": asociar ese certificado al servicio de facturación electrónica. Después, probar la conexión.' : 'En WSASS: autorizar el certificado al servicio wsfe. Después, probar la conexión.'}</span>
                    <button className="boton-fantasma" disabled={!c.certificado || ocupado} onClick={() => void hacer(async () => { const r = await probarArca(ambiente); return { ok: r.ok, texto: r.detalle }; })}>{ocupado ? '…' : 'Probar conexión'}</button>
                </li>
            </ol>
            {msg && <p className={`pub-aviso ${msg.ok ? 'ok' : 'mal'}`} role="status">{msg.texto}</p>}
        </section>
    );
}

function Activar({ cfg, recargar }: { cfg: ConfigArca; recargar: () => Promise<void> }) {
    const real = cfg.datos.ambiente === 'produccion';
    const [texto, setTexto] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const [error, setError] = useState<string>();
    async function cambiar(a: Ambiente) {
        setOcupado(true); setError(undefined);
        try { await cambiarAmbienteArca(a, texto); setTexto(''); await recargar(); } catch (e) { setError((e as Error).message); }
        setOcupado(false);
    }
    const falta = [...cfg.faltan, ...(cfg.credenciales.produccion.certificado ? [] : ['certificado'])];
    return (
        <section className="arca-caja" aria-labelledby="cf-act">
            <h3 id="cf-act">3. Facturación real</h3>
            {real ? (
                <>
                    <p className="pub-aviso ok">Activa. Cada comprobante que se emite es válido ante ARCA.</p>
                    <button className="boton-fantasma" onClick={() => void cambiar('homologacion')} disabled={ocupado}>Volver a modo prueba</button>
                </>
            ) : falta.length ? <p className="sub">Se activa cuando esté completo: {falta.join(', ')}.</p> : (
                <div className="fac-form">
                    <label htmlFor="cf-conf">Desde que la actives, cada factura emitida es un comprobante fiscal. Escribí FACTURAR EN SERIO para confirmar<input id="cf-conf" value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
                    <button className="pub-primario" onClick={() => void cambiar('produccion')} disabled={ocupado || texto.trim().toUpperCase() !== 'FACTURAR EN SERIO'}>{ocupado ? 'Probando con ARCA…' : 'Activar facturación real'}</button>
                </div>
            )}
            {error && <p className="error" role="alert">{error}</p>}
        </section>
    );
}
