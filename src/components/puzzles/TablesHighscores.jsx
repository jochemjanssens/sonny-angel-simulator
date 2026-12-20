import { useEffect, useState } from 'react'
import { rpc } from '../../lib/supabase'
import { TABLES_SIZES } from '../../puzzles/tables.js'
import { useT } from '../../i18n'
import { isMobileDevice } from '../../lib/device'

const MEDALS = ['🥇', '🥈', '🥉']

const SIZE_LABEL = { small: 'Small', medium: 'Medium', large: 'Large', endless: 'Endless Tetris', endless_mobile: 'Endless Tetris' }

// This week's best times-table scores for one size, or with size 'endless' the
// most lines in endless Tetris. The top 3 of the week win free wheel spins
// (3, 2, 1), given by the server once the week is over (Monday 00:00 UTC).
export const PRIZE_SPINS = [3, 2, 1]

// How the list is counted (shared with the race highscores).
export function RankingRules({ race = false }) {
  const { t } = useT()
  return (
    <details className="hs__rules">
      <summary>{t('How is the ranking counted?')}</summary>
      <ul>
        <li>{t('Every game counts, so you can be in the list more than once.')}</li>
        <li>{race ? t("First come everyone's best times, fastest first. Only after those come all other times, again fastest first.") : t("First come everyone's best scores, highest first. Only after those come all other scores, again highest first.")}</li>
        <li>{t("So someone else's best always ranks above your second best. With only two players, you can still be 1st and 3rd.")}</li>
        <li>{t('A tie goes to whoever got it first.')}</li>
        <li>{t('When the week ends (Monday 00:00 UTC), places 1, 2 and 3 win 3, 2 and 1 free wheel spins.')}</li>
      </ul>
    </details>
  )
}
export default function TablesHighscores({ userId, size, refreshKey, onProfile }) {
  const { t, lang } = useT()
  const [data, setData] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [all, setAll] = useState(false)
  // endless Tetris has a ranking for computers ('endless') and one for phones
  // ('endless_mobile'); it opens on the one this device plays for
  const here = isMobileDevice() ? 'endless_mobile' : 'endless'
  const [board, setBoard] = useState(here)
  const tetris = size === 'endless'
  const which = tetris ? board : size

  useEffect(() => {
    let live = true
    setData(null)
    setAll(false)
    rpc('tables_highscores', { p_size: which })
      .then((d) => live && setData(d))
      .catch(() => live && setData({ error: true }))
    return () => {
      live = false
    }
  }, [which, refreshKey])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(id)
  }, [])

  if (!data) return <div className="hs">{t('Loading highscores…')}</div>
  if (data.error) return null

  const mins = Math.max(0, Math.floor((new Date(data.ends_at) - now) / 60000))
  const left = mins >= 1440 ? t('{d}d {h}h', { d: Math.floor(mins / 1440), h: Math.floor((mins % 1440) / 60) }) : t('{h}h {m}m', { h: Math.floor(mins / 60), m: mins % 60 })
  const name = (row) => (row.username ? `@${row.username}` : t('Anonymous'))

  return (
    <div className="hs">
      <div className="hs__head">
        <h3>
          🏆 {t('Highscores this week')} · {t(SIZE_LABEL[size])}
        </h3>
        <span className="hs__prize">{t('Top 3 win 3, 2 or 1 free wheel spins')}</span>
      </div>
      {tetris && (
        <div className="hs__boards" role="tablist">
          {[
            ['endless', '💻', 'Computer'],
            ['endless_mobile', '📱', 'Phone'],
          ].map(([b, icon, label]) => (
            <button key={b} role="tab" aria-selected={board === b} className={`hs__board ${board === b ? 'is-active' : ''}`} onClick={() => setBoard(b)}>
              {icon} {t(label)}
            </button>
          ))}
          <small className="hs__board-note">{t(here === 'endless_mobile' ? 'Your games here count for the phone ranking.' : 'Your games here count for the computer ranking.')}</small>
        </div>
      )}
      <p className="hs__ends">
        {!tetris && `${t(TABLES_SIZES[size].label)} · `}
        {t('Ends in {time} (Monday 00:00 UTC)', { time: left })}
      </p>
      {data.record && (
        <div className={`hs__record ${data.record.user_id === userId ? 'is-me' : ''}`}>
          <span className="hs__record-icon" aria-hidden>
            👑
          </span>
          <span className="hs__record-text">
            <small>{t('All-time record')}</small>
            {data.record.username && onProfile ? (
              <button className="user-link" onClick={() => onProfile(data.record.user_id)}>
                {name(data.record)}
              </button>
            ) : (
              <span>{name(data.record)}</span>
            )}
            <small>{new Date(data.record.at).toLocaleDateString(lang === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</small>
          </span>
          <strong className="hs__record-score">{t(tetris ? '{n} lines' : '{n} points', { n: data.record.score })}</strong>
        </div>
      )}
      {data.my_record > 0 && (
        <p className="hs__mine">{t(tetris ? 'Your all-time best: {n} lines' : 'Your all-time best: {n} points', { n: data.my_record })}</p>
      )}
      <RankingRules />
      {data.top.length === 0 ? (
        <p className="hs__empty">{t('No scores yet this week. Be the first!')}</p>
      ) : (
        <ol className="hs__list">
          {data.top.slice(0, all ? 25 : 10).map((row, i) => (
            <li key={i} className={row.user_id === userId ? 'is-me' : ''}>
              <span className="hs__rank">{MEDALS[i] ?? i + 1}</span>
              {row.username && onProfile ? (
                <button className="hs__name user-link" onClick={() => onProfile(row.user_id)}>
                  {name(row)}
                </button>
              ) : (
                <span className="hs__name">{name(row)}</span>
              )}
              {i < 3 && <span className="hs__spins">🎡×{PRIZE_SPINS[i]}</span>}
              <strong className="hs__score">{row.score}</strong>
            </li>
          ))}
        </ol>
      )}
      {data.top.length > 10 && (
        <button className="btn btn--ghost btn--sm hs__more" onClick={() => setAll(!all)}>
          {all ? t('Show top 10') : t('Show top 25')}
        </button>
      )}
      <p className="hs__mine">
        {data.mine ? t(tetris ? 'Your best this week: {n} lines' : 'Your best this week: {n} points', { n: data.mine }) : t("You haven't played this week yet.")}
      </p>
      {data.last?.length > 0 && (
        <p className="hs__last">
          {t('Last week:')}{' '}
          {data.last.map((row, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              {MEDALS[i]} {row.user_id === userId ? t('you') : name(row)} ({row.score})
            </span>
          ))}
          {data.last.some((row) => row.user_id === userId && row.spins > 0) &&
            ' — ' + t('your free spins are waiting at the lucky wheel! 🎉')}
        </p>
      )}
    </div>
  )
}
