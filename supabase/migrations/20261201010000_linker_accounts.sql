begin;

create table public."user" (
  id text primary key,
  name text not null,
  email text not null unique,
  "emailVerified" boolean not null,
  image text,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null
);
create table public.session (
  id text primary key,
  "expiresAt" timestamptz not null,
  token text not null unique,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references public."user"(id) on delete cascade
);
create index linker_session_user on public.session ("userId");
create table public.account (
  id text primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references public."user"(id) on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null,
  unique ("providerId", "accountId")
);
create index linker_account_user on public.account ("userId");
create table public.verification (
  id text primary key,
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null
);
create index linker_verification_identifier on public.verification (identifier);
create table public.learning_profiles (
  user_id text primary key references public."user"(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table public.gpt_usage (
  day date not null,
  bucket text not null,
  requests integer not null,
  primary key (day, bucket)
);

alter table public."user" enable row level security;
alter table public.session enable row level security;
alter table public.account enable row level security;
alter table public.verification enable row level security;
alter table public.learning_profiles enable row level security;
alter table public.gpt_usage enable row level security;
revoke all on public."user", public.session, public.account, public.verification,
  public.learning_profiles, public.gpt_usage from public, anon, authenticated, service_role;

create function public.claim_gpt_request(account_id text) returns boolean
language plpgsql
set search_path = pg_catalog
as $$
declare
  usage_day date := (now() at time zone 'Asia/Seoul')::date;
begin
  -- Serialize the short reservation transaction across server instances.
  perform pg_advisory_xact_lock(1890443170);
  delete from public.gpt_usage where day < usage_day - 7;
  if exists (
    select 1 from public.gpt_usage
    where day = usage_day and
      ((bucket = 'global' and requests >= 50) or (bucket = 'user:' || account_id and requests >= 15))
  ) then
    return false;
  end if;
  insert into public.gpt_usage (day, bucket, requests)
    values (usage_day, 'global', 1), (usage_day, 'user:' || account_id, 1)
    on conflict (day, bucket) do update set requests = gpt_usage.requests + 1;
  return true;
end;
$$;
revoke all on function public.claim_gpt_request(text) from public, anon, authenticated, service_role;
commit;
