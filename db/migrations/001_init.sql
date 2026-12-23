-- Everything lives in its own schema. On Supabase that keeps these tables off
-- the public data API, and lets the app share a database with another project.
create schema if not exists wishlist;
set local search_path to wishlist;

create table families (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  invite_code  text not null unique,
  rev          bigint not null default 1,      -- bumped by every change; clients poll it
  created_at   timestamptz not null default now()
);

-- A unit is a group that usually gives as one: a couple, a household.
create table units (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references families on delete cascade,
  name       text not null
);

create table members (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families on delete cascade,
  unit_id       uuid references units on delete set null,
  name          text not null,
  wrap          int  not null default 0,       -- which wrapping paper they are
  address       text not null default '',
  home_from     date,                          -- "don't ship to me before this"
  about         text not null default '',      -- sizes, colors, allergies
  pin_hash      text,
  pin_fails     int  not null default 0,
  pin_locked_until timestamptz,
  is_organizer  boolean not null default false,
  archived_at   timestamptz,
  created_at    timestamptz not null default now()
);
create unique index members_name on members (family_id, lower(name)) where archived_at is null;

create table sessions (
  token_hash  text primary key,
  member_id   uuid not null references members on delete cascade,
  created_at  timestamptz not null default now()
);

-- kind 'wish': on the person's own wishlist, so they can see it.
-- kind 'idea': someone else thought of it. Its recipients can never see it.
create table items (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references families on delete cascade,
  kind          text not null check (kind in ('wish', 'idea')),
  audience      text not null default 'family' check (audience in ('family', 'unit')),
  title         text not null,
  url           text,
  price         numeric(10,2),
  notes         text not null default '',
  favorite      boolean not null default false,
  added_by      uuid not null references members,
  withdrawn_at  timestamptz,                   -- taken off the wishlist by its owner
  owner_edited_at timestamptz,                 -- so givers notice "actually, size L"
  created_at    timestamptz not null default now(),
  sort          bigint generated always as identity
);
create index items_family on items (family_id);

create table item_recipients (
  item_id    uuid not null references items on delete cascade,
  member_id  uuid not null references members on delete cascade,
  primary key (item_id, member_id)
);

-- A claim is one person or group getting one item.
create table claims (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references items on delete cascade,
  status        text not null check (status in ('thinking', 'committed', 'purchased', 'given')),
  delivery      text not null default 'wrap' check (delivery in ('wrap', 'printout')),
  open_to_join  boolean not null default false,
  in_store      boolean not null default false,
  bought_by     uuid references members,
  settled       boolean not null default false,
  note          text not null default '',
  created_at    timestamptz not null default now()
);
create index claims_item on claims (item_id);

create table claim_givers (
  claim_id   uuid not null references claims on delete cascade,
  member_id  uuid not null references members on delete cascade,
  state      text not null check (state in ('in', 'invited')),
  invited_by uuid references members,
  primary key (claim_id, member_id)
);

-- kind 'sans': everyone in the family EXCEPT the listed members.
-- kind 'dm':   only the listed members.
create table conversations (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references families on delete cascade,
  kind       text not null check (kind in ('sans', 'dm')),
  key        text not null,                    -- kind + sorted member ids
  unique (family_id, key)
);

create table conversation_members (
  conversation_id  uuid not null references conversations on delete cascade,
  member_id        uuid not null references members on delete cascade,
  primary key (conversation_id, member_id)
);

create table messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references conversations on delete cascade,
  author_id        uuid not null references members,
  body             text not null,
  item_id          uuid references items on delete set null,
  created_at       timestamptz not null default now()
);
create index messages_conversation on messages (conversation_id, id);

create table reads (
  conversation_id  uuid not null references conversations on delete cascade,
  member_id        uuid not null references members on delete cascade,
  last_message_id  bigint not null,
  primary key (conversation_id, member_id)
);

-- Belt and braces for hosts that expose tables over HTTP: no policies means no
-- access for anyone but the table owner, which is how this app connects.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'wishlist' loop
    execute format('alter table wishlist.%I enable row level security', t);
  end loop;
end $$;
