-- A picture of the gift, from the shop's page. Links with no looked_at yet get
-- looked up in the background, which also covers gifts added before this.
set local search_path to wishlist;
alter table items add column image text, add column looked_at timestamptz;
create index items_to_look_at on items (family_id) where url is not null and looked_at is null;
