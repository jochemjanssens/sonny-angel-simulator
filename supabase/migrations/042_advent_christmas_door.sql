-- Advent calendar: on 25 December one extra door, with a figure you missed or,
-- if you opened every door, 10 free wheel spins. Run once in the Supabase SQL editor.

-- Door 25 (Christmas Day) is one extra door: a figure you missed, or, if you
-- opened every door, 10 free wheel spins (then figure_id is empty).
alter table public.advent_doors drop constraint if exists advent_doors_day_check;
alter table public.advent_doors add constraint advent_doors_day_check check (day between 1 and 25);
alter table public.advent_doors alter column figure_id drop not null;
alter table public.advent_doors add column if not exists bonus_spins int not null default 0;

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
    -- you missed door 24), but only if you missed a door. Otherwise 10 free spins.
    if (select count(*) from public.advent_doors where user_id = u and year = yr and day <= 24) < 24 then
      select f.id into fig from public.figures f
        where f.series_id = 'advent'
          and (not f.secret or not exists (select 1 from public.advent_doors d where d.user_id = u and d.year = yr and d.day = 24))
          and not exists (select 1 from public.inventory i where i.user_id = u and i.figure_id = f.id and i.count > 0)
        order by f.secret, random() limit 1;
    end if;
    if fig is null then
      insert into public.advent_doors (user_id, year, day, figure_id, bonus_spins) values (u, yr, 25, null, 10);
      update public.players set bonus_spins = bonus_spins + 10 where id = u;
      return jsonb_build_object('bonus_spins', 10);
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
