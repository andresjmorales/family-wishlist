set local search_path to wishlist;

-- What it really came to, when that isn't the listed price.
alter table claims add column paid numeric(10, 2);

-- Each person pays back their own share, so one tick for the whole gift isn't enough.
-- claims.settled is left in place, unused.
alter table claim_givers add column settled boolean not null default false;
update claim_givers g set settled = true from claims c where c.id = g.claim_id and c.settled and g.state = 'in';
