import { useEffect, useState } from 'react'
import { useT } from '../i18n'

const CHECK_EVERY = 60_000
const filesIn = (text) => [...new Set(text.match(/assets\/index-[\w-]+\.(?:js|css)/g) || [])].sort().join()

// An installed app can stay open in the background for days, and then never
// loads a new version by itself. So whenever you come back to it (and now and
// then while it's open) this compares the files on the server with the ones
// that are running, and offers to refresh. It never refreshes by itself: that
// would throw away a game in progress.
export default function UpdateBar() {
  const { t } = useT()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!import.meta.env.PROD || ready) return
    const running = filesIn([...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((e) => e.src || e.href).join(' '))
    let last = 0
    const check = async () => {
      if (document.hidden || Date.now() - last < CHECK_EVERY) return
      last = Date.now()
      try {
        const res = await fetch('./', { cache: 'no-store' })
        const online = res.ok ? filesIn(await res.text()) : ''
        if (online && running && online !== running) setReady(true)
      } catch {
        // offline: try again later
      }
    }
    check()
    const id = setInterval(check, CHECK_EVERY * 10)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ready])

  if (!ready) return null
  return (
    <div className="install install--update" role="status">
      <span className="install__text">
        <strong>{t('A new version is ready')}</strong>
      </span>
      <button className="btn btn--primary btn--sm" onClick={() => location.reload()}>
        {t('Refresh')}
      </button>
    </div>
  )
}
