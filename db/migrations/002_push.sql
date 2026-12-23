set local search_path to wishlist;

-- Tied to the session, so signing out, switching person or being removed
-- also stops that device's notifications.
create table push_subscriptions (
  endpoint    text primary key,
  p256dh      text not null,
  auth        text not null,
  token_hash  text not null references sessions on delete cascade,
  created_at  timestamptz not null default now()
);

-- Holds the site's notification signing keys, made on first use.
create table settings (
  key    text primary key,
  value  jsonb not null
);

alter table push_subscriptions enable row level security;
alter table settings enable row level security;
