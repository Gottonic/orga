-- Le baromètre : tirage, envoi, droits (lancé par t_sql.sh). Les erreurs sous « 5 refus attendus » et « Chloé » sont voulues.
\set QUIET on
\pset format unaligned
\pset tuples_only on
\set N '\'00000000-0000-0000-0000-00000000000a\''
\set C '\'00000000-0000-0000-0000-00000000000b\''
update album_conf set proprio=:N, membre=:C, partage=now()-interval '1 day' where id=1;
select 'coupé par défaut -> '||barometre_dus((select cle from locus_rappels_conf))::text||' / '||(select count(*) from barometre_demandes);
insert into biblio_rows(user_id,key,data) values (:N,'s:profil','{"modules":{"barometre":1}}'),(:C,'s:profil','{"modules":{"barometre":1}}'),
 (:N,'s:push-a','{"sub":{"e":1},"pub":"p","priv":"q","appareil":"Android","le":"2026-12-02"}'),(:C,'s:push-c','{"sub":{"e":2},"pub":"p","priv":"q","appareil":"iPhone"}');
select 'actif, rien ne sonne aujourd''hui -> '||barometre_dus((select cle from locus_rappels_conf))::text;
select 'demain tirées -> '||string_agg(to_char(heure at time zone 'Europe/Zurich','DD HH24:MI'),', ' order by rang)||' ; comptes: '||count(distinct user_id) from barometre_demandes;
select barometre_dus((select cle from locus_rappels_conf)) is not null; 
select 'toujours 3 -> '||count(*) from barometre_demandes;
-- tirage : 20000 jours, changements d'heure compris
select barometre_tirer(:N, date '2027-01-01'+g) from generate_series(0,19999) g \g /dev/null
with d as (select jour,rang,(heure at time zone 'Europe/Zurich') h, lag(heure at time zone 'Europe/Zurich') over(partition by jour order by rang) p from barometre_demandes where jour>='2027-01-01')
select 'tirage 20000 jours : min '||min(h::time)||' max '||max(h::time)||' écart min '||min(h-p)||' mauvais jour '||count(*) filter(where h::date<>jour)||' n='||count(*) from d;
select 'répartition % par tranche de 3h : '||string_agg(b||'h='||round(100.0*n/60000,1),' ') from (select 7+3*floor((extract(epoch from (heure at time zone 'Europe/Zurich')::time)/3600-7)/3) b,count(*) n from barometre_demandes where jour>='2027-01-01' group by 1 order by 1) x;
delete from barometre_demandes where jour>='2027-01-01';
-- une demande qui sonne maintenant, une trop vieille
insert into barometre_demandes values (:N,current_date-5,1,now()-interval '3 minutes'),(:N,current_date-5,2,now()-interval '20 minutes');
select 'sonne -> '||(jsonb_path_query_array(barometre_dus((select cle from locus_rappels_conf)),'$[*].rang'))::text||' appareils '||(jsonb_path_query_array(barometre_dus((select cle from locus_rappels_conf)),'$[*].abonnements[*].appareil'))::text;
select 'marqué -> '||barometre_marquer((select cle from locus_rappels_conf),(select jsonb_agg(x-'abonnements') from jsonb_array_elements(barometre_dus((select cle from locus_rappels_conf))) x));
select 'ne resonne pas -> '||barometre_dus((select cle from locus_rappels_conf))::text;
set role authenticated; select set_config('request.jwt.claim.sub',:N,false) \g /dev/null
select 'Nicolas voit (sonnées seulement) -> '||count(*) from barometre_demandes;
insert into barometre_reponses(type,jour,rang,demande_le,repondu_le,humeur,energie) select 'demande',jour,rang,heure,now(),7,0 from barometre_demandes;
insert into barometre_reponses(type,jour,repondu_le,humeur,energie) values ('spontane',current_date,now(),0,10);
insert into barometre_reponses(type,jour,repondu_le,passee) values ('journee',current_date-2,now(),true);
select 'réponses -> '||string_agg(type,',') from barometre_reponses;
\echo '--- 5 refus attendus'
insert into barometre_reponses(type,jour,rang,demande_le,repondu_le,humeur,energie) select 'demande',jour,rang,heure,now(),7,0 from barometre_demandes;
insert into barometre_reponses(type,jour,repondu_le,humeur,energie) values ('spontane',current_date,now(),11,1);
insert into barometre_demandes values (:N,current_date,1,now());
select barometre_tirer(:N,current_date);
select barometre_dus('x');
\echo '--- Chloé'
select set_config('request.jwt.claim.sub',:C,false) \g /dev/null
select 'droit '||barometre_droit()||' demandes '||(select count(*) from barometre_demandes)||' reponses '||(select count(*) from barometre_reponses)||' reglages '||(select count(*) from barometre_reglages);
insert into barometre_reponses(type,jour,repondu_le,humeur,energie) values ('spontane',current_date,now(),5,5);
reset role; 
insert into locus_evenements(user_id,jour,debut,titre,rappels) select :C,(now() at time zone 'Europe/Zurich')::date,date_trunc('minute',(now() at time zone 'Europe/Zurich')::time),'Dentiste','[0]';
select 'rappel du calendrier -> '||(locus_rappels_dus((select cle from locus_rappels_conf))->0->>'titre');
select 'calendrier : '||(locus_rappels_dus((select cle from locus_rappels_conf)) is not null);
