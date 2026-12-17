-- Highscores also return the all-time record and your own all-time best
-- (shown for endless Tetris). Run once in the Supabase SQL editor.

create or replace function public.tables_highscores(p_size text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid();
  wk timestamptz := date_trunc('week', now() at time zone 'UTC') at time zone 'UTC';
  top jsonb;
  mine int;
  last jsonb;
  rec jsonb;
  my_rec int;
begin
  perform public._settle_tables_weeks();
  with runs as (
    select user_id, score, finished_at as at,
      row_number() over (partition by user_id order by score desc, finished_at) as n
    from public.puzzle_sessions
    where kind = (case p_size when 'endless' then 'tetris' else 'tables' end) and size = p_size and score > 0 and finished_at >= wk
  ), ranked as (
    select * from runs order by n > 1, score desc, at limit 25
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id', r.user_id, 'username', pr.username, 'score', r.score) order by r.n > 1, r.score desc, r.at), '[]')
    into top
  from ranked r left join public.profiles pr on pr.id = r.user_id;
  select max(score) into mine from public.puzzle_sessions
    where kind = (case p_size when 'endless' then 'tetris' else 'tables' end) and size = p_size and user_id = u and finished_at >= wk;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'username', pr.username, 'score', p.score, 'spins', p.spins) order by p.rank), '[]')
    into last
  from public.tables_prizes p left join public.profiles pr on pr.id = p.user_id
  where p.size = p_size and p.week = (date_trunc('week', now() at time zone 'UTC') - interval '7 days')::date;
  -- the all-time record (any week), and this player's own all-time best
  select jsonb_build_object('user_id', ps.user_id, 'username', pr.username, 'score', ps.score, 'at', ps.finished_at) into rec
  from public.puzzle_sessions ps left join public.profiles pr on pr.id = ps.user_id
  where ps.kind = (case p_size when 'endless' then 'tetris' else 'tables' end) and ps.size = p_size and ps.score > 0 and ps.finished_at is not null
  order by ps.score desc, ps.finished_at limit 1;
  select max(score) into my_rec from public.puzzle_sessions
    where kind = (case p_size when 'endless' then 'tetris' else 'tables' end) and size = p_size and user_id = u;
  return jsonb_build_object('top', top, 'mine', mine, 'last', last, 'ends_at', wk + interval '7 days', 'record', rec, 'my_record', my_rec);
end $$;

notify pgrst, 'reload schema';
