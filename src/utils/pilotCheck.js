import { getAssignedSkill, getAssignedCharacteristic } from './crew.js'
import { getCharDM, roll2D6 } from './dice.js'
import { getDronePilotCheckDms } from './combat.js'
import { WEAPONS } from '../data/weapons.js'

/** Opposed Pilot (DEX) check for one ship — TAC Speed is a fixed DM, never spent. // 2300AD B3 p.54 */
export function rollPilotCheck(ship) {
  const pilotSkill = getAssignedSkill('pilot', ship.crewAssignments, ship.crew)
  const dexDm      = getCharDM(getAssignedCharacteristic('pilot', ship.crewAssignments, ship.crew, 'DEX'))
  const tacSpeed   = ship.currentTacSpeed ?? 0
  const commandDm  = (ship.commandBonus ?? []).find((cb) => cb.role === 'pilot')?.dm ?? 0
  const dice       = roll2D6()
  const total      = dice[0] + dice[1] + pilotSkill + dexDm + tacSpeed + commandDm
  return { dice, pilotSkill, dexDm, tacSpeed, commandDm, total }
}

/** A drone's side of an opposed Pilot check, flown by its owner's Remote Pilot. // 2300AD B3 p.55 */
export function rollDronePilotCheck(drone, owner) {
  const dms = getDronePilotCheckDms({
    remotePilotSkill: getAssignedSkill('remote_pilot', owner.crewAssignments, owner.crew),
    dexDm:            getCharDM(getAssignedCharacteristic('remote_pilot', owner.crewAssignments, owner.crew, 'DEX')),
    droneTacSpeed:    WEAPONS[drone.weaponId]?.tacSpeed ?? 0,
    ownerBand:        drone.ownerBand,
    commandDm:        (owner.commandBonus ?? []).find((cb) => cb.role === 'remote_pilot')?.dm ?? 0,
  })
  const dice = roll2D6()
  return { ...dms, dice, total: dice[0] + dice[1] + dms.total }
}
