// 2300AD B3 p.52–62 — Space combat mechanics (primary source).
// Trav2022 CRB p.158–159: internal critical hit location table (with B3 substitutions).
// When B3 and CRB diverge, B3 wins.

import { roll2D6, getCharDM } from './dice.js'
import { WEAPONS } from '../data/weapons.js'
import { RANGE_BAND_DEFAULT_ATTACK_DM, getDroneLightspeedLagDm } from '../data/rangeBands.js'

// === INITIATIVE ===

/**
 * Roll initiative for a ship. // 2300AD B3 p.54
 * Opposed Tactics(naval) check (INT) by the Captain.
 * Formula: 2D6 + Tactics(naval) + INT DM
 * @param {number} tacticsNaval — Captain's Tactics(naval) skill (0 if no captain assigned)
 * @param {number} [captainInt] — Captain's INT characteristic (default 7 = DM+0)
 * @param {{ dice: number[] } | null} [diceOverride] — pre-rolled dice (manual player entry)
 */
export function rollInitiative(tacticsNaval, captainInt = 7, diceOverride = null) {
  const dice  = diceOverride?.dice ?? roll2D6()
  const base  = dice[0] + dice[1]
  const intDm = getCharDM(captainInt)
  return {
    dice,
    base,
    tacticsNaval,
    intDm,
    captainInt,
    total: base + tacticsNaval + intDm,
    breakdown: { roll: base, tacticsNaval, intDm },
  }
}

// === RANGE DM ===

/**
 * Attack DM for a weapon at a given range band.
 * @param {string} weaponId
 * @param {string} rangeBand
 * @returns {number}
 */
export function getRangeDM(weaponId, rangeBand) {
  const weapon = WEAPONS[weaponId]
  if (!weapon) return RANGE_BAND_DEFAULT_ATTACK_DM[rangeBand] ?? -8
  return weapon.rangeDm[rangeBand] ?? -8
}

/**
 * Fire Control SOFTWARE DM for a Gunner check. // 2300AD B3 p.44
 * "Fire Control allows the computer to assist targeting. It adds DM+1 for each
 * level of Fire Control." Purely additive (0/+1/+2/+3) — no penalty for its own
 * absence. The DM-8 "no fire control" penalty B3 p.62 describes belongs to the
 * physical Targeting System hardware instead — see getTargetingSystemDm — a
 * separate system that happens to share the English name "Fire Control" (issue #25).
 * @param {string[]} software — ship's installed software list
 * @returns {number}
 */
export function getFireControlDm(software) {
  if (software?.includes('fire_control_3')) return 3
  if (software?.includes('fire_control_2')) return 2
  if (software?.includes('fire_control_1')) return 1
  return 0
}

// === TARGETING SYSTEMS — 2300AD B3 p.62 ===

/**
 * Per-weapon-mount Targeting System hardware — a separate, stackable DM source
 * from Fire Control software (`getFireControlDm`). B3 distinguishes the physical
 * targeting array from the fire-control software running on it.
 * Drone Controller is not a weapon fire-control device ("not exactly a targeting
 * system" — B3), contributes DM+0, and its 2-drones-per-controller limit is a
 * separate, unmodeled resource cap — out of scope here (issue #16).
 * 'none' carries B3 p.62's DM-8 penalty: "a weapon without fire control suffers
 * DM-8 on all attack rolls, including point defence" — this sentence sits directly
 * in the Targeting System section, not the software one (issue #25).
 * @type {Array<{ id: string, label: string, dm: number }>}
 */
export const TARGETING_SYSTEMS = [
  { id: 'none',             label: 'None (DM−8, no fire control array)',   dm: -8 },
  { id: 'light_tta',        label: 'Light TTA (TL11, up to 4 weapons)',    dm: 0 },
  { id: 'tta',              label: 'TTA (TL10, up to 10 weapons)',         dm: -1 },
  { id: 'utes',             label: 'UTES (TL12, 1 weapon, rare up to 4)',  dm: 1 },
  { id: 'drone_controller', label: 'Drone Controller (not a fire-control system)', dm: 0 },
]

/**
 * Attack roll DM from a weapon mount's installed Targeting System hardware
 * (Light TTA/TTA/UTES), including the DM-8 penalty when none is installed.
 * Stacks with `getFireControlDm` (software). // 2300AD B3 p.62
 * @param {{ targetingSystem?: string }} weaponSlot — a ship.weapons[] entry
 * @returns {number}
 */
export function getTargetingSystemDm(weaponSlot) {
  const id = weaponSlot?.targetingSystem ?? 'none'
  return TARGETING_SYSTEMS.find((t) => t.id === id)?.dm ?? 0
}

// === CHARACTERISTIC DM ===

/**
 * DM for a characteristic value (used for any stat as gunner/sensor/pilot).
 * @param {number} stat
 * @returns {number}
 */
export function getCharacteristicDM(stat) {
  return getCharDM(stat)
}

// === ATTACK ROLL ===

/**
 * Collect all DMs for the Gunner check (Step 3 of the Firing Solution). // 2300AD B3 p.56
 * carryEffect is the positive Effect from Step 2 (Pilot check); negative Effect is discarded.
 * @param {{
 *   gunnerSkill: number,
 *   gunnerIntDm: number,      — Gunner's INT DM (Gunner check uses INT // B3 p.56)
 *   weaponId: string,
 *   rangeBand: string,
 *   fireControlDm?: number,   — Fire Control software rating (+1/level // B3 p.44)
 *   carryEffect?: number,     — positive Effect carried from Pilot check (Step 2)
 *   captainAssistDm?: number, — Captain Tactics(naval) assist (+Effect if success // B3 p.56)
 *   evasionDm?: number,       — target evasion DM (opposed Pilot check Effect // B3 p.54)
 *   ewDm?: number,            — Electronic Warfare DM (negative)
 *   otherDm?: number,
 * }} params
 * @returns {{ dms: Record<string, number>, total: number }}
 */
/**
 * Compute the attack DM contribution from a weapon's traits. // 2300AD B3 p.59
 * Accurate: DM+1 to attack roll.
 * Slow: DM−2 to attack roll.
 * @param {string[]} traits
 * @returns {number}
 */
export function getWeaponTraitAttackDm(traits = []) {
  let dm = 0
  if (traits.includes('Accurate')) dm += 1
  if (traits.includes('Slow'))     dm -= 2
  return dm
}

// === RANGE MODIFIERS — planetary/atmospheric targets — 2300AD B3 p.56 ===

/**
 * Situational range-modifier conditions for a target beyond the Adjacent/Close/Short
 * range-band table — apply regardless of range band. // 2300AD B3 p.56
 * @type {Array<{ id: string, label: string, dm: number }>}
 */
export const ATMOSPHERIC_CONDITIONS = [
  { id: 'none',           label: 'None (space)',                       dm: 0 },
  { id: 'surface_atmo',   label: 'Planetary Surface (with atmosphere)', dm: -6 },
  { id: 'surface_vacuum', label: 'Planetary Surface (no atmosphere)',   dm: -4 },
  { id: 'atmo_flight',    label: 'Flight in Atmosphere',                dm: -2 },
]

/**
 * Attack roll DM for a target's atmospheric/planetary-surface condition. // 2300AD B3 p.56
 * @param {object} target — battle-state ship object
 * @returns {number}
 */
export function getAtmosphericTargetDm(target) {
  const cond = target?.atmosphericCondition ?? 'none'
  return ATMOSPHERIC_CONDITIONS.find((c) => c.id === cond)?.dm ?? 0
}

/**
 * Ortillery trait DM+4 when attacking a target on a planetary surface
 * (with or without atmosphere — not in atmospheric flight). // 2300AD B3 p.59
 * @param {string[]} traits
 * @param {object} target
 * @returns {number}
 */
export function getOrtilleryDm(traits = [], target) {
  const onSurface = target?.atmosphericCondition === 'surface_atmo' || target?.atmosphericCondition === 'surface_vacuum'
  return traits.includes('Ortillery') && onSurface ? 4 : 0
}

/**
 * Point Defence reaction DM — the dedicated intercept action, distinct from the
 * "Point Defence" weapon trait's DM+2 (see getPointDefenceTraitAttackDm, which applies
 * to normal/proactive attacks vs missiles/drones/fighters, not this reaction). // 2300AD
 * B3 p.55, reinforced p.56 "Point defence requires a Difficult (10+) Gunner check (DEX),
 * with DM-2 for missiles and drones under 10 tons. If a PDC is used, it receives DM+4
 * instead of DM-2." NOTE: traits must be the INTERCEPTING SHIP'S OWN weapon (the mount
 * it's using to intercept, e.g. a Quinn Type 17 PDC) — not the incoming drone/missile's
 * weapon, which never carries this trait and would always fall through to -2.
 * @param {string[]} traits — traits of the weapon used to intercept
 * @returns {number}
 */
export function getPointDefenceDm(traits = []) {
  return traits.includes('Point Defence') ? 4 : -2
}

/**
 * "Point Defence" weapon trait's own DM+2 — a proactive, single-check Gunner action
 * against an in-range missile/drone/fighter, distinct from the reactive Point Defence
 * intercept above. // 2300AD B3 p.59: "Point Defence: DM+2 against missiles, drones and
 * fighters. It can only be used at Close range."
 * @param {string[]} traits — traits of the weapon firing
 * @param {string} rangeBand — the target drone/missile's current range band
 * @returns {number}
 */
export function getPointDefenceTraitAttackDm(traits = [], rangeBand) {
  return traits.includes('Point Defence') && rangeBand === 'Close' ? 2 : 0
}

/**
 * Computer-run PDC intercept cap — "Each incoming fighter or drone can be engaged by a Point
 * Defence Cluster (PDC), up to a maximum number of targets equal to TL-4." // 2300AD B3 p.56,
 * issue #57. Distinct from the Gunner-managed variant (getPointDefenceDm), which stays capped
 * at 1/round like every other Gunnery action — this is the autonomous ship's-computer mode,
 * independent of the crew action budget.
 * @param {number | null | undefined} shipTL
 * @returns {number} never negative — a ship below TL5 simply has no computer-run capacity
 */
export function getPdcComputerCap(shipTL) {
  return Math.max(0, (shipTL ?? 0) - 4)
}

/**
 * Computer-run PDC intercept DM — "This requires a Difficult (10+) Gunner check, adding the
 * Fire Control score. Note that there is an additional DM+4 for a PDC." // 2300AD B3 p.56,
 * issue #57. No crew skill/DEX term — the computer is acting, not a crew member. Targeting
 * System hardware DM still applies (B3 p.62 explicitly: "including point defence"). The DM+4
 * is unconditional here since this mode is only ever offered for a Point-Defence-trait weapon.
 * @param {string[]} software — ship's installed software list
 * @param {object} weaponSlot — the intercepting weapon slot (for getTargetingSystemDm)
 * @returns {number}
 */
export function getPdcComputerDm(software, weaponSlot) {
  return getFireControlDm(software) + getTargetingSystemDm(weaponSlot) + 4
}

export function computeAttackDMs({
  gunnerSkill,
  gunnerIntDm     = 0,
  weaponId,
  rangeBand,
  fireControlDm   = 0,
  carryEffect     = 0,
  captainAssistDm = 0,
  evasionDm       = 0,
  ewDm            = 0,
  otherDm         = 0,
}) {
  const weapon        = WEAPONS[weaponId]
  const weaponTraitDm = weapon ? getWeaponTraitAttackDm(weapon.traits) : 0
  const dms = {
    gunnerSkill,
    gunnerIntDm,
    rangeDm:        getRangeDM(weaponId, rangeBand),
    weaponTraitDm,
    fireControlDm,
    carryEffect,
    captainAssistDm,
    evasionDm,
    ewDm,
    otherDm,
  }
  const total = Object.values(dms).reduce((a, b) => a + b, 0)
  return { dms, total }
}

/**
 * Roll an attack (2D6 + total DM). Generic Traveller task-resolution mechanic,
 * not itself a page-specific CRB/B3 rule.
 * @param {number} totalDm
 * @returns {{ dice: number[], base: number, totalDm: number, total: number, success: boolean, effect: number }}
 */
export function rollAttack(totalDm) {
  const dice   = roll2D6()
  const base   = dice[0] + dice[1]
  const total  = base + totalDm
  const target = 10 // Difficult (10+) — Gunner check in Firing Solution // 2300AD B3 p.56
  return {
    dice,
    base,
    totalDm,
    total,
    success: total >= target,
    effect:  total - target,
  }
}

// === DAMAGE ===

/**
 * Resolve AP penetration from weapon traits. // 2300AD B3 p.59
 * "AP X" = ignore X armour points. "Radiation" has no armour interaction — it only
 * inflicts rads (Effect × 10) separately from the damage roll.
 * @param {string[]} traits
 * @param {number} armour
 * @returns {number} effective armour after AP reduction
 */
function resolveArmour(traits, armour) {
  const apTrait = traits.find((t) => /^AP\s*\d+$/i.test(t))
  if (apTrait) {
    const apValue = parseInt(apTrait.replace(/\D/g, ''), 10)
    return Math.max(0, armour - apValue)
  }
  return Math.max(0, armour)
}

/**
 * Auto X trait rating, for the Single/Burst/Full Auto fire-mode selector. // 2300AD B3
 * p.59 ("Auto: As described on page 75 of the Traveller Core Rulebook" — B3's own cross-
 * reference is wrong; the real "WEAPON TRAITS" section is Trav2022 CRB p.79, verified
 * against the local PDF, same class of error as the internal-crit-table page fix)
 * defines Burst (+Auto score to damage) and Full Auto (Auto-score separate attacks).
 * "Rapid Fire" (Quinn Type 17 PDC — B3 p.60) is not a numbered Auto rating and has no
 * standalone definition in CRB/B3, so it always resolves to 0 (no fire-mode effect).
 * @param {string[]} traits
 * @returns {number}
 */
export function getAutoScore(traits = []) {
  const autoTrait = traits.find((t) => /^Auto\s+\d+$/i.test(t))
  return autoTrait ? parseInt(autoTrait.replace(/\D/g, ''), 10) : 0
}

/**
 * Roll damage for a weapon hit.
 * Handles flat bonus in dice notation ("2D+2"), AP X trait, multi-weapon bonus, and the
 * Burst fire mode of the Auto X trait (flat +score to damage, one attack). // 2300AD B3
 * p.59–60; Trav2022 CRB p.79, p.168
 *
 * @param {string} weaponId
 * @param {number} weaponCount — number of same weapon type in turret (1–3)
 * @param {number} armour      — target's current armour value
 * @param {{ damage?: string, traits?: string[] }} [overrides] — e.g. a drone's detonationMode
 * @param {number} [damageMultiplier] — e.g. 2 for a stationary/reaction-drive target // B3 p.56
 * @param {number} [autoBurstBonus] — Burst fire mode: flat +Auto score to damage // CRB p.79
 * @returns {{ rolls: number[], bonus: number, gross: number, armour: number, net: number }}
 */
export function rollDamage(weaponId, weaponCount = 1, armour = 0, overrides = null, damageMultiplier = 1, autoBurstBonus = 0) {
  const base = WEAPONS[weaponId]
  if (!base) return { rolls: [], bonus: 0, gross: 0, armour: 0, net: 0 }
  const weapon = overrides ? { ...base, ...overrides } : base

  const [n, sides, flatBonus] = parseDiceNotation(weapon.damage)
  const rolls = Array.from({ length: n }, () => Math.floor(Math.random() * sides) + 1)
  const diceTotal = rolls.reduce((a, b) => a + b, 0)

  // Multi-weapon bonus: +damageBonus per additional weapon (not per die) // Trav2022 CRB p.168
  const multiBonus = weapon.damageBonus * Math.max(0, weaponCount - 1)

  // Per-die trait modifiers // 2300AD B3 p.59
  // Advanced: +1 per die; Obsolete: −1 per die (clamped so dice total never goes negative)
  const traits = weapon.traits ?? []
  let perDieMod = 0
  if (traits.includes('Advanced')) perDieMod += 1
  if (traits.includes('Obsolete')) perDieMod -= 1
  const traitBonus = n * perDieMod

  const bonus = flatBonus + multiBonus + traitBonus + autoBurstBonus
  const gross = Math.max(0, diceTotal + bonus) * damageMultiplier

  const effectiveArmour = resolveArmour(traits, armour)
  const net = Math.max(0, gross - effectiveArmour)

  return { rolls, bonus, gross, armour: effectiveArmour, net }
}

/**
 * Full Auto fire mode of the Auto X trait: make N separate attacks (N = Auto score),
 * each its own damage roll against the (single) target, armour applied per volley.
 * // Trav2022 CRB p.79 ("Full Auto: Make a number of attacks equal to the Auto score")
 * @param {string} weaponId
 * @param {number} weaponCount
 * @param {number} armour
 * @param {{ damage?: string, traits?: string[] }} [overrides]
 * @param {number} [damageMultiplier]
 * @param {number} n — number of volleys (the weapon's Auto score)
 * @returns {{ rolls: number[], bonus: number, gross: number, armour: number, net: number, volleys: number }}
 */
export function rollFullAuto(weaponId, weaponCount = 1, armour = 0, overrides = null, damageMultiplier = 1, n = 1) {
  const volleys = Array.from({ length: Math.max(1, n) }, () =>
    rollDamage(weaponId, weaponCount, armour, overrides, damageMultiplier),
  )
  return {
    rolls:  volleys.flatMap((v) => v.rolls),
    bonus:  volleys.reduce((a, v) => a + v.bonus, 0),
    gross:  volleys.reduce((a, v) => a + v.gross, 0),
    armour: volleys[0]?.armour ?? 0,
    net:    volleys.reduce((a, v) => a + v.net, 0),
    volleys: volleys.length,
  }
}

// === CRITICAL HITS — 2300AD B3 p.58 ===

/**
 * Surface Fixture Damage check. // 2300AD B3 p.58
 * Any hit with Effect ≥ 3 triggers a roll on the Surface Fixture table,
 * even if the hit does not penetrate armour.
 * @param {number} attackEffect
 * @returns {boolean}
 */
export function isSurfaceFixtureDamage(attackEffect) {
  return attackEffect >= 3
}

/**
 * Internal Critical Hit check.
 * B3-sourced trigger: Effect ≥ 6 with net damage > 0 (penetrating hit). // 2300AD B3 p.58
 * The `netDamage >= hullCurrent` (hull reduced to 0) branch is a deliberate house-rule
 * addition, NOT B3/CRB-sourced — neither B3 p.58 nor CRB p.169 grants an automatic
 * critical hit on a killing blow; kept for narration purposes. // issue #76
 * The threshold lowers to 5 (or 4) for one shot when the attacker's Sensor
 * Operator succeeded at Improve Critical last round // 2300AD B3 p.54, see
 * `ship.improveCriticalThreshold`.
 * @param {number} attackEffect
 * @param {number} netDamage — damage after armour reduction
 * @param {number} hullCurrent — ship hull points BEFORE this hit
 * @param {number} [critThreshold] — Effect needed for a crit, default 6
 * @returns {boolean}
 */
export function isInternalCriticalHit(attackEffect, netDamage, hullCurrent, critThreshold = 6) {
  return (attackEffect >= critThreshold && netDamage > 0) || netDamage >= hullCurrent
}

/**
 * Ordered critical-hit steps an attack triggers. Surface Fixture Damage applies "whether it
 * penetrates the hull or not" (Effect ≥ 3) and is a SEPARATE roll from the internal Critical
 * Hit tables, so one attack can trigger both — surface first, then internal. // 2300AD B3 p.58
 * A single `if / else if` would always pick Surface (any Effect ≥ 6 is also ≥ 3) and the
 * internal crit would never open — issue #79.
 * EM trait: "an additional roll on the critical hit table whenever a critical hit is made" —
 * one extra internal step (`source: 'em'`) after an internal crit. Scoped to internal crits
 * only: Surface Fixture is its own table. // 2300AD B3 p.59, issue #80
 * @param {{ effect: number, netDamage: number, hullCurrent: number, critThreshold?: number, traits?: string[] }} params
 * @returns {Array<{ mode: 'surface' | 'internal', effect: number, source?: 'em' }>}
 */
export function buildCritChain({ effect, netDamage, hullCurrent, critThreshold = 6, traits = [] }) {
  const chain = []
  if (isSurfaceFixtureDamage(effect)) chain.push({ mode: 'surface', effect })
  if (isInternalCriticalHit(effect, netDamage, hullCurrent, critThreshold)) {
    chain.push({ mode: 'internal', effect })
    if (traits.includes('EM')) chain.push({ mode: 'internal', effect, source: 'em' })
  }
  return chain
}

/** @deprecated Use isInternalCriticalHit instead. */
export function isCriticalHit(attackEffect, netDamage, hullCurrent) {
  return isInternalCriticalHit(attackEffect, netDamage, hullCurrent)
}

/**
 * Next severity level to record for a given system.
 * @param {Record<string, number>} criticalTracks — current track state { system: severity }
 * @param {string} system
 * @returns {number} 1–6 (capped at 6)
 */
export function getNextSeverity(criticalTracks, system) {
  const current = criticalTracks[system] ?? 0
  return Math.min(6, current + 1)
}

// === SIGNATURE — 2300AD B3 p.57 ===

/**
 * Reaction drive types and their Signature contribution while active.
 * "Rockets add +4 to Signature, while thrusters add +6. Nuclear thrusters add +8." // 2300AD B3 p.57
 * @type {Array<{ id: string, label: string, dm: number }>}
 */
export const REACTION_DRIVE_TYPES = [
  { id: 'rocket',   label: 'Rocket',           dm: 4 },
  { id: 'thruster', label: 'Thruster',         dm: 6 },
  { id: 'nuclear',  label: 'Nuclear Thruster', dm: 8 },
]

/**
 * Signature DM for a ship's reaction drive type, defaulting to rocket (+4) for
 * profiles that predate this field. // 2300AD B3 p.57
 * @param {string} [reactionDriveType]
 * @returns {number}
 */
export function getReactionDriveSignatureDm(reactionDriveType) {
  return REACTION_DRIVE_TYPES.find((t) => t.id === reactionDriveType)?.dm
    ?? REACTION_DRIVE_TYPES[0].dm
}

/**
 * Compute the effective Signature of a ship, applying all dynamic modifiers.
 * Returns base, delta, and effective value for UI breakdown display.
 *
 * Auto-computed modifiers:
 *   Damage > 50% Hull          → +1
 *   Power Plant critical hit   → +1 (per B3 p.58; severity ≥ 1 counts)
 *   Electronic Warfare active  → +2 (ship has ewTarget set)
 *   Radiator 3rd+ surface hit  → +2 (B3 p.58, issue #81)
 *
 * GM-toggle modifiers (flags on ship state):
 *   radiatorsRetracted   → −1
 *   heatSinkActive       → −4  (limited duration, GM resets manually)
 *   solarPanelsExtended  → +2
 *   spinHabitatRetracted → −1
 *   reactionDriveActive  → +4/+6/+8 depending on ship.reactionDriveType (rocket/thruster/nuclear)
 *   activeSensorsOn      → +1  (TTA, UTES)
 *   stealthActive        → −4  (stealth technology masking heat signature)
 *
 * @param {object} ship — battle-state ship object
 * @returns {{ base: number, delta: number, effective: number, mods: Array<[string, number]> }}
 */
export function computeEffectiveSignature(ship) {
  const base = ship.signature ?? 2
  const mods = []

  // Auto-computed
  const hp          = ship.hullPoints ?? ship.profile?.hullPoints ?? 1
  const currentHull = ship.currentHull ?? hp
  if (currentHull / hp < 0.5) mods.push(['Hull damage >50%', 1])

  if ((ship.criticalTracks?.powerPlant ?? 0) >= 1) mods.push(['Power Plant crit', 1])

  if (ship.ewTarget != null) mods.push(['EW active', 2])

  // Radiator surface-fixture damage: hits 1–2 have no effect, "the third increases Signature
  // by 2" — a single +2 that persists for hits 3+, not +2 per hit. // 2300AD B3 p.58, issue #81
  if ((ship.surfaceFixtureTracks?.radiator ?? 0) >= 3) mods.push(['Radiator damaged (3rd hit)', 2])

  // Toggle flags
  if (ship.radiatorsRetracted)   mods.push(['Radiators retracted', -1])
  if (ship.heatSinkActive)       mods.push(['Heat sink active', -4])
  if (ship.solarPanelsExtended)  mods.push(['Solar panels extended', 2])
  if (ship.spinHabitatRetracted) mods.push(['Spin habitat retracted', -1])
  if (ship.reactionDriveActive)  mods.push(['Reaction drive active', getReactionDriveSignatureDm(ship.reactionDriveType)])
  if (ship.activeSensorsOn)      mods.push(['Active sensors on', 1])
  if (ship.stealthActive)        mods.push(['Stealth active', -4])

  const delta = mods.reduce((acc, [, v]) => acc + v, 0)
  return { base, delta, effective: base + delta, mods }
}

// === HEAT CRITS — 2300AD B3 p.57–58 ===

/**
 * Per-round internal-crit reminders a ship owes at the start of `round`. // 2300AD B3 p.57–58, issue #82
 *  - Radiators retracted: "For every round after the first that the radiators are retracted,
 *    roll on the critical hit table" → from the round AFTER the one they were retracted in.
 *  - Radiator 4th hit: "Power must be reduced by 50% or the ship will start to suffer an
 *    internal every combat round."
 *  - Radiator 5th+ hit: "power must be shut down completely or else the ship will suffer 1D
 *    damage per round, along with one internal critical every round."
 * Power is not tracked by this engine, so this only reports WHAT is owed — the GM decides
 * (a Power reduction already applied waives the 4th/5th-hit crit). Radiator 5th hit
 * supersedes the 4th-hit reason (single entry).
 * @param {object} ship — battle-state ship object
 * @param {number} round — the round that is starting
 * @returns {Array<{ id: string, label: string }>}
 */
export function getHeatCritReasons(ship, round) {
  const reasons = []
  const since = ship?.radiatorsRetractedSince
  if (ship?.radiatorsRetracted && since != null && round > since) {
    reasons.push({ id: 'radiators_retracted', label: 'Radiators retracted — roll an internal critical (B3 p.57)' })
  }
  const radiatorHits = ship?.surfaceFixtureTracks?.radiator ?? 0
  if (radiatorHits >= 5) {
    reasons.push({ id: 'radiator_destroyed', label: 'Radiator destroyed — shut power down, or 1D damage + an internal critical (B3 p.58)' })
  } else if (radiatorHits === 4) {
    reasons.push({ id: 'radiator_failing', label: 'Radiator failing — halve power, or an internal critical (B3 p.58)' })
  }
  return reasons
}

// === LASER FOCAL ARRAY DEPLOYMENT — 2300AD B3 p.53 ===

/** `arrayDeployedRound` value meaning "already deployed before the battle began". */
export const ARRAY_PRE_DEPLOYED = -1

/**
 * Gunner-check DM for a laser focal array that is still deploying. // 2300AD B3 p.53, issue #83
 * "Arrays require a minute to deploy and so can be fired on the round they are deployed,
 * although with DM-2 to Gunner checks for that round only."
 * `weaponSlot.arrayDeployedRound`: null = retracted (the first shot deploys it, DM-2 that
 * round), a round number = deployed that round (DM-2 persists for that same round only),
 * ARRAY_PRE_DEPLOYED / any earlier round = deployed, no penalty. `undefined` (a save from
 * before this field existed) is treated as already deployed so old saves are unaffected.
 * @param {{ focalArray?: boolean }} weapon — WEAPONS entry
 * @param {{ arrayDeployedRound?: number | null }} weaponSlot — ship.weapons[] entry
 * @param {number} round — current round
 * @returns {number} −2 or 0
 */
export function getArrayDeploymentDm(weapon, weaponSlot, round) {
  if (!weapon?.focalArray) return 0
  const deployedRound = weaponSlot?.arrayDeployedRound
  if (deployedRound === undefined) return 0
  return deployedRound === null || deployedRound === round ? -2 : 0
}

// === STATIONARY / REACTION-DRIVE TARGETS — 2300AD B3 p.56 ===

/**
 * Whether a target's Firing Solution is "trivial": it is stationary, or
 * manoeuvring under reaction drive rather than stutterwarp. Weapon systems
 * are optimised for stutterwarp-manoeuvring craft, so such targets are much
 * easier to hit. // 2300AD B3 p.56 ("Non-Stutterwarp and Stationary Targets")
 * @param {object} target — battle-state ship object
 * @returns {boolean}
 */
export function isEasyTarget(target) {
  return !!(target?.isStationary || target?.reactionDriveActive)
}

/**
 * Attack roll DM for an easy (stationary/reaction-drive) target: DM+2. // 2300AD B3 p.56
 * @param {object} target
 * @returns {number}
 */
export function getEasyTargetAttackDm(target) {
  return isEasyTarget(target) ? 2 : 0
}

/**
 * Damage multiplier for an easy (stationary/reaction-drive) target: ×2. // 2300AD B3 p.56
 * @param {object} target
 * @returns {number}
 */
export function getEasyTargetDamageMultiplier(target) {
  return isEasyTarget(target) ? 2 : 1
}

// === DEFENSIVE SCREENS — 2300AD B3 p.55, p.62 ===

/**
 * Screen Rating → TL/Power, for reference/UI (ship-profile equipment choice). // 2300AD B3 p.62
 * @type {Array<{ rating: number, label: string }>}
 */
export const SCREEN_RATINGS = [
  { rating: 0, label: 'None' },
  { rating: 1, label: 'Rating 1 (TL11, Power 10)' },
  { rating: 2, label: 'Rating 2 (TL11, Power 20)' },
  { rating: 3, label: 'Rating 3 (TL12, Power 20)' },
]

/**
 * Attack roll DM from a target's active Defensive Screens: −(current Rating),
 * applied only against laser weapons. // 2300AD B3 p.62
 * "Defensive screens help blunt incoming laser fire... Screens provide a negative
 * DM on attack rolls made against screened craft equal to the Rating of the screen."
 * The screen technology (ablative particle cloud dispersing coherent light) does not
 * extend to particle beams, kinetic weapons, or missile/submunition warheads.
 * @param {object} target — battle-state ship object
 * @param {{ isLaser?: boolean }} weapon
 * @returns {number}
 */
export function getScreenDm(target, weapon) {
  if (!weapon?.isLaser) return 0
  const rating = target?.screenCurrentRating ?? 0
  return rating > 0 ? -rating : 0
}

// === HELPERS ===

/**
 * Parse a dice notation string into [count, sides, flatBonus].
 * Handles "2D", "4D", "2D+2", "1D-1". // 2300AD B3 p.60 (Grumbler: 2D+2)
 * @param {string} notation
 * @returns {[number, number, number]} [diceCount, sides, flatBonus]
 */
export function parseDiceNotation(notation) {
  const match = notation.match(/^(\d+)D(\d*)([+-]\d+)?$/i)
  if (!match) return [1, 6, 0]
  return [
    parseInt(match[1], 10),
    match[2] ? parseInt(match[2], 10) : 6,
    match[3] ? parseInt(match[3], 10) : 0,
  ]
}

/** Flat DM "to all Pilot checks" for drones. // 2300AD B3 p.55 */
export const DRONE_PILOT_DM = 2

/**
 * DMs for a drone's side of an opposed Pilot check — Electronics (remote ops) replaces
 * Pilot, everything else works as for larger vessels. // 2300AD B3 p.54–55, issue #95
 * @param {{ remotePilotSkill: number, dexDm: number, droneTacSpeed: number, ownerBand: string, commandDm?: number }} params
 */
export function getDronePilotCheckDms({ remotePilotSkill, dexDm, droneTacSpeed, ownerBand, commandDm = 0 }) {
  const lagDm = getDroneLightspeedLagDm(ownerBand)
  return {
    remotePilotSkill, dexDm, droneTacSpeed, commandDm, lagDm,
    droneDm: DRONE_PILOT_DM,
    total: remotePilotSkill + dexDm + droneTacSpeed + DRONE_PILOT_DM + lagDm + commandDm,
  }
}
