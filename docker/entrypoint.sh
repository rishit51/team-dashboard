#!/bin/sh
set -eu

alembic -n devdb upgrade head

exec "$@"
