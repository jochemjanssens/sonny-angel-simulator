import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { isMobileDevice } from '../../lib/device'
import { COLS, ROWS, TETRIS_LINE_REWARD, cellsOf, fits, lock, makeBag, rotate, startBoard } from '../../puzzles/tetris.js'
import { euro } from '../../data/collections'
import { useT } from '../../i18n'

// Tetris: clear the target number of lines. Arrow keys or WASD on a computer,
// big buttons or swipes on a phone. Game over just starts a new round.
// Endless mode has no target: you play until game over (or stop from the
// pause screen) and collect money for every line, via onSolved({ lines }).
const LOCK_MS = 450 // how long a landed piece can still slide
const LOCK_MOVES = 12 // how many moves on the ground can extend that time
const HOLD_MS = 170 // holding a move: the wait before it repeats
const REPEAT_MS = 55 // and the time between repeats
const REPEATS = new Set(['left', 'right', 'down'])

// Width that lets the board, the stats and the buttons all fit on screen below
// the sticky header, at most 360px. On a phone the game fills the whole screen
// (focus mode), so it only has to fit in there.
function useFitWidth(ref, ready, focus) {
  const [width, setWidth] = useState(null)
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current
      if (!el) return
      const stats = el.querySelector('.tet__stats')?.offsetHeight || 30
      const controls = el.querySelector('.tet__controls')?.offsetHeight || 60
      const layer = focus && el.closest('.tet-focus')
      let avail, boardH
      if (layer) {
        // the layer's own padding (safe areas) is already left out of its content box
        const cs = getComputedStyle(layer)
        const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
        avail = layer.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        boardH = layer.clientHeight - padY - stats - controls - 24
      } else {
        avail = el.parentElement.clientWidth
        const header = document.querySelector('.header')?.offsetHeight || 0
        boardH = window.innerHeight - header - stats - controls - 44
      }
      // the board is 10×18 cells plus a border and padding of ~12px
      const fromHeight = ((boardH - 12) * COLS) / ROWS + 12
      const w = Math.floor(Math.max(160, Math.min(layer ? 440 : 360, avail, fromHeight)))
      setWidth((old) => (old === w ? old : w))
    }
    measure()
    const raf = requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [ref, ready, focus])
  return width
}

// Drawn icons: some Android phones show arrow characters as emoji.
const ICONS = {
  left: 'M15 5 L8 12 L15 19',
  right: 'M9 5 L16 12 L9 19',
  down: 'M5 9 L12 16 L19 9',
  drop: 'M12 3 V15 M6 10 L12 16 L18 10 M5 21 H19',
  rotate: 'M19 12 a7 7 0 1 1 -2.3 -5.2 M17.5 2.5 V7.3 H12.7',
  rotateLeft: 'M5 12 a7 7 0 1 0 2.3 -5.2 M6.5 2.5 V7.3 H11.3',
}
const Icon = ({ name }) => (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={ICONS[name]} />
  </svg>
)

// The little preview of the next piece.
function MiniPiece({ label, piece }) {
  return (
    <span className="tet__next">
      <small>{label}</small>
      <span className="tet__next-grid">
        {Array.from({ length: 8 }, (_, i) => {
          const on = piece?.cells.some(([x, y]) => x === i % 4 && y === Math.floor(i / 4))
          return <span key={i} className="tet__next-cell" style={on ? { background: piece.color } : undefined} />
        })}
      </span>
    </span>
  )
}

export default function TetrisGame({ puzzle, onSolved, onQuit }) {
  const { t } = useT()
  const rootRef = useRef(null)
  // phones: the game takes the whole screen while you play, without the site around it
  const [focus] = useState(isMobileDevice)
  useEffect(() => {
    if (!focus) return
    document.body.classList.add('is-tet-focus')
    window.getSelection()?.removeAllRanges() // anything still selected from the page before
    return () => document.body.classList.remove('is-tet-focus')
  }, [focus])


  const { seed, level = 0, endless = false } = puzzle
  const target = endless ? Infinity : puzzle.target
  const game = useRef(null)
  const [, redraw] = useState(0)
  const width = useFitWidth(rootRef, !!game.current, focus)

  // bring the game into view just below the sticky header (after it got its size)
  useEffect(() => {
    if (focus) return
    const raf = requestAnimationFrame(() => {
      const el = rootRef.current
      if (!el) return
      const header = document.querySelector('.header')?.offsetHeight || 0
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - header - 8 })
    })
    return () => cancelAnimationFrame(raf)
  }, [width, focus])
  const solvedSent = useRef(false)
  const round = useRef(0)

  const newGame = useCallback(() => {
    const next = makeBag(`${seed}:${round.current++}`)
    game.current = { board: startBoard(level, seed), piece: next(), queued: next(), next, lines: 0, score: 0, over: false, won: false, paused: false, lockAt: null, lockMoves: 0 }
    redraw((x) => x + 1)
  }, [seed, level])

  useEffect(() => {
    newGame()
    // lets an automated test see the game (development only)
    if (import.meta.env.DEV) window.__tetris = game
  }, [newGame])

  const spawn = (g) => {
    g.piece = g.queued
    g.queued = g.next()
    g.lockAt = null
    g.lockMoves = 0
    if (!fits(g.board, g.piece)) g.over = true
  }

  const settle = (g) => {
    const { board, cleared } = lock(g.board, g.piece)
    g.board = board
    g.lines += cleared
    g.score += [0, 100, 300, 500, 800][cleared]
    if (g.lines >= target) {
      g.won = true
      if (!solvedSent.current) {
        solvedSent.current = true
        setTimeout(onSolved, 700)
      }
      return
    }
    spawn(g)
  }

  const act = useCallback(
    (action) => {
      const g = game.current
      if (!g || g.over || g.won || g.paused) return
      const p = g.piece
      let moved = null
      if (action === 'left' && fits(g.board, { ...p, x: p.x - 1 })) moved = { ...p, x: p.x - 1 }
      else if (action === 'right' && fits(g.board, { ...p, x: p.x + 1 })) moved = { ...p, x: p.x + 1 }
      else if (action === 'rotate' || action === 'rotateLeft') {
        const r = rotate(g.board, p, action === 'rotate' ? 1 : -1)
        if (r !== p) moved = r
      } else if (action === 'down' && fits(g.board, { ...p, y: p.y + 1 })) moved = { ...p, y: p.y + 1 }
      else if (action === 'drop') {
        let q = p
        while (fits(g.board, { ...q, y: q.y + 1 })) q = { ...q, y: q.y + 1 }
        g.piece = q
        settle(g)
        redraw((x) => x + 1)
        return
      }
      if (!moved) return
      g.piece = moved
      // sliding or turning on the ground buys a little more time, a limited number of times
      if (g.lockAt !== null && action !== 'down' && g.lockMoves < LOCK_MOVES) {
        g.lockMoves++
        g.lockAt = performance.now() + LOCK_MS
      }
      redraw((x) => x + 1)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target],
  )

  // Holding a key or button repeats the move: first a short wait, then fast.
  const holds = useRef({})
  const stopHold = useCallback((action) => {
    clearTimeout(holds.current[action])
    clearInterval(holds.current[action])
    delete holds.current[action]
  }, [])
  const startHold = useCallback(
    (action) => {
      if (holds.current[action] !== undefined) return
      act(action)
      if (!REPEATS.has(action)) {
        holds.current[action] = 0 // held, but no repeat
        return
      }
      // the last direction pressed wins
      if (action === 'left') stopHold('right')
      if (action === 'right') stopHold('left')
      holds.current[action] = setTimeout(() => {
        holds.current[action] = setInterval(() => act(action), action === 'down' ? 40 : REPEAT_MS)
      }, HOLD_MS)
    },
    [act, stopHold],
  )
  const stopAllHolds = useCallback(() => Object.keys(holds.current).forEach(stopHold), [stopHold])
  useEffect(() => stopAllHolds, [stopAllHolds])

  const setPaused = useCallback(
    (paused) => {
      const g = game.current
      if (!g || g.over || g.won || !!g.paused === paused) return
      g.paused = paused
      stopAllHolds()
      redraw((x) => x + 1)
    },
    [stopAllHolds],
  )

  // pause by itself when you leave the tab or app
  useEffect(() => {
    const leave = () => setPaused(true)
    const onVisibility = () => document.hidden && leave()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', leave)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', leave)
    }
  }, [setPaused])

  // Gravity and locking. A piece that lands locks after a moment, so it can
  // still slide. Every puzzle of the day starts 7% faster and every line adds
  // 3.5%, with no upper limit: it keeps speeding up (but never reaches zero).
  useEffect(() => {
    let nextFall = performance.now() + 775
    const tick = setInterval(() => {
      const g = game.current
      if (!g || g.over || g.won) return
      const now = performance.now()
      if (g.paused) {
        nextFall = now + 300
        if (g.lockAt !== null) g.lockAt = now + LOCK_MS
        return
      }
      const grounded = !fits(g.board, { ...g.piece, y: g.piece.y + 1 })
      if (!grounded) {
        g.lockAt = null
        if (now >= nextFall) {
          nextFall = now + 775 * 0.93 ** level * 0.965 ** g.lines
          act('down')
        }
      } else if (g.lockAt === null) {
        g.lockAt = now + LOCK_MS
      } else if (now >= g.lockAt) {
        settle(g)
        nextFall = now + 775 * 0.93 ** level * 0.965 ** g.lines
        redraw((x) => x + 1)
      }
    }, 16)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act, level])

  useEffect(() => {
    const keys = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'rotate', KeyW: 'rotate', KeyX: 'rotate', KeyZ: 'rotateLeft', KeyY: 'rotateLeft', ArrowDown: 'down', KeyS: 'down', Space: 'drop' }
    const onDown = (e) => {
      if (e.code === 'KeyP' || e.code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) setPaused(!game.current?.paused)
        return
      }
      if (!keys[e.code]) return
      e.preventDefault()
      if (!e.repeat) startHold(keys[e.code]) // we do the repeating ourselves
    }
    const onUp = (e) => keys[e.code] && stopHold(keys[e.code])
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }, [startHold, stopHold, setPaused])

  // press-and-hold buttons: they react on touch, without a tap's delay
  const hold = (action) => ({
    onPointerDown: (e) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      startHold(action)
    },
    onPointerUp: () => stopHold(action),
    onPointerCancel: () => stopHold(action),
    onContextMenu: (e) => e.preventDefault(),
  })

  // swiping on the board: drag sideways to move, down to speed up, a quick
  // flick down drops the piece, and a tap rotates it
  const swipe = useRef(null)
  const boardTouch = {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse') return
      const cell = e.currentTarget.getBoundingClientRect().width / COLS
      swipe.current = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: performance.now(), cell, moved: false }
    },
    onPointerMove: (e) => {
      const s = swipe.current
      if (!s) return
      while (Math.abs(e.clientX - s.x) >= s.cell) {
        const dir = e.clientX > s.x ? 1 : -1
        act(dir > 0 ? 'right' : 'left')
        s.x += dir * s.cell
        s.moved = true
      }
      while (e.clientY - s.y >= s.cell) {
        act('down')
        s.y += s.cell
        s.moved = true
      }
    },
    onPointerUp: (e) => {
      const s = swipe.current
      swipe.current = null
      if (!s) return
      const dy = e.clientY - s.sy
      const ms = performance.now() - s.at
      if (dy > s.cell * 3 && ms < 220) act('drop')
      else if (!s.moved && ms < 300) act('rotate')
    },
    onPointerCancel: () => (swipe.current = null),
  }

  // endless: hand in the lines (once)
  const collect = () => {
    if (solvedSent.current) return
    solvedSent.current = true
    onSolved({ lines: game.current.lines })
  }

  const g = game.current
  const inLayer = (node) => (focus ? createPortal(<div className="tet-focus">{node}</div>, document.body) : node)
  if (!g) return inLayer(<div className="tet" ref={rootRef} />)
  const active = new Map(cellsOf(g.piece).map(([x, y]) => [`${x},${y}`, g.piece.color]))
  let ghost = g.piece
  while (fits(g.board, { ...ghost, y: ghost.y + 1 })) ghost = { ...ghost, y: ghost.y + 1 }
  const ghostCells = new Set(cellsOf(ghost).map(([x, y]) => `${x},${y}`))

  return inLayer(
    <div className={`tet ${focus ? 'tet--focus' : ''}`} ref={rootRef} style={width ? { width } : undefined}>
      <div className="tet__stats">
        <span>
          {t('Lines')} <strong>{Math.min(g.lines, target)}</strong>
          {!endless && `/${target}`}
        </span>
        <MiniPiece label={t('Next')} piece={g.queued} />
        {endless ? (
          <span className="tet__earned">
            <strong>{euro(g.lines * TETRIS_LINE_REWARD)}</strong>
          </span>
        ) : (
          <span>
            {t('Score')} <strong>{g.score}</strong>
          </span>
        )}
        <button className="tet__pause" onClick={() => setPaused(!g.paused)} aria-label={g.paused ? t('Resume') : t('Pause')} title={g.paused ? t('Resume') : t('Pause')} disabled={g.over || g.won}>
          {g.paused ? '▶' : '⏸'}
        </button>
      </div>
      <div className="tet__board" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }} {...boardTouch}>
        {Array.from({ length: ROWS }, (_, y) =>
          Array.from({ length: COLS }, (_, x) => {
            const key = `${x},${y}`
            const color = active.get(key) || g.board[y][x]
            return (
              <span
                key={key}
                className={`tet__cell ${color ? 'is-filled' : ''} ${!color && ghostCells.has(key) ? 'is-ghost' : ''}`}
                style={color ? { background: color } : undefined}
              />
            )
          }),
        )}
        {g.paused && (
          <div className="tet__overlay tet__overlay--paused">
            <strong>{t('Paused')}</strong>
            <button className="btn btn--primary btn--sm" onClick={() => setPaused(false)}>
              {t('Resume')}
            </button>
            {endless && g.lines > 0 && (
              <button className="btn btn--ghost btn--sm" onClick={collect}>
                {t('Stop and collect {amount}', { amount: euro(g.lines * TETRIS_LINE_REWARD) })}
              </button>
            )}
            {onQuit && !(endless && g.lines > 0) && (
              <button className="btn btn--ghost btn--sm" onClick={onQuit}>
                {t('← All puzzles')}
              </button>
            )}
          </div>
        )}
        {(g.over || g.won) && (
          <div className="tet__overlay">
            <strong>{g.won ? t('You did it! 🎉') : t('Game over')}</strong>
            {endless && g.lines > 0 ? (
              <>
                <span className="tet__overlay-lines">{t(g.lines === 1 ? '{n} line' : '{n} lines', { n: g.lines })}</span>
                <button className="btn btn--primary btn--sm" onClick={collect}>
                  {t('Collect {amount}', { amount: euro(g.lines * TETRIS_LINE_REWARD) })}
                </button>
              </>
            ) : !g.won && (
              <button className="btn btn--primary btn--sm" onClick={newGame}>
                {t('Play again')}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="tet__controls">
        {[
          ['left', 'Move left'],
          ['down', 'Move down'],
          ['right', 'Move right'],
          ['drop', 'Drop'],
          ['rotateLeft', 'Rotate left'],
          ['rotate', 'Rotate right'],
        ].map(([action, label]) => (
          <button key={action} className={`tet__btn tet__btn--${action}`} {...hold(action)} aria-label={t(label)} title={t(label)}>
            <Icon name={action} />
          </button>
        ))}
      </div>
      <p className="puzzle__hint tet__keys">{t('Arrow keys or WASD to move, ↑ or X to rotate (Z for the other way), space to drop, P to pause.')}</p>
    </div>
  )
}
