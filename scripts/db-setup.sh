#!/bin/sh
set -e

# Use the standard PGDATABASE variable so psql knows where to run the extension command
export PGUSER="postgres"

# 1. Create the database
psql -c "CREATE DATABASE inventory;"

# 2. Create the extension inside the newly created database
psql -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
