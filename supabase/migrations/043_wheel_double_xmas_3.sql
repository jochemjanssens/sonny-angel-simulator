-- The lucky wheel is worth double for everyone (twice the money, twice the
-- figures, 2 secrets), and the Christmas door's bonus is 3 free spins instead
-- of 10. Run once in the Supabase SQL editor.

delete from public.wheel_prizes;
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash5', 'cash', 10, null, 300, 0);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('fig1', 'figures', null, 2, 200, 1);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash10', 'cash', 20, null, 220, 2);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash20', 'cash', 40, null, 120, 3);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('fig2', 'figures', null, 4, 50, 4);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash15', 'cash', 30, null, 55, 5);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash50', 'cash', 100, null, 30, 6);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('fig3', 'figures', null, 6, 15, 7);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('cash100', 'cash', 200, null, 8, 8);
insert into public.wheel_prizes (key, kind, amount, count, weight, sort) values ('secret', 'secret', null, 2, 2, 9);
commit;

drop function if exists public.spin_wheel();
create or replace function public.spin_wheel(p_brand text default 'sonny') returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  today date := (now() at time zone 'utc')::date;
  roll int;
  p_key text;
  p_kind text;
  p_amount numeric;
  p_count int;
  figs text[] := '{}';
  news boolean[] := '{}';
  f text;
begin
  -- the free daily spin first, then any bonus spins won with times tables
  update public.players set last_spin = today
    where id = u and (last_spin is null or last_spin < today);
  if not found then
    update public.players set bonus_spins = bonus_spins - 1 where id = u and bonus_spins > 0;
    if not found then raise exception 'You already spun the wheel today — come back tomorrow'; end if;
  end if;

  -- weighted draw: walk the running total until it passes a random roll
  roll := floor(random() * (select sum(weight) from public.wheel_prizes))::int;
  select key, kind, amount, count into p_key, p_kind, p_amount, p_count
    from (select *, sum(weight) over (order by sort) as upto from public.wheel_prizes) w
    where upto > roll order by sort limit 1;

  if p_kind = 'cash' then
    update public.players set wallet = wallet + p_amount where id = u;
  else
    for i in 1 .. coalesce(p_count, 1) loop
      -- a figure from the simulator the player is spinning in
      select f2.id into f from public.figures f2 join public.series s2 on s2.id = f2.series_id
        where f2.secret = (p_kind = 'secret') and s2.brand = p_brand and s2.shop order by random() limit 1;
      figs := figs || f;
      news := news || public._give(u, f);
    end loop;
    if p_kind = 'secret' then update public.players set secrets = secrets + coalesce(p_count, 1) where id = u; end if;
  end if;

  return jsonb_build_object('prize', p_key, 'amount', p_amount, 'figures', to_jsonb(figs), 'new', to_jsonb(news));
end $$;

create or replace function public.open_advent_door(p_day int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  today date := public._advent_today();
  yr int := extract(year from today)::int;
  fig text;
  fresh boolean;
begin
  if p_day is null or p_day < 1 or p_day > 25 then raise exception 'Unknown door'; end if;
  if extract(month from today) <> 12 or extract(day from today) < p_day then
    raise exception 'This door can''t be opened yet';
  end if;
  if extract(day from today) > p_day then raise exception 'This door could only be opened on its own day'; end if;
  if exists (select 1 from public.advent_doors where user_id = u and year = yr and day = p_day) then
    raise exception 'You already opened this door';
  end if;

  if p_day = 25 then
    -- Christmas Day: a figure you missed (one you don't have; the secret only if
    -- you missed door 24), but only if you missed a door. Otherwise 3 free spins.
    if (select count(*) from public.advent_doors where user_id = u and year = yr and day <= 24) < 24 then
      select f.id into fig from public.figures f
        where f.series_id = 'advent'
          and (not f.secret or not exists (select 1 from public.advent_doors d where d.user_id = u and d.year = yr and d.day = 24))
          and not exists (select 1 from public.inventory i where i.user_id = u and i.figure_id = f.id and i.count > 0)
        order by f.secret, random() limit 1;
    end if;
    if fig is null then
      insert into public.advent_doors (user_id, year, day, figure_id, bonus_spins) values (u, yr, 25, null, 3);
      update public.players set bonus_spins = bonus_spins + 3 where id = u;
      return jsonb_build_object('bonus_spins', 3);
    end if;
    if (select secret from public.figures where id = fig) then
      update public.players set secrets = secrets + 1 where id = u;
    end if;
  elsif p_day = 24 then
    select id into fig from public.figures where series_id = 'advent' and secret;
    update public.players set secrets = secrets + 1 where id = u;
  else
    -- a figure you don't have yet (on your shelf or behind an earlier door)
    select f.id into fig from public.figures f
      where f.series_id = 'advent' and not f.secret
        and not exists (select 1 from public.inventory i where i.user_id = u and i.figure_id = f.id and i.count > 0)
        and not exists (select 1 from public.advent_doors d where d.user_id = u and d.year = yr and d.figure_id = f.id)
      order by random() limit 1;
    if fig is null then
      select id into fig from public.figures where series_id = 'advent' and not secret order by random() limit 1;
    end if;
  end if;
  if fig is null then raise exception 'The advent calendar isn''t ready yet'; end if;

  insert into public.advent_doors (user_id, year, day, figure_id) values (u, yr, p_day, fig);
  fresh := public._give(u, fig);
  return jsonb_build_object('fig_id', fig, 'is_new', fresh);
end $$;

notify pgrst, 'reload schema';
