-- The Reading Room — schema
-- Run in Supabase → SQL Editor (or `supabase db push`).

-- ───────────── Books catalogue ─────────────
create table if not exists public.books (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title         text not null,
  author        text,
  file_name     text not null,
  file_size     bigint not null,
  storage_path  text not null,           -- <user_id>/<book_id>.pdf in the "books" bucket
  cover         text,                    -- small JPEG data URL of page one
  page_count    integer not null check (page_count > 0),
  last_page     integer not null default 1 check (last_page >= 1),
  last_read_at  timestamptz,
  created_at    timestamptz not null default now()
);

create index if not exists books_user_recent_idx
  on public.books (user_id, last_read_at desc nulls last, created_at desc);

alter table public.books enable row level security;

drop policy if exists "Readers see their own books"    on public.books;
drop policy if exists "Readers add their own books"    on public.books;
drop policy if exists "Readers update their own books" on public.books;
drop policy if exists "Readers delete their own books" on public.books;

create policy "Readers see their own books"
  on public.books for select to authenticated
  using (user_id = auth.uid());

create policy "Readers add their own books"
  on public.books for insert to authenticated
  with check (user_id = auth.uid());

create policy "Readers update their own books"
  on public.books for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Readers delete their own books"
  on public.books for delete to authenticated
  using (user_id = auth.uid());

-- ───────────── PDF storage (private bucket) ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('books', 'books', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

drop policy if exists "Readers read their own PDFs"   on storage.objects;
drop policy if exists "Readers upload their own PDFs" on storage.objects;
drop policy if exists "Readers delete their own PDFs" on storage.objects;

create policy "Readers read their own PDFs"
  on storage.objects for select to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Readers upload their own PDFs"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Readers delete their own PDFs"
  on storage.objects for delete to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);
