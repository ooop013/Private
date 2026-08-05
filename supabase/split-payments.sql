-- 한 매출 건에 여러 결제수단/금액을 저장하기 위한 컬럼
-- Supabase SQL Editor에서 한 번 실행하세요.

alter table public.sales
  add column if not exists payment_splits jsonb;

comment on column public.sales.payment_splits is
  '분할결제 배열: [{"method":"card|cash","amount":number,"net_amount":number|null}]';
