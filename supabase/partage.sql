-- Locus — lignes communes à deux personnes (décision de Nicolas du 10.12.2026). À lancer une fois, après supabase/album.sql.
-- Relancer ne casse rien.
--
-- Principe : une ligne des tables rows (projets, domaines), biblio_rows (notes) ou locus_evenements (agenda) peut être marquée
-- « commun ». Elle garde son propriétaire (user_id) ; l'autre membre peut la lire et la modifier, MAIS seulement à partir de la
-- date d'ouverture du partage (album_conf.partage). Tant que cette date est vide (au départ), rien ne change pour personne :
-- chacun ne voit que ses lignes, exactement comme avant. Les deux membres sont ceux de l'album (album_conf.proprio / membre).
-- Une ligne commune peut être modifiée par les deux (même user_id, upsert sur user_id,key) ; seul le propriétaire peut la
-- remettre en privé (commun = false) ou la supprimer pour de bon.

alter table public.rows             add column if not exists commun boolean not null default false;
alter table public.biblio_rows      add column if not exists commun boolean not null default false;
alter table public.locus_evenements add column if not exists commun boolean not null default false;
create index if not exists rows_commun             on public.rows (updated_at)             where commun;
create index if not exists biblio_rows_commun      on public.biblio_rows (updated_at)      where commun;
create index if not exists locus_evenements_commun on public.locus_evenements (jour)       where commun;

-- date d'ouverture du partage (vide = fermé ; Nicolas la pose quand il veut)
alter table public.album_conf add column if not exists partage timestamptz;
-- partage_auto (11.12) : le partage s'ouvre tout seul au moment où l'autre membre a vu le dévoilement de l'album
-- (sa ligne biblio_rows s:album-vu, écrite à la fin du papier kraft) : elle tombe d'abord sur les photos, puis le reste apparaît.
alter table public.album_conf add column if not exists partage_auto boolean not null default false;

-- p : propriétaire de la ligne. Vrai si l'appelant et le propriétaire sont les deux membres et que le partage est ouvert.
create or replace function public.partage_peut(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.album_conf c where c.id = 1 and auth.uid() is not null
                 and c.proprio is not null and c.membre is not null
                 and auth.uid() in (c.proprio, c.membre) and p in (c.proprio, c.membre)
                 and c.partage is not null and now() >= c.partage);
$$;

-- état pour l'app : null pour qui n'y a pas droit (Chloé avant l'ouverture : rien ne laisse deviner quoi que ce soit)
create or replace function public.partage_droit() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.album_conf;
begin
  if auth.uid() is null then return null; end if;
  select * into c from public.album_conf where id = 1;
  if not found or c.proprio is null or c.membre is null then return null; end if;
  if auth.uid() = c.proprio then
    return jsonb_build_object('moi', auth.uid(), 'proprio', true, 'autre', c.membre, 'noms', c.noms,
      'partage', c.partage, 'ouvert', c.partage is not null and now() >= c.partage,
      'auto', c.partage_auto and c.partage is null, 'album', c.ouverture);
  end if;
  if auth.uid() = c.membre and c.partage is not null and now() >= c.partage then
    return jsonb_build_object('moi', auth.uid(), 'proprio', false, 'autre', c.proprio, 'noms', c.noms,
      'partage', c.partage, 'ouvert', true);
  end if;
  return null;
end $$;

-- Nicolas pose (ou retire, avec null) la date d'ouverture du partage ; une date choisie à la main remplace « avec l'album »
create or replace function public.partage_ouvrir(p_quand timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or auth.uid() is distinct from (select proprio from public.album_conf where id = 1) then raise exception 'pas permis'; end if;
  update public.album_conf set partage = p_quand, partage_auto = false where id = 1;
  return public.partage_droit();
end $$;

-- Nicolas choisit « s'ouvre avec l'album » : date vidée, ouverture au dévoilement (11.12)
create or replace function public.partage_avec_album() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or auth.uid() is distinct from (select proprio from public.album_conf where id = 1) then raise exception 'pas permis'; end if;
  update public.album_conf set partage = null, partage_auto = true where id = 1;
  return public.partage_droit();
end $$;

-- le déclencheur : quand l'autre membre note le dévoilement vu (s:album-vu), après l'ouverture de l'album, le partage s'ouvre
create or replace function public.partage_au_devoilement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.deleted then
    update public.album_conf c set partage = now()
     where c.id = 1 and c.partage_auto and c.partage is null
       and new.user_id = c.membre and now() >= c.ouverture;
  end if;
  return new;
end $$;
drop trigger if exists biblio_rows_partage_devoilement on public.biblio_rows;
create trigger biblio_rows_partage_devoilement after insert or update on public.biblio_rows
  for each row when (new.key = 's:album-vu') execute function public.partage_au_devoilement();
revoke all on function public.partage_au_devoilement() from public, anon, authenticated;

-- Règles d'accès : ses lignes, plus les lignes communes de l'autre membre une fois le partage ouvert.
drop policy if exists "lire ses lignes"     on public.rows;
drop policy if exists "ajouter ses lignes"  on public.rows;
drop policy if exists "modifier ses lignes" on public.rows;
drop policy if exists "rows : lire"     on public.rows;
drop policy if exists "rows : ajouter"  on public.rows;
drop policy if exists "rows : modifier" on public.rows;
create policy "rows : lire"     on public.rows for select to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "rows : ajouter"  on public.rows for insert to authenticated
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "rows : modifier" on public.rows for update to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)))
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));

drop policy if exists "biblio : lire ses lignes"     on public.biblio_rows;
drop policy if exists "biblio : ajouter ses lignes"  on public.biblio_rows;
drop policy if exists "biblio : modifier ses lignes" on public.biblio_rows;
drop policy if exists "biblio : lire"     on public.biblio_rows;
drop policy if exists "biblio : ajouter"  on public.biblio_rows;
drop policy if exists "biblio : modifier" on public.biblio_rows;
create policy "biblio : lire"     on public.biblio_rows for select to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "biblio : ajouter"  on public.biblio_rows for insert to authenticated
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "biblio : modifier" on public.biblio_rows for update to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)))
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));

drop policy if exists "mes evenements" on public.locus_evenements;
drop policy if exists "evenements : lire"      on public.locus_evenements;
drop policy if exists "evenements : ajouter"   on public.locus_evenements;
drop policy if exists "evenements : modifier"  on public.locus_evenements;
drop policy if exists "evenements : supprimer" on public.locus_evenements;
create policy "evenements : lire"      on public.locus_evenements for select to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "evenements : ajouter"   on public.locus_evenements for insert to authenticated
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "evenements : modifier"  on public.locus_evenements for update to authenticated
  using (auth.uid() = user_id or (commun and public.partage_peut(user_id)))
  with check (auth.uid() = user_id or (commun and public.partage_peut(user_id)));
create policy "evenements : supprimer" on public.locus_evenements for delete to authenticated
  using (auth.uid() = user_id);

-- seul le propriétaire remet une ligne commune en privé
create or replace function public.partage_garde() returns trigger language plpgsql as $$
begin
  if old.commun and not new.commun and auth.uid() is distinct from old.user_id then
    raise exception 'seul le propriétaire peut rendre cette ligne privée';
  end if;
  return new;
end $$;
drop trigger if exists rows_partage_garde on public.rows;
drop trigger if exists biblio_rows_partage_garde on public.biblio_rows;
drop trigger if exists locus_evenements_partage_garde on public.locus_evenements;
create trigger rows_partage_garde before update on public.rows for each row execute function public.partage_garde();
create trigger biblio_rows_partage_garde before update on public.biblio_rows for each row execute function public.partage_garde();
create trigger locus_evenements_partage_garde before update on public.locus_evenements for each row execute function public.partage_garde();

-- Locus : correctif de synchro (11.12.2026). Quand un envoi groupé mélange des lignes avec et sans le champ « commun »,
-- l'API met « null » dans celles qui ne l'ont pas, et la base refusait tout l'envoi. Désormais : null = garder la valeur d'avant
-- (une ligne nouvelle sans le champ reste à null, lu comme « pas commun » partout).
create or replace function public.commun_par_defaut() returns trigger language plpgsql as $$
begin
  if new.commun is null then new.commun := old.commun; end if;
  return new;
end $$;
alter table public.rows             alter column commun drop not null;
alter table public.biblio_rows      alter column commun drop not null;
alter table public.locus_evenements alter column commun drop not null;
drop trigger if exists rows_commun_defaut on public.rows;
drop trigger if exists biblio_rows_commun_defaut on public.biblio_rows;
drop trigger if exists locus_evenements_commun_defaut on public.locus_evenements;
create trigger rows_commun_defaut             before update on public.rows             for each row execute function public.commun_par_defaut();
create trigger biblio_rows_commun_defaut      before update on public.biblio_rows      for each row execute function public.commun_par_defaut();
create trigger locus_evenements_commun_defaut before update on public.locus_evenements for each row execute function public.commun_par_defaut();

revoke all on function public.partage_peut(uuid), public.partage_droit(), public.partage_ouvrir(timestamptz), public.partage_avec_album() from public, anon;
grant execute on function public.partage_peut(uuid), public.partage_droit(), public.partage_ouvrir(timestamptz), public.partage_avec_album() to authenticated;

notify pgrst, 'reload schema';

select 'partage prêt' as resultat,
       case when partage is null and partage_auto then 'avec l''album : juste après le dévoilement'
            when partage is null then 'fermé (rien ne change pour personne)'
            else to_char(partage at time zone 'Europe/Zurich', 'DD.MM.YYYY HH24:MI') end as ouverture_du_partage,
       to_char(ouverture at time zone 'Europe/Zurich', 'DD.MM.YYYY HH24:MI') as ouverture_de_l_album
from public.album_conf where id = 1;
