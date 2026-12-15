-- Locus, Le baromètre : check-in d'humeur, pour Nicolas seul (15.12.2026).
-- À coller en entier dans Supabase > SQL Editor > New query, puis « Run » (après rappels.sql et album.sql).
-- Relancer ce fichier ne casse rien et n'efface rien. Il ne touche pas aux rappels du calendrier.

-- Qui y a droit : le propriétaire déjà noté dans album_conf (Nicolas). Pour tout autre compte : non.
create or replace function public.barometre_droit() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.album_conf c where c.id = 1 and c.proprio is not null and c.proprio = auth.uid());
$$;
revoke all on function public.barometre_droit() from public, anon;
grant execute on function public.barometre_droit() to authenticated;

-- 1. Les demandes : trois par jour, écrites seulement par le serveur.
create table if not exists public.barometre_demandes (
  user_id uuid        not null references auth.users(id) on delete cascade,
  jour    date        not null,
  rang    smallint    not null check (rang between 1 and 3),
  heure   timestamptz not null,                 -- l'heure tirée au hasard
  sonnee  timestamptz,                          -- quand la notification est partie (vide = jamais partie)
  primary key (user_id, jour, rang));

-- 2. Les réponses.
create table if not exists public.barometre_reponses (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  id         uuid        not null default gen_random_uuid(),
  type       text        not null check (type in ('demande', 'journee', 'spontane')),
  jour       date        not null,              -- le jour dont on parle
  rang       smallint,                          -- laquelle des trois (type « demande » seulement)
  demande_le timestamptz,                       -- heure de la demande (type « demande » seulement)
  repondu_le timestamptz not null,              -- heure de la réponse, prise sur l'appareil (juste aussi hors ligne)
  passee     boolean     not null default false, -- « Passer » : pas de réponse, on ne redemande plus
  humeur     smallint    check (humeur between 0 and 10),
  energie    smallint    check (energie between 0 and 10),
  activites  text[]      not null default '{}',
  avec       text[]      not null default '{}',
  note       text,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, jour, rang) references public.barometre_demandes (user_id, jour, rang),
  check ((type = 'demande') = (rang is not null)),
  check ((type = 'demande') = (demande_le is not null)),
  check (passee or (humeur is not null and energie is not null)));
-- une seule réponse par demande, une seule par journée (même depuis deux appareils)
create unique index if not exists barometre_une_par_demande on public.barometre_reponses (user_id, jour, rang) where type = 'demande' and not deleted;
create unique index if not exists barometre_une_par_journee on public.barometre_reponses (user_id, jour) where type = 'journee' and not deleted;

-- 3. Les réglages : les choix de « Tu fais quoi ? » et « Avec qui ? ».
create table if not exists public.barometre_reglages (
  user_id    uuid        primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now());

create or replace function public.barometre_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists barometre_reponses_touch on public.barometre_reponses;
create trigger barometre_reponses_touch before insert or update on public.barometre_reponses for each row execute function public.barometre_touch();
drop trigger if exists barometre_reglages_touch on public.barometre_reglages;
create trigger barometre_reglages_touch before insert or update on public.barometre_reglages for each row execute function public.barometre_touch();

-- 4. Privé : soi seulement, et seulement si on y a droit. Une demande reste invisible tant qu'elle n'a pas sonné.
alter table public.barometre_demandes enable row level security;
alter table public.barometre_reponses enable row level security;
alter table public.barometre_reglages enable row level security;
revoke all on public.barometre_demandes, public.barometre_reponses, public.barometre_reglages from anon, authenticated;
grant select on public.barometre_demandes to authenticated;
grant select, insert, update on public.barometre_reponses, public.barometre_reglages to authenticated;
drop policy if exists "barometre : lire ses demandes" on public.barometre_demandes;
create policy "barometre : lire ses demandes" on public.barometre_demandes for select to authenticated
  using (user_id = auth.uid() and sonnee is not null and public.barometre_droit());
drop policy if exists "barometre : ses reponses" on public.barometre_reponses;
create policy "barometre : ses reponses" on public.barometre_reponses for all to authenticated
  using (user_id = auth.uid() and public.barometre_droit()) with check (user_id = auth.uid() and public.barometre_droit());
drop policy if exists "barometre : ses reglages" on public.barometre_reglages;
create policy "barometre : ses reglages" on public.barometre_reglages for all to authenticated
  using (user_id = auth.uid() and public.barometre_droit()) with check (user_id = auth.uid() and public.barometre_droit());

-- 5. Le tirage d'un jour : trois nombres au hasard entre 0 et 720 min, triés ; on ajoute 0, 90 et 180 min, puis 7h00.
--    Résultat : toujours entre 7h00 et 22h00, toujours au moins 1h30 d'écart, sans heure favorisée par un nouvel essai.
create or replace function public.barometre_tirer(u uuid, j date) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.barometre_demandes (user_id, jour, rang, heure)
  select u, j, t.rang, (j + time '07:00' + make_interval(mins => t.m + (t.rang - 1) * 90)) at time zone 'Europe/Zurich'
  from (select x.m, (row_number() over (order by x.m))::integer as rang
        from (select floor(random() * 721)::integer as m from generate_series(1, 3)) x) t
  on conflict do nothing;
$$;
revoke all on function public.barometre_tirer(uuid, date) from public, anon, authenticated;

-- 6. Appelé chaque minute par la fonction « rappels » (même clé que les rappels) : tire les heures du lendemain
--    si ce n'est pas fait, puis renvoie ce qui doit sonner (au plus 15 min de retard). Rien si le module est coupé.
create or replace function public.barometre_dus(cle text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare u uuid; demain date := (now() at time zone 'Europe/Zurich')::date + 1;
begin
  if cle is null or cle is distinct from (select c.cle from public.locus_rappels_conf c where c.id = 1) then raise exception 'clé inconnue'; end if;
  select c.proprio into u from public.album_conf c
    join public.biblio_rows b on b.user_id = c.proprio and b.key = 's:profil' and not b.deleted
    where c.id = 1 and b.data->'modules'->>'barometre' in ('1', 'true');
  if u is null then return '[]'::jsonb; end if;
  if not exists (select 1 from public.barometre_demandes d where d.user_id = u and d.jour = demain) then
    perform public.barometre_tirer(u, demain);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', d.user_id, 'jour', d.jour, 'rang', d.rang,
      'heure', to_char(d.heure at time zone 'Europe/Zurich', 'HH24:MI'),
      'abonnements', (select coalesce(jsonb_agg(jsonb_build_object('sub', b.data->'sub', 'pub', b.data->>'pub', 'priv', b.data->>'priv', 'appareil', b.data->>'appareil')), '[]'::jsonb)
                      from public.biblio_rows b where b.user_id = d.user_id and b.key like 's:push-%' and not b.deleted and b.data ? 'sub')))
    from public.barometre_demandes d
    where d.user_id = u and d.sonnee is null and d.heure <= now() and d.heure > now() - interval '15 minutes'), '[]'::jsonb);
end $$;
revoke all on function public.barometre_dus(text) from public;
grant execute on function public.barometre_dus(text) to anon, authenticated;

-- 7. Noter ce qui est parti : [{user_id, jour, rang}]
create or replace function public.barometre_marquer(cle text, liste jsonb) returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  if cle is null or cle is distinct from (select c.cle from public.locus_rappels_conf c where c.id = 1) then raise exception 'clé inconnue'; end if;
  update public.barometre_demandes d set sonnee = now()
    from jsonb_array_elements(coalesce(liste, '[]'::jsonb)) x
    where d.user_id = (x->>'user_id')::uuid and d.jour = (x->>'jour')::date and d.rang = (x->>'rang')::smallint and d.sonnee is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.barometre_marquer(text, jsonb) from public;
grant execute on function public.barometre_marquer(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';

-- Vérification : doit afficher « baromètre prêt ».
select case
  when to_regclass('public.locus_rappels_conf') is null then 'il manque rappels.sql : lance-le d''abord'
  when not exists (select 1 from public.album_conf where id = 1 and proprio is not null) then 'propriétaire introuvable dans album_conf'
  else 'baromètre prêt' end as resultat;
