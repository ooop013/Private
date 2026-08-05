-- 방문예정 고객 및 요청 아트
-- Supabase SQL Editor에서 한 번 실행하세요.

create table if not exists public.scheduled_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  visit_date date not null,
  visit_time time,
  customer_name text not null,
  phone text,
  request_details text not null,
  art_path text,
  memo text,
  created_at timestamptz not null default now()
);

create index if not exists scheduled_visits_user_date_idx
  on public.scheduled_visits (user_id, visit_date, visit_time);

alter table public.scheduled_visits enable row level security;

drop policy if exists "scheduled_visits_select_own" on public.scheduled_visits;
drop policy if exists "scheduled_visits_insert_own" on public.scheduled_visits;
drop policy if exists "scheduled_visits_update_own" on public.scheduled_visits;
drop policy if exists "scheduled_visits_delete_own" on public.scheduled_visits;

create policy "scheduled_visits_select_own" on public.scheduled_visits
  for select using (auth.uid() = user_id);
create policy "scheduled_visits_insert_own" on public.scheduled_visits
  for insert with check (auth.uid() = user_id);
create policy "scheduled_visits_update_own" on public.scheduled_visits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "scheduled_visits_delete_own" on public.scheduled_visits
  for delete using (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'visit-art',
  'visit-art',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "visit_art_select_own" on storage.objects;
drop policy if exists "visit_art_insert_own" on storage.objects;
drop policy if exists "visit_art_update_own" on storage.objects;
drop policy if exists "visit_art_delete_own" on storage.objects;

create policy "visit_art_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'visit-art' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "visit_art_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'visit-art' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "visit_art_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'visit-art' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'visit-art' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "visit_art_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'visit-art' and (storage.foldername(name))[1] = auth.uid()::text);
