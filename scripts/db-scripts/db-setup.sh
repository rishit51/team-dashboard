#!/bin/sh
set -e

export PGUSER="${POSTGRES_USER:-postgres}"
export PGDATABASE="${POSTGRES_DB:-postgres}"

# Create database if missing
psql -tc "SELECT 1 FROM pg_database WHERE datname='inventory'" | grep -q 1 || \
psql -c "CREATE DATABASE inventory;"

# Enable extension inside inventory database
psql -d inventory -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
