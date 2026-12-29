import { useEffect } from 'react'
import { AlertBanner } from './components/AlertBanner'
import { BodyScannerCanvas } from './components/BodyScannerCanvas'
import { BottomBar } from './components/BottomBar'
import { BriefModal } from './components/BriefModal'
import { InspectorPanel } from './components/InspectorPanel'
import { LeftDock } from './components/LeftDock'
import { ProfileScreen } from './components/profile/ProfileScreen'
import { useProfile, watchIdle } from './profile'
import { useEmergency, useStore } from './store'

export function App() {
  const loadGraph = useStore((s) => s.loadGraph)
  const briefOpen = useStore((s) => s.briefOpen)
  const level = useStore((s) => s.analysis?.triage.level)

  // An emergency always takes the screen back from the profile.
  const open = useProfile((s) => s.view)
  const profileView = useEmergency() ? null : open

  useEffect(watchIdle, [])
  useEffect(() => {
    void loadGraph()
  }, [loadGraph])

  return (
    <div className="relative h-dvh w-screen overflow-hidden" data-level={level}>
      <BodyScannerCanvas />
      {level === 'emergency' && <div className="alert-frame" />}

      {profileView && <ProfileScreen view={profileView} />}

      {/* Phones stack the panels; from 1024 px they float around the body. */}
      <div
        hidden={profileView !== null}
        className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between gap-2 p-2 lg:block lg:p-0"
      >
        <div className="flex flex-col gap-2 lg:contents">
          <LeftDock />
          <AlertBanner />
        </div>
        <div className="flex min-h-0 flex-col gap-2 lg:contents">
          <InspectorPanel />
          <BottomBar />
        </div>
      </div>

      {briefOpen && <BriefModal />}
    </div>
  )
}
