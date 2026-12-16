import { getRoleDms } from './crew.js'
import { roll2D6 } from './dice.js'
import { getDronePilotCheckDms } from './combat.js'
import { WEAPONS } from '../data/weapons.js'

/** Opposed Pilot (DEX) check for one ship — TAC Speed is a fixed DM, never spent. // 2300AD B3 p.54 */
export function rollPilotCheck(ship) {
  const { skill: pilotSkill, charDm: dexDm, commandDm } = getRoleDms(ship, 'pilot', 'DEX')
  const tacSpeed   = ship.currentTacSpeed ?? 0
  const dice       = roll2D6()
  const total      = dice[0] + dice[1] + pilotSkill + dexDm + tacSpeed + commandDm
  return { dice, pilotSkill, dexDm, tacSpeed, commandDm, total }
}

/** A drone's side of an opposed Pilot check, flown by its owner's Remote Pilot. // 2300AD B3 p.55 */
export function rollDronePilotCheck(drone, owner) {
  const { skill, charDm, commandDm } = getRoleDms(owner, 'remote_pilot', 'DEX')
  const dms = getDronePilotCheckDms({
    remotePilotSkill: skill,
    dexDm:            charDm,
    droneTacSpeed:    WEAPONS[drone.weaponId]?.tacSpeed ?? 0,
    ownerBand:        drone.ownerBand,
    commandDm,
  })
  const dice = roll2D6()
  return { ...dms, dice, total: dice[0] + dice[1] + dms.total }
}
