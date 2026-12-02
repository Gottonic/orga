-- Locus, Calendrier : les rappels des événements (02.12.2026).
-- À coller une fois dans Supabase > SQL Editor > New query, puis « Run » (après calendrier.sql et rappel.sql).
-- Chaque minute, pg_cron appelle la fonction Supabase « rappels » (supabase/functions/rappels/index.ts, « Verify JWT » désactivé).
-- Elle demande à locus_rappels_dus(cle) ce qui doit sonner maintenant, l'envoie en Web Push aux appareils abonnés
-- (lignes s:push-<appareil> de biblio_rows, les mêmes que le rappel du dimanche), puis le note (locus_rappels_marquer).
-- Un rappel = la colonne « rappels » d'un événement : une liste de minutes avant le début ([0] = à l'heure, [30], [1440] = la veille…).
-- Le début : l'heure de l'événement ; posé sur le matin 08:00, l'après-midi 13:30, toute la journée 08:00 (heure de Zurich).
-- Rien par défaut (choix de Nicolas, 02.12) : un événement sans rappels ne sonne pas.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ce qui a déjà été envoyé (un événement déplacé a un nouveau moment : il peut sonner à nouveau)
create table if not exists public.locus_rappels_envoyes (
  user_id uuid not null references auth.users(id) on delete cascade,
  ev_id text not null,
  quand timestamptz not null,
  envoye timestamptz not null default now(),
  primary key (user_id, ev_id, quand));
alter table public.locus_rappels_envoyes enable row level security;
revoke all on public.locus_rappels_envoyes from anon, authenticated;

-- la clé que pg_cron donne à la fonction « rappels » (tirée au hasard une fois, jamais montrée dans l'app)
create table if not exists public.locus_rappels_conf (
  id integer primary key default 1 check (id = 1),
  cle text not null default encode(extensions.gen_random_bytes(24), 'hex'));
insert into public.locus_rappels_conf default values on conflict (id) do nothing;
alter table public.locus_rappels_conf enable row level security;
revoke all on public.locus_rappels_conf from anon, authenticated;

-- ce qui doit sonner maintenant (dans les 15 dernières minutes, pas encore envoyé), avec les abonnements de la personne
create or replace function public.locus_rappels_dus(cle text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if cle is null or cle is distinct from (select c.cle from public.locus_rappels_conf c where c.id = 1) then raise exception 'clé inconnue'; end if;
  return coalesce((
    with ev as (
      select e.user_id, e.id, e.titre, e.type, e.lieu, e.jour, e.debut, e.moment,
             ((e.jour + coalesce(e.debut, case e.moment when 'aprem' then time '13:30' else time '08:00' end)) at time zone 'Europe/Zurich') as t0,
             (r.value #>> '{}')::integer as avant
      from public.locus_evenements e
      cross join lateral jsonb_array_elements(case when jsonb_typeof(e.rappels) = 'array' then e.rappels else '[]'::jsonb end) r
      where not e.deleted and e.jour >= current_date - 1 and (r.value #>> '{}') ~ '^[0-9]{1,6}$'
    ), dus as (
      select ev.*, ev.t0 - make_interval(mins => ev.avant) as quand from ev
    )
    select jsonb_agg(jsonb_build_object(
      'user_id', d.user_id, 'ev_id', d.id, 'quand', d.quand, 'avant', d.avant, 'titre', d.titre, 'type', d.type, 'lieu', d.lieu,
      'jour', d.jour, 'debut', to_char(d.debut, 'HH24:MI'), 'moment', d.moment,
      'abonnements', (select coalesce(jsonb_agg(jsonb_build_object('sub', b.data->'sub', 'pub', b.data->>'pub', 'priv', b.data->>'priv', 'appareil', b.data->>'appareil')), '[]'::jsonb)
                      from public.biblio_rows b where b.user_id = d.user_id and b.key like 's:push-%' and not b.deleted and b.data ? 'sub')))
    from dus d
    where d.quand <= now() and d.quand > now() - interval '15 minutes'
      and not exists (select 1 from public.locus_rappels_envoyes s where s.user_id = d.user_id and s.ev_id = d.id and s.quand = d.quand)
  ), '[]'::jsonb);
end $$;
revoke all on function public.locus_rappels_dus(text) from public;
grant execute on function public.locus_rappels_dus(text) to anon, authenticated;

-- noter ce qui est parti : [{user_id, ev_id, quand}]
create or replace function public.locus_rappels_marquer(cle text, liste jsonb) returns integer
language plpgsql volatile security definer set search_path = public, extensions as $$
declare n integer;
begin
  if cle is null or cle is distinct from (select c.cle from public.locus_rappels_conf c where c.id = 1) then raise exception 'clé inconnue'; end if;
  insert into public.locus_rappels_envoyes (user_id, ev_id, quand)
    select (x->>'user_id')::uuid, x->>'ev_id', (x->>'quand')::timestamptz from jsonb_array_elements(coalesce(liste, '[]'::jsonb)) x
    on conflict do nothing;
  get diagnostics n = row_count;
  delete from public.locus_rappels_envoyes where envoye < now() - interval '60 days';
  return n;
end $$;
revoke all on function public.locus_rappels_marquer(text, jsonb) from public;
grant execute on function public.locus_rappels_marquer(text, jsonb) to anon, authenticated;

-- chaque minute, pg_cron appelle la fonction « rappels »
do $$ begin
  if exists (select 1 from cron.job where jobname = 'locus-rappels') then perform cron.unschedule('locus-rappels'); end if;
end $$;
select cron.schedule('locus-rappels', '* * * * *', $cron$
  select net.http_post(
    url := 'https://rzcpjsffpvuvbdtqymms.supabase.co/functions/v1/rappels',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-locus', (select cle from public.locus_rappels_conf where id = 1)),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
$cron$);

notify pgrst, 'reload schema';

-- Vérification : doit afficher « rappels prêts ».
select 'rappels prêts' as resultat where exists (select 1 from cron.job where jobname = 'locus-rappels') and exists (select 1 from pg_proc where proname = 'locus_rappels_dus');
