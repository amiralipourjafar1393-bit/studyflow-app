create table if not exists public.studyflow_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists studyflow_push_subscriptions_user_idx
  on public.studyflow_push_subscriptions (user_id);

create table if not exists public.studyflow_exam_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_exam_id text not null,
  exam_date date not null,
  subject text not null,
  topic text not null default 'امتحان',
  remind_days_before smallint not null check (remind_days_before in (3, 4)),
  is_active boolean not null default true,
  notification_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, local_exam_id)
);

create index if not exists studyflow_exam_reminders_due_idx
  on public.studyflow_exam_reminders (exam_date, remind_days_before)
  where is_active = true and notification_sent_at is null;

alter table public.studyflow_push_subscriptions enable row level security;
alter table public.studyflow_exam_reminders enable row level security;

revoke all on table public.studyflow_push_subscriptions from anon, authenticated;
revoke all on table public.studyflow_exam_reminders from anon, authenticated;
grant all on table public.studyflow_push_subscriptions to service_role;
grant all on table public.studyflow_exam_reminders to service_role;
