-- Tests de supabase/album.sql (la date d’ouverture est tenue par la base). Lancé par tests/album/t_sql.sh.
\set ON_ERROR_STOP 0
\set N '00000000-0000-0000-0000-00000000000a'
\set C '00000000-0000-0000-0000-00000000000b'
\set T '00000000-0000-0000-0000-00000000000c'
-- le compte commun TMNOÜS de la Banque (Nicolas et Chloé), plus un autre compte de test sans lien
insert into public.cash_communs (id, nom, code, cree_par) values ('cm1', 'TMNOÜS', 'ABC123', :'N');
insert into public.cash_commun_membres (commun_id, user_id) values ('cm1', :'N'), ('cm1', :'C');

set role authenticated;
-- 1. avant la préparation : la page de l'album peut proposer de la préparer, rien d'autre
select set_config('request.jwt.claim.sub', :'C', false);
select 'T1 Chloé avant préparation' t, public.album_droit() = '{"libre": true}'::jsonb as ok;
select 'T1b Chloé ne lit pas la conf' t; select * from public.album_conf;
-- 2. Nicolas prépare
select set_config('request.jwt.claim.sub', :'N', false);
select 'T2 préparer' t, (public.album_installer('Nicolas', 'Chloé'))->>'proprio' = 'true' as ok;
select 'T2b adresses masquées' t, public.album_installer() -> 'adresses';
insert into public.album_rows (id, titre, jour) values ('s0001', 'Lac de Joux', '2026-08-02');
select 'T3 Nicolas voit son souvenir' t, count(*) = 1 as ok from public.album_rows;
select 'T3b auteur = Nicolas' t, auteur = :'N' as ok from public.album_rows;
-- 3. Chloé avant la date : rien, et ne peut pas préparer à sa place
select set_config('request.jwt.claim.sub', :'C', false);
select 'T4 Chloé : droit nul' t, public.album_droit() is null as ok;
select 'T4b Chloé : aucune ligne' t, count(*) = 0 as ok from public.album_rows;
select 'T4c Chloé : pas d''ajout (erreur attendue)' t; insert into public.album_rows (id, titre) values ('s0002', 'x');
select 'T4d Chloé : pas de modif' t; update public.album_rows set titre = 'changé'; 
select 'T4e Chloé : pas d''installation (erreur attendue)' t; select public.album_installer();
select 'T4f Chloé : pas de date (erreur attendue)' t; select public.album_ouverture(now());
-- 4. un autre compte : rien
select set_config('request.jwt.claim.sub', :'T', false);
select 'T5 autre compte : droit nul, aucune ligne' t, public.album_droit() is null and (select count(*) from public.album_rows) = 0 as ok;
-- 5. sans connexion
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select 'T6 anon (erreur attendue)' t; select count(*) from public.album_rows;
reset role; set role authenticated;
-- 6. la date passe (Nicolas l'avance)
select set_config('request.jwt.claim.sub', :'N', false);
select 'T7 Nicolas avance la date' t, (public.album_ouverture(now() - interval '1 minute'))->>'ouvert' = 'true' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
select 'T8 Chloé après la date : droit' t, (public.album_droit())->>'ouvert' = 'true' and (public.album_droit())->>'proprio' = 'false' as ok;
select 'T8b Chloé voit le souvenir' t, count(*) = 1 as ok from public.album_rows;
insert into public.album_rows (id, titre) values ('s0003', 'De Chloé');
select 'T8c Chloé ajoute, auteur = Chloé' t, auteur = :'C' as ok from public.album_rows where id = 's0003';
update public.album_rows set titre = 'Lac de Joux, été', auteur = :'C' where id = 's0001';
select 'T8d modif sans changer l''auteur' t, auteur = :'N' and titre = 'Lac de Joux, été' as ok from public.album_rows where id = 's0001';
-- 7. retour avant la date : tout se referme
select set_config('request.jwt.claim.sub', :'N', false);
select 'T9 Nicolas recule la date' t, (public.album_ouverture(timestamptz '2026-12-15 00:00 Europe/Zurich'))->>'ouvert' t2;
select set_config('request.jwt.claim.sub', :'C', false);
select 'T9b Chloé : de nouveau rien' t, public.album_droit() is null and (select count(*) from public.album_rows) = 0 as ok;
reset role;
select 'T10 heure suisse' t, to_char(ouverture at time zone 'Europe/Zurich', 'DD.MM.YYYY HH24:MI') = '15.12.2026 00:00' as ok from public.album_conf;
