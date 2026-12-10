-- Locus : l'album à deux (10.12.2026). Les photos et vidéos vivent chez Infomaniak (Object Storage, bucket privé) ;
-- ici, seulement les fiches (titre, date, lieu, mot, qui, liste des fichiers) et les réglages.
-- À coller une fois dans Supabase > SQL Editor > New query, puis « Run ». Relancer ne casse rien.
--
--   album_conf   une seule ligne : qui prépare l'album (proprio), avec qui (membre), la date d'ouverture, les prénoms.
--                Personne ne la lit directement : seulement par album_droit() / album_installer() / album_ouverture().
--   album_rows   un souvenir par ligne.
--
-- La date d'ouverture est appliquée par la base (RLS) : avant elle, le membre ne lit ni n'écrit rien, et la fonction
-- « album » (liens des fichiers) le refuse aussi. Pour la changer à la main :
--   update public.album_conf set ouverture = timestamptz '2026-12-15 00:00 Europe/Zurich' where id = 1;

create table if not exists public.album_conf (
  id        integer     primary key default 1 check (id = 1),
  proprio   uuid        references auth.users(id) on delete set null,
  membre    uuid        references auth.users(id) on delete set null,
  ouverture timestamptz not null default timestamptz '2026-12-15 00:00:00 Europe/Zurich',
  noms      jsonb       not null default '{}'::jsonb,
  installe  timestamptz
);
insert into public.album_conf (id) values (1) on conflict (id) do nothing;
alter table public.album_conf enable row level security;
revoke all on public.album_conf from anon, authenticated;

create table if not exists public.album_rows (
  id         text        primary key check (id ~ '^[A-Za-z0-9_-]{4,40}$'),
  titre      text        not null default '',
  jour       date,
  lieu       text        not null default '',
  mot        text        not null default '',
  auteur     uuid        default auth.uid(),
  fichiers   jsonb       not null default '[]'::jsonb,
  vignette   text,
  deleted    boolean     not null default false,
  cree       timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists album_rows_maj on public.album_rows (updated_at);

-- l'heure est celle du serveur ; l'auteur ne change jamais après la création
create or replace function public.album_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.auteur := old.auteur; new.cree := old.cree;
  else new.auteur := coalesce(auth.uid(), new.auteur); new.cree := now(); end if;
  return new;
end $$;
drop trigger if exists album_rows_touch on public.album_rows;
create trigger album_rows_touch before insert or update on public.album_rows for each row execute function public.album_touch();

-- La personne connectée peut-elle voir l'album maintenant ? (proprio : toujours ; membre : à partir de la date)
create or replace function public.album_peut() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.album_conf c where c.id = 1 and auth.uid() is not null
                 and (auth.uid() = c.proprio or (auth.uid() = c.membre and now() >= c.ouverture)));
$$;

alter table public.album_rows enable row level security;
drop policy if exists "album : lire" on public.album_rows;
drop policy if exists "album : ajouter" on public.album_rows;
drop policy if exists "album : modifier" on public.album_rows;
create policy "album : lire"     on public.album_rows for select to authenticated using (public.album_peut());
create policy "album : ajouter"  on public.album_rows for insert to authenticated with check (public.album_peut());
create policy "album : modifier" on public.album_rows for update to authenticated using (public.album_peut()) with check (public.album_peut());
revoke all on public.album_rows from anon;
grant select, insert, update on public.album_rows to authenticated;

-- Ce que l'app a le droit de savoir. Rien (null) pour qui n'a pas encore accès : pas même la date.
-- {libre: true} tant que personne n'a préparé l'album (seule la page de l'album s'en sert).
create or replace function public.album_droit() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.album_conf;
begin
  if auth.uid() is null then return null; end if;
  select * into c from public.album_conf where id = 1;
  if not found then return null; end if;
  if c.proprio is null then return jsonb_build_object('libre', true); end if;
  if not (auth.uid() = c.proprio or (auth.uid() = c.membre and now() >= c.ouverture)) then return null; end if;
  return jsonb_build_object('moi', auth.uid(), 'proprio', auth.uid() = c.proprio, 'ouvert', now() >= c.ouverture,
    'ouverture', c.ouverture, 'noms', c.noms, 'membre', c.membre is not null,
    'autre', case when auth.uid() = c.proprio then c.membre else c.proprio end);
end $$;

-- Préparer l'album (une seule fois, depuis la page de l'album) : la personne qui le fait le prépare ;
-- l'autre est la deuxième personne de son compte commun de la Banque (TMNOÜS en premier), sinon le seul autre compte.
-- Renvoie aussi les deux adresses, masquées, pour vérifier que ce sont les bonnes.
create or replace function public.album_installer(p_moi text default 'Nicolas', p_autre text default 'Chloé') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.album_conf; v_autre uuid; m1 text; m2 text;
begin
  if auth.uid() is null then raise exception 'pas connecté'; end if;
  select * into c from public.album_conf where id = 1 for update;
  if c.proprio is not null and c.proprio <> auth.uid() then raise exception 'déjà préparé'; end if;
  if to_regclass('public.cash_commun_membres') is not null then
    execute $q$
      select m2.user_id from public.cash_commun_membres m1
        join public.cash_commun_membres m2 on m2.commun_id = m1.commun_id and m2.user_id <> m1.user_id
        join public.cash_communs k on k.id = m1.commun_id
       where m1.user_id = $1
       order by (k.nom ilike '%tmno%') desc, k.cree
       limit 1 $q$ into v_autre using auth.uid();
  end if;
  if v_autre is null and (select count(*) from auth.users) = 2 then
    select id into v_autre from auth.users where id <> auth.uid();
  end if;
  if v_autre is null then raise exception 'je ne trouve pas l''autre personne (compte commun de la Banque)'; end if;
  update public.album_conf set proprio = auth.uid(), membre = coalesce(membre, v_autre),
    noms = jsonb_build_object(auth.uid()::text, coalesce(nullif(trim(p_moi), ''), 'Nicolas'), coalesce(membre, v_autre)::text, coalesce(nullif(trim(p_autre), ''), 'Chloé')),
    installe = coalesce(installe, now())
   where id = 1 returning * into c;
  select regexp_replace(email, '^(.{2})[^@]*', '\1•••') into m1 from auth.users where id = c.proprio;
  select regexp_replace(email, '^(.{2})[^@]*', '\1•••') into m2 from auth.users where id = c.membre;
  return public.album_droit() || jsonb_build_object('adresses', jsonb_build_array(m1, m2));
end $$;

-- Changer la date d'ouverture (seulement la personne qui prépare l'album)
create or replace function public.album_ouverture(p_quand timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or auth.uid() is distinct from (select proprio from public.album_conf where id = 1) then raise exception 'pas permis'; end if;
  if p_quand is null then raise exception 'date manquante'; end if;
  update public.album_conf set ouverture = p_quand where id = 1;
  return public.album_droit();
end $$;

revoke all on function public.album_peut(), public.album_droit(), public.album_installer(text, text), public.album_ouverture(timestamptz) from public, anon;
grant execute on function public.album_peut(), public.album_droit(), public.album_installer(text, text), public.album_ouverture(timestamptz) to authenticated;

notify pgrst, 'reload schema';

-- Vérification : doit afficher « album prêt » et la date d'ouverture.
select 'album prêt' as resultat, to_char(ouverture at time zone 'Europe/Zurich', 'DD.MM.YYYY HH24:MI') as ouverture_heure_suisse
from public.album_conf where id = 1
  and exists (select 1 from pg_proc where proname = 'album_installer');
