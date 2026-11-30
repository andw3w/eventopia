-- ============================================================================
-- 10 · expenses  (budget ledger)
-- ============================================================================

create table expenses (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events (id) on delete cascade,
  category    expense_category not null,
  description text not null default '',
  estimated   numeric(12, 2) not null default 0 check (estimated >= 0),
  amount      numeric(12, 2) not null default 0 check (amount >= 0),
  date        date not null default current_date,
  vendor      text,
  receipt     text,
  created_at  timestamptz not null default now()
);

create index expenses_event_idx    on expenses (event_id);
create index expenses_category_idx on expenses (event_id, category);
