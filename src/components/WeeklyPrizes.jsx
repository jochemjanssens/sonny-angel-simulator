import { TABLES_SIZES } from '../puzzles/tables.js'
import { TRACK_BY_ID } from '../data/cars'
import { useT } from '../i18n'

const MEDALS = ['🥇', '🥈', '🥉']

// The popup with last week's highscore prizes: the free wheel spins won per game.
// The server gives the spins when the week is settled; this only shows them, once.
export default function WeeklyPrizes({ prizes, onWheel, onClose }) {
  const { t } = useT()
  const total = prizes.reduce((n, p) => n + p.spins, 0)
  const game = (p) => {
    if (p.game === 'endless') return `${t('Endless Tetris')} · ${t(p.id === 'endless_mobile' ? 'Phone' : 'Computer')}`
    if (p.game === 'tables') return `${t('Times table champion')} · ${t(TABLES_SIZES[p.id]?.label ?? p.id)}`
    return `${t('Race')} · ${t(TRACK_BY_ID[p.id]?.name ?? p.id)}`
  }
  const result = (p) => (p.game === 'trial' ? `${(p.time_ms / 1000).toFixed(2)}s` : t(p.game === 'endless' ? '{n} lines' : '{n} points', { n: p.score }))

  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal__card gift prizes" onClick={(e) => e.stopPropagation()}>
        <span className="gift__icon" aria-hidden>
          🏆
        </span>
        <h2>{t('You won free spins!')}</h2>
        <p>{t("Last week's highscores are in. You won {n} free wheel spins:", { n: total })}</p>
        <ul className="prizes__list">
          {prizes.map((p, i) => (
            <li key={i}>
              <span className="prizes__medal">{MEDALS[p.rank - 1]}</span>
              <span className="prizes__game">
                {game(p)}
                <small>{result(p)}</small>
              </span>
              <strong className="prizes__spins">🎡×{p.spins}</strong>
            </li>
          ))}
        </ul>
        <div className="prizes__actions">
          <button className="btn btn--primary" onClick={onWheel}>
            {t('Spin the wheel!')}
          </button>
          <button className="btn btn--ghost" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
      </div>
    </div>
  )
}
