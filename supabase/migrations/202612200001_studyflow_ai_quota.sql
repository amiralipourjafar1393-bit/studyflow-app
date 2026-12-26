create table if not exists public.studyflow_ai_usage_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default ((now() at time zone 'utc')::date),
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, usage_date)
);

alter table public.studyflow_ai_usage_daily enable row level security;
revoke all on table public.studyflow_ai_usage_daily from anon, authenticated;
grant select, insert, update, delete on table public.studyflow_ai_usage_daily to service_role;

create or replace function public.consume_studyflow_ai_quota(
  p_user_id uuid,
  p_limit integer default 20
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid quota limit';
  end if;

  delete from public.studyflow_ai_usage_daily
  where usage_date < ((now() at time zone 'utc')::date - 14);

  insert into public.studyflow_ai_usage_daily (user_id, usage_date, request_count)
  values (p_user_id, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, usage_date)
  do update
    set request_count = public.studyflow_ai_usage_daily.request_count + 1
    where public.studyflow_ai_usage_daily.request_count < p_limit
  returning request_count into v_count;

  return v_count is not null;
end;
$$;

revoke all on function public.consume_studyflow_ai_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_studyflow_ai_quota(uuid, integer) to service_role;
