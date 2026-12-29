import { Layers, PersonStanding, RotateCcw, UserRound } from 'lucide-react'
import { useState } from 'react'
import { LAYERS } from '../lib/labels'
import { useProfile } from '../profile'
import { type Preset, useEmergency, useStore } from '../store'

const PRESETS: { id: Preset; label: string; Icon: typeof PersonStanding }[] = [
  { id: 'anterior', label: 'Front', Icon: PersonStanding },
  { id: 'posterior', label: 'Back', Icon: RotateCcw },
]

const tab = 'flex min-h-10 flex-1 items-center justify-center gap-2 rounded-md px-2 text-[13px] transition-colors lg:justify-start'

export function LeftDock() {
  const depth = useStore((s) => s.depth)
  const setDepth = useStore((s) => s.setDepth)
  const setPreset = useStore((s) => s.setPreset)
  const view = useStore((s) => s.view)
  const nearest = Math.round(depth)
  const emergency = useEmergency()
  const name = useProfile((s) => s.profile?.name)
  // Phones have no room for the layers, so they open on request.
  const [layers, setLayers] = useState(false)

  return (
    <nav
      aria-label="View of the body"
      className="glass pointer-events-auto flex flex-col p-1 lg:absolute lg:top-4 lg:left-4 lg:w-48 lg:p-3.5"
    >
      <h1 className="hidden text-[15px] font-semibold lg:block">BioScope 3D</h1>
      <p className="mt-1 hidden text-[13px] leading-snug text-soft lg:block">Get ready for a doctor’s visit.</p>

      <div className="flex lg:mt-4 lg:flex-col lg:border-t lg:border-hairline lg:pt-3">
        {PRESETS.map(({ id, label, Icon }) => {
          const active = view.kind === 'preset' && view.id === id
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setPreset(id)}
              className={`${tab} ${active ? 'bg-signal/15 text-[#fffaf0]' : 'text-soft hover:text-ink'}`}
            >
              <Icon className="size-4 shrink-0" aria-hidden /> {label}
            </button>
          )
        })}
        <button
          type="button"
          aria-expanded={layers}
          aria-controls="layers"
          onClick={() => setLayers(!layers)}
          className={`${tab} text-soft hover:text-ink lg:hidden`}
        >
          <Layers className="size-4 shrink-0" aria-hidden /> Inside
        </button>
        <button
          type="button"
          disabled={emergency}
          aria-label={name ? `Health profile of ${name}` : 'Health profile'}
          onClick={() => void useProfile.getState().open()}
          className={`${tab} text-soft hover:text-ink disabled:opacity-50 lg:order-last`}
        >
          <UserRound className="size-4 shrink-0" aria-hidden />
          <span className="lg:hidden">Profile</span>
          <span className="hidden min-w-0 truncate lg:inline">{name ?? 'Health profile'}</span>
        </button>
      </div>

      <div id="layers" className={`${layers ? '' : 'max-lg:hidden'} mt-1 border-t border-hairline pt-1 lg:mt-3 lg:pt-3`}>
        <h2 className="hidden text-[13px] font-medium lg:block">Look inside</h2>
        <div className="flex gap-3 lg:mt-2">
          <input
            type="range"
            className="depth-slider hidden h-40 lg:block"
            min={0}
            max={3}
            step={0.01}
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            aria-label="Look inside the body"
            aria-orientation="vertical"
            aria-valuetext={LAYERS[nearest].label}
          />
          <div className="flex w-full lg:h-40 lg:flex-col lg:justify-between">
            {LAYERS.map((layer, i) => (
              <button
                key={layer.id}
                type="button"
                aria-pressed={nearest === i}
                onClick={() => setDepth(i)}
                className={`min-h-10 flex-1 rounded-md px-2 text-[13px] transition-colors lg:min-h-8 lg:flex-none lg:text-left ${
                  nearest === i ? 'bg-signal/15 text-[#fffaf0]' : 'text-soft hover:text-ink'
                }`}
              >
                <span className="lg:hidden">{layer.short}</span>
                <span className="hidden lg:inline">{layer.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </nav>
  )
}
