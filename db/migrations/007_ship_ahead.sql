set local search_path to wishlist;

-- A gift can also be shipped so it's there before the day, for someone who won't be with everyone.
alter table claims drop constraint claims_delivery_check;
alter table claims add constraint claims_delivery_check check (delivery in ('wrap', 'ship', 'printout'));
