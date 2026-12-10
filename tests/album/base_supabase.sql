-- Imitation minimale de Supabase pour tester les fichiers SQL en local (Postgres 16) : rôles, auth.users, auth.uid().
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth to anon, authenticated;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'nicolas@exemple.ch'),
  ('00000000-0000-0000-0000-00000000000b', 'chloe@exemple.ch'),
  ('00000000-0000-0000-0000-00000000000c', 'test@exemple.ch');
