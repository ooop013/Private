-- ============================================================
-- 초대 전용 접근 제어 (추가 전용)
-- 기존 테이블(sales, expenses, accounts, budgets, ... )의 구조·데이터·정책은
-- 하나도 건드리지 않습니다. 새 테이블 1개 + 함수 4개만 추가합니다.
--
-- Supabase 대시보드 > SQL Editor 에서 이 파일을 한 번 실행하세요.
-- 실행 후 앱에서 로그인하면 초대 명단을 확인하고, 명단에 없는 계정은
-- "초대된 계정만 접근 가능합니다" 화면에서 막힙니다.
-- ============================================================

-- 1) 초대 명단 -------------------------------------------------
create table if not exists public.app_invites (
  email      text primary key,
  role       text not null default 'member' check (role in ('owner', 'member')),
  note       text,
  invited_by text,
  created_at timestamptz not null default now()
);

comment on table public.app_invites is
  '초대된 이메일 명단. 앱은 이 명단에 있는 계정만 사용할 수 있다.';

alter table public.app_invites enable row level security;

-- 정책을 만들지 않는다 → anon / authenticated 역할은 테이블을 직접 읽거나 쓸 수 없고
-- 아래 SECURITY DEFINER 함수를 통해서만 접근한다.
-- (Supabase 대시보드의 Table Editor / service_role 은 정상적으로 사용 가능)

-- 본인 이메일을 관리자로 먼저 넣어 두면 명단이 바로 잠깁니다.
-- 아래 주석을 풀고 이메일만 바꿔 실행하세요.
-- insert into public.app_invites (email, role, note)
-- values ('me@example.com', 'owner', '원장')
-- on conflict (email) do update set role = excluded.role;

-- 2) 현재 로그인 계정의 초대 여부 -------------------------------
create or replace function public.app_invite_check()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select lower(coalesce(auth.jwt() ->> 'email', '')) as email
  )
  select jsonb_build_object(
    'email',   (select email from me),
    'invited', exists (select 1 from public.app_invites i, me where lower(i.email) = me.email),
    'role',    (select i.role from public.app_invites i, me where lower(i.email) = me.email limit 1),
    -- 명단이 비어 있으면 아직 설정 전이므로 잠그지 않고 관리자로 열어 준다(초기 부트스트랩).
    'setup',   not exists (select 1 from public.app_invites)
  );
$$;

grant execute on function public.app_invite_check() to authenticated;

-- 3) 초대 명단 조회 / 추가 / 삭제 (관리자 전용) -----------------
create or replace function public.app_invite_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select i.role
  from public.app_invites i
  where lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
$$;

grant execute on function public.app_invite_role() to authenticated;

create or replace function public.app_invite_list()
returns table (email text, role text, note text, invited_by text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- 명단이 비어 있을 때(설정 전)는 누구나 볼 수 있어 첫 관리자를 정할 수 있다.
  if exists (select 1 from public.app_invites)
     and coalesce(public.app_invite_role(), '') <> 'owner' then
    raise exception '초대 관리 권한이 없습니다.' using errcode = '42501';
  end if;

  return query
    select i.email, i.role, i.note, i.invited_by, i.created_at
    from public.app_invites i
    order by (i.role = 'owner') desc, i.created_at;
end;
$$;

grant execute on function public.app_invite_list() to authenticated;

create or replace function public.app_invite_add(p_email text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if position('@' in v_email) < 2 then
    raise exception '이메일 주소를 확인하세요.';
  end if;

  if exists (select 1 from public.app_invites)
     and coalesce(public.app_invite_role(), '') <> 'owner' then
    raise exception '초대 관리 권한이 없습니다.' using errcode = '42501';
  end if;

  insert into public.app_invites (email, role, note, invited_by)
  values (
    v_email,
    case when exists (select 1 from public.app_invites) then 'member' else 'owner' end,
    nullif(btrim(coalesce(p_note, '')), ''),
    auth.jwt() ->> 'email'
  )
  on conflict (email) do update
    set note = coalesce(excluded.note, public.app_invites.note);
end;
$$;

grant execute on function public.app_invite_add(text, text) to authenticated;

create or replace function public.app_invite_remove(p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text;
begin
  if coalesce(public.app_invite_role(), '') <> 'owner' then
    raise exception '초대 관리 권한이 없습니다.' using errcode = '42501';
  end if;

  select role into v_role from public.app_invites where lower(email) = v_email;
  if v_role is null then
    return;
  end if;

  -- 마지막 관리자는 지울 수 없다(아무도 명단을 고칠 수 없게 되므로).
  if v_role = 'owner'
     and (select count(*) from public.app_invites where role = 'owner') <= 1
     and exists (select 1 from public.app_invites) then
    raise exception '마지막 관리자는 삭제할 수 없습니다.';
  end if;

  delete from public.app_invites where lower(email) = v_email;
end;
$$;

grant execute on function public.app_invite_remove(text) to authenticated;

-- 끝. 앱에서 로그아웃 후 다시 로그인하면 초대 확인이 적용됩니다.
