
import { Suspense, useEffect, useRef } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from '../../shared/components/navigation/Sidebar'
import GlassRefractionFilter from '../../shared/components/glass/GlassRefractionFilter'

function AppLayout() {
  const shellRef = useRef<HTMLDivElement>(null)

  // Scroll-aware glass: floating navigation gains elevation after scrolling.
  useEffect(() => {
    const onScroll = () => {
      shellRef.current?.classList.toggle('is-scrolled', window.scrollY > 24)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div ref={shellRef} className="app-shell">
      <GlassRefractionFilter />
      <Sidebar />

      {/* Pages render their own single <main>; the shell stays a div so
          landmarks never nest or duplicate (axe landmark rules). */}
      <div className="app-main">
        <Suspense
          fallback={
            <div
              className="glass-panel"
              role="status"
              aria-live="polite"
              style={{ minHeight: '40vh', display: 'grid', placeItems: 'center', padding: 24 }}
            >
              Loading page…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>
    </div>
  )
}

export default AppLayout
