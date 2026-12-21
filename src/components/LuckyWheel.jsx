import { useEffect, useRef, useState } from 'react'
import Angel from './Angel'
import Confetti from './Confetti'
import { FIGURE_BY_ID, WHEEL_PRIZES, euro } from '../data/collections'
import { useT } from '../i18n'

const SLICE = 360 / WHEEL_PRIZES.length
const R = 140
const C = 150

const point = (deg, r) => {
  const a = ((deg - 90) * Math.PI) / 180
  return [C + Math.cos(a) * r, C + Math.sin(a) * r]
}
const slicePath = (i) => {
  const [x1, y1] = point(i * SLICE - SLICE / 2, R)
  const [x2, y2] = point(i * SLICE + SLICE / 2, R)
  return `M${C} ${C} L${x1} ${y1} A${R} ${R} 0 0 1 ${x2} ${y2} Z`
}
const icon = (p) => (p.kind === 'cash' ? '💰' : p.kind === 'secret' ? '★' : '🎁')

function untilMidnightUtc() {
  const now = new Date()
  const next = new Date(now)
  next.setUTCHours(24, 0, 0, 0)
  const s = Math.max(0, Math.floor((next - now) / 1000))
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}

const MULTI = 5 // spins at once, when you have more than one

// Daily lucky wheel: the server picks the prize, the wheel spins to it. Bonus
// spins (won with times tables) can be used after the free daily spin. With
// more than one spin you can use up to five in one go: the wheel turns once
// and you see everything you won together.
export default function LuckyWheel({ dailySpin, bonusSpins = 0, onSpin, onDone, onClose }) {
  const canSpin = dailySpin || bonusSpins > 0
  const available = (dailySpin ? 1 : 0) + bonusSpins
  const multi = Math.min(MULTI, available)
  const [rotation, setRotation] = useState(0)
  const { t } = useT()
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState(null)
  const [showOdds, setShowOdds] = useState(false)
  const pending = useRef(null)

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !spinning && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, spinning])

  const spin = async (times = 1) => {
    setSpinning(true)
    // one spin after the other on the server; stops early if one fails
    const all = []
    for (let n = 0; n < times; n++) {
      const r = await onSpin()
      if (!r) break
      all.push(r)
    }
    if (!all.length) return setSpinning(false)
    const res = times > 1 ? { ...all[all.length - 1], all } : all[0]
    pending.current = res
    const i = WHEEL_PRIZES.findIndex((p) => p.key === res.prize)
    const jitter = (Math.random() - 0.5) * SLICE * 0.6
    // land slice i under the pointer at the top, after six full turns
    const target = 360 - i * SLICE + jitter
    setRotation((r) => r + 360 * 6 + ((target - (r % 360) + 360) % 360))
  }

  const landed = () => {
    if (!pending.current) return
    setSpinning(false)
    setResult(pending.current)
    pending.current = null
    onDone()
  }

  const prize = result && WHEEL_PRIZES.find((p) => p.key === result.prize)
  // several spins at once: everything added up
  const sum = result?.all && {
    cash: result.all.reduce((s, r) => s + (WHEEL_PRIZES.find((p) => p.key === r.prize).kind === 'cash' ? Number(r.amount) : 0), 0),
    figures: result.all.flatMap((r) => r.figures || []),
    news: result.all.flatMap((r) => r.new || []),
    secret: result.all.some((r) => WHEEL_PRIZES.find((p) => p.key === r.prize).kind === 'secret'),
    big: result.all.some((r) => { const p = WHEEL_PRIZES.find((x) => x.key === r.prize); return p.kind !== 'cash' || p.amount >= 50 }),
  }
  const total = WHEEL_PRIZES.reduce((s, p) => s + p.weight, 0)

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={t('Lucky wheel')} onClick={() => !spinning && onClose()}>
      <div className="modal__card wheel" onClick={(e) => e.stopPropagation()}>
        {result && (sum ? sum.big : prize.kind !== 'cash' || prize.amount >= 50) && <Confetti gold={sum ? sum.secret : prize.kind === 'secret'} count={70} />}
        <button className="modal__close" onClick={onClose} disabled={spinning} aria-label={t('Close')}>
          ×
        </button>
        <h2>{t('Lucky wheel')}</h2>
        <p className="wheel__sub">{t('One free spin every day: money or figures, with a small chance of a big win.')}</p>

        <div className="wheel__stage">
          <div className="wheel__pointer" aria-hidden />
          <svg
            className="wheel__disc"
            viewBox="0 0 300 300"
            style={{ transform: `rotate(${rotation}deg)` }}
            onTransitionEnd={landed}
            aria-hidden
          >
            <circle cx={C} cy={C} r={R + 8} fill="#E4002B" />
            {WHEEL_PRIZES.map((p, i) => (
              <g key={p.key}>
                <path d={slicePath(i)} fill={p.color} stroke="#fff" strokeWidth="2" />
                <g transform={`rotate(${i * SLICE} ${C} ${C})`}>
                  <text x={C} y={C - R + 30} textAnchor="middle" className="wheel__icon">
                    {icon(p)}
                  </text>
                  <text x={C} y={C - R + 52} textAnchor="middle" className={`wheel__label ${p.kind === 'secret' ? 'is-secret' : ''}`}>
                    {p.kind === 'cash' ? `€${p.amount}` : `×${p.count}`}
                  </text>
                </g>
              </g>
            ))}
            {Array.from({ length: WHEEL_PRIZES.length }, (_, i) => {
              const [x, y] = point(i * SLICE + SLICE / 2, R + 4)
              return <circle key={i} cx={x} cy={y} r="3" fill="#FFE08A" />
            })}
            <circle cx={C} cy={C} r="26" fill="#fff" />
            <text x={C} y={C + 7} textAnchor="middle" className="wheel__hub">
              ✦
            </text>
          </svg>
        </div>

        {result ? (
          <div className="wheel__result">
            {sum ? (
              <>
                <p className="wheel__win">
                  {t('{n} spins', { n: result.all.length })}: {[sum.cash > 0 && `+${euro(sum.cash)}`, sum.figures.length > 0 && t(sum.figures.length > 1 ? '{n} figures' : '{n} figure', { n: sum.figures.length })].filter(Boolean).join(' + ')}
                </p>
                {sum.secret && <p className="wheel__secret">{t('★ A secret figure! ★')}</p>}
                <ul className="wheel__multi">
                  {result.all.map((r, i) => {
                    const p = WHEEL_PRIZES.find((x) => x.key === r.prize)
                    return (
                      <li key={i} className={p.kind === 'secret' ? 'is-secret' : ''}>
                        {icon(p)} {p.kind === 'cash' ? euro(r.amount) : p.kind === 'secret' ? t('Secret') : `×${r.figures.length}`}
                      </li>
                    )
                  })}
                </ul>
                {sum.figures.length > 0 && (
                  <div className="wheel__figures">
                    {sum.figures.map((id, i) => (
                      <div key={i} className="wheel__fig">
                        {sum.news[i] && <span className="badge badge--new">{t('New!')}</span>}
                        <Angel figure={FIGURE_BY_ID[id]} size={60} />
                        <span>{FIGURE_BY_ID[id].name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : prize.kind === 'cash' ? (
              <p className="wheel__win">+{euro(result.amount)}</p>
            ) : (
              <>
                <p className="wheel__win">{prize.kind === 'secret' ? t('★ A secret figure! ★') : t(result.figures.length > 1 ? '{n} figures!' : '{n} figure!', { n: result.figures.length })}</p>
                <div className="wheel__figures">
                  {result.figures.map((id, i) => (
                    <div key={i} className="wheel__fig">
                      {result.new[i] && <span className="badge badge--new">{t('New!')}</span>}
                      <Angel figure={FIGURE_BY_ID[id]} size={70} />
                      <span>{FIGURE_BY_ID[id].name}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
            {canSpin ? (
              <div className="wheel__buttons">
                <button className="btn btn--primary wheel__spin" onClick={() => setResult(null)}>
                  {dailySpin ? t('Spin again') : t(bonusSpins > 1 ? 'Spin again ({n} bonus spins left)' : 'Spin again ({n} bonus spin left)', { n: bonusSpins })}
                </button>
                {/* straight on with several at once */}
                {multi > 1 && (
                  <button
                    className="btn btn--ghost wheel__spin"
                    onClick={() => {
                      setResult(null)
                      spin(multi)
                    }}
                  >
                    {t('Spin {n}×', { n: multi })}
                  </button>
                )}
              </div>
            ) : (
              <p className="wheel__note">{t('Come back tomorrow for another spin.')}</p>
            )}
          </div>
        ) : canSpin ? (
          <>
            <div className="wheel__buttons">
              <button className="btn btn--primary btn--lg wheel__spin" onClick={() => spin(1)} disabled={spinning}>
                {spinning ? t('Spinning…') : dailySpin ? t('Spin the wheel!') : t('Use a bonus spin!')}
              </button>
              {multi > 1 && !spinning && (
                <button className="btn btn--ghost btn--lg wheel__spin" onClick={() => spin(multi)}>
                  {t('Spin {n}×', { n: multi })}
                </button>
              )}
            </div>
            {bonusSpins > 0 && <p className="wheel__note">{t(bonusSpins > 1 ? 'You have {n} bonus spins from Times table champion.' : 'You have {n} bonus spin from Times table champion.', { n: bonusSpins })}</p>}
          </>
        ) : (
          <p className="wheel__note">{t('You already spun today. Next spin in {time}.', { time: untilMidnightUtc() })}</p>
        )}

        <button className="wheel__odds-toggle" onClick={() => setShowOdds((v) => !v)}>
          {showOdds ? t('Hide odds') : t('Show odds')}
        </button>
        {showOdds && (
          <ul className="wheel__odds">
            {WHEEL_PRIZES.map((p) => (
              <li key={p.key}>
                <span>
                  {icon(p)} {p.kind === 'cash' ? euro(p.amount) : p.kind === 'secret' ? t(p.count > 1 ? '{n} secret figures' : 'Secret figure', { n: p.count }) : t(p.count > 1 ? '{n} random figures' : '{n} random figure', { n: p.count })}
                </span>
                <span>{((p.weight / total) * 100).toLocaleString('en', { maximumFractionDigits: 1 })}%</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
