-- "Either of these is fine", and gift cards.
set local search_path to wishlist;

alter table items
  add column is_card boolean not null default false,
  add column pick text not null default 'one' check (pick in ('one', 'any')); -- of its options, if it has any

create table item_options (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references items on delete cascade,
  sort          int not null,
  title         text not null,
  url           text,
  price         numeric(10, 2),
  image         text,
  looked_at     timestamptz,
  withdrawn_at  timestamptz  -- taken off the list while someone was getting it
);
create index item_options_item on item_options (item_id, sort);
create index options_to_look_at on item_options (item_id) where url is not null and looked_at is null;

alter table claims
  add column option_ids uuid[] not null default '{}', -- which options they're getting, once they know
  add column amount numeric(10, 2);                   -- how much is on the gift card
