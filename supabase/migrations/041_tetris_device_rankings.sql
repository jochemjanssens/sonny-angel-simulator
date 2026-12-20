-- Endless Tetris gets separate rankings (and prizes and records) for phones
-- and for computers. Older runs count as computer. Run once in the Supabase
-- SQL editor.

alter table public.puzzle_sessions add column if not exists device text check (device in ('mobile', 'desktop'));
alter table public.tables_prizes drop constraint if exists tables_prizes_size_check;
alter table public.tables_prizes add constraint tables_prizes_size_check check (size in ('small', 'medium', 'large', 'endless', 'endless_mobile'));

-- Endless Tetris: play until the blocks reach the top (or stop), paid per
-- cleared line. At most one line per second since the start counts. The best
-- of the week win free spins, like the times tables.
drop function if exists public.finish_tetris(uuid, int);
create or replace function public.finish_tetris(p_session uuid, p_lines int, p_device text default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  s public.puzzle_sessions;
  n int;
  pay numeric;
begin
  perform public._settle_tables_weeks();
  select * into s from public.puzzle_sessions where id = p_session and user_id = u for update;
  if not found or s.kind <> 'tetris' or s.size <> 'endless' then raise exception 'Puzzle not found'; end if;
  if s.finished_at is not null then raise exception 'This puzzle was already paid out'; end if;
  n := greatest(coalesce(p_lines, 0), 0);
  if n > extract(epoch from now() - s.started_at) then raise exception 'That many lines aren''t possible in this time'; end if;

  pay := n * (select tetris_line from public.game_config);
  update public.puzzle_sessions set finished_at = now(), reward = pay, score = n, device = case when p_device = 'mobile' then 'mobile' else 'desktop' end where id = p_session;
  update public.players set wallet = wallet + pay, puzzles = puzzles + 1, puzzle_earned = puzzle_earned + pay where id = u;
  return pay;
end $$;

-- Gives the top 3 of every finished week, per size, their free wheel spins
-- (3, 2 and 1): times tables (points) and endless Tetris (lines, phone and
-- desktop apart). Called
-- whenever someone plays or looks at the highscores, so no cron job is needed.
-- Every score counts, but everyone's best comes first; all other scores follow
-- after those, highest first. With only two players, one of them can be 1st
-- and 3rd. On a tie, whoever got the score first ranks higher.
create or replace function public._settle_tables_weeks() returns void
language plpgsql security definer set search_path = public as $$
declare w record;
begin
  for w in
    select wk, size, user_id, score, rank
    from (
      select wk, size, user_id, score,
        row_number() over (partition by wk, size order by n > 1, score desc, finished_at) as rank
      from (
        -- n: 1 for a player's best score of the week, 2 for the next one, ...
        select wk, size, user_id, score, finished_at,
          row_number() over (partition by wk, size, user_id order by score desc, finished_at) as n
        from (
          select date_trunc('week', finished_at at time zone 'UTC')::date as wk,
            case when kind = 'tetris' and device = 'mobile' then 'endless_mobile' else size end as size, user_id, score, finished_at
          from public.puzzle_sessions
          where (kind = 'tables' or (kind = 'tetris' and size = 'endless')) and score > 0 and finished_at < date_trunc('week', now() at time zone 'UTC') at time zone 'UTC'
        ) s
      ) runs
    ) ranked
    where rank <= 3
      and not exists (select 1 from public.tables_prizes p where p.week = ranked.wk and p.size = ranked.size)
  loop
    insert into public.tables_prizes (week, size, rank, user_id, score, spins)
      values (w.wk, w.size, w.rank, w.user_id, w.score, 4 - w.rank)
      on conflict do nothing;
    if found then
      update public.players set bonus_spins = bonus_spins + 4 - w.rank where id = w.user_id;
    end if;
  end loop;
end $$;

-- This week's top 10 for one size, your own best, and last week's top 3 of
-- that size. Size 'endless' is endless Tetris (lines). Ranked like the prizes:
-- everyone's best first, then all other scores, highest first.
create or replace function public.tables_highscores(p_size text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  wk timestamptz := date_trunc('week', now() at time zone 'UTC') at time zone 'UTC';
  top jsonb;
  mine int;
  last jsonb;
  rec jsonb;
  my_rec int;
  k text := case when p_size like 'endless%' then 'tetris' else 'tables' end;
  sz text := case when p_size like 'endless%' then 'endless' else p_size end;
  -- endless Tetris: 'endless' is the desktop board, 'endless_mobile' the phone one
  dev text := case p_size when 'endless' then 'desktop' when 'endless_mobile' then 'mobile' end;
begin
  perform public._settle_tables_weeks();
  with runs as (
    select user_id, score, finished_at as at,
      row_number() over (partition by user_id order by score desc, finished_at) as n
    from public.puzzle_sessions
    where kind = k and size = sz and (dev is null or coalesce(device, 'desktop') = dev) and score > 0 and finished_at >= wk
  ), ranked as (
    select * from runs order by n > 1, score desc, at limit 25
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'username', pr.username, 'score', r.score) order by r.n > 1, r.score desc, r.at), '[]')
    into top
  from ranked r left join public.profiles pr on pr.id = r.user_id;
  select max(score) into mine from public.puzzle_sessions
    where kind = k and size = sz and (dev is null or coalesce(device, 'desktop') = dev) and user_id = u and finished_at >= wk;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'username', pr.username, 'score', p.score, 'spins', p.spins) order by p.rank), '[]')
    into last
  from public.tables_prizes p left join public.profiles pr on pr.id = p.user_id
  where p.size = p_size and p.week = (date_trunc('week', now() at time zone 'UTC') - interval '7 days')::date;
  -- the all-time record (any week), and this player's own all-time best
  select jsonb_build_object('user_id', ps.user_id, 'username', pr.username, 'score', ps.score, 'at', ps.finished_at) into rec
  from public.puzzle_sessions ps left join public.profiles pr on pr.id = ps.user_id
  where ps.kind = k and ps.size = sz and (dev is null or coalesce(ps.device, 'desktop') = dev) and ps.score > 0 and ps.finished_at is not null
  order by ps.score desc, ps.finished_at limit 1;
  select max(score) into my_rec from public.puzzle_sessions
    where kind = k and size = sz and (dev is null or coalesce(device, 'desktop') = dev) and user_id = u;
  return jsonb_build_object('top', top, 'mine', mine, 'last', last, 'ends_at', wk + interval '7 days', 'record', rec, 'my_record', my_rec);
end $$;

-- Called when the app opens: settles last week's highscores (times tables,
-- endless Tetris and the time trials), so the free spins are given out even if
-- nobody looks at a ranking, and returns the prizes this player hasn't seen yet
-- (marking them as seen, so the popup comes once).
create or replace function public.weekly_prizes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  res jsonb;
begin
  perform public._settle_tables_weeks();
  perform public._settle_trial_weeks();
  select coalesce(jsonb_agg(x order by x->>'week', x->>'game', x->>'id'), '[]') into res
  from (
    select jsonb_build_object('week', week, 'game', case when size like 'endless%' then 'endless' else 'tables' end, 'id', size, 'rank', rank, 'spins', spins, 'score', score) as x
      from public.tables_prizes where user_id = u and not seen
    union all
    select jsonb_build_object('week', week, 'game', 'trial', 'id', track_id, 'rank', rank, 'spins', spins, 'time_ms', time_ms)
      from public.trial_prizes where user_id = u and not seen
  ) p;
  update public.tables_prizes set seen = true where user_id = u and not seen;
  update public.trial_prizes set seen = true where user_id = u and not seen;
  return res;
end $$;

revoke execute on function public.finish_tetris(uuid, int, text) from public, anon;
grant execute on function public.finish_tetris(uuid, int, text) to authenticated;

notify pgrst, 'reload schema';
