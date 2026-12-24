set local search_path to wishlist;

-- Someone can now give with several groups: a partner, and their brothers.
create table unit_members (
  unit_id    uuid not null references units on delete cascade,
  member_id  uuid not null references members on delete cascade,
  primary key (unit_id, member_id)
);
alter table unit_members enable row level security;
insert into unit_members (unit_id, member_id) select unit_id, id from members where unit_id is not null;
-- members.unit_id isn't used any more. It stays so the site keeps working while a new version goes out.

-- Households share money and get gifts together. You can only be in one.
-- Any other group is just people who sometimes go in on things.
alter table units add column household boolean not null default true;

-- Which group an idea is shared with, now that whoever added it may have several.
alter table items add column unit_id uuid references units on delete set null;
update items i set unit_id = m.unit_id from members m where m.id = i.added_by and i.audience = 'unit';

-- invited_by on someone who's in now means "put them down for it, without asking".
update claim_givers set invited_by = null where state = 'in';
