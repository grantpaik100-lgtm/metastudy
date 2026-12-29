-- Messages teammates send or schedule themselves. Run after schedule.sql.
begin;
create table if not exists public.workboard_announcements (
 id uuid primary key, board_id text not null references public.workboard_boards(id) on delete cascade,
 author_id uuid not null references public.workboard_members(id) on delete cascade, author text not null,
 channel text not null check(channel in ('web','mcp')), body text not null check(char_length(body) between 1 and 200),
 recipients jsonb not null check(jsonb_typeof(recipients)='array'), send_at timestamptz not null,
 status text not null default 'pending' check(status in ('pending','sent','cancelled','missed')),
 result jsonb, created_at timestamptz not null default now(), sent_at timestamptz
);
create index if not exists workboard_announcements_recent on public.workboard_announcements(board_id,created_at desc);
create index if not exists workboard_announcements_due on public.workboard_announcements(board_id,send_at) where status='pending';
alter table public.workboard_announcements enable row level security;
revoke all on public.workboard_announcements from anon,authenticated;
grant all on public.workboard_announcements to service_role;
commit;
