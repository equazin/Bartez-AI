-- Arranque de la base de Bio Productos. Los prompts quedan vacíos a propósito:
-- se usan los del código (config/perfiles/bioproductos.ts) hasta que alguien los
-- edite desde el panel. Todo lo que redacta la IA espera aprobación.

insert into asistentes (nombre, area, modelo, autonomia, activo, prompt) values
    ('General',      'operador',     'sonnet', 0,   true, ''),
    ('Correo',       'correo',       'sonnet', 0,   true, ''),
    ('Cotizador',    'cotizador',    'sonnet', 0,   true, ''),
    ('Seguimientos', 'seguimientos', 'sonnet', 0,   true, ''),
    ('Prospección',  'prospeccion',  'sonnet', 0,   true, ''),
    ('Analítica',    'analitica',    'sonnet', 100, true, '')
on conflict (nombre) do nothing;

-- Se enciende cuando la empresa conecte un número de WhatsApp.
update asistentes set activo = false where area = 'whatsapp';

-- Lista de precios propia: es precio de venta, sin margen encima.
insert into proveedores (codigo, nombre, activo, margen_pct) values ('bioproductos', 'Bio Productos', true, 0)
on conflict (codigo) do nothing;

-- La numeración de presupuestos arranca de cero.
do $$ begin
    if not exists (select 1 from cotizaciones where numero is not null) then
        perform setval('presupuesto_numero_seq', 1, false);
    end if;
end $$;
