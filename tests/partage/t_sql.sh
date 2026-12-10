#!/bin/sh
# Teste supabase/partage.sql sur un Postgres local (port 5433, socket /tmp/pg). Lancer depuis la racine du dépôt.
set -e
P="psql -h /tmp/pg -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists t_partage" -c "create database t_partage"
$P -d t_partage -f tests/album/base_supabase.sql
for f in schema biblio calendrier cash-commun album partage partage; do $P -d t_partage -f supabase/$f.sql >/dev/null; done
psql -h /tmp/pg -p 5433 -U postgres -d t_partage -f tests/partage/t_partage.sql 2>&1
