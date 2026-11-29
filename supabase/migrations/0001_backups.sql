-- One snapshot per user and day. Run once in the Supabase SQL editor (docs/plan-supabase-backup.md, task 0).
create table backups (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  backup_date date not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, backup_date)
);

alter table backups enable row level security;

create policy own_backups on backups for all
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Newer Supabase projects don't grant table access to the API roles by default: without this,
-- every query fails with 42501 "permission denied". RLS above still limits rows to their owner.
grant select, insert, update on table public.backups to authenticated;
