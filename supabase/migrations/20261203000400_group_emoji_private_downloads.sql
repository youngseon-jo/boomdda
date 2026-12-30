-- Serve private images only after the app checks live group membership via group_emojis RLS.
drop policy "members download emoji" on storage.objects;
