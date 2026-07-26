-- ─────────────────────────────────────────────────────────────────────────
-- Website analytics: page_visits table
-- Run once in Supabase SQL editor. Safe to re-run (idempotent).
-- Privacy: no raw IP is ever stored. Only coarse geo (country/city from
-- Netlify edge geolocation), pseudonymous visitor/session ids, referrer,
-- device/browser, language, timezone, and time-on-page.
-- ─────────────────────────────────────────────────────────────────────────

create table if not exists public.page_visits (
  id               uuid primary key default gen_random_uuid(),
  visit_id         text not null unique,          -- one per page view (client-generated)
  visitor_id       text not null,                 -- persistent anonymous id (localStorage)
  session_id       text not null,                 -- per-session id (30 min sliding)
  path             text not null,                 -- page path visited
  referrer         text,                          -- raw document.referrer
  referrer_source  text,                          -- derived: Direct / Search / Social / Referral / Internal
  country          text,
  country_code     text,
  city             text,
  device_type      text,                          -- mobile / tablet / desktop
  browser          text,
  os               text,
  language         text,
  timezone         text,
  screen_width     integer,
  duration_seconds integer not null default 0,    -- time on page (updated on exit)
  is_bounce        boolean not null default true,
  created_at       timestamptz not null default now()
);

create index if not exists page_visits_created_at_idx on public.page_visits (created_at desc);
create index if not exists page_visits_visitor_idx    on public.page_visits (visitor_id);
create index if not exists page_visits_session_idx    on public.page_visits (session_id);
create index if not exists page_visits_country_idx    on public.page_visits (country);
create index if not exists page_visits_path_idx       on public.page_visits (path);

-- Lock the raw table down: only the service-role key (used by the server API
-- function) may read/write. The public /stats dashboard only ever receives
-- pre-aggregated numbers produced server-side, never raw rows.
alter table public.page_visits enable row level security;
