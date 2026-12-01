begin;

create table public.study_folders (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public."user"(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 24),
  unique (user_id, name),
  unique (user_id, id)
);

create table public.study_threads (
  id uuid primary key,
  user_id text not null references public."user"(id) on delete cascade,
  folder_id uuid,
  mode text not null check (mode in ('think', 'solve')),
  title text not null check (char_length(title) between 1 and 120),
  turn_count integer not null default 0 check (turn_count >= 0),
  updated_at timestamptz not null default now(),
  foreign key (user_id, folder_id) references public.study_folders (user_id, id),
  unique (user_id, id)
);
create index study_threads_owner_updated on public.study_threads (user_id, updated_at desc);

create table public.study_turns (
  user_id text not null,
  thread_id uuid not null,
  position integer not null check (position > 0),
  request_id uuid not null,
  question text not null check (char_length(question) between 1 and 4000),
  answer text not null check (char_length(answer) between 1 and 12000),
  created_at timestamptz not null default now(),
  primary key (thread_id, position),
  unique (thread_id, request_id),
  foreign key (user_id, thread_id) references public.study_threads (user_id, id) on delete cascade
);
create index study_turns_owner_created on public.study_turns (user_id, created_at desc);

create table public.study_sessions (
  id uuid primary key,
  user_id text not null references public."user"(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz check (ended_at >= started_at)
);
create unique index study_sessions_one_active on public.study_sessions (user_id) where ended_at is null;
create index study_sessions_owner_started on public.study_sessions (user_id, started_at);

alter table public.study_folders enable row level security;
alter table public.study_threads enable row level security;
alter table public.study_turns enable row level security;
alter table public.study_sessions enable row level security;
revoke all on public.study_folders, public.study_threads, public.study_turns, public.study_sessions
  from public, anon, authenticated, service_role;

commit;
