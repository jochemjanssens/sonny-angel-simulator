-- Lucky wheel: the secret slice gives one secret again (not two), but is twice
-- as likely as before. And the new Cockapoo Series (12 curly pups and the
-- Golden Cockapoo as the secret). Run once in the Supabase SQL editor (after 043).

update public.wheel_prizes set count = 1, weight = 4 where key = 'secret';

insert into public.series (id, price, secret_odds, brand, shop) values ('cockapoo', 12.95, 144, 'sonny', true)
  on conflict (id) do update set price = excluded.price, secret_odds = excluded.secret_odds, brand = excluded.brand, shop = excluded.shop;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-0', 'cockapoo', 12, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-1', 'cockapoo', 13, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-2', 'cockapoo', 9, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-3', 'cockapoo', 11, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-4', 'cockapoo', 14, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-5', 'cockapoo', 15, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-6', 'cockapoo', 13, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-7', 'cockapoo', 12, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-8', 'cockapoo', 10, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-9', 'cockapoo', 9, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-10', 'cockapoo', 10, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-11', 'cockapoo', 9, false, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;
insert into public.figures (id, series_id, value, secret, speed, accel, grip, weight, boost_stat) values ('cockapoo-secret', 'cockapoo', 200, true, null, null, null, null, null)
  on conflict (id) do update set series_id = excluded.series_id, value = excluded.value, secret = excluded.secret,
    speed = excluded.speed, accel = excluded.accel, grip = excluded.grip, weight = excluded.weight, boost_stat = excluded.boost_stat;

notify pgrst, 'reload schema';
