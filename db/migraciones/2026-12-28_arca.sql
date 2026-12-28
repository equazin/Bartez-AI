-- Facturación electrónica directa con ARCA (empresas con facturación "arca").
-- La clave privada y los permisos de acceso se guardan cifrados con
-- ARCA_CLAVE_CIFRADO, que vive solo en el servidor.

create table if not exists public.arca_credenciales (
    ambiente text primary key check (ambiente in ('homologacion', 'produccion')),
    clave_cifrada text not null,
    csr text not null,
    certificado text,
    vence timestamptz,
    creado_en timestamptz not null default now()
);

create table if not exists public.arca_tickets (
    ambiente text not null check (ambiente in ('homologacion', 'produccion')),
    servicio text not null,
    datos_cifrados text not null,
    vence timestamptz not null,
    primary key (ambiente, servicio)
);

create table if not exists public.facturas_arca (
    id uuid primary key default gen_random_uuid(),
    -- dudosa: se mandó y no se sabe si ARCA la autorizó; hay que consultarla antes de seguir.
    estado text not null default 'preparada'
        check (estado in ('preparada', 'emitiendo', 'dudosa', 'autorizada', 'rechazada', 'descartada')),
    ambiente text not null check (ambiente in ('homologacion', 'produccion')),
    clase text not null check (clase in ('A', 'B')),
    es_nota_credito boolean not null default false,
    asociada_id uuid references public.facturas_arca(id),
    cbte_tipo int not null,
    punto_venta int not null,
    numero int,
    fecha date,
    cliente_id uuid references public.clientes(id) on delete set null,
    razon_social text not null,
    doc_tipo int not null,
    doc_nro text not null,
    condicion_iva text not null,
    domicilio text,
    email text,
    concepto int not null default 1 check (concepto in (1, 2, 3)),
    serv_desde date,
    serv_hasta date,
    moneda_origen text not null default 'ARS' check (moneda_origen in ('ARS', 'USD')),
    tipo_cambio numeric,
    neto numeric(15,2) not null check (neto > 0),
    iva numeric(15,2) not null check (iva >= 0),
    total numeric(15,2) not null check (total > 0),
    alicuotas jsonb not null,
    renglones jsonb not null,
    condicion_venta text,
    vence_pago date,
    observaciones text,
    avisos jsonb not null default '[]'::jsonb,
    emisor jsonb,                             -- datos fiscales de la empresa al momento de emitir
    cae text,
    cae_vto date,
    observaciones_arca jsonb,
    error text,
    cotizacion_id uuid references public.cotizaciones(id) on delete set null,
    pedido text,
    intento_en timestamptz,
    emitida_en timestamptz,
    creado_en timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    check (estado <> 'autorizada' or (cae is not null and numero is not null and fecha is not null)),
    check (neto + iva = total)
);
-- Un número se usa una sola vez.
create unique index if not exists facturas_arca_numero on public.facturas_arca (ambiente, punto_venta, cbte_tipo, numero)
    where numero is not null and estado in ('emitiendo', 'dudosa', 'autorizada');
create index if not exists facturas_arca_estado on public.facturas_arca (ambiente, estado, creado_en desc);
create index if not exists facturas_arca_fecha on public.facturas_arca (ambiente, fecha desc) where estado = 'autorizada';
create index if not exists facturas_arca_asociada on public.facturas_arca (asociada_id) where asociada_id is not null;
create index if not exists facturas_arca_cliente on public.facturas_arca (cliente_id);

-- Un comprobante autorizado no se borra ni se le cambian los importes: se anula
-- con una nota de crédito.
create or replace function public.proteger_factura_arca() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
    if old.estado = 'autorizada' then
        if tg_op = 'DELETE' then raise exception 'Un comprobante autorizado no se borra'; end if;
        if (new.estado, new.ambiente, new.cbte_tipo, new.punto_venta, new.numero, new.fecha, new.cae, new.doc_tipo, new.doc_nro, new.neto, new.iva, new.total, new.renglones, new.alicuotas)
           is distinct from
           (old.estado, old.ambiente, old.cbte_tipo, old.punto_venta, old.numero, old.fecha, old.cae, old.doc_tipo, old.doc_nro, old.neto, old.iva, old.total, old.renglones, old.alicuotas)
        then raise exception 'Un comprobante autorizado no se modifica'; end if;
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists facturas_arca_protegidas on public.facturas_arca;
create trigger facturas_arca_protegidas before update or delete on public.facturas_arca
    for each row execute function public.proteger_factura_arca();
revoke execute on function public.proteger_factura_arca() from public, anon, authenticated;

create table if not exists public.cobros (
    id uuid primary key default gen_random_uuid(),
    factura_id uuid not null references public.facturas_arca(id) on delete cascade,
    fecha date not null,
    importe numeric(15,2) not null check (importe > 0),
    medio text,
    nota text,
    creado_en timestamptz not null default now()
);
create index if not exists cobros_factura on public.cobros (factura_id);

alter table public.arca_credenciales enable row level security;
alter table public.arca_tickets enable row level security;
alter table public.facturas_arca enable row level security;
alter table public.cobros enable row level security;
revoke all on public.arca_credenciales, public.arca_tickets, public.facturas_arca, public.cobros from anon, authenticated;
