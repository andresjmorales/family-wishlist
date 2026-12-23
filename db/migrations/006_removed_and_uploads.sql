set local search_path to wishlist;

-- Removing a gift can be undone, by whoever did it or whose list it's on.
alter table items add column removed_by uuid references members;

-- Pictures people added themselves, shrunk before they get here.
create table uploads (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references families on delete cascade,
  type        text not null,
  data        bytea not null,
  created_at  timestamptz not null default now()
);
create index uploads_family on uploads (family_id, created_at);
