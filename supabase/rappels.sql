-- Locus, Calendrier : les rappels des événements (02.12.2026).
-- À coller une fois dans Supabase > SQL Editor > New query, puis « Run » (après calendrier.sql et rappel.sql).
-- Chaque minute, pg_cron appelle la fonction Supabase « rappels » (supabase/functions/rappels/index.ts, « Verify JWT » désactivé).
-- Elle demande à locus_rappels_dus(cle) ce qui doit sonner maintenant, l'envoie en Web Push aux appareils abonnés
-- (lignes s:push-<appareil> de biblio_rows, les mêmes que le rappel du dimanche), puis le note (locus_rappels_marquer).
-- Un rappel = la colonne « rappels » d'un événement : une liste de minutes avant le début ([0] = à l'heure, [30], [1440] = la veille…).
-- Le début : l'heure de l'événement ; posé sur le matin 08:00, l'après-midi 13:30, toute la journée 08:00 (heure de Zurich).
-- Rien par défaut (choix de Nicolas, 02.12) : un événement sans rappels ne sonne pas.
-- 08.12 (inventaire, P-01) : aussi les tâches qui ont un jour (dans les tasks des projets et des domaines, table rows),
-- en une seule notification le matin de ce jour, à l'heure choisie dans le calendrier (« Rappels » › « Tâches du jour » :
-- profil rappelTaches = { h: '08:00' } dans biblio_rows s:profil). Coupé tant que ce réglage n'est pas posé.
-- 11.12 : les événements répétés sonnent à chaque occurrence (plus seulement la première).
-- Relancer ce fichier en entier ne casse rien (tout est « if not exists » ou « or replace »).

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
    with ev0 as (
      select e.*, (r.value #>> '{}')::integer as avant, e.options->'repete' as rp
      from public.locus_evenements e
      cross join lateral jsonb_array_elements(case when jsonb_typeof(e.rappels) = 'array' then e.rappels else '[]'::jsonb end) r
      where not e.deleted and (r.value #>> '{}') ~ '^[0-9]{1,6}$'
        and (e.jour >= current_date - 1 or (jsonb_typeof(e.options->'repete') = 'object' and e.modele is null))
    ), ev as (
      -- 11.12 : une répétition (options.repete : jour, semaine, 2semaines, mois, an ; fin ; sauf) sonne à chaque occurrence ;
      -- les jours regardés vont d'hier à aujourd'hui + le délai du rappel (en jours) + 1
      select e.user_id, e.id, e.titre, e.type, e.lieu, d.dj as jour, e.debut, e.moment,
             ((d.dj + coalesce(e.debut, case e.moment when 'aprem' then time '13:30' else time '08:00' end)) at time zone 'Europe/Zurich') as t0,
             e.avant
      from ev0 e
      cross join lateral (
        select g::date as dj from generate_series(greatest(e.jour, current_date - 1), current_date + 1 + e.avant / 1440, interval '1 day') g
      ) d
      where (e.rp is null or jsonb_typeof(e.rp) <> 'object' or e.modele is not null) and d.dj = e.jour
         or (jsonb_typeof(e.rp) = 'object' and e.modele is null
             and d.dj <= coalesce(nullif(e.rp->>'fin', '')::date, d.dj)
             and not coalesce(e.rp->'sauf' ? d.dj::text, false)
             and case e.rp->>'f'
                   when 'jour' then true
                   when 'semaine' then (d.dj - e.jour) % 7 = 0
                   when '2semaines' then (d.dj - e.jour) % 14 = 0
                   when 'mois' then extract(day from d.dj) = extract(day from e.jour)
                   when 'an' then to_char(d.dj, 'MM-DD') = to_char(e.jour, 'MM-DD')
                   else false end)
    ), prof as (
      select b.user_id, coalesce(nullif(b.data->'rappelTaches'->>'h', ''), '08:00')::time as h
      from public.biblio_rows b
      where b.key = 's:profil' and not b.deleted and jsonb_typeof(b.data->'rappelTaches') = 'object'
        and coalesce(b.data->'rappelTaches'->>'h', '08:00') ~ '^[0-9]{2}:[0-9]{2}$'
    ), taches as (
      select r.user_id, (t.value->>'jour')::date as jour, t.value->>'t' as t
      from public.rows r
      join prof p on p.user_id = r.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(r.data->'tasks') = 'array' then r.data->'tasks' else '[]'::jsonb end) t
      where not r.deleted and (r.key like 'p:%' or r.key like 'd:%') and coalesce(r.data->>'closed', '') = ''
        and jsonb_typeof(t.value) = 'object' and coalesce(t.value->>'jour', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and coalesce(t.value->>'d', 'false') <> 'true'
        and (t.value->>'jour')::date between (now() at time zone 'Europe/Zurich')::date - 1 and (now() at time zone 'Europe/Zurich')::date
    ), tq as (
      select t.user_id, 'taches:' || t.jour as id,
             case when count(*) = 1 then 'Tâche du jour' else count(*) || ' tâches aujourd''hui' end as titre,
             'taches'::text as type, string_agg(t.t, ' · ' order by t.t) as lieu, t.jour, p.h as debut, null::text as moment,
             ((t.jour + p.h) at time zone 'Europe/Zurich') as t0, 0 as avant
      from taches t join prof p on p.user_id = t.user_id
      group by t.user_id, t.jour, p.h
    ), dus as (
      select ev.*, ev.t0 - make_interval(mins => ev.avant) as quand from ev
      union all
      select tq.user_id, tq.id, tq.titre, tq.type, tq.lieu, tq.jour, tq.debut, tq.moment, tq.t0, tq.avant, tq.t0 as quand from tq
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
