-- First Class Styles gallery manager
-- Run only after reviewing the draft PR. This migration does not alter appointments.
create extension if not exists pgcrypto;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('salon-gallery', 'salon-gallery', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.salon_gallery_items (
  id uuid primary key default gen_random_uuid(),
  storage_path text unique,
  source_url text,
  title text not null check (char_length(title) between 1 and 80),
  alt_text text not null check (char_length(alt_text) between 1 and 180),
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  is_featured boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists salon_gallery_one_featured_active
on public.salon_gallery_items (is_featured)
where is_featured = true and is_active = true;

create unique index if not exists salon_gallery_legacy_source_unique on public.salon_gallery_items (source_url) where source_url is not null;

create index if not exists salon_gallery_public_order
on public.salon_gallery_items (is_active, sort_order, created_at);

alter table public.salon_gallery_items enable row level security;
revoke all on public.salon_gallery_items from anon, authenticated;
grant all on public.salon_gallery_items to service_role;
-- Public website endpoint reads only active gallery records with the publishable key.
grant select on public.salon_gallery_items to anon, authenticated;
drop policy if exists "Public can view active salon gallery metadata" on public.salon_gallery_items;
create policy "Public can view active salon gallery metadata"
on public.salon_gallery_items for select
to anon, authenticated
using (is_active = true);

drop policy if exists "Public can view salon gallery images" on storage.objects;
create policy "Public can view salon gallery images"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'salon-gallery');

-- No client insert/update/delete policies are created. All writes go through
-- the authenticated server route using the Supabase service-role secret.

-- Bring the five existing portfolio photos into the manager without moving or
-- deleting their current public files. New uploads use private server writes.
insert into public.salon_gallery_items (storage_path, source_url, title, alt_text, sort_order, is_featured)
values
  (null, '/gallery-straight-and-curls.jpg', 'Straight & Curls', 'Straight hairstyle with curls', 10, true),
  (null, '/gallery-twist-style.jpg', 'Twist Style', 'Twist hairstyle', 20, false),
  (null, '/gallery-blonde-waves.jpg', 'Blonde Waves', 'Blonde waves hairstyle', 30, false),
  (null, '/gallery-curly-style.jpg', 'Curly Style', 'Curly hairstyle', 40, false),
  (null, '/gallery-long-layers.jpg', 'Long Layers', 'Long layered hairstyle', 50, false)
on conflict do nothing;


-- Switch the featured cover in one database transaction so the owner never
-- has to manually remove the old cover before selecting the new one.
create or replace function public.set_salon_gallery_featured(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.salon_gallery_items
  set is_featured = false, updated_at = now()
  where is_active = true and is_featured = true and id <> p_id;

  update public.salon_gallery_items
  set is_featured = true, updated_at = now()
  where id = p_id and is_active = true;

  if not found then
    raise exception 'Active gallery image not found';
  end if;
end;
$$;

revoke all on function public.set_salon_gallery_featured(uuid) from public, anon, authenticated;
grant execute on function public.set_salon_gallery_featured(uuid) to service_role;
