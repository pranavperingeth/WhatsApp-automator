#!/bin/bash
# init-db.sh - creates the n8n database on first Postgres startup.
# NOTE: this script only runs when the postgres_data volume is first created.
# If the volume already exists, run manually:
#   docker compose exec postgres psql -U $POSTGRES_USER -c "CREATE DATABASE n8n;"
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<-EOSQL
    SELECT 'CREATE DATABASE n8n' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'n8n')\gexec
EOSQL
