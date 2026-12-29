-- Planner: one private row per item. It shares the Supabase project of Food at Home but touches none of its tables.
-- Safe to run again.
create table if not exists public.planner_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  coll text not null default 'items' check (coll in ('items','tx')),
  id text not null check (length(id) <= 200),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, coll, id)
);
alter table public.planner_items enable row level security;
revoke all on public.planner_items from anon;
grant select, insert, update, delete on public.planner_items to authenticated;
drop policy if exists "own planner items" on public.planner_items;
create policy "own planner items" on public.planner_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The Google key of each person. No policy and no grant: only the gcal function can read it, never a browser.
create table if not exists public.planner_google (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  created_at timestamptz not null default now()
);
alter table public.planner_google enable row level security;
revoke all on public.planner_google from anon, authenticated;
grant all on public.planner_google to service_role;

do $$ begin
  alter publication supabase_realtime add table public.planner_items;
exception when duplicate_object then null; end $$;
