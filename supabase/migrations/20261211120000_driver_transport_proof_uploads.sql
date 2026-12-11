-- Fahrer dürfen Transportnachweise (Foto/Unterschrift) direkt aus der Fahrer-App hochladen.
-- Die Speicher-Freigabe gilt weiterhin nur für einen Upload, den die Edge Function
-- manage-documents für genau diesen Benutzer vorbereitet hat (pending, eigener created_by,
-- jünger als eine Stunde). Welche Fahrt, welcher Dokumenttyp und welches Zeitfenster für
-- Fahrer erlaubt sind, prüft die Edge Function vor dem Anlegen des Eintrags.
drop policy if exists customer_documents_pending_upload on storage.objects;
create policy customer_documents_pending_upload on storage.objects for insert to authenticated
 with check (bucket_id='fahrdienst-documents' and exists (
 select 1 from public.customer_documents d where d.storage_path=storage.objects.name
 and d.status='pending' and d.created_by=(select auth.uid())
 and d.created_at>now()-interval '1 hour'
 and (
  private.has_unit_role(d.business_unit_id,array['admin','office']::text[])
  or (private.has_unit_role(d.business_unit_id,array['driver']::text[]) and d.kind='transport_proof' and d.trip_id is not null)
 )
 ));
-- Lesen bleibt Büro/Verwaltung vorbehalten (customer_documents_staff_select unverändert).
