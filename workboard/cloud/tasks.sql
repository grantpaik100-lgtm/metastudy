-- Why a task exists, what counts as finished, and the conversation around it. Run after planning.sql (and again if planning.sql is rerun).
begin;
alter table public.workboard_plan_items add column if not exists why text not null default '';
alter table public.workboard_plan_items add column if not exists done_when text not null default '';
create table if not exists public.workboard_plan_notes (
 id uuid primary key, board_id text not null references public.workboard_boards(id) on delete cascade,
 item_id uuid not null references public.workboard_plan_items(id) on delete cascade,
 author_id uuid not null references public.workboard_members(id), author text not null,
 channel text not null check(channel in ('web','mcp')), kind text not null check(kind in ('idea','blocked','answer','result','fix')),
 body text not null check(char_length(body) between 1 and 3000), url text not null default '', created_at timestamptz not null default now()
);
-- A result that has no link of its own, such as text written together with an AI.
alter table public.workboard_plan_notes add column if not exists document text not null default '' check(char_length(document)<=60000);
create index if not exists workboard_plan_notes_item on public.workboard_plan_notes(board_id,item_id,created_at);
create index if not exists workboard_plan_notes_recent on public.workboard_plan_notes(board_id,created_at desc);
alter table public.workboard_plan_notes enable row level security;
revoke all on public.workboard_plan_notes from anon,authenticated;
grant all on public.workboard_plan_notes to service_role;

create or replace function public.workboard_save_plan_item(p_board text,p_id uuid,p_version integer,p_user uuid,p_actor text,p_channel text,p_value jsonb)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare old_row workboard_plan_items; new_row workboard_plan_items; parent_row workboard_plan_items; parent_uuid uuid;
begin
 -- Serialize hierarchy changes too: archiving a parent cannot race creation of a child.
 perform pg_advisory_xact_lock(hashtext('plan:'||p_board));
 select * into old_row from workboard_plan_items where id=p_id for update;
 if found then
  if old_row.board_id<>p_board or old_row.version<>p_version then return jsonb_build_object('error','conflict'); end if;
  if old_row.kind<>p_value->>'kind' then return jsonb_build_object('error','kind'); end if;
 elsif p_version<>0 then return jsonb_build_object('error','conflict'); end if;
 parent_uuid=nullif(p_value->>'parent_id','')::uuid;
 if parent_uuid is not null then
  select * into parent_row from workboard_plan_items where id=parent_uuid and board_id=p_board and not archived;
  if not found or not ((p_value->>'kind'='goal' and parent_row.kind='phase') or (p_value->>'kind'='task' and parent_row.kind='goal')) then return jsonb_build_object('error','parent'); end if;
 end if;
 if (p_value->>'archived')::boolean and exists(select 1 from workboard_plan_items where parent_id=p_id and not archived) then return jsonb_build_object('error','children'); end if;
 insert into workboard_plan_items(id,board_id,kind,parent_id,title,notes,owner_id,start_date,due_date,start_time,due_time,category,event_type,url,status,archived,why,done_when,version,created_by,updated_by)
 values(p_id,p_board,p_value->>'kind',parent_uuid,p_value->>'title',p_value->>'notes',nullif(p_value->>'owner_id','')::uuid,nullif(p_value->>'start_date','')::date,nullif(p_value->>'due_date','')::date,nullif(p_value->>'start_time',''),nullif(p_value->>'due_time',''),p_value->>'category',p_value->>'event_type',p_value->>'url',p_value->>'status',(p_value->>'archived')::boolean,coalesce(p_value->>'why',''),coalesce(p_value->>'done_when',''),1,p_user,p_user)
 on conflict(id) do update set parent_id=excluded.parent_id,title=excluded.title,notes=excluded.notes,owner_id=excluded.owner_id,start_date=excluded.start_date,due_date=excluded.due_date,start_time=excluded.start_time,due_time=excluded.due_time,category=excluded.category,event_type=excluded.event_type,url=excluded.url,status=excluded.status,archived=excluded.archived,
  -- A client that does not know these fields must not erase them.
  why=case when p_value ? 'why' then excluded.why else workboard_plan_items.why end,done_when=case when p_value ? 'done_when' then excluded.done_when else workboard_plan_items.done_when end,
  version=workboard_plan_items.version+1,updated_by=p_user,updated_at=now()
 returning * into new_row;
 insert into workboard_plan_edits(board_id,item_id,actor,channel,before_value,after_value) values(p_board,p_id,p_actor,p_channel,case when old_row.id is null then null else to_jsonb(old_row) end,to_jsonb(new_row));
 return jsonb_build_object('item',to_jsonb(new_row));
end $$;
revoke all on function public.workboard_save_plan_item(text,uuid,integer,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.workboard_save_plan_item(text,uuid,integer,uuid,text,text,jsonb) to service_role;
commit;
