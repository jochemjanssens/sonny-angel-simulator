import { useCallback, useEffect, useState } from 'react'
import WordSearchGame from './WordSearchGame'
import BinaryGame from './BinaryGame'
import SwedishGame from './SwedishGame'
import MemoryGame from './MemoryGame'
import DifferencesGame from './DifferencesGame'
import TetrisGame from './TetrisGame'
import ColoringGame from './ColoringGame'
import TablesGame from './TablesGame'
import TablesHighscores from './TablesHighscores'
import { deviceOf } from '../../lib/device'
import { WORD_CATEGORIES, CATEGORY_BY_ID, SWEDISH_WORDS } from '../../puzzles/words.js'
import { makeWordSearch } from '../../puzzles/wordsearch.js'
import { makeBinary, binarySize } from '../../puzzles/binary.js'
import { makeSwedish } from '../../puzzles/swedish.js'
import { makeMemory, MEMORY_SIZES } from '../../puzzles/memory.js'
import { makeDifferences, DIFF_SIZES } from '../../puzzles/differences.js'
import { TETRIS_LINE_REWARD, TETRIS_TARGETS } from '../../puzzles/tetris.js'
import { coloringName, makeColoringPage } from '../../puzzles/coloring.js'
import { makeTables, TABLES_SECONDS, TABLES_SIZES, tablesScore } from '../../puzzles/tables.js'
import { PUZZLE_REWARDS, euro } from '../../data/collections'
import { rpc, supabase } from '../../lib/supabase'
import { useT } from '../../i18n'

import { BRAND } from '../../brand'

// the colouring pages are drawn with Sonny Angels, so the other brands skip them
const ALL_KINDS = [
  { id: 'wordsearch', name: 'Word search', icon: '🔎', text: 'Find the hidden Dutch words in the letter grid.', words: true },
  { id: 'swedish', name: 'Swedish puzzle', icon: '✏️', text: 'An arrow-word crossword with Dutch clues.', words: false },
  { id: 'binary', name: 'Binary puzzle', icon: '🔢', text: 'Fill the grid with 0s and 1s by the rules.', words: false },
  { id: 'memory', name: 'Memory', icon: '🃏', text: 'Turn over the cards and find the pairs.', words: false },
  { id: 'differences', name: 'Spot the difference', icon: '🔍', text: 'Find what changed between two shelves.', words: false },
  { id: 'tetris', name: 'Tetris', icon: '🧱', text: 'Stack the blocks and clear the lines.', words: false },
  { id: 'coloring', name: 'Colouring page', icon: '🖍️', text: 'Colour in a Sonny Angel picture.', words: false },
  { id: 'tables', name: 'Times table champion', icon: '✖️', text: 'Solve as many times tables as you can in one minute.', words: false },
]
const KINDS = ALL_KINDS.filter((k) => !(BRAND !== 'sonny' && k.id === 'coloring'))
const SIZE_LABEL = { small: 'Small', medium: 'Medium', large: 'Large', endless: 'Endless' }
// Tetris also has an endless mode, paid per line
const sizesOf = (kind) => (kind === 'tetris' ? [...Object.keys(PUZZLE_REWARDS), 'endless'] : Object.keys(PUZZLE_REWARDS))
const STATIC_GRID = {
  wordsearch: { small: '8×8', medium: '11×11', large: '14×14' },
  swedish: { small: '7×7', medium: '9×9', large: '11×11' },
}
const gridLabel = (t, kind, size, level = 0) => {
  if (kind === 'binary') return `${binarySize(size, level)}×${binarySize(size, level)}`
  if (kind === 'tables') return t(TABLES_SIZES[size].label)
  if (kind === 'memory') return t('{n} pairs', { n: MEMORY_SIZES[size].pairs })
  if (kind === 'differences') return t('{n} differences', { n: DIFF_SIZES[size].diffs })
  if (kind === 'tetris') return size === 'endless' ? t('Until game over') : t('{n} lines', { n: TETRIS_TARGETS[size] })
  if (kind === 'coloring') return t(coloringName(size))
  return STATIC_GRID[kind][size]
}

// Times tables pay per point and endless Tetris per line, instead of a fixed amount.
const rewardLabel = (t, kind, size) =>
  kind === 'tables'
    ? t('{amount} per sum', { amount: euro(TABLES_SIZES[size].reward) })
    : size === 'endless'
      ? t('{amount} per line', { amount: euro(TETRIS_LINE_REWARD) })
      : euro(PUZZLE_REWARDS[size])

// level: puzzles of this kind and size solved today (0 = the first one). Each one makes the
// next harder; the count resets at midnight UTC.
function build(kind, category, size, seed, level) {
  if (kind === 'wordsearch') return makeWordSearch(CATEGORY_BY_ID[category], size, seed, level)
  if (kind === 'swedish') return makeSwedish(SWEDISH_WORDS, size, seed, level)
  if (kind === 'memory') return makeMemory(size, seed, level)
  if (kind === 'differences') return makeDifferences(size, seed, level)
  if (kind === 'tetris') return size === 'endless' ? { endless: true, seed, level: 0 } : { target: TETRIS_TARGETS[size], seed, level }
  if (kind === 'coloring') return { page: makeColoringPage(size, seed, level), minColors: 4, byNumber: level > 0 }
  if (kind === 'tables') return makeTables(size, seed, level)
  return makeBinary(size, seed, level)
}

export default function PuzzlesView({ userId, notify, onEarned, onProfile }) {
  const [kind, setKind] = useState('wordsearch')
  const { t, lang } = useT()
  const catName = (c) => (lang === 'nl' ? c.name : c.en)
  const [category, setCategory] = useState(WORD_CATEGORIES[0].id)
  const [size, setSize] = useState('small')
  const endless = size === 'endless'
  const [session, setSession] = useState(null) // { id, kind, category, size, puzzle, startedAt }
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  // puzzles solved today per game and size, e.g. { 'tetris:small': 3 }
  const [solvedToday, setSolvedToday] = useState({})
  const [, tick] = useState(0)
  const today = Object.values(solvedToday).reduce((a, n) => a + n, 0)
  const levelOf = (k, s) => solvedToday[`${k}:${s}`] || 0

  const loadToday = useCallback(async () => {
    const start = new Date().toISOString().slice(0, 10) + 'T00:00:00Z'
    const { data } = await supabase
      .from('puzzle_sessions')
      .select('kind, size')
      .eq('user_id', userId)
      .gte('finished_at', start)
      .limit(5000)
    const counts = {}
    for (const r of data || []) counts[`${r.kind}:${r.size}`] = (counts[`${r.kind}:${r.size}`] || 0) + 1
    setSolvedToday(counts)
  }, [userId])

  useEffect(() => {
    loadToday()
  }, [loadToday])

  // refresh the timer every second while playing
  useEffect(() => {
    if (!session || result) return
    const t = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [session, result])

  const start = async () => {
    setBusy(true)
    try {
      const id = await rpc('start_puzzle', { p_kind: kind, p_size: size })
      const level = levelOf(kind, size)
      setSession({ id, kind, category, size, level, puzzle: build(kind, category, size, id, level), startedAt: Date.now() })
      setResult(null)
    } catch (err) {
      notify(err.message)
    }
    setBusy(false)
  }

  const paid = (amount, tally) => {
    setResult({ amount, tally })
    // the next puzzle of this game and size is one level harder straight away
    const key = `${session.kind}:${session.size}`
    setSolvedToday((c) => ({ ...c, [key]: (c[key] || 0) + 1 }))
    notify(t('Puzzle solved! +{amount}', { amount: euro(amount) }))
    onEarned()
    loadToday()
  }

  // Claims the reward, retrying when the request doesn't get through (e.g. the
  // phone paused the page or the connection dropped). The puzzle stays unpaid on
  // the server until a claim succeeds, so the player never loses the reward.
  // tally: { correct, wrong } for times tables
  const claimReward = async (tally, attempt = 0) => {
    setResult({ claiming: true, tally })
    try {
      await supabase.auth.getSession() // refreshes the login if it expired while the phone slept
      const pay =
        session.kind === 'tables'
          ? await rpc('finish_tables', { p_session: session.id, p_correct: tally.correct, p_wrong: tally.wrong })
          : session.size === 'endless'
            ? await rpc('finish_tetris', { p_session: session.id, p_lines: tally.lines, p_device: deviceOf() }).catch((err) =>
                // the server doesn't know about devices yet (SQL 041 not run): pay without it
                /p_device|could not find the function/i.test(err.message) ? rpc('finish_tetris', { p_session: session.id, p_lines: tally.lines }) : Promise.reject(err),
              )
            : await rpc('finish_puzzle', { p_session: session.id })
      paid(Number(pay), tally)
    } catch (err) {
      if (/already paid/i.test(err.message)) {
        // an earlier try reached the server but its answer got lost: it was paid
        const { data } = await supabase.from('puzzle_sessions').select('reward').eq('id', session.id).maybeSingle()
        const expected =
          session.kind === 'tables'
            ? tablesScore(tally.correct, tally.wrong) * TABLES_SIZES[session.size].reward
            : session.size === 'endless'
              ? tally.lines * TETRIS_LINE_REWARD
              : PUZZLE_REWARDS[session.size]
        return paid(Number(data?.reward ?? expected), tally)
      }
      const network = /load failed|failed to fetch|networkerror|network request failed/i.test(err.message)
      if (network && attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt))
        return claimReward(tally, attempt + 1)
      }
      setResult(
        network
          ? { error: t("Couldn't reach the server to pay your reward. Check your connection and try again — your puzzle is saved."), retry: true, tally }
          : { error: t(err.message) },
      )
    }
  }
  const solved = (tally) => claimReward(tally)

  if (session) {
    const k = KINDS.find((x) => x.id === session.kind)
    const secs = Math.floor((Date.now() - session.startedAt) / 1000)
    return (
      <section className="puzzle">
        <div className="puzzle__head">
          <button className="link-back" onClick={() => setSession(null)}>
            {t('← All puzzles')}
          </button>
          <h1>
            {k.icon} {t(k.name)}
          </h1>
          <p className="puzzle__meta">
            {k.words && <span>{catName(CATEGORY_BY_ID[session.category])}</span>}
            <span>
              {t(SIZE_LABEL[session.size])} · {gridLabel(t, session.kind, session.size, session.level)}
            </span>
            <span className="puzzle__reward">{rewardLabel(t, session.kind, session.size)}</span>
            {session.size !== 'endless' && <span className="puzzle__level">{t('Level {n}', { n: session.level + 1 })}</span>}
            {!result && session.kind !== 'tables' && (
              <span className="puzzle__time">
                {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
              </span>
            )}
          </p>
        </div>

        {result?.claiming ? (
          <div className="puzzle__done">
            <span className="puzzle__done-icon">⏳</span>
            <h2>{t('Solved! Collecting your reward…')}</h2>
          </div>
        ) : result?.retry ? (
          <div className="puzzle__done is-error">
            <span className="puzzle__done-icon">📡</span>
            <h2>{t('Your reward is waiting')}</h2>
            <p>{result.error}</p>
            <div className="modal__actions">
              <button className="btn btn--primary" onClick={() => claimReward(result.tally)}>
                {t('Try again')}
              </button>
            </div>
          </div>
        ) : result ? (
          <div className={`puzzle__done ${result.error ? 'is-error' : ''}`}>
            <span className="puzzle__done-icon">{result.error ? '🙈' : '🎉'}</span>
            <h2>{result.error ? t('No reward this time') : t('You earned {amount}!', { amount: euro(result.amount) })}</h2>
            <p>
              {session.kind === 'tables' && !result.error && t('{correct} right and {wrong} wrong in {s} seconds: {n} points. ', { correct: result.tally.correct, wrong: result.tally.wrong, n: tablesScore(result.tally.correct, result.tally.wrong), s: TABLES_SECONDS })}
              {session.size === 'endless' && !result.error && t(result.tally.lines === 1 ? '{n} line cleared. ' : '{n} lines cleared. ', { n: result.tally.lines })}
              {result.error || t('The money is in your budget. Up for another one?')}
            </p>
            {(session.kind === 'tables' || session.size === 'endless') && !result.error && <TablesHighscores userId={userId} size={session.size} refreshKey={session.id} onProfile={onProfile} />}
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setSession(null)}>
                {t('Choose another')}
              </button>
              <button className="btn btn--primary" onClick={start} disabled={busy}>
                {t('Same again')}
              </button>
            </div>
          </div>
        ) : session.kind === 'wordsearch' ? (
          <WordSearchGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        ) : session.kind === 'swedish' ? (
          <SwedishGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        ) : session.kind === 'memory' ? (
          <MemoryGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        ) : session.kind === 'differences' ? (
          <DifferencesGame key={session.id} puzzle={session.puzzle} onSolved={solved} onRetry={start} />
        ) : session.kind === 'tetris' ? (
          <TetrisGame key={session.id} puzzle={session.puzzle} onSolved={solved} onQuit={() => setSession(null)} />
        ) : session.kind === 'tables' ? (
          <TablesGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        ) : session.kind === 'coloring' ? (
          <ColoringGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        ) : (
          <BinaryGame key={session.id} puzzle={session.puzzle} onSolved={solved} />
        )}
      </section>
    )
  }

  // 'endless' only exists for Tetris: other games go back to small
  const pickKind = (k) => {
    setKind(k)
    if (!sizesOf(k).includes(size)) setSize('small')
  }

  const current = KINDS.find((x) => x.id === kind)
  return (
    <section className="puzzles">
      <div className="hero">
        <div>
          <h1 className="hero__title">{t('Puzzle for pocket money')}</h1>
          <p className="hero__text">
            {t('Solve a puzzle to earn money for blind boxes: {small} for small, {medium} for medium and {large} for large.', { small: euro(PUZZLE_REWARDS.small), medium: euro(PUZZLE_REWARDS.medium), large: euro(PUZZLE_REWARDS.large) })}{' '}
            {t(today === 1 ? "You've solved {n} puzzle today." : "You've solved {n} puzzles today.", { n: today })}
          </p>
          <p className="puzzles__level">
            {t('Every game and size has its own level: each one you solve today makes the next one of the same kind harder. Back to level 1 at midnight (UTC).')}
          </p>
        </div>
      </div>

      <h2 className="section-title">{t('1. Pick a puzzle')}</h2>
      <div className="choice-grid">
        {KINDS.map((k) => (
          <button key={k.id} className={`choice ${kind === k.id ? 'is-active' : ''}`} onClick={() => pickKind(k.id)}>
            <span className="choice__icon">{k.icon}</span>
            <strong>{t(k.name)}</strong>
            <span>{t(k.text)}</span>
          </button>
        ))}
      </div>

      {current.words && (
        <>
          <h2 className="section-title">{t('2. Pick a category')}</h2>
          <div className="chips">
            {WORD_CATEGORIES.map((c) => (
              <button key={c.id} className={`chip ${category === c.id ? 'is-active' : ''}`} onClick={() => setCategory(c.id)}>
                {c.icon} {catName(c)}
              </button>
            ))}
          </div>
        </>
      )}

      <h2 className="section-title">{current.words ? '3' : '2'}. {t('Pick a size')}</h2>
      <div className="choice-grid choice-grid--sizes">
        {sizesOf(kind).map((s) => (
          <button key={s} className={`choice ${size === s ? 'is-active' : ''}`} onClick={() => setSize(s)}>
            <strong>{t(SIZE_LABEL[s])}</strong>
            <span>{gridLabel(t, kind, s, levelOf(kind, s))}</span>
            <span className="choice__reward">{rewardLabel(t, kind, s)}</span>
            {s !== 'endless' && <span className="choice__level">{t('Level {n}', { n: levelOf(kind, s) + 1 })}</span>}
          </button>
        ))}
      </div>

      {(kind === 'tables' || (kind === 'tetris' && endless)) && <TablesHighscores userId={userId} size={size} refreshKey={today} onProfile={onProfile} />}

      <div className="puzzles__start">
        <button className="btn btn--primary btn--lg" onClick={start} disabled={busy}>
          {kind === 'tables'
            ? t('Start · {amount} per sum', { amount: euro(TABLES_SIZES[size].reward) })
            : endless
              ? t('Start · {amount} per line', { amount: euro(TETRIS_LINE_REWARD) })
              : t('Start puzzle · earn {amount}', { amount: euro(PUZZLE_REWARDS[size]) })}
        </button>
      </div>
    </section>
  )
}
