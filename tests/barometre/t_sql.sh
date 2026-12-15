#!/bin/sh
# Teste supabase/barometre.sql (avec rappels.sql) sur un Postgres local (port 5433, socket /tmp/pg). Depuis la racine du dépôt.
# pg_cron et pg_net n'existent pas en local : de petites imitations les remplacent. « sh t_sql.sh base » prépare seulement la base.
set -e
P="psql -h /tmp/pg -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists t_baro" -c "create database t_baro" 2>/dev/null
$P -d t_baro -f tests/album/base_supabase.sql
$P -d t_baro -c "create schema extensions; create extension pgcrypto schema extensions; create schema cron; create table cron.job(jobname text, active boolean default true); create function cron.schedule(a text,b text,c text) returns int language sql as 'insert into cron.job(jobname) values (a) returning 1'; create function cron.unschedule(a text) returns int language sql as 'delete from cron.job where jobname=a returning 1'; create schema net"
for f in schema biblio calendrier cash-commun album partage; do $P -d t_baro -f supabase/$f.sql >/dev/null 2>&1; done
sed '/pg_cron;/d;/pg_net /d' supabase/rappels.sql | $P -d t_baro -f - >/dev/null 2>&1
for i in 1 2; do $P -d t_baro -f supabase/barometre.sql >/dev/null 2>&1; done
[ "$1" = base ] || psql -h /tmp/pg -p 5433 -U postgres -d t_baro -f tests/barometre/t_barometre.sql 2>&1
