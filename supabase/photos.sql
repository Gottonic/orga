-- Photos dans les notes de la Bibliothèque (13.12.2026). À lancer une fois dans Supabase › SQL Editor, après partage.sql.
-- Dossier privé « biblio-photos » : <utilisateur>/<id>.bin (photo privée) ou <utilisateur>/c/<id>.bin (photo d'une note TMNOÜS).
-- Chaque fichier est masqué avant l'envoi (AES-GCM, avec la clé personnelle ou la clé commune de TMNOÜS) : pour Supabase,
-- ce ne sont que des octets illisibles (application/octet-stream), d'où un dossier à part de « cash-documents ».
-- Règles : chacun lit, ajoute, remplace et efface dans son propre sous-dossier. Le sous-dossier « c » de l'un est en plus
-- lisible et effaçable par l'autre membre quand le partage est ouvert (public.partage_peut, défini dans partage.sql).
-- Les photos privées restent inaccessibles à l'autre.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('biblio-photos', 'biblio-photos', false, 5242880, array['application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['application/octet-stream'];

drop policy if exists "biblio photos : lire"     on storage.objects;
drop policy if exists "biblio photos : ajouter"  on storage.objects;
drop policy if exists "biblio photos : modifier" on storage.objects;
drop policy if exists "biblio photos : effacer"  on storage.objects;

create policy "biblio photos : lire" on storage.objects for select to authenticated using (
  bucket_id = 'biblio-photos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or ((storage.foldername(name))[2] = 'c' and public.partage_peut(((storage.foldername(name))[1])::uuid))));

create policy "biblio photos : ajouter" on storage.objects for insert to authenticated with check (
  bucket_id = 'biblio-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "biblio photos : modifier" on storage.objects for update to authenticated using (
  bucket_id = 'biblio-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "biblio photos : effacer" on storage.objects for delete to authenticated using (
  bucket_id = 'biblio-photos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or ((storage.foldername(name))[2] = 'c' and public.partage_peut(((storage.foldername(name))[1])::uuid))));
