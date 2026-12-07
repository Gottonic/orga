-- Banque : compte commun partagé entre deux personnes (Nicolas et Chloé), 07.12.2026.
-- À coller une fois dans Supabase > SQL Editor > New query, puis « Run ». Ne touche pas à cash_rows.
--
-- Principe : chacun garde ses comptes à lui (cash_rows, privé). Le compte commun vit à part :
--   cash_communs          un compte commun (nom, code d'invitation)
--   cash_commun_membres   qui en fait partie (2 personnes au plus), avec son nom et sa position publiés par son app
--   cash_commun_rows      le registre commun : chaque dépense commune (montant, qui a payé, parts en %, catégorie…)
-- Seuls les membres d'un compte commun voient et modifient ses lignes. On ne rejoint un compte qu'avec son code.

create table if not exists public.cash_communs (
  id        text        primary key,
  nom       text        not null,
  code      text        not null unique,
  cree_par  uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  cree      timestamptz not null default now()
);

create table if not exists public.cash_commun_membres (
  commun_id  text        not null references public.cash_communs(id) on delete cascade,
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb,
  updated_at timestamptz not null default now(),
  primary key (commun_id, user_id)
);

create table if not exists public.cash_commun_rows (
  commun_id  text        not null references public.cash_communs(id) on delete cascade,
  key        text        not null,
  data       jsonb,
  deleted    boolean     not null default false,
  par        uuid        default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (commun_id, key)
);
create index if not exists cash_commun_rows_maj on public.cash_commun_rows (commun_id, updated_at);

-- L'heure de modification est toujours celle du serveur, et « par » dit qui a écrit en dernier.
create or replace function public.cash_commun_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); if tg_table_name = 'cash_commun_rows' then new.par := auth.uid(); end if; return new; end $$;
drop trigger if exists cash_commun_rows_touch on public.cash_commun_rows;
create trigger cash_commun_rows_touch before insert or update on public.cash_commun_rows for each row execute function public.cash_commun_touch();
drop trigger if exists cash_commun_membres_touch on public.cash_commun_membres;
create trigger cash_commun_membres_touch before insert or update on public.cash_commun_membres for each row execute function public.cash_commun_touch();

-- Est-ce que la personne connectée fait partie de ce compte commun ?
create or replace function public.cash_est_membre(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cash_commun_membres where commun_id = c and user_id = auth.uid());
$$;

alter table public.cash_communs enable row level security;
alter table public.cash_commun_membres enable row level security;
alter table public.cash_commun_rows enable row level security;

drop policy if exists "commun : lire" on public.cash_communs;
create policy "commun : lire" on public.cash_communs for select to authenticated using (public.cash_est_membre(id));

drop policy if exists "commun membres : lire" on public.cash_commun_membres;
drop policy if exists "commun membres : modifier sa ligne" on public.cash_commun_membres;
create policy "commun membres : lire" on public.cash_commun_membres for select to authenticated using (public.cash_est_membre(commun_id));
create policy "commun membres : modifier sa ligne" on public.cash_commun_membres for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "commun lignes : lire" on public.cash_commun_rows;
drop policy if exists "commun lignes : ajouter" on public.cash_commun_rows;
drop policy if exists "commun lignes : modifier" on public.cash_commun_rows;
create policy "commun lignes : lire"     on public.cash_commun_rows for select to authenticated using (public.cash_est_membre(commun_id));
create policy "commun lignes : ajouter"  on public.cash_commun_rows for insert to authenticated with check (public.cash_est_membre(commun_id));
create policy "commun lignes : modifier" on public.cash_commun_rows for update to authenticated using (public.cash_est_membre(commun_id)) with check (public.cash_est_membre(commun_id));

revoke all on public.cash_communs, public.cash_commun_membres, public.cash_commun_rows from anon;
grant select on public.cash_communs to authenticated;
grant select, update on public.cash_commun_membres to authenticated;
grant select, insert, update on public.cash_commun_rows to authenticated;

-- Créer un compte commun : renvoie son id et le code à donner à l'autre personne.
create or replace function public.cash_commun_creer(p_nom text, p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id text; v_code text; i int := 0;
begin
  if auth.uid() is null then raise exception 'pas connecté'; end if;
  v_id := 'cm' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from public.cash_communs where code = v_code);
    i := i + 1; if i > 20 then raise exception 'code impossible'; end if;
  end loop;
  insert into public.cash_communs (id, nom, code) values (v_id, coalesce(nullif(trim(p_nom), ''), 'Compte commun'), v_code);
  insert into public.cash_commun_membres (commun_id, user_id, data) values (v_id, auth.uid(), p_data);
  return jsonb_build_object('id', v_id, 'code', v_code, 'nom', coalesce(nullif(trim(p_nom), ''), 'Compte commun'));
end $$;

-- Rejoindre un compte commun avec son code (deux personnes au plus).
create or replace function public.cash_commun_rejoindre(p_code text, p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.cash_communs;
begin
  if auth.uid() is null then raise exception 'pas connecté'; end if;
  select * into c from public.cash_communs where code = upper(trim(p_code));
  if not found then raise exception 'code inconnu'; end if;
  if not exists (select 1 from public.cash_commun_membres where commun_id = c.id and user_id = auth.uid()) then
    if (select count(*) from public.cash_commun_membres where commun_id = c.id) >= 2 then raise exception 'compte complet'; end if;
    insert into public.cash_commun_membres (commun_id, user_id, data) values (c.id, auth.uid(), p_data);
  end if;
  return jsonb_build_object('id', c.id, 'nom', c.nom, 'code', c.code);
end $$;

revoke all on function public.cash_commun_creer(text, jsonb), public.cash_commun_rejoindre(text, jsonb) from public, anon;
grant execute on function public.cash_commun_creer(text, jsonb), public.cash_commun_rejoindre(text, jsonb), public.cash_est_membre(text) to authenticated;

notify pgrst, 'reload schema';

-- Vérification : doit afficher « compte commun prêt ».
select 'compte commun prêt' as resultat
where exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'cash_commun_rows')
  and exists (select 1 from pg_proc where proname = 'cash_commun_rejoindre');
