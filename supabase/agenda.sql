-- Locus : l'agenda de Locus dans Proton Calendar (19.11.2026, choix de Nicolas : « proposition A »).
-- Ce que tu places dans Locus (les projets, sur des jours ou des semaines, avec leur heure depuis le 23.11 ; plus les tâches ni les séances de la Forge depuis le 25–26.11) devient un calendrier que Proton
-- peut suivre (« Ajouter un calendrier depuis une URL »). Lecture seule côté Proton ; Proton le relit toutes les 8 à 16 heures.
-- À coller une fois dans Supabase > SQL Editor > New query, puis « Run ». (Après schema.sql, carnet.sql, calendrier.sql et, depuis le 10.12, partage.sql.)
-- 10.12 : en plus des projets, les événements de l'agenda à deux (marqués « commun ») ; relancer le fichier en entier ne casse rien.
-- Le lien contient une clé secrète créée depuis Locus (routine du lundi › L'agenda) ; Supabase n'en garde que l'empreinte.
-- Une nouvelle clé remplace l'ancienne : l'ancien lien ne marche plus. Clé à part de celle du pont du lundi.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.locus_agenda_cles (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  cle_hash text not null,
  cree     timestamptz not null default now()
);
alter table public.locus_agenda_cles enable row level security;   -- aucune règle : seulement par les deux fonctions ci-dessous
revoke all on public.locus_agenda_cles from anon, authenticated;

create or replace function public.locus_agenda_cle_nouvelle() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare c text := encode(gen_random_bytes(24), 'hex');
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  insert into public.locus_agenda_cles (user_id, cle_hash) values (auth.uid(), encode(digest(c, 'sha256'), 'hex'))
  on conflict (user_id) do update set cle_hash = excluded.cle_hash, cree = now();
  return c;
end $$;
revoke all on function public.locus_agenda_cle_nouvelle() from public, anon;
grant execute on function public.locus_agenda_cle_nouvelle() to authenticated;

-- lundi d'une semaine ISO « 2026-W48 »
create or replace function public.locus_lundi_de(w text) returns date
language sql immutable as $$
  select (date_trunc('week', make_date(split_part(w, '-W', 1)::int, 1, 4))::date + (split_part(w, '-W', 2)::int - 1) * 7)
$$;

-- Heures placées dans la routine du lundi (23.11) : biblio_rows « h:<semaine> » = { p: {'<projet>|<date>': 'HH:MM'}, f: {'<séance>': 'HH:MM'}, t: {'<tâche>': 'HH:MM'} }.
create or replace function public.locus_heure(u uuid, w text, g text, k text) returns text
language sql stable set search_path = public as $$
  select h.data -> g ->> k from public.biblio_rows h where h.user_id = u and h.key = 'h:' || w and not h.deleted
$$;
revoke all on function public.locus_heure(uuid, text, text, text) from public, anon, authenticated;
-- la même chose en jsonb : pour les projets, une liste de créneaux [{h:'HH:MM', min}, …] (23.11 : plusieurs par jour, durée réglable)
create or replace function public.locus_heure_j(u uuid, w text, g text, k text) returns jsonb
language sql stable set search_path = public as $$
  select h.data -> g -> k from public.biblio_rows h where h.user_id = u and h.key = 'h:' || w and not h.deleted
$$;
revoke all on function public.locus_heure_j(uuid, text, text, text) from public, anon, authenticated;

-- un évènement : journée entière, ou de l'heure placée pendant « duree » minutes (heure de Zurich)
create or replace function public.locus_ev(id text, d date, hr text, duree int, titre text) returns jsonb
language sql immutable as $$
  select case when hr ~ '^\d{2}:\d{2}$'
    then jsonb_build_object('id', id, 'debut', d::text || 'T' || hr, 'fin', to_char(d + hr::time + make_interval(mins => duree), 'YYYY-MM-DD"T"HH24:MI'), 'titre', titre)
    else jsonb_build_object('id', id, 'debut', d::text, 'fin', (d + 1)::text, 'titre', titre) end
$$;

-- Les évènements, de 2 semaines en arrière à 10 semaines en avant : { id, debut, fin (exclue), titre }.
-- Journées entières, ou avec l'heure placée : un projet dure 4 h. Plus de tâches depuis le 25.11, plus de séances de la Forge depuis le 26.11.
create or replace function public.locus_agenda(cle text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  u uuid;
  d0 date := (now() at time zone 'Europe/Zurich')::date - 14;
  d1 date := (now() at time zone 'Europe/Zurich')::date + 70;
begin
  select user_id into u from public.locus_agenda_cles where cle_hash = encode(digest(coalesce(cle, ''), 'sha256'), 'hex');
  if u is null then raise exception 'clé inconnue'; end if;
  return coalesce((select jsonb_agg(e order by e->>'debut') from (
    -- projets placés sur des jours : un évènement par créneau (ou la journée entière s'il n'y a pas d'heure)
    select public.locus_ev('p-' || (r.data->>'id') || '-' || d || '-' || c.n, d::date, c.hr, c.mn,
             trim(coalesce(r.data->>'emoji', '') || ' ' || coalesce(r.data->>'name', 'Projet'))) as e
      from public.rows r
      cross join lateral jsonb_array_elements_text(coalesce(r.data->'days', '[]'::jsonb)) d
      cross join lateral (select public.locus_heure_j(u, to_char(d::date, 'IYYY-"W"IW'), 'p', (r.data->>'id') || '|' || d) as v) hv
      cross join lateral (
        select x->>'h' as hr, coalesce(nullif(x->>'min', '')::int, 240) as mn, t.n from jsonb_array_elements(hv.v) with ordinality as t(x, n) where jsonb_typeof(hv.v) = 'array'
        union all select hv.v #>> '{}', 240, 1 where jsonb_typeof(hv.v) = 'string'
        union all select null, 240, 1 where hv.v is null or jsonb_typeof(hv.v) not in ('array', 'string')
      ) c
     where r.user_id = u and r.key like 'p:%' and not r.deleted and r.data->>'closed' is null
       and d ~ '^\d{4}-\d{2}-\d{2}$' and d::date between d0 and d1
    union all
    -- projets placés sur toute une semaine (du lundi au vendredi)
    select jsonb_build_object('id', 'pw-' || (r.data->>'id') || '-' || w, 'debut', public.locus_lundi_de(w)::text, 'fin', (public.locus_lundi_de(w) + 5)::text,
             'titre', trim(coalesce(r.data->>'emoji', '') || ' ' || coalesce(r.data->>'name', 'Projet')) || ' · semaine')
      from public.rows r, jsonb_array_elements_text(coalesce(r.data->'weeks', '[]'::jsonb)) w
     where r.user_id = u and r.key like 'p:%' and not r.deleted and r.data->>'closed' is null
       and w ~ '^\d{4}-W\d{2}$' and public.locus_lundi_de(w) between d0 - 7 and d1
    -- (25.11, choix de Nicolas : plus de tâches ; 26.11 : plus de séances de la Forge non plus. Seulement les projets.)
    union all
    -- 10.12 : les événements de l'agenda à deux (commun = true) : les siens, et ceux de l'autre membre une fois le partage
    -- ouvert (album_conf.partage, supabase/partage.sql). Une répétition (options.repete) donne un événement par jour.
    select case when e.jusqu_au is not null and e.jusqu_au > e.jour and e.options->'repete' is null
             then jsonb_build_object('id', 'e-' || e.id, 'debut', e.jour::text, 'fin', (e.jusqu_au + 1)::text, 'titre', '♥ ' || coalesce(nullif(e.titre, ''), 'Événement'))
             else public.locus_ev('e-' || e.id || '-' || dj, dj,
                    coalesce(to_char(e.debut, 'HH24:MI'), case e.moment when 'matin' then '08:00' when 'aprem' then '13:30' end),
                    case when e.debut is not null then coalesce(e.duree_min, 60) else 240 end,
                    '♥ ' || coalesce(nullif(e.titre, ''), 'Événement')) end
      from public.locus_evenements e
      cross join lateral (
        select g::date as dj from generate_series(greatest(e.jour, d0),
                 least(d1, coalesce((e.options->'repete'->>'fin')::date, case when e.options->'repete' is null then e.jour else d1 end)), interval '1 day') g
      ) j
     where not e.deleted and e.commun
       and (e.user_id = u or exists (select 1 from public.album_conf c where c.id = 1 and c.partage is not null and now() >= c.partage
                                       and u in (c.proprio, c.membre) and e.user_id in (c.proprio, c.membre)))
       and (e.options->'repete' is null
            or (e.options->'repete'->>'f') = 'jour'
            or (e.options->'repete'->>'f') = 'semaine'   and (j.dj - e.jour) % 7 = 0
            or (e.options->'repete'->>'f') = '2semaines' and (j.dj - e.jour) % 14 = 0
            or (e.options->'repete'->>'f') = 'mois'      and extract(day from j.dj) = extract(day from e.jour))
       and not coalesce(e.options->'repete'->'sauf' ? j.dj::text, false)
  ) t), '[]'::jsonb);
end $$;
revoke all on function public.locus_agenda(text) from public;
grant execute on function public.locus_agenda(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- Vérification : doit afficher « agenda prêt ».
select 'agenda prêt' as resultat where exists (select 1 from pg_proc where proname = 'locus_agenda');
