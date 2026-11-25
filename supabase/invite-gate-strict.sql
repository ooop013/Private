-- ============================================================
-- (선택) 초대 명단을 서버에서 강제하는 잠금
-- ------------------------------------------------------------
-- invite-gate.sql 만 실행해도 앱 화면에서는 초대받지 않은 계정이 막힙니다.
-- 다만 앱 화면을 우회해 Supabase API를 직접 호출하는 경우까지 막으려면
-- 이 파일을 실행하세요.
--
-- ⚠️ 실행 전에 반드시!
--    1) invite-gate.sql 을 먼저 실행했는지 확인
--    2) public.app_invites 에 본인 이메일이 owner 로 들어 있는지 확인
--       (명단이 비어 있으면 이 파일을 실행하는 순간 아무도 데이터에 접근할 수 없습니다)
--    3) 앱에서 로그아웃 → 로그인 해서 정상 동작 확인
--
-- 이 파일은 기존 정책을 지우지 않고 "제한 정책(restrictive)"만 추가합니다.
-- 되돌리려면 맨 아래 "되돌리기" 블록을 실행하세요.
-- ============================================================

-- 1) 초대 여부를 boolean 으로 (명단이 비어 있으면 false = 전부 차단)
create or replace function public.app_is_invited()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.app_invites i
    where lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

grant execute on function public.app_is_invited() to authenticated;

-- 2) 사용자 데이터 테이블에 제한 정책 추가 ----------------------
do $$
declare
  t text;
  tables text[] := array[
    'sales', 'expenses', 'accounts', 'budgets',
    'price_rules', 'price_rule_tiers', 'parts',
    'base_menus', 'addon_menus', 'discount_options', 'quotes',
    'scheduled_visits', 'material_categories'
  ];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      raise notice '건너뜀(테이블 없음): %', t;
      continue;
    end if;

    execute format('drop policy if exists invite_only_access on public.%I', t);
    execute format(
      'create policy invite_only_access on public.%I as restrictive for all to authenticated '
      'using (public.app_is_invited()) with check (public.app_is_invited())', t);
    raise notice '제한 정책 추가: %', t;
  end loop;
end $$;

-- 3) 방문예정 아트 저장소에도 같은 잠금 (필요할 때만 주석 해제) --
-- drop policy if exists invite_only_storage on storage.objects;
-- create policy invite_only_storage on storage.objects as restrictive for all to authenticated
--   using (public.app_is_invited()) with check (public.app_is_invited());

-- ============================================================
-- (선택) 초대받지 않은 이메일의 회원가입 자체를 거부하기
-- ------------------------------------------------------------
-- Supabase 는 가입 직전에 실행되는 훅(Before user created)을 지원합니다.
--   1) 아래 함수를 먼저 만든 뒤
--   2) Dashboard > Authentication > Hooks > Before user created 에서
--      public.before_user_created_hook 을 선택하거나,
--      supabase/config.toml 의 [auth.hook.before_user_created] 를 켜고
--      uri = "pg-functions://postgres/public/before_user_created_hook" 로 설정
-- ============================================================
create or replace function public.before_user_created_hook(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  -- 명단이 비어 있으면(설정 전) 막지 않는다.
  if not exists (select 1 from public.app_invites) then
    return '{}'::jsonb;
  end if;

  if exists (select 1 from public.app_invites i where lower(i.email) = v_email) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', '초대된 계정만 가입할 수 있습니다.'
    )
  );
end;
$$;

-- ============================================================
-- 되돌리기 (제한 정책만 제거, 데이터는 그대로)
-- ============================================================
-- do $$
-- declare
--   t text;
--   tables text[] := array['sales','expenses','accounts','budgets','price_rules',
--     'price_rule_tiers','parts','base_menus','addon_menus','discount_options','quotes',
--     'scheduled_visits','material_categories'];
-- begin
--   foreach t in array tables loop
--     if to_regclass('public.' || t) is not null then
--       execute format('drop policy if exists invite_only_access on public.%I', t);
--     end if;
--   end loop;
-- end $$;
