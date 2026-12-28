#!/bin/sh
# Junta todo el SQL para crear la base de una empresa nueva, en el orden correcto.
# Uso: sh db/armar.sh bioproductos > instalar.sql   (y pegarlo en el SQL Editor de Supabase)
set -eu
cd "$(dirname "$0")"
[ -f "empresas/$1.sql" ] || { echo "No existe empresas/$1.sql" >&2; exit 1; }
for f in schema.sql base_faltante.sql migraciones/*.sql "empresas/$1.sql"; do
    printf '\n-- ===== %s =====\n' "$f"
    cat "$f"
    echo
done
