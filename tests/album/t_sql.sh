#!/bin/sh
# Teste supabase/album.sql sur un Postgres local (port 5433, socket /tmp/pg). Lancer depuis la racine du dépôt.
set -e
P="psql -h /tmp/pg -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists t_album" -c "create database t_album"
$P -d t_album -f tests/album/base_supabase.sql
$P -d t_album -f supabase/cash-commun.sql >/dev/null
$P -d t_album -f supabase/album.sql
$P -d t_album -f supabase/album.sql >/dev/null   # relancer ne casse rien
psql -h /tmp/pg -p 5433 -U postgres -d t_album -f tests/album/t_album.sql 2>&1
