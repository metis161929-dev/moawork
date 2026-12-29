-- Ourside 데이터 저장 공간. Supabase의 SQL Editor에 전체를 붙여 넣고 Run을 누릅니다.
-- 여러 번 실행해도 이미 저장된 내용은 지워지지 않습니다.
begin;

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  login_id text not null unique,
  name text not null,
  role text not null default 'staff' check (role in ('staff', 'manager', 'owner')),
  active boolean not null default true,
  password_hash text not null,
  must_change boolean not null default true,
  attempts int not null default 0,
  attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists sessions (
  token_hash text primary key,
  member_id uuid not null references members on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_member on sessions (member_id);

create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type text not null check (type in ('일반 공지', '업무 변경', '임시 안내')),
  body text not null,
  positions text[] not null default '{}',
  photos text[] not null default '{}',
  related uuid references notices,
  member_id uuid not null references members,
  by_name text not null,
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
-- 임시 안내 하나에 후속 공지는 하나만 (두 사람이 동시에 눌러도)
create unique index if not exists notices_one_followup on notices (related) where hidden_at is null;
create table if not exists notice_reads (
  notice_id uuid not null references notices on delete cascade,
  member_id uuid not null references members,
  created_at timestamptz not null default now(),
  primary key (notice_id, member_id)
);

create table if not exists guide_versions (
  id bigint generated always as identity primary key,
  name text not null,
  body text not null,
  member_id uuid not null references members,
  by_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  time_group text not null check (time_group in ('오픈', '중간', '마감')),
  area text not null,
  photo boolean not null default false,
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
create table if not exists task_done (
  task_id uuid not null references tasks on delete cascade,
  day date not null,
  member_id uuid not null references members,
  by_name text not null,
  photos text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (task_id, day)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  notice_id uuid references notices on delete cascade,
  task_id uuid references tasks on delete cascade,
  day date,
  member_id uuid not null references members,
  by_name text not null,
  body text not null,
  created_at timestamptz not null default now(),
  check ((notice_id is not null and task_id is null and day is null) or (notice_id is null and task_id is not null and day is not null))
);
create index if not exists comments_notice on comments (notice_id);
create index if not exists comments_day on comments (day);

create table if not exists losses (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('오픈', '업무 중', '마감')),
  date date not null,
  lines jsonb not null,
  net boolean not null default true,
  memo text not null default '',
  member_id uuid not null references members,
  by_name text not null,
  created_at timestamptz not null default now(),
  edited_by text, edited_at timestamptz,
  checked_by text, checked_at timestamptz
);
create index if not exists losses_date on losses (date);
create table if not exists extensions (
  id uuid primary key default gen_random_uuid(),
  item text not null,
  from_date date,
  to_date date not null,
  date date not null,
  memo text not null default '',
  photo text not null default '',
  member_id uuid not null references members,
  by_name text not null,
  created_at timestamptz not null default now(),
  edited_by text, edited_at timestamptz,
  checked_by text, checked_at timestamptz,
  done_by text, done_at timestamptz
);
create index if not exists extensions_date on extensions (date);

create table if not exists loss_kinds (
  id int primary key check (id = 1),
  names text[] not null
);
insert into loss_kinds values (1, array['기타, 원물', '완제품']) on conflict do nothing;

-- 로그인 시도 횟수를 세면서 계정을 찾습니다. 10분 동안의 시도가 attempts에 쌓입니다.
create or replace function begin_login(p_login text) returns setof members
language sql set search_path = public as $$
  update members set
    attempts = case when attempt_at < now() - interval '10 minutes' then 1 else attempts + 1 end,
    attempt_at = case when attempt_at < now() - interval '10 minutes' then now() else attempt_at end
  where login_id = p_login returning *;
$$;

-- 로스 분류를 저장하고, 바뀐 이름을 지난 보고에도 한 번에 적용합니다.
create or replace function save_loss_kinds(p_names text[], p_renames jsonb) returns void
language sql set search_path = public as $$
  update loss_kinds set names = p_names where id = 1;
  update losses set lines = (
    select jsonb_agg(case when p_renames ? (l ->> 'kind') then jsonb_set(l, '{kind}', p_renames -> (l ->> 'kind')) else l end order by n)
    from jsonb_array_elements(lines) with ordinality as t (l, n)
  ) where exists (select 1 from jsonb_array_elements(lines) as l where p_renames ? (l ->> 'kind'));
$$;

-- 서버만 접근할 수 있게 잠급니다. 브라우저에서 직접 읽거나 쓸 수 없습니다.
do $$
declare t text;
begin
  foreach t in array array['members','sessions','notices','notice_reads','guide_versions','tasks','task_done','comments','losses','extensions','loss_kinds'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
revoke all on function begin_login(text), save_loss_kinds(text[], jsonb) from public, anon, authenticated;
grant execute on function begin_login(text), save_loss_kinds(text[], jsonb) to service_role;

commit;
notify pgrst, 'reload schema';
