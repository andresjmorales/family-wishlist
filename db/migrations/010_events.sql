set local search_path to wishlist;

-- A family stays; events come and go. Wishlists, groups and chats belong to
-- the family. Claims can belong to an event.
create table events (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references families on delete cascade,
  name        text not null,
  day         date,
  everyone    boolean not null default true,   -- false: only event_members are getting gifts
  closed_at   timestamptz,                     -- wrapped up: its gifts have been given
  created_at  timestamptz not null default now()
);
create index events_family on events (family_id);

create table event_members (
  event_id   uuid not null references events on delete cascade,
  member_id  uuid not null references members on delete cascade,
  primary key (event_id, member_id)
);
alter table events enable row level security;
alter table event_members enable row level security;

-- Null: not for any event in particular, like everything claimed before there were any.
alter table claims add column event_id uuid references events on delete set null;
create index claims_event on claims (event_id);

-- Given at this event, so it's off the wishlist and only its givers still see it.
alter table items add column closed_event_id uuid references events;
-- Its owner put a fresh copy back on their list, say because nobody gave it after all.
alter table items add column relisted boolean not null default false;
