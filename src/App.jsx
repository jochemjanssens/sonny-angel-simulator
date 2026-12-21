import { useCallback, useEffect, useRef, useState } from 'react'
import Header from './components/Header'
import { SeriesDetail, SeriesGrid } from './components/CollectionsView'
import ShelfView from './components/ShelfView'
import ProfileView from './components/ProfileView'
import MarketView from './components/MarketView'
import PuzzlesView from './components/puzzles/PuzzlesView'
import RaceView from './components/race/RaceView'
import BlindBoxOpener from './components/BlindBoxOpener'
import FigureModal from './components/FigureModal'
import LuckyWheel from './components/LuckyWheel'
import WeeklyPrizes from './components/WeeklyPrizes'
import { LoginScreen, SetupNeeded, UsernameScreen } from './components/AuthScreens'
import { DAILY_ALLOWANCE, FIGURES, FIGURE_BY_ID, SERIES_BY_ID, euro } from './data/collections'
import MultiBoxOpener from './components/MultiBoxOpener'
import { BRAND } from './brand'

// The Smiski and Turbo Minis simulators tell the server which figures to use (Sonny Angel is the default).
const BRAND_ARGS = BRAND === 'sonny' ? {} : { p_brand: BRAND }
import { rpc, supabase } from './lib/supabase'
import { readLocalSave } from './lib/localSave'
import { useOnlineGame, utcTodayKey } from './hooks/useOnlineGame'
import AdventView, { adventVisible, readyDoors, useAdventDoors } from './components/AdventView'
import { useMarket } from './hooks/useMarket'
import { useT } from './i18n'

export default function App() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!supabase) return <SetupNeeded />
  if (session === undefined) return <Boot />
  if (!session) return <LoginScreen />
  return <Game key={session.user.id} userId={session.user.id} />
}

function Boot() {
  const { t } = useT()
  return <div className="boot">{t('Loading…')}</div>
}

function Game({ userId }) {
  const { t } = useT()
  const game = useOnlineGame(userId)
  const market = useMarket(userId)
  const [tab, setTab] = useState('collections')
  const [profileId, setProfileId] = useState(null)
  const [profileFrom, setProfileFrom] = useState('market')
  const [seriesId, setSeriesId] = useState(null)
  const [opening, setOpening] = useState(null)
  // While a box is being opened, the screens behind it keep showing the shelf as
  // it was before (the live update can arrive before the animation starts), so
  // the new figure can't be spotted before its reveal.
  const [frozen, setFrozen] = useState(null)
  const revealed = useCallback(() => setFrozen(null), [])
  const advent = useAdventDoors(userId)
  const [figureId, setFigureId] = useState(null)
  const [toast, setToast] = useState(null)
  const [localSave] = useState(readLocalSave)
  const [gift, setGift] = useState(null)
  const [wheelOpen, setWheelOpen] = useState(false)
  const giftAsked = useRef(false)
  const [prizes, setPrizes] = useState(null)
  const [xmasSpins, setXmasSpins] = useState(null)
  const prizesAsked = useRef(false)

  const notify = useCallback((msg) => {
    const id = Date.now()
    setToast({ msg, id })
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 3200)
  }, [])

  // Runs a database action, then refreshes everything; returns true on success.
  const act = useCallback(
    async (fn, args, successMsg) => {
      try {
        await rpc(fn, args)
        if (successMsg) notify(successMsg)
        await Promise.all([game.refresh(), market.refresh()])
        return true
      } catch (err) {
        notify(t(err.message))
        return false
      }
    },
    [game, market, notify, t],
  )

  // One-time welcome gift: claimed on the first login once a username is set.
  const needsGift = game.state?.username && !game.state.welcomeBonus
  useEffect(() => {
    if (!needsGift || giftAsked.current) return
    giftAsked.current = true
    rpc('claim_welcome_bonus')
      .then((amount) => {
        if (amount) setGift(Number(amount))
        game.refresh()
      })
      .catch(() => {})
  }, [needsGift, game])

  // Last week's highscore prizes: the server settles the weeks when the site
  // opens and returns the free spins this player hasn't been shown yet.
  const hasUsername = !!game.state?.username
  useEffect(() => {
    if (!hasUsername || prizesAsked.current) return
    prizesAsked.current = true
    rpc('weekly_prizes')
      .then((list) => {
        if (list?.length) {
          setPrizes(list)
          game.refresh()
        }
      })
      .catch(() => {})
  }, [hasUsername, game])

  const state = game.state
  if (!state) return <div className="boot">{game.error ? t("Couldn't load your game: {error}", { error: game.error }) : t('Loading your shelf…')}</div>
  if (!state.username) {
    return <UsernameScreen localSave={localSave} canImport={!state.imported && state.stats.opened === 0} onDone={game.refresh} />
  }

  const buy = async (series) => {
    if (state.wallet < series.price) return notify(t('Not enough budget for this box.'))
    setFrozen({ inventory: state.inventory, firstSeen: state.firstSeen })
    try {
      const data = await rpc('open_box', { p_series: series.id })
      const row = Array.isArray(data) ? data[0] : data
      setOpening({ seriesId: series.id, figureId: row.fig_id, isNew: row.is_new, key: Date.now() })
      game.refresh()
    } catch (err) {
      setFrozen(null)
      notify(t(err.message))
    }
  }

  // a door of the advent calendar: a free blind box of the advent series
  const openDoor = async (day) => {
    setFrozen({ inventory: state.inventory, firstSeen: state.firstSeen })
    try {
      const row = await rpc('open_advent_door', { p_day: day })
      if (row.bonus_spins) {
        // the Christmas door when you opened every door: free spins, no box
        setFrozen(null)
        setXmasSpins(row.bonus_spins)
        game.refresh()
        advent.reload()
        return
      }
      setOpening({ seriesId: 'advent', figureId: row.fig_id, isNew: row.is_new, key: Date.now() })
      game.refresh()
      advent.reload()
    } catch (err) {
      setFrozen(null)
      notify(t(err.message))
    }
  }

  const buyMany = async (series, count = 10) => {
    if (state.wallet < series.price * count) return notify(t('Not enough budget for these boxes'))
    setFrozen({ inventory: state.inventory, firstSeen: state.firstSeen })
    try {
      const results = await rpc('open_boxes', { p_series: series.id, p_count: count })
      setOpening({ seriesId: series.id, results, key: Date.now() })
      game.refresh()
    } catch (err) {
      setFrozen(null)
      notify(t(err.message))
    }
  }

  // what the shelf, collections and market screens show
  const inventory = frozen?.inventory ?? state.inventory
  const firstSeen = frozen?.firstSeen ?? state.firstSeen

  const claim = () => act('claim_daily', {}, t('+{amount} daily allowance added!', { amount: euro(DAILY_ALLOWANCE) }))

  const list = async (id, price) => {
    if (!price) return
    const ok = await act('create_listing', { p_fig: id, p_price: price }, t('{name} is on the market for {price}', { name: FIGURE_BY_ID[id].name, price: euro(price) }))
    if (ok && (state.inventory[id] || 0) <= 1) setFigureId(null)
  }

  const sellToBank = async (id) => {
    const fig = FIGURE_BY_ID[id]
    const ok = await act('sell_to_bank', { p_fig: id }, t('Sold {name} to the bank', { name: fig.name }))
    if (ok && (state.inventory[id] || 0) <= 1) setFigureId(null)
  }

  const sellDuplicates = ({ n, amount }) =>
    act('sell_duplicates_to_bank', BRAND_ARGS, t('Sold {n} duplicates to the bank for {amount}', { n, amount: euro(amount) }))

  // Opens a player's profile; "back" returns to where you came from.
  const openProfile = (id) => {
    setProfileFrom(tab === 'profile' ? profileFrom : tab)
    setProfileId(id)
    setTab('profile')
    window.scrollTo(0, 0)
  }

  const ownedUnique = FIGURES.filter((f) => !f.secret && inventory[f.id]).length
  const totalUnique = FIGURES.filter((f) => !f.secret).length
  const series = seriesId && SERIES_BY_ID[seriesId]

  return (
    <div className="app">
      <Header
        tab={tab}
        setTab={(t) => {
          setTab(t)
          setSeriesId(null)
        }}
        wallet={state.wallet}
        canClaim={state.lastClaim !== utcTodayKey()}
        onClaim={claim}
        canSpin={state.lastSpin !== utcTodayKey() || state.bonusSpins > 0}
        bonusSpins={state.bonusSpins}
        onWheel={() => setWheelOpen(true)}
        ownedUnique={ownedUnique}
        totalUnique={totalUnique}
        marketBadge={market.actionCount}
        showAdvent={adventVisible()}
        adventReady={readyDoors(advent.doors)}
        username={state.username}
        onLogout={() => supabase.auth.signOut()}
        onProfile={() => openProfile(userId)}
      />

      <main className="main">
        {tab === 'collections' &&
          (series ? (
            <SeriesDetail
              series={series}
              inventory={inventory}
              seen={firstSeen}
              listed={market.listedFigureIds}
              wallet={state.wallet}
              onBack={() => setSeriesId(null)}
              onBuy={() => buy(series)}
              onBuyMany={() => buyMany(series)}
              onFigure={setFigureId}
              onAdvent={adventVisible() ? () => { setSeriesId(null); setTab('advent') } : undefined}
            />
          ) : (
            <SeriesGrid inventory={inventory} onSelect={setSeriesId} />
          ))}
        {tab === 'shelf' && (
          <ShelfView
            inventory={inventory}
            stats={state.stats}
            onFigure={setFigureId}
            onGoShop={() => setTab('collections')}
            onGoMarket={() => setTab('market')}
            onSellDupes={sellDuplicates}
          />
        )}
        {tab === 'market' && <MarketView market={market} wallet={state.wallet} inventory={inventory} act={act} onProfile={openProfile} />}
        {tab === 'profile' && profileId && (
          <ProfileView
            key={profileId}
            userId={profileId}
            meId={userId}
            myInventory={inventory}
            listings={market.active}
            onBack={() => setTab(profileFrom)}
            onGoMarket={() => setTab('market')}
            onSellDupes={sellDuplicates}
          />
        )}
        {tab === 'advent' && <AdventView doors={advent.doors} inventory={inventory} onOpen={openDoor} />}
        {tab === 'puzzles' && <PuzzlesView userId={userId} notify={notify} onEarned={game.refresh} onProfile={openProfile} />}
        {tab === 'race' && (
          <RaceView userId={userId} inventory={inventory} wallet={state.wallet} notify={notify} onChanged={game.refresh} onProfile={openProfile} />
        )}
      </main>

      <footer className="footer">
        {t('A fan-made simulator for fun · Not affiliated with Sonny Angel or Dreams Inc. · Values are approximate resale prices')}
      </footer>

      {opening?.results && (
        <MultiBoxOpener
          key={opening.key}
          series={SERIES_BY_ID[opening.seriesId]}
          results={opening.results}
          canAffordAgain={state.wallet >= SERIES_BY_ID[opening.seriesId].price * opening.results.length}
          onAgain={() => buyMany(SERIES_BY_ID[opening.seriesId], opening.results.length)}
          onReveal={revealed}
          onClose={() => {
            setOpening(null)
            setFrozen(null)
          }}
        />
      )}

      {opening && !opening.results && (
        <BlindBoxOpener
          key={opening.key}
          series={SERIES_BY_ID[opening.seriesId]}
          figure={FIGURE_BY_ID[opening.figureId]}
          isNew={opening.isNew}
          canAffordAnother={state.wallet >= SERIES_BY_ID[opening.seriesId].price}
          onAgain={SERIES_BY_ID[opening.seriesId].advent ? undefined : () => buy(SERIES_BY_ID[opening.seriesId])}
          onReveal={() => setFrozen(null)}
          onClose={() => {
            setOpening(null)
            setFrozen(null)
          }}
        />
      )}

      {figureId && (
        <FigureModal
          figure={FIGURE_BY_ID[figureId]}
          count={state.inventory[figureId] || 0}
          onList={(price) => list(figureId, price)}
          onBank={() => sellToBank(figureId)}
          onClose={() => setFigureId(null)}
        />
      )}

      {wheelOpen && (
        <LuckyWheel
          dailySpin={state.lastSpin !== utcTodayKey()}
          bonusSpins={state.bonusSpins}
          onSpin={async () => {
            try {
              return await rpc('spin_wheel', BRAND_ARGS)
            } catch (err) {
              notify(t(err.message))
              return null
            }
          }}
          onDone={game.refresh}
          onClose={() => setWheelOpen(false)}
        />
      )}

      {prizes && !gift && (
        <WeeklyPrizes
          prizes={prizes}
          onWheel={() => {
            setPrizes(null)
            setWheelOpen(true)
          }}
          onClose={() => setPrizes(null)}
        />
      )}

      {xmasSpins && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setXmasSpins(null)}>
          <div className="modal__card gift" onClick={(e) => e.stopPropagation()}>
            <span className="gift__icon" aria-hidden>
              🎄
            </span>
            <h2>{t('Merry Christmas! 🎅')}</h2>
            <p>{t("You didn't miss a single door, so the Christmas door holds {n} free wheel spins!", { n: xmasSpins })}</p>
            <div className="prizes__actions">
              <button
                className="btn btn--primary"
                onClick={() => {
                  setXmasSpins(null)
                  setWheelOpen(true)
                }}
              >
                {t('Spin the wheel!')}
              </button>
              <button className="btn btn--ghost" onClick={() => setXmasSpins(null)}>
                {t('Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {gift && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setGift(null)}>
          <div className="modal__card gift" onClick={(e) => e.stopPropagation()}>
            <span className="gift__icon" aria-hidden>
              🎁
            </span>
            <h2>{t('Welcome gift!')}</h2>
            <p>
              {t('{amount} has been added to your budget. Have fun unboxing and trading!', { amount: euro(gift) })}
            </p>
            <button className="btn btn--primary" onClick={() => setGift(null)}>
              {t('Thanks!')}
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" key={toast.id} role="status">
          {toast.msg}
        </div>
      )}
    </div>
  )
}
