import { useState } from 'react'
import { useBattleStore } from '../../store/battleStore.js'
import { WEAPONS } from '../../data/weapons.js'
import { rollPilotCheck, rollDronePilotCheck } from '../../utils/pilotCheck.js'
import { fmtDm } from '../../utils/dice.js'
import { isDroneActive } from '../../utils/drones.js'

/**
 * Open against one incoming drone: a drone is its own vehicle, so opening from its owner
 * does not move it — it takes its own opposed Pilot check. // 2300AD B3 p.54–55, issue #95
 * @param {{ ship: object, onDone: Function }} props
 */
export function DroneOpenSection({ ship, onDone }) {
  const ships           = useBattleStore((s) => s.ships)
  const drones          = useBattleStore((s) => s.drones)
  const manoeuvreDrone  = useBattleStore((s) => s.manoeuvreDrone)
  const spendCrewAction = useBattleStore((s) => s.spendCrewAction)

  const [droneId,          setDroneId]          = useState(null)
  const [roll,             setRoll]             = useState(null)
  const [applyDroneChoice, setApplyDroneChoice] = useState(false)

  const ownerOf = (drone) => ships.find((s) => s.id === drone.ownerId)
  const incoming = drones.filter((d) =>
    d.targetId === ship.id && isDroneActive(d) && ownerOf(d) && !ownerOf(d).isDestroyed,
  )
  if (incoming.length === 0) return null

  const drone = incoming.find((d) => d.id === droneId) ?? incoming[0]
  const name  = WEAPONS[drone.weaponId]?.name ?? drone.weaponId
  const bands = roll ? Math.abs(roll.effect) : 0

  function rollOpen() {
    const own   = rollPilotCheck(ship)
    const other = rollDronePilotCheck(drone, ownerOf(drone))
    setRoll({ own, other, effect: own.total - other.total })
    setApplyDroneChoice(false)
  }

  function apply() {
    spendCrewAction(ship.id, 'pilot') // Open is a Pilot action // 2300AD B3 p.53, p.54
    if (roll.effect > 0) manoeuvreDrone(drone.id, 'farther', bands)
    else if (roll.effect < 0 && applyDroneChoice) manoeuvreDrone(drone.id, 'closer', bands)
    onDone()
  }

  return (
    <div>
      <p className="text-[10px] font-display text-gunmetal-500 tracking-widest mb-2">
        OPEN FROM INCOMING DRONE // 2300AD B3 p.54–55
      </p>
      <select
        aria-label="Incoming drone"
        value={drone.id}
        onChange={(e) => { setDroneId(e.target.value); setRoll(null) }}
        className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-xs rounded px-2 py-1.5 mb-2 focus:border-bronze-400/60 outline-none"
      >
        {incoming.map((d, i) => (
          <option key={d.id} value={d.id}>
            {i + 1}. {WEAPONS[d.weaponId]?.name ?? d.weaponId} — {ownerOf(d).profile?.name} — {d.currentBand}
          </option>
        ))}
      </select>

      {!roll ? (
        <button
          onClick={rollOpen}
          className="w-full py-1.5 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-bronze-600 hover:text-bronze-400 rounded transition-colors"
        >
          ROLL OPEN vs DRONE 🎲
        </button>
      ) : (
        <div className="rounded border border-gunmetal-700 bg-gunmetal-800/30 p-2 space-y-1.5">
          <p className="font-mono text-[10px] text-gunmetal-400">
            {ship.profile?.name}: [{roll.own.dice.join('+')}] {fmtDm(roll.own.pilotSkill)} dex{fmtDm(roll.own.dexDm)} tac{fmtDm(roll.own.tacSpeed)}
            {roll.own.commandDm ? ` cmd${fmtDm(roll.own.commandDm)}` : ''} = {roll.own.total}
          </p>
          <p className="font-mono text-[10px] text-gunmetal-400">
            {name}: [{roll.other.dice.join('+')}] {fmtDm(roll.other.remotePilotSkill)} dex{fmtDm(roll.other.dexDm)} tac{fmtDm(roll.other.droneTacSpeed)} drone{fmtDm(roll.other.droneDm)}
            {roll.other.lagDm ? ` lag${fmtDm(roll.other.lagDm)}` : ''}
            {roll.other.commandDm ? ` cmd${fmtDm(roll.other.commandDm)}` : ''} = {roll.other.total}
          </p>
          {roll.effect > 0 ? (
            <p className="font-mono text-xs font-bold text-bronze-400">
              {ship.profile?.name} succeeds — Effect {roll.effect}: drone falls {bands} band(s) behind.
            </p>
          ) : roll.effect < 0 ? (
            <>
              <p className="font-mono text-xs font-bold text-red-400">
                {ship.profile?.name} fails — Effect {roll.effect}: the drone may close {bands} band(s), if desired.
              </p>
              <label className="flex items-center gap-2 font-mono text-[10px] text-gunmetal-400">
                <input type="checkbox" checked={applyDroneChoice} onChange={(e) => setApplyDroneChoice(e.target.checked)} />
                Drone takes the opportunity
              </label>
            </>
          ) : (
            <p className="font-mono text-xs font-bold text-gunmetal-400">Tied check — no range change.</p>
          )}
          <div className="flex items-center justify-between">
            <button onClick={() => setRoll(null)} className="text-[9px] font-mono text-gunmetal-500 hover:text-gunmetal-300 underline">
              re-roll
            </button>
            <button onClick={apply} className="px-3 py-1 text-[10px] font-display tracking-widest text-bronze-300 border border-bronze-700 hover:bg-bronze-900/30 rounded">
              APPLY vs DRONE
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
