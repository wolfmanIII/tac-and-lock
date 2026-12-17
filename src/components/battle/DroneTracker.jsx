import { useBattleStore } from '../../store/battleStore.js'
import { useUIStore } from '../../store/uiStore.js'
import { WEAPONS } from '../../data/weapons.js'
import { RANGE_BANDS, getDroneLightspeedLagDm } from '../../data/rangeBands.js'
import { isDogfightRange } from '../../utils/rangeBands.js'
import { isDroneActive } from '../../utils/drones.js'

const BAND_LABEL = Object.fromEntries(RANGE_BANDS.map((b) => [b.id, b.label]))
const bandLabel  = (id) => BAND_LABEL[id] ?? id

/** Endurance rounds left before the drone goes inert. // 2300AD B3 p.61 */
const enduranceLeft = (d) => Math.max(0, (d.enduranceRounds ?? 0) - (d.roundsElapsed ?? 0))

/** Remaining-endurance + lightspeed-lag badges shared by in-flight and in-range drones. // 2300AD B3 p.55 */
function DroneBadges({ drone }) {
  const lag = getDroneLightspeedLagDm(drone.ownerBand)
  return (
    <>
      <span className="text-gunmetal-500" title="Endurance rounds remaining">{enduranceLeft(drone)}R</span>
      {lag !== 0 && (
        <span className="text-violet-300" title={`Lightspeed lag: owner at ${bandLabel(drone.ownerBand)}`}>
          LAG {lag}
        </span>
      )}
    </>
  )
}

/** Displays individually tracked drones/missiles in flight. // 2300AD B3 p.61 */
export function DroneTracker() {
  const drones       = useBattleStore((s) => s.drones)
  const ships        = useBattleStore((s) => s.ships)
  const openModal    = useUIStore((s) => s.openModal)

  const shipName = (id) => ships.find((s) => s.id === id)?.profile?.name ?? id

  const active   = drones.filter(isDroneActive)
  const inFlight = active.filter((d) => !isDogfightRange(d.currentBand))
  const inRange  = active.filter((d) => isDogfightRange(d.currentBand))

  if (active.length === 0) return null

  return (
    <div>
      <h2 className="font-display text-xs tracking-widest mb-3 pb-1.5 border-b text-amber-400 border-amber-400/30">
        DRONES / MISSILES IN FLIGHT
      </h2>
      <div className="flex flex-wrap gap-2 mb-2">
        {inFlight.map((d) => (
          <div key={d.id} className="flex items-center gap-1.5 text-xs font-mono bg-gunmetal-900 border border-amber-900/50 rounded px-2 py-0.5">
            <span className="text-amber-400">🚀</span>
            <span className="text-gunmetal-300">{WEAPONS[d.weaponId]?.name ?? d.weaponId}</span>
            <span className="text-gunmetal-400">{shipName(d.ownerId)} → {shipName(d.targetId)}</span>
            <span className="text-amber-300 font-bold">{bandLabel(d.currentBand)}</span>
            <DroneBadges drone={d} />
            {WEAPONS[d.weaponId]?.magazine > 1 && (
              <span className="text-gunmetal-500">{d.shotsRemaining}/{WEAPONS[d.weaponId].magazine}</span>
            )}
          </div>
        ))}
        {inRange.map((d) => (
          <button
            key={d.id}
            className="flex items-center gap-1.5 text-xs font-mono bg-red-950 border border-red-600 rounded px-2 py-0.5 hover:bg-red-900 transition-colors animate-pulse motion-reduce:animate-none"
            aria-label={`${WEAPONS[d.weaponId]?.name ?? d.weaponId} IN RANGE, resolve attack: ${shipName(d.ownerId)} to ${shipName(d.targetId)}`}
            onClick={() => openModal('drone-attack', { droneId: d.id })}
          >
            <span className="text-red-400">💥</span>
            <span className="text-red-300">
              {WEAPONS[d.weaponId]?.name ?? d.weaponId} IN RANGE — {shipName(d.ownerId)} → {shipName(d.targetId)}
              {WEAPONS[d.weaponId]?.magazine > 1 && ` (${d.shotsRemaining}/${WEAPONS[d.weaponId].magazine})`}
            </span>
            <DroneBadges drone={d} />
          </button>
        ))}
      </div>
    </div>
  )
}
