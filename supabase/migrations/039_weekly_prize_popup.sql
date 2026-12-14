-- A popup with your weekly highscore prizes when you open the site; the weeks
-- are now settled then too, not only when a ranking is opened. Run once in the
-- Supabase SQL editor.

-- Whether the winner has been shown their prize (in the popup when they open the site).
alter table public.tables_prizes add column if not exists seen boolean not null default false;
alter table public.trial_prizes add column if not exists seen boolean not null default false;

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
    select jsonb_build_object('week', week, 'game', case size when 'endless' then 'endless' else 'tables' end, 'id', size, 'rank', rank, 'spins', spins, 'score', score) as x
      from public.tables_prizes where user_id = u and not seen
    union all
    select jsonb_build_object('week', week, 'game', 'trial', 'id', track_id, 'rank', rank, 'spins', spins, 'time_ms', time_ms)
      from public.trial_prizes where user_id = u and not seen
  ) p;
  update public.tables_prizes set seen = true where user_id = u and not seen;
  update public.trial_prizes set seen = true where user_id = u and not seen;
  return res;
end $$;

-- Older prizes don't need a popup anymore; last week's do.
update public.tables_prizes set seen = true where week < (date_trunc('week', now() at time zone 'UTC') - interval '7 days')::date;
update public.trial_prizes set seen = true where week < (date_trunc('week', now() at time zone 'UTC') - interval '7 days')::date;

revoke execute on function public.weekly_prizes() from public, anon;
grant execute on function public.weekly_prizes() to authenticated;

notify pgrst, 'reload schema';
