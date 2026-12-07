-- ============================================================================
-- 旅帳 TabiNote — Supabase PostgreSQL 資料庫建表與 RLS 安全隔離腳本
-- 適用模式：免註冊「旅程邀請碼 / 專屬連結」多人即時同步
-- 使用方式：複製本檔完整內容，貼入 Supabase Dashboard -> SQL Editor 並執行 (Run)
-- ============================================================================

-- 1. 輔助函式：安全讀取前端請求標頭中的旅程邀請碼 (x-trip-code)
-- 採用 SECURITY INVOKER + 固定空 search_path，避免權限提升風險
create or replace function public.request_trip_code()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select nullif(
    trim(coalesce(current_setting('request.headers', true)::jsonb ->> 'x-trip-code', '')),
    ''
  );
$$;

-- 2. 自動更新 updated_at 欄位的觸發器函式
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 資料表定義
-- ============================================================================

-- 2.1 旅程主表 (trips)
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  share_code text not null unique check (char_length(share_code) >= 8),
  name text not null,
  mode text not null default 'group' check (mode in ('group', 'solo')),
  theme_color text not null default 'matcha',
  start_date date not null,
  end_date date not null,
  home_currency text not null default 'TWD',
  currencies jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_trips_updated_at on public.trips;
create trigger trg_trips_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

-- 2.2 旅伴名單表 (trip_members)
create table if not exists public.trip_members (
  id text primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  color text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_trip_members_trip_id
  on public.trip_members(trip_id, sort_order);

-- 2.3 付款方式與信用卡回饋規則表 (payment_methods)
create table if not exists public.payment_methods (
  id text primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  type text not null check (type in ('cash', 'epay', 'card')),
  name text not null,
  color text not null,
  owner_id text,
  domestic_rate numeric(6, 3) not null default 0,
  overseas_rate numeric(6, 3) not null default 0,
  fx_fee_rate numeric(6, 3) not null default 1.5,
  reward_cap numeric(12, 2),
  bonus_rules jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_payment_methods_trip_id
  on public.payment_methods(trip_id, sort_order);

-- 2.4 消費明細表 (expenses)
create table if not exists public.expenses (
  id text primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  date date not null,
  title text not null,
  category text not null check (category in ('food', 'transport', 'lodging', 'shopping', 'entertainment', 'other')),
  auto_categorized boolean not null default false,
  amount numeric(14, 2) not null check (amount >= 0),
  currency text not null,
  exchange_rate numeric(14, 6) not null check (exchange_rate > 0),
  payer_id text not null,
  payment_method_id text not null,
  split_type text not null check (split_type in ('equal_all', 'equal_selected', 'full_behalf', 'custom')),
  shares jsonb not null default '{}'::jsonb,
  note text not null default '',
  receipt_photo text,
  receipt_translation jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_expenses_trip_date
  on public.expenses(trip_id, date desc, created_at desc);

-- 2.5 已結清轉帳紀錄表 (settled_transfers)
create table if not exists public.settled_transfers (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  transfer_key text not null,
  is_settled boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (trip_id, transfer_key)
);

create index if not exists idx_settled_transfers_trip_id
  on public.settled_transfers(trip_id);

drop trigger if exists trg_settled_transfers_updated_at on public.settled_transfers;
create trigger trg_settled_transfers_updated_at
  before update on public.settled_transfers
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 權限與 Row Level Security (RLS) 資料隔離策略
-- 僅允許攜帶對應 x-trip-code 請求標頭的用戶端讀寫該旅程與其明細
-- ============================================================================

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.trips to anon, authenticated;
grant select, insert, update, delete on public.trip_members to anon, authenticated;
grant select, insert, update, delete on public.payment_methods to anon, authenticated;
grant select, insert, update, delete on public.expenses to anon, authenticated;
grant select, insert, update, delete on public.settled_transfers to anon, authenticated;
grant execute on function public.request_trip_code() to anon, authenticated;

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.payment_methods enable row level security;
alter table public.expenses enable row level security;
alter table public.settled_transfers enable row level security;

-- trips Policies
drop policy if exists "trips_select_by_code" on public.trips;
create policy "trips_select_by_code" on public.trips
  for select to anon, authenticated
  using (share_code = (select public.request_trip_code()));

drop policy if exists "trips_insert_by_code" on public.trips;
create policy "trips_insert_by_code" on public.trips
  for insert to anon, authenticated
  with check (
    share_code = (select public.request_trip_code())
    and char_length(share_code) >= 8
  );

drop policy if exists "trips_update_by_code" on public.trips;
create policy "trips_update_by_code" on public.trips
  for update to anon, authenticated
  using (share_code = (select public.request_trip_code()))
  with check (share_code = (select public.request_trip_code()));

drop policy if exists "trips_delete_by_code" on public.trips;
create policy "trips_delete_by_code" on public.trips
  for delete to anon, authenticated
  using (share_code = (select public.request_trip_code()));

-- trip_members Policies
drop policy if exists "trip_members_all_by_code" on public.trip_members;
create policy "trip_members_all_by_code" on public.trip_members
  for all to anon, authenticated
  using (
    exists (
      select 1 from public.trips t
      where t.id = trip_members.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  )
  with check (
    exists (
      select 1 from public.trips t
      where t.id = trip_members.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  );

-- payment_methods Policies
drop policy if exists "payment_methods_all_by_code" on public.payment_methods;
create policy "payment_methods_all_by_code" on public.payment_methods
  for all to anon, authenticated
  using (
    exists (
      select 1 from public.trips t
      where t.id = payment_methods.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  )
  with check (
    exists (
      select 1 from public.trips t
      where t.id = payment_methods.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  );

-- expenses Policies
drop policy if exists "expenses_all_by_code" on public.expenses;
create policy "expenses_all_by_code" on public.expenses
  for all to anon, authenticated
  using (
    exists (
      select 1 from public.trips t
      where t.id = expenses.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  )
  with check (
    exists (
      select 1 from public.trips t
      where t.id = expenses.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  );

-- settled_transfers Policies
drop policy if exists "settled_transfers_all_by_code" on public.settled_transfers;
create policy "settled_transfers_all_by_code" on public.settled_transfers
  for all to anon, authenticated
  using (
    exists (
      select 1 from public.trips t
      where t.id = settled_transfers.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  )
  with check (
    exists (
      select 1 from public.trips t
      where t.id = settled_transfers.trip_id
        and t.share_code = (select public.request_trip_code())
    )
  );

-- ============================================================================
-- 啟用 Supabase Realtime 即時同步
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array['trips', 'trip_members', 'payment_methods', 'expenses', 'settled_transfers']
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end;
$$;
