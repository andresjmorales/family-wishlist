set local search_path to wishlist;

-- Organizers always need a PIN. This asks it of everyone else too.
alter table families add column pins_required boolean not null default false;
