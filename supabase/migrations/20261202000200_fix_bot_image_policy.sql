-- Bot image upload was always denied: inside the subquery on public.groups,
-- the unqualified `name` resolved to groups.name (group name), not the object path.
-- Qualify it as objects.name.
begin;

drop policy "bot-images: creator uploads to own group folder" on storage.objects;
drop policy "bot-images: creator deletes own group folder" on storage.objects;

create policy "bot-images: creator uploads to own group folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'bot-images'
    and exists (
      select 1 from public.groups g
      where g.id::text = (storage.foldername(objects.name))[1] and g.created_by = (select auth.uid())
    )
  );

create policy "bot-images: creator deletes own group folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'bot-images'
    and exists (
      select 1 from public.groups g
      where g.id::text = (storage.foldername(objects.name))[1] and g.created_by = (select auth.uid())
    )
  );

commit;
