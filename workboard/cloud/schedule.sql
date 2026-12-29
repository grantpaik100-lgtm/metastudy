-- Weekly availability and phone reminders. Run after schema.sql, meetings.sql, profiles.sql and planning.sql.
begin;
create table if not exists public.workboard_availability (
 board_id text not null references public.workboard_boards(id) on delete cascade,
 user_id uuid not null references public.workboard_members(id) on delete cascade,
 slots jsonb not null default '[]' check(jsonb_typeof(slots)='array'), updated_at timestamptz not null default now(),
 primary key(board_id,user_id)
);
create table if not exists public.workboard_push_subscriptions (
 endpoint text primary key, board_id text not null references public.workboard_boards(id) on delete cascade,
 user_id uuid not null references public.workboard_members(id) on delete cascade,
 p256dh text not null, auth text not null, created_at timestamptz not null default now()
);
create index if not exists workboard_push_subscriptions_user on public.workboard_push_subscriptions(board_id,user_id);
create table if not exists public.workboard_push_sent (
 board_id text not null references public.workboard_boards(id) on delete cascade, key text not null,
 created_at timestamptz not null default now(), primary key(board_id,key)
);
alter table public.workboard_availability enable row level security;
alter table public.workboard_push_subscriptions enable row level security;
alter table public.workboard_push_sent enable row level security;
revoke all on public.workboard_availability,public.workboard_push_subscriptions,public.workboard_push_sent from anon,authenticated;
grant all on public.workboard_availability,public.workboard_push_subscriptions,public.workboard_push_sent to service_role;
commit;
