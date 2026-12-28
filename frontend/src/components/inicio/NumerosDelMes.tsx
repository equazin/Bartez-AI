// Lo ganado, lo cotizado y el año mes a mes. Con el Inicio en recorrido vive en
// Rendimiento, para no llenar la pantalla de entrada.

import { useEffect, useState } from 'react';
import { mapaNegocio, resumenHoy, type Mapa, type Pulso } from '../../api/client.ts';
import { Flujo, TarjetaMes } from '../Home.tsx';

export function NumerosDelMes({ irA }: { irA: (t: 'acciones' | 'cotizador') => void }) {
    const [pulso, setPulso] = useState<Pulso | null>(null);
    const [mapa, setMapa] = useState<Mapa | null>(null);
    useEffect(() => {
        resumenHoy().then((r) => setPulso(r.pulso)).catch(() => undefined);
        mapaNegocio().then((m) => { if (Array.isArray(m.meses)) setMapa(m); }).catch(() => undefined);
    }, []);
    if (!pulso && !mapa) return null;
    return (
        <div className="numeros-mes">
            {pulso && <TarjetaMes p={pulso} irA={(t) => irA(t === 'cotizador' ? 'cotizador' : 'acciones')} />}
            {mapa && <Flujo meses={mapa.meses} />}
        </div>
    );
}
