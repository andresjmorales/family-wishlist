-- Ideas can now be private to one person, not only to their household.
set local search_path to wishlist;
alter table items drop constraint items_audience_check;
alter table items add constraint items_audience_check check (audience in ('family', 'unit', 'me'));
