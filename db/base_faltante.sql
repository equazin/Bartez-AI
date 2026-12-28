-- Tablas que en la base de Bartez se crearon a mano y no estaban en ningún
-- archivo. Van después de schema.sql y antes de las migraciones.

create extension if not exists pg_trgm;

alter table clientes add column if not exists ultimo_contacto_en timestamptz;
alter table clientes add column if not exists intentos_contacto int not null default 0;
alter table clientes add column if not exists notion_page_id text;

create table if not exists proveedores (
    codigo text primary key,
    nombre text not null,
    activo boolean not null default true,
    margen_pct numeric(6,2) not null default 15,
    ultima_sync timestamptz,
    ultimo_estado text,
    ultimo_detalle text,
    items_sincronizados int not null default 0
);

create table if not exists catalogo_proveedores (
    id bigserial primary key,
    proveedor text not null references proveedores(codigo) on delete cascade,
    sku text not null,
    descripcion text not null,
    marca text,
    categoria text,
    precio numeric(14,2),
    moneda text not null default 'USD',
    iva_pct numeric(5,2),
    stock int,
    url_imagen text,
    raw jsonb,
    actualizado_en timestamptz not null default now(),
    unique (proveedor, sku)
);

create table if not exists cotizaciones (
    id uuid primary key default gen_random_uuid(),
    pedido text not null,
    cliente_id uuid references clientes(id) on delete set null,
    items jsonb not null default '[]'::jsonb,
    resumen_md text,
    total_usd numeric,
    total_ars numeric,
    tipo_cambio numeric,
    costo_ia_usd numeric,
    creado_en timestamptz not null default now()
);

create table if not exists correos_historicos (
    id uuid primary key default gen_random_uuid(),
    cliente_id uuid references clientes(id) on delete set null,
    direccion text not null check (direccion in ('entrante', 'saliente')),
    de_email text,
    de_nombre text,
    para_email text,
    asunto text,
    cuerpo text,
    fecha timestamptz not null,
    message_id text unique,
    carpeta text,
    creado_en timestamptz not null default now(),
    categoria text,
    ignorable boolean not null default false,
    dominio text
);
create index if not exists correos_historicos_cliente_idx on correos_historicos (cliente_id, fecha desc);
create index if not exists correos_historicos_dominio_idx on correos_historicos (dominio);
create index if not exists correos_historicos_fecha_idx on correos_historicos (fecha desc);

create table if not exists integraciones_config (
    clave text primary key,
    valor text,
    actualizado_en timestamptz not null default now()
);

create table if not exists jobs_import_correos (
    id uuid primary key default gen_random_uuid(),
    estado text not null default 'en_curso' check (estado in ('en_curso', 'completado', 'error')),
    dias int,
    resultado jsonb,
    error text,
    creado_en timestamptz not null default now(),
    terminado_en timestamptz
);

create table if not exists reportes_analitica (
    id uuid primary key default gen_random_uuid(),
    periodo_desde date not null,
    periodo_hasta date not null,
    resumen_md text not null,
    propuestas jsonb not null default '[]'::jsonb,
    stats jsonb,
    tokens_in int,
    tokens_out int,
    costo_usd numeric,
    notion_page_id text,
    email_enviado boolean not null default false,
    creado_en timestamptz not null default now()
);
