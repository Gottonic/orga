-- Tests de supabase/partage.sql (lignes communes, fermées tant que la date du partage est vide). Lancé par tests/partage/t_sql.sh.
\set ON_ERROR_STOP 0
\set N '00000000-0000-0000-0000-00000000000a'
\set C '00000000-0000-0000-0000-00000000000b'
\set T '00000000-0000-0000-0000-00000000000c'
insert into public.cash_communs (id, nom, code, cree_par) values ('cm1', 'TMNOÜS', 'ABC123', :'N');
insert into public.cash_commun_membres (commun_id, user_id) values ('cm1', :'N'), ('cm1', :'C');
set role authenticated;
select set_config('request.jwt.claim.sub', :'N', false);
select public.album_installer('Nicolas', 'Chloé') is not null as installe;
-- lignes de départ : chacun ses lignes privées ; Nicolas prépare des lignes communes
insert into public.rows (user_id, key, data) values (:'N', 'p:prive-n', '{"name":"Grenier"}'), (:'N', 'd:tmnous', '{"name":"TMNOÜS"}');
update public.rows set commun = true where key = 'd:tmnous';
insert into public.rows (user_id, key, data, commun) values (:'N', 'p:voyage', '{"name":"Voyage","domain":"tmnous"}', true);
insert into public.biblio_rows (user_id, key, data, commun) values (:'N', 'n:c1', '{"t":"Idées de week-end","p":"tmnous"}', true);
insert into public.locus_evenements (user_id, id, titre, jour, commun) values (:'N', 'e1', 'Souper chez Léa', '2026-12-20', true);
select set_config('request.jwt.claim.sub', :'C', false);
insert into public.rows (user_id, key, data) values (:'C', 'd:pro', '{"name":"Pro"}');
insert into public.biblio_rows (user_id, key, data) values (:'C', 'n:priv', '{"z":"chiffré"}');
-- 1. partage fermé (date vide) : rien ne change
select 'P1 Chloé : ses lignes seulement' t, (select count(*) from public.rows) = 1 and (select count(*) from public.biblio_rows) = 1 and (select count(*) from public.locus_evenements) = 0 as ok;
select 'P1b Chloé : droit nul' t, public.partage_droit() is null as ok;
select 'P1c Chloé : écrire une ligne commune de Nicolas (erreur ou 0 ligne)' t; insert into public.rows (user_id, key, data, commun) values (:'N', 'p:x', '{}', true);
select 'P1d Chloé : modifier le voyage = 0 ligne' t; update public.rows set data = '{"name":"pirate"}' where key = 'p:voyage';
select 'P1e Chloé : ne peut pas ouvrir (erreur attendue)' t; select public.partage_ouvrir(now());
select set_config('request.jwt.claim.sub', :'N', false);
select 'P2 Nicolas : ses 3 lignes, rien de Chloé' t, (select count(*) from public.rows) = 3 and (select count(*) from public.biblio_rows) = 1 as ok;
select 'P2b Nicolas : voyage intact' t, (select data->>'name' from public.rows where key = 'p:voyage') = 'Voyage' as ok;
select 'P2c Nicolas : droit, fermé' t, (public.partage_droit())->>'ouvert' = 'false' as ok;
-- 2. l'album ouvert ne suffit pas : le partage a sa propre date
select public.album_ouverture(now() - interval '1 day') is not null as album_ouvert;
select set_config('request.jwt.claim.sub', :'C', false);
select 'P3 Chloé, album ouvert, partage fermé : toujours rien' t, (select count(*) from public.rows) = 1 and (select count(*) from public.locus_evenements) = 0 as ok;
-- 3. Nicolas ouvre le partage
select set_config('request.jwt.claim.sub', :'N', false);
select 'P4 ouvrir' t, (public.partage_ouvrir(now() - interval '1 minute'))->>'ouvert' = 'true' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
select 'P5 Chloé voit les lignes communes, pas le privé de Nicolas' t,
  (select count(*) from public.rows) = 3 and not exists (select 1 from public.rows where key = 'p:prive-n')
  and (select count(*) from public.biblio_rows) = 2 and (select count(*) from public.locus_evenements) = 1 as ok;
select 'P5b Chloé : droit ouvert' t, (public.partage_droit())->>'ouvert' = 'true' as ok;
update public.rows set data = '{"name":"Voyage en Écosse","domain":"tmnous"}' where key = 'p:voyage';
select 'P6 Chloé modifie le voyage (propriétaire inchangé)' t, (select data->>'name' = 'Voyage en Écosse' and user_id = :'N' from public.rows where key = 'p:voyage') as ok;
insert into public.rows (user_id, key, data, commun) values (:'N', 'p:voyage', '{"name":"Voyage, upsert","domain":"tmnous"}', true)
  on conflict (user_id, key) do update set data = excluded.data;
select 'P6b Chloé : upsert sur la ligne de Nicolas' t, (select data->>'name' from public.rows where key = 'p:voyage') = 'Voyage, upsert' as ok;
insert into public.rows (user_id, key, data, commun) values (:'C', 'p:cadeau', '{"name":"Cadeau","domain":"tmnous"}', true);
select 'P6c Chloé : remettre le voyage en privé (erreur attendue)' t; update public.rows set commun = false where key = 'p:voyage';
select 'P6d Chloé : lire la conf (erreur ou rien)' t; select partage from public.album_conf;
select 'P6e Chloé : écrire une ligne privée au nom de Nicolas (erreur attendue)' t; insert into public.rows (user_id, key, data) values (:'N', 'p:faux', '{}');
select 'P6f Chloé : supprimer l''événement de Nicolas = 0 ligne' t; delete from public.locus_evenements where id = 'e1';
select set_config('request.jwt.claim.sub', :'N', false);
select 'P7 Nicolas voit le projet commun de Chloé, pas son privé' t,
  exists (select 1 from public.rows where key = 'p:cadeau') and not exists (select 1 from public.rows where key = 'd:pro')
  and not exists (select 1 from public.biblio_rows where key = 'n:priv') as ok;
select 'P7b l''événement est toujours là' t, (select count(*) from public.locus_evenements) = 1 as ok;
update public.rows set commun = false where key = 'p:voyage';
select 'P8 Nicolas remet son voyage en privé' t, (select commun from public.rows where key = 'p:voyage') = false as ok;
select set_config('request.jwt.claim.sub', :'C', false);
select 'P8b Chloé ne le voit plus' t, not exists (select 1 from public.rows where key = 'p:voyage') as ok;
-- 4. autre compte : jamais rien
select set_config('request.jwt.claim.sub', :'T', false);
select 'P9 autre compte : rien' t, (select count(*) from public.rows) = 0 and (select count(*) from public.biblio_rows) = 0 and public.partage_droit() is null as ok;
-- 5. Nicolas referme : Chloé ne voit plus rien de commun
select set_config('request.jwt.claim.sub', :'N', false);
select public.partage_ouvrir(null) is not null as referme;
select set_config('request.jwt.claim.sub', :'C', false);
select 'P10 refermé : Chloé ne voit que ses lignes' t, (select count(*) from public.rows where user_id <> :'C') = 0 and (select count(*) from public.locus_evenements) = 0 as ok;
-- 4. « avec l'album » (11.12) : le partage s'ouvre au dévoilement vu par Chloé, pas avant
\set ON_ERROR_STOP 0
select set_config('request.jwt.claim.sub', :'N', false);
update public.rows set commun = true where key = 'p:voyage';
select public.album_ouverture(now() + interval '1 day') is not null as album_ferme_demain;
select 'A1 Nicolas choisit « avec l''album »' t, (public.partage_avec_album())->>'auto' = 'true' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
select 'A2 Chloé ne peut pas choisir (erreur attendue)' t; select public.partage_avec_album();
insert into public.biblio_rows (user_id, key, data) values (:'C', 's:album-vu', '{"le":"x"}')
  on conflict (user_id, key) do update set data = excluded.data;
select 'A3 dévoilement noté AVANT l''ouverture de l''album : toujours fermé' t, public.partage_droit() is null and not exists (select 1 from public.rows where key = 'p:voyage') as ok;
delete from public.biblio_rows where key = 's:album-vu';
select set_config('request.jwt.claim.sub', :'N', false);
select public.album_ouverture(now() - interval '1 minute') is not null as album_ouvert;
select 'A4 album ouvert, pas encore dévoilé : fermé pour Chloé' t, (public.partage_droit())->>'ouvert' = 'false' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
select 'A4b Chloé : rien' t, public.partage_droit() is null and not exists (select 1 from public.rows where key = 'p:voyage') and (select count(*) from public.locus_evenements) = 0 as ok;
select set_config('request.jwt.claim.sub', :'N', false);
insert into public.biblio_rows (user_id, key, data) values (:'N', 's:album-vu', '{"le":"x"}');
select 'A5 la ligne de Nicolas ne déclenche rien' t, (public.partage_droit())->>'ouvert' = 'false' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
insert into public.biblio_rows (user_id, key, data, deleted) values (:'C', 's:album-vu', '{"le":"x"}', false)
  on conflict (user_id, key) do update set data = excluded.data, deleted = false;
select 'A6 Chloé a vu le dévoilement : tout s''ouvre' t, (public.partage_droit())->>'ouvert' = 'true'
  and exists (select 1 from public.rows where key = 'p:voyage') and (select count(*) from public.locus_evenements) = 1 as ok;
select set_config('request.jwt.claim.sub', :'N', false);
select 'A7 Nicolas : ouvert, plus en « auto »' t, (public.partage_droit())->>'ouvert' = 'true' and (public.partage_droit())->>'auto' = 'false' as ok;
select 'A8 une date à la main remplace « avec l''album »' t, (public.partage_ouvrir(null))->>'ouvert' = 'false' as ok;
select set_config('request.jwt.claim.sub', :'C', false);
update public.biblio_rows set data = '{"le":"y"}' where key = 's:album-vu';
select 'A9 refermé à la main : le dévoilement rejoué ne rouvre pas' t, public.partage_droit() is null as ok;
