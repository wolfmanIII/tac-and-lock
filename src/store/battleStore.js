import { create } from 'zustand'
import { v7 as uuidv7 } from 'uuid'
import { pairKey, moveBands, computeEndedPursuits, isDogfightRange } from '../utils/rangeBands.js'
import { FACTION_COLOR } from '../data/factions.js'
import { WEAPONS } from '../data/weapons.js'
import { exportBattle, importBattle } from '../utils/io.js'
import { rollInitiative, getPdcComputerCap, getHeatCritReasons, ARRAY_PRE_DEPLOYED } from '../utils/combat.js'
import { buildActionBudget } from '../utils/crew.js'
import { computeCriticalSeverity, getMaxSeverity } from '../data/criticalHits.js'
import { roll1D6 } from '../utils/dice.js'
import { isDroneActive, closeDrone } from '../utils/drones.js'

// Stages: 'setup' → 'initiative' → 'combat'. There is no "Manoeuvre/Attack/Actions
// Step" in 2300AD B3 — that structure does not appear anywhere in B3 p.52-62 (verified
// by full-text search); it is the Traveller 2022 CRB's own generic spacecraft combat
// loop (CRB p.164), which this project's rules hierarchy forbids using for core
// mechanics. B3 p.53 instead gives each crew role its own per-round action budget
// (see ship.actionsRemaining, buildActionBudget in utils/crew.js) — a ship's turn in
// 'combat' is open-ended: the GM spends any role's remaining actions in any order via
// spendCrewAction, then ends the ship's turn (advanceActor) when ready.
const STAGE_ORDER = ['setup', 'initiative', 'combat']

// === HELPERS ===

/**
 * Consistent log entry factory.
 * @param {{ round: number, phase: string, type: string, message: string, shipId?: string }} params
 * @returns {object}
 */
function makeLogEntry({ round, phase, type, message, shipId = null }) {
  return { id: uuidv7(), round, phase, type, message, shipId, ts: Date.now() }
}

/**
 * Extract the undo-able slices of state into a snapshot object.
 * @param {object} s — full store state
 */
function snapshot(s) {
  return {
    ships:                 structuredClone(s.ships),
    drones:                structuredClone(s.drones),
    rangeBands:            structuredClone(s.rangeBands),
    distantPursuit:        structuredClone(s.distantPursuit),
    initiativeOrder:       [...s.initiativeOrder],
    currentActorIndex:     s.currentActorIndex,
    round:                 s.round,
    phase:                 s.phase,
    log:                   structuredClone(s.log),
  }
}

/**
 * Build a fresh ship battle-state from a profile object.
 * @param {import('../data/defaultProfiles.js').ShipProfile} profile
 * @param {string} faction
 * @param {string} [startBand]
 * @returns {object}
 */
function shipFromProfile(profile, faction, startBand = 'Long', color = null) {
  const resolvedFaction = faction ?? profile.faction
  return {
    id:                 uuidv7(),
    profileId:          profile.id,
    profile,           // full profile reference for display
    faction:            resolvedFaction,
    color:              color ?? FACTION_COLOR[resolvedFaction] ?? '#94a3b8',
    startBand,
    TL:                 profile.TL ?? null, // 2300AD B3 ship stat block Tech Level — used by getPdcComputerCap (issue #57)
    hullPoints:         profile.hullPoints,
    currentHull:        profile.hullPoints,
    armour:             profile.armour,
    currentArmour:      profile.armour,
    tacSpeed:           profile.tacSpeed,
    currentTacSpeed:    profile.tacSpeed, // fixed DM added to Pilot checks (Open/Close/Position Vessel) — never spent // 2300AD B3 p.54
    evasionDm:          0,  // B3 p.54: result of opposed Pilot check (−1, −2, or +1 for enemy)
    sensors:            { ...profile.sensors },
    computer:           { ...profile.computer },
    // arrayDeployedRound: null = laser focal array retracted — the first shot deploys it, DM-2 that round // 2300AD B3 p.53, issue #83
    weapons:            profile.weapons.map((w) => ({ ...w, offline: false, destroyed: false, arrayDeployedRound: null })),
    software:           [...(profile.software ?? [])],
    signature:          profile.signature ?? 2, // base Signature // 2300AD B3 p.57
    reactionDriveType:  profile.reactionDriveType ?? 'rocket', // rocket/thruster/nuclear — Signature DM while active // 2300AD B3 p.57
    criticalTracks:     { ...(profile.criticalTracks ?? {}) },
    surfaceFixtureTracks: { ...(profile.surfaceFixtureTracks ?? {}) },
    crew:               structuredClone(profile.crew ?? []),
    crewAssignments:    { ...(profile.crewAssignments ?? {}) },
    ewTarget:                null,
    ewEffect:                0,   // negative DM this ship applies to its jammed target // B3 p.55
    hazards:                 [],  // active hazards [{ id, label }] — purely GM-managed, no skill check clears them (issue #53)
    boardingDm:              0,   // boarding carry-over DM usable this round // Trav2022 CRB p.175, issue #54
    boardingDmNextRound:     0,   // earned this round, becomes boardingDm at round change // issue #88
    pdcInterceptsUsed:       0,   // computer-run PDC intercepts this round, capped at TL-4 // 2300AD B3 p.56, issue #57
    isDestroyed:             false,
    // Signature modifier toggles — GM-controlled // 2300AD B3 p.57
    radiatorsRetracted:      false,
    radiatorsRetractedSince: null, // round the radiators were retracted — "every round after the first" owes a crit // 2300AD B3 p.57, issue #82
    pendingHeatCrits:        [],   // reminders [{ id, label }] for per-round heat crits, set by buildNextRoundState — GM resolves/dismisses // issue #82
    heatSinkActive:          false,
    solarPanelsExtended:     false,
    spinHabitatRetracted:    false,
    reactionDriveActive:     false,
    activeSensorsOn:         false,
    stealthActive:           false,
    isStationary:            false, // not manoeuvring — DM+2/×2 damage to attackers // 2300AD B3 p.56
    atmosphericCondition:    'none', // 'none' | 'surface_atmo' | 'surface_vacuum' | 'atmo_flight' — attack range DM // 2300AD B3 p.56
    // "Encrypted comms provide DM+2 to the target of the check" (an enemy's Electronic
    // Warfare jam attempt, an opposed Electronics(comms) check). This engine simplifies
    // opposed checks to a single roll against a fixed threshold, so a DM+2 for the
    // defending (target) side is folded in as DM-2 on the attacker's own EW roll —
    // same simplification pattern as evasionDm. // B3 p.58, issue #66
    encryptedComms:          false,
    screenRating:            profile.screenRating ?? 0,  // installed max Rating (0 = no screens fitted) // 2300AD B3 p.62
    screenReloads:           profile.screenReloads ?? 0, // spare reloads carried, consumed by rechargeScreens
    screenDeployed:          false, // has this ship activated its screen at all this battle
    screenCurrentRating:     0,     // active Rating right now (0 until deployed, depletes on hits taken)
    initiative:              0,
    initiativeBreakdown:     null,
    // Per-role action budget for this round — replaces the old single hasActedThisPhase
    // boolean. Recomputed at the start of every round (buildNextRoundState) and whenever
    // crew/crewAssignments change (updateShip). // 2300AD B3 p.53
    actionsRemaining:        buildActionBudget(profile.crewAssignments, profile.crew),
    // Commands apply immediately, "for that combat round" (B3 p.54, literal) — the
    // Captain "always acts first among the crew" (B3 p.53), so a Command issued
    // early in a ship's turn is available to other roles' actions later that same
    // round. Cleared at the start of every new round (buildNextRoundState), not
    // promoted from a NextRound staging field. // 2300AD B3 p.53–54
    commandBonus:            [], // Array<{ role, dm }> — active this round, up to one per Leadership level
    // Lowers the crit threshold for this ship's next Gunner hit THIS round (B3: "next
    // shot this round") — consumed after one qualifying shot (AttackModal/
    // DroneAttackModal applyResults), cleared at the start of every new round. // 2300AD B3 p.54
    improveCriticalThreshold:    null, // 5 or 4
    // Operate UTES Array (issue #16): a Gunner develops a Firing Solution alone for one
    // UTES-equipped weapon slot, skipping the Sensor Operator step — DM+1/+2 applies to
    // "the following Gunner check" (Step 3, next round under this engine's Gunnery
    // cap of 1 — 2300AD B3 p.53). Consumed after that one shot (AttackModal
    // applyResults), cleared at the start of every new round if unused. // 2300AD B3 p.53
    utesSolutionDm:          null, // 1 or 2
    utesSolutionSlotIdx:     null, // index into ship.weapons[] this solution applies to
    // Emergency Repair's critical-hit fix is temporary, not permanent (only Hull-point
    // repair is permanent) — B3 p.57: "Repaired critical hits will last for 1D rounds.
    // With Effect 5+ the critical repair will last the remainder of the combat." Maps
    // system -> the round number it relapses on; a null value means Effect 5+ ("rest of
    // combat" — no relapse tracked within a single engagement). The 1D-hour relapse after
    // combat ends (unless permanent repairs are made) is out of this engine's granularity
    // — rounds only, no post-combat clock — same class of simplification as the
    // Auto-Repair team-composition modifiers. // issue #64
    criticalRepairExpiry:    {},
  }
}

// === STORE ===

export const useBattleStore = create((set, get) => {
  // wh — push undo snapshot before mutation, with optional guard
  function wh(guardOrMutator, mutatorFn) {
    const hasMutator = typeof mutatorFn === 'function'
    const guard      = hasMutator ? guardOrMutator : null
    const mutator    = hasMutator ? mutatorFn : guardOrMutator

    return (...args) => {
      if (guard && !guard(...args)) return false
      get()._pushSnapshot()
      mutator(...args)
    }
  }

  /**
   * Advance a single drone one round: close one range band toward its target
   * (like a ship's own movement, simplified to "always closes at max
   * TAC Speed" — see doc/drone-combat-redesign-spec.md §2.3), or mark it
   * detonated (gone inert) once its Endurance is exceeded. // 2300AD B3 p.61
   *
   * `ownerBand` (distance from the drone to its owner/controller, distinct from
   * `currentBand`'s distance to its target — used by the B3 p.55 lightspeed lag DM, issue
   * #49) grows one band farther in parallel, for as long as the drone is still actively
   * closing on its target — it stops growing the same round `currentBand` starts holding.
   * @param {object} drone
   * @returns {object}
   */
  function advanceDroneOneRound(drone) {
    if (drone.destroyed || drone.detonated) return drone
    const roundsElapsed = drone.roundsElapsed + 1
    if (roundsElapsed > drone.enduranceRounds) {
      return { ...drone, roundsElapsed, detonated: true } // endurance exceeded — inert
    }
    if (isDogfightRange(drone.currentBand)) {
      return { ...drone, roundsElapsed } // already within engagement range — holds position
    }
    return {
      ...drone,
      roundsElapsed,
      ...closeDrone(drone, 1),
    }
  }

  /**
   * Build state for the start of the next round.
   * Advances drones, resets per-round ship fields, increments round counter.
   * @param {object} s — current state
   * @returns {Partial<object>}
   */
  function buildNextRoundState(s) {
    const nextRound = s.round + 1

    // Advance all in-flight drones by one round // 2300AD B3 p.61
    const advancedDrones  = s.drones.map(advanceDroneOneRound)
    const newlyInRange    = advancedDrones.filter((d, i) =>
      isDroneActive(d) &&
      isDogfightRange(d.currentBand) && !isDogfightRange(s.drones[i].currentBand),
    )

    // Drones that ran out of endurance this round (inert, dropped from the tracker)
    const expiredDrones   = advancedDrones.filter((d, i) =>
      d.detonated && !s.drones[i].detonated,
    )

    // Emergency Repair's critical-hit fix relapses once its 1D-round timer expires
    // (Effect 5+ repairs have expiresRound === null — "lasts rest of combat", no
    // relapse tracked within a single engagement). // B3 p.57, issue #64
    const repairRelapseLog = []
    const relapseCriticalTracks = (sh) => {
      const expiry = sh.criticalRepairExpiry ?? {}
      const tracks = { ...sh.criticalTracks }
      const nextExpiry = {}
      for (const [system, expiresRound] of Object.entries(expiry)) {
        if (expiresRound != null && nextRound >= expiresRound) {
          const relapsed = Math.min(getMaxSeverity(system), (tracks[system] ?? 0) + 1)
          tracks[system] = relapsed
          repairRelapseLog.push(makeLogEntry({
            round: nextRound, phase: 'initiative', type: 'critical', shipId: sh.id,
            message: `⚠ ${sh.profile.name}: ${system} repair relapsed — back to severity ${relapsed}.`,
          }))
        } else {
          nextExpiry[system] = expiresRound
        }
      }
      return { tracks, nextExpiry }
    }

    // Reset per-round ship state. // 2300AD B3 p.53
    const ships = s.ships.map((sh) => {
      const { tracks, nextExpiry } = relapseCriticalTracks(sh)
      return {
      ...sh,
      criticalTracks:           tracks,
      criticalRepairExpiry:     nextExpiry,
      evasionDm:                0,
      ewTarget:                 null,
      ewEffect:                 0,
      // Unconsumed carry expires: it lasts one round only // issue #88
      boardingDm:               sh.boardingDmNextRound ?? 0,
      boardingDmNextRound:      0,
      pdcInterceptsUsed:        0, // computer-run PDC uses reset every round // issue #57
      pendingHeatCrits:         sh.isDestroyed ? [] : getHeatCritReasons(sh, nextRound), // per-round heat crit reminders // B3 p.57–58, issue #82
      // Recompute every role's action budget for the new round — crew/skills may
      // have changed since the last round started. // 2300AD B3 p.53
      actionsRemaining:         buildActionBudget(sh.crewAssignments, sh.crew),
      // Commands and Improve Critical both apply immediately, "for that combat
      // round" / "next shot this round" (B3 p.53-54, literal) — cleared here so
      // they don't carry over into the new round unless re-declared.
      commandBonus:             [],
      improveCriticalThreshold: null,
      // An Operate UTES Array solution not consumed by firing that weapon expires
      // at the round boundary, same as Improve Critical. // 2300AD B3 p.53
      utesSolutionDm:           null,
      utesSolutionSlotIdx:      null,
    }})

    // Pairs whose range has held at Distant for a full round with no successful Close —
    // "combat ends one round after the range becomes Distant". // 2300AD B3 p.54
    const endedPursuitKeys = computeEndedPursuits(s.distantPursuit, s.rangeBands, nextRound)
    const distantPursuit = { ...s.distantPursuit }
    for (const key of endedPursuitKeys) {
      distantPursuit[key] = { ...distantPursuit[key], ended: true }
    }

    const log = [
      ...s.log,
      makeLogEntry({
        round: nextRound,
        phase: 'initiative',
        type:  'system',
        message: `── Round ${nextRound} begins ──`,
      }),
      ...(newlyInRange.length > 0
        ? [makeLogEntry({
            round: nextRound,
            phase: 'initiative',
            type:  'system',
            message: `⚠ ${newlyInRange.length} drone(s) closed to engagement range.`,
          })]
        : []),
      ...expiredDrones.map((d) => makeLogEntry({
        round: nextRound, phase: 'initiative', type: 'system', shipId: d.ownerId,
        message: `${WEAPONS[d.weaponId]?.name ?? d.weaponId}: endurance exhausted — drone inert.`,
      })),
      ...endedPursuitKeys.map((key) => {
        const [idA, idB] = key.split('::')
        const nameA = s.ships.find((sh) => sh.id === idA)?.profile.name ?? idA
        const nameB = s.ships.find((sh) => sh.id === idB)?.profile.name ?? idB
        return makeLogEntry({
          round: nextRound,
          phase: 'initiative',
          type:  'system',
          message: `⚑ ${nameA} ↔ ${nameB}: combat ends — range held at Distant, pursuer could not close. // B3 p.54`,
        })
      }),
      ...repairRelapseLog,
      ...ships.filter((sh) => sh.pendingHeatCrits.length > 0).map((sh) => makeLogEntry({
        round: nextRound, phase: 'initiative', type: 'critical', shipId: sh.id,
        message: `🔥 ${sh.profile.name}: heat critical owed — ${sh.pendingHeatCrits.map((r) => r.label).join('; ')}`,
      })),
    ]

    return {
      round:                 nextRound,
      phase:                 'initiative',
      currentActorIndex:     0,
      ships,
      drones:                advancedDrones,
      distantPursuit,
      log,
    }
  }

  return {
    // === STATE ===
    id:                    uuidv7(),
    name:                  'New Battle',
    round:                 1,
    phase:                 'setup',
    savedAt:               null, // ISO timestamp of last autosave — display only, set by useAutosave
    initiativeOrder:       [],
    currentActorIndex:     0,
    ships:                 [],
    drones:                [], // launched combat drones/missiles // 2300AD B3 p.61
    rangeBands:            {},   // pairKey → band id
    // pairKey → { since: round, ended: boolean } — Open/Close pursuit tracking for the
    // "combat ends one round after Distant" rule. // 2300AD B3 p.54
    distantPursuit:        {},
    log:                   [],
    undoStack:             [],
    redoStack:             [],

    // === UNDO / REDO ===

    _pushSnapshot: () => {
      const s    = get()
      const snap = snapshot(s)
      set((cur) => ({
        undoStack: [...cur.undoStack.slice(-49), snap],
        redoStack: [],
      }))
    },

    undo: () => {
      const { undoStack } = get()
      if (undoStack.length === 0) return
      const prev    = undoStack[undoStack.length - 1]
      const current = snapshot(get())
      set((s) => ({
        ...prev,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack, current],
      }))
    },

    redo: () => {
      const { redoStack } = get()
      if (redoStack.length === 0) return
      const next    = redoStack[redoStack.length - 1]
      const current = snapshot(get())
      set((s) => ({
        ...next,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack, current],
      }))
    },

    // === SHIPS ===

    /**
     * Add a ship to the battle from a profile.
     * @param {import('../data/defaultProfiles.js').ShipProfile} profile
     * @param {string} faction
     * @param {string} startBand — initial range band for all pair relationships
     * @param {string} [color] — token colour; defaults to faction colour
     */
    addShip: wh((profile, faction, startBand, color) => {
      const ship = shipFromProfile(profile, faction, startBand, color)
      const { ships, log, round, phase, rangeBands, initiativeOrder } = get()

      // Register this ship's range band vs every existing ship
      const newBands = { ...rangeBands }
      for (const other of ships) {
        const key = pairKey(ship.id, other.id)
        if (!newBands[key]) newBands[key] = startBand
      }

      // Initiative is rolled once, before combat (fixed order for the whole battle) — a ship
      // added after the order exists would never get a turn, so it joins at the tail. // issue #87
      const joinsOrder = initiativeOrder.length > 0

      set((s) => ({
        ships:      [...s.ships, ship],
        rangeBands: newBands,
        initiativeOrder: joinsOrder ? [...s.initiativeOrder, ship.id] : s.initiativeOrder,
        log: [...log, makeLogEntry({
          round, phase, type: 'system',
          message: `${profile.name} (${faction}) entered the battle at ${startBand} range.${joinsOrder ? ' Added at the end of the initiative order.' : ''}`,
          shipId: ship.id,
        })],
      }))
    }),

    /**
     * Remove a ship from the battle.
     * @param {string} shipId
     */
    removeShip: wh((shipId) => !!get().ships.find((s) => s.id === shipId), (shipId) => {
      const { log, round, phase } = get()
      const ship = get().ships.find((s) => s.id === shipId)
      // Pair keys are `idA::idB` — drop every pair involving the removed ship.
      const withoutShip = (record) => Object.fromEntries(
        Object.entries(record).filter(([key]) => !key.split('::').includes(shipId)),
      )
      set((s) => {
        // Removing a ship that sits before the current actor shifts everyone down one slot —
        // decrement the pointer so the current actor keeps their turn. Removing the current
        // actor needs no shift: the next ship slides into the same index. // issue #86
        const removedPos = s.initiativeOrder.indexOf(shipId)
        const currentActorIndex = removedPos !== -1 && removedPos < s.currentActorIndex
          ? s.currentActorIndex - 1
          : s.currentActorIndex
        return {
          ships: s.ships
            .filter((sh) => sh.id !== shipId)
            .map((sh) => sh.ewTarget === shipId ? { ...sh, ewTarget: null, ewEffect: 0 } : sh),
          initiativeOrder: s.initiativeOrder.filter((id) => id !== shipId),
          currentActorIndex,
          rangeBands:     withoutShip(s.rangeBands),
          distantPursuit: withoutShip(s.distantPursuit),
          drones:         s.drones.filter((d) => d.ownerId !== shipId && d.targetId !== shipId),
          log: [...log, makeLogEntry({
            round, phase, type: 'system',
            message: `${ship?.profile.name ?? shipId} removed from battle.`,
          })],
        }
      })
    }),

    // === INITIATIVE ===

    /**
     * Roll initiative for all ships and set the order. // 2300AD B3 p.54
     * Opposed Tactics(naval) check (INT) by the Captain.
     * Formula: 2D6 + Tactics(naval) + INT DM
     * Player ships accept manual dice overrides; NPC ships auto-roll.
     * @param {Record<string, { dice: number[] }>} [diceOverrides] — per-shipId manual dice (player ships)
     */
    rollAllInitiative: wh((diceOverrides = {}) => {
      const { ships, round } = get()

      const rolled = ships.map((ship) => {
        const captainId    = ship.crewAssignments?.captain ?? null
        const captain      = captainId ? ship.crew.find((c) => c.id === captainId) : null
        const tacticsNaval = captain?.skills.tactics   ?? 0
        const captainInt   = captain?.characteristics.INT ?? 7

        const result = rollInitiative(
          tacticsNaval,
          captainInt,
          diceOverrides[ship.id] ?? null,
        )
        return { id: ship.id, initiative: result.total, result }
      })

      const sorted = [...rolled].sort((a, b) => b.initiative - a.initiative)

      set((s) => ({
        ships: s.ships.map((sh) => {
          const r = rolled.find((r) => r.id === sh.id)
          return r ? { ...sh, initiative: r.initiative, initiativeBreakdown: r.result.breakdown } : sh
        }),
        initiativeOrder:   sorted.map((r) => r.id),
        currentActorIndex: 0,
        log: [
          ...s.log,
          ...rolled.map((r) => makeLogEntry({
            round,
            phase: 'initiative',
            type:  'system',
            message: `Initiative ${s.ships.find((sh) => sh.id === r.id)?.profile.name}: ${r.initiative}`,
            shipId: r.id,
          })),
        ],
      }))
    }),

    /** Set initiative order from the modal after GM rolls. // 2300AD B3 p.54 */
    setInitiativeOrder: wh((orderedIds) => {
      set((s) => ({
        initiativeOrder: orderedIds,
        ships: s.ships.map((sh) => {
          const rank = orderedIds.indexOf(sh.id)
          return rank === -1 ? sh : { ...sh, initiative: orderedIds.length - rank }
        }),
        log: [...s.log, makeLogEntry({
          round: s.round, phase: 'initiative', type: 'system',
          message: `Initiative order set: ${orderedIds.map((id) => s.ships.find((sh) => sh.id === id)?.profile?.name ?? id).join(' → ')}`,
        })],
      }))
    }),

    // === STAGE / TURN ===

    /**
     * Advance to the next stage via STAGE_ORDER (setup → initiative → combat).
     * // 2300AD B3 p.53. Once in 'combat', rounds advance via advanceActor
     * (ends a ship's turn) and startNextRound (after the last ship's turn ends),
     * not via this action — there is no next stage after 'combat' to walk to.
     */
    advancePhase: wh(() => {
      const { phase } = get()
      const idx = STAGE_ORDER.indexOf(phase)
      if (idx === -1 || idx === STAGE_ORDER.length - 1) return // already in 'combat' — no-op

      const nextStage = STAGE_ORDER[idx + 1]
      set((s) => ({
        phase:             nextStage,
        currentActorIndex: 0,
        log: [...s.log, makeLogEntry({
          round: s.round, phase: nextStage, type: 'system',
          message: `Stage: ${nextStage.toUpperCase()}`,
        })],
      }))
    }),

    /**
     * End the current actor's (ship's) turn; advance to the next ship in
     * initiativeOrder, skipping destroyed ships. Actions remaining are tracked
     * per-role on the ship (actionsRemaining), not by this pointer — a ship may
     * end its turn with unspent actions if the GM chooses to move on. // 2300AD B3 p.53
     */
    advanceActor: wh(() => {
      const { initiativeOrder, currentActorIndex, ships } = get()

      let next = currentActorIndex + 1
      while (next < initiativeOrder.length) {
        const nextShip = ships.find((s) => s.id === initiativeOrder[next])
        if (!nextShip?.isDestroyed) break
        next++
      }

      set(() => ({ currentActorIndex: next }))
    }),

    /**
     * Spend one of a ship's per-role actions this round. // 2300AD B3 p.53
     * No-op (returns false via the guard) if that role has none left — callers
     * can fire this defensively without pre-checking the budget everywhere.
     * @param {string} shipId
     * @param {string} role
     */
    spendCrewAction: wh(
      (shipId, role) => (get().ships.find((s) => s.id === shipId)?.actionsRemaining?.[role] ?? 0) > 0,
      (shipId, role) => {
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh,
            actionsRemaining: { ...sh.actionsRemaining, [role]: Math.max(0, (sh.actionsRemaining[role] ?? 0) - 1) },
          }),
        }))
      },
    ),

    /**
     * Computer-run PDC intercept — "The Ship's Computer can also use the Fire Control
     * program to run dedicated point-defence systems... up to a maximum number of targets
     * equal to TL-4." // 2300AD B3 p.56, issue #57. Independent of the crew Gunnery action
     * budget (spendCrewAction) — the ship's computer is acting, not a crew member. Capped by
     * getPdcComputerCap(ship.TL); the guard below blocks the call once the cap is reached.
     * @param {string} shipId
     */
    recordPdcIntercept: wh(
      (shipId) => {
        const ship = get().ships.find((s) => s.id === shipId)
        return !!ship && (ship.pdcInterceptsUsed ?? 0) < getPdcComputerCap(ship.TL)
      },
      (shipId) => {
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh,
            pdcInterceptsUsed: (sh.pdcInterceptsUsed ?? 0) + 1,
          }),
        }))
      },
    ),

    /**
     * Captain's Order: spend one of the Captain's own actions to grant another
     * role +1 action this round. Distinct from Commands (applyCommand), which is
     * a DM+1/+2 buff activating next round — this is an immediate action-economy
     * transfer, no check required. // 2300AD B3 p.53
     * @param {string} shipId
     * @param {string} role — recipient role
     */
    grantExtraAction: wh(
      (shipId) => (get().ships.find((s) => s.id === shipId)?.actionsRemaining?.captain ?? 0) > 0,
      (shipId, role) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh,
            actionsRemaining: {
              ...sh.actionsRemaining,
              captain: Math.max(0, sh.actionsRemaining.captain - 1),
              [role]:  (sh.actionsRemaining[role] ?? 0) + 1,
            },
          }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: `🎖 ${ship?.profile.name}: Captain issues an order — +1 action to ${role} this round.`,
          })],
        }))
      },
    ),

    // === MOVEMENT ===

    /**
     * Apply the resolved Effect of an opposed Pilot check (Open/Close) to a
     * ship pair's range band. // 2300AD B3 p.54
     * @param {string} shipAId
     * @param {string} shipBId
     * @param {string} actingShipId — the ship whose Pilot attempted the manoeuvre
     * @param {'closer' | 'farther'} direction
     * @param {number} bandsChanged — the check's Effect (bands moved), ≥ 1
     */
    manoeuvre: wh(
      (shipAId, shipBId) =>
        !!get().ships.find((s) => s.id === shipAId) &&
        !!get().ships.find((s) => s.id === shipBId),
      (shipAId, shipBId, actingShipId, direction, bandsChanged) => {
        const { rangeBands, round, phase } = get()
        const key         = pairKey(shipAId, shipBId)
        const currentBand = rangeBands[key] ?? 'Long'
        const newBand     = moveBands(currentBand, direction, bandsChanged)
        const bandChanged = newBand !== currentBand

        if (!bandChanged) return

        const actor = get().ships.find((s) => s.id === actingShipId)
        const other = get().ships.find((s) => s.id === (actingShipId === shipAId ? shipBId : shipAId))

        set((s) => {
          // Pursuit tracking for "combat ends one round after Distant" // 2300AD B3 p.54.
          // Countdown starts only via a resolved Open/Close Pilot check (this action) —
          // not a GM override (setRangeBand) — and clears the moment the pair leaves
          // Distant again (re-engaged).
          const distantPursuit = { ...s.distantPursuit }
          if (currentBand !== 'Distant' && newBand === 'Distant') {
            distantPursuit[key] = { since: round, ended: false }
          } else if (newBand !== 'Distant') {
            delete distantPursuit[key]
          }

          return {
            rangeBands: { ...s.rangeBands, [key]: newBand },
            distantPursuit,
            log: [...s.log, makeLogEntry({
              round, phase, type: 'manoeuvre',
              message: `${actor?.profile.name} ↔ ${other?.profile.name}: ${currentBand} → ${newBand} (Pilot Effect ${bandsChanged})`,
            })],
          }
        })
      },
    ),

    /**
     * Set the range band between two ships directly (GM override).
     * A GM override never starts a Distant-pursuit countdown (that's tied to a resolved
     * Open/Close Pilot check, see `manoeuvre`) but does clear one if it takes the pair out
     * of Distant — the GM has manually re-engaged them. // 2300AD B3 p.54
     * @param {string} shipAId
     * @param {string} shipBId
     * @param {string} band
     */
    setRangeBand: wh((shipAId, shipBId, band) => {
      const key = pairKey(shipAId, shipBId)
      set((s) => {
        const distantPursuit = { ...s.distantPursuit }
        if (band !== 'Distant') delete distantPursuit[key]
        return {
          rangeBands: { ...s.rangeBands, [key]: band },
          distantPursuit,
        }
      })
    }),

    /**
     * Set B3 evasion DM for a ship from an opposed Pilot check result. // 2300AD B3 p.54
     * @param {string} shipId
     * @param {number} dm — negative or 0 (e.g. -1, -2); +1 if enemy wins badly
     */
    setEvasionDm: wh((shipId) => !!get().ships.find((s) => s.id === shipId), (shipId, dm) => {
      set((s) => ({
        ships: s.ships.map((sh) => sh.id !== shipId ? sh : { ...sh, evasionDm: dm }),
      }))
    }),

    // === HULL & DAMAGE ===

    /**
     * Apply hull damage to a ship (after armour reduction).
     * @param {string} shipId
     * @param {number} netDamage
     * @param {string} [sourceShipId]
     */
    applyDamage: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, netDamage, _sourceShipId = null) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const newHull     = Math.max(0, ship.currentHull - netDamage)
        const isDestroyed = newHull <= 0

        // Drones are "operated from a ship" (2300AD B3 p.53): a destroyed owner leaves no
        // Remote Pilot, so its drones go inert. B3 sources no control hand-off to an ally. // issue #94
        // A drone whose target is destroyed has nothing left to engage: it goes inert too. // issue #96
        const lostDrones = isDestroyed
          ? get().drones.filter((d) => (d.ownerId === shipId || d.targetId === shipId) && isDroneActive(d))
          : []
        const lostIds = new Set(lostDrones.map((d) => d.id))

        set((s) => ({
          drones: lostIds.size === 0
            ? s.drones
            : s.drones.map((d) => lostIds.has(d.id) ? { ...d, detonated: true } : d),
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, currentHull: newHull, isDestroyed },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'damage', shipId,
            message: isDestroyed
              ? `💀 ${ship.profile.name} DESTROYED (${netDamage} hull damage).`
              : `${ship.profile.name} takes ${netDamage} hull damage (${newHull}/${ship.hullPoints} remaining).`,
          }), ...lostDrones.map((d) => makeLogEntry({
            round, phase, type: 'action', shipId,
            message: d.ownerId === shipId
              ? `${WEAPONS[d.weaponId]?.name ?? d.weaponId}: control lost — owner destroyed.`
              : `${WEAPONS[d.weaponId]?.name ?? d.weaponId}: target destroyed — drone inert.`,
          }))],
        }))
      },
    ),

    /**
     * Record a critical hit on a ship system. Severity = Effect-5, or the previous
     * severity+1, whichever is higher (CRB p.169), capped at the system's max.
     * @param {string} shipId
     * @param {string} system — key from CRITICAL_HIT_SYSTEMS
     * @param {number} effect — the triggering attack roll's Effect
     */
    addCriticalHit: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, system, effect) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const prevSeverity = ship.criticalTracks[system] ?? 0
        const newSeverity  = computeCriticalSeverity(effect, prevSeverity, system)

        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : {
              ...sh,
              criticalTracks: { ...sh.criticalTracks, [system]: newSeverity },
            },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'critical', shipId,
            message: `⚠ ${ship.profile.name}: ${system} critical hit — severity ${newSeverity}.`,
          })],
        }))
      },
    ),

    /**
     * Record a Surface Fixture hit. Increments hit count (max 5 for radiator, 3 for others).
     * @param {string} shipId
     * @param {string} system — key from SURFACE_FIXTURE_SYSTEMS
     */
    addSurfaceFixtureHit: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, system) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return
        const prev = ship.surfaceFixtureTracks?.[system] ?? 0
        const next = prev + 1
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : {
              ...sh,
              surfaceFixtureTracks: { ...(sh.surfaceFixtureTracks ?? {}), [system]: next },
            },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'critical', shipId,
            message: `⚡ ${ship.profile.name}: surface fixture ${system} hit #${next}.`,
          })],
        }))
      },
    ),

    /**
     * Reduce a critical hit track severity (from repair). The repair is temporary, not
     * permanent (only Hull-point repair is permanent) — B3 p.57: Effect 1-4 lasts 1D
     * rounds, Effect 5+ lasts the remainder of combat (no relapse tracked). Relapse is
     * applied at the start of the round it expires on, in buildNextRoundState. // issue #64
     * @param {string} shipId
     * @param {string} system
     * @param {number} effect — the Emergency Repair check's Effect, determines duration
     */
    reduceCriticalSeverity: wh(
      (shipId, system) => {
        const ship = get().ships.find((s) => s.id === shipId)
        return !!(ship && (ship.criticalTracks[system] ?? 0) > 0)
      },
      (shipId, system, effect = 0) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const current = ship.criticalTracks[system] ?? 0
        const next    = Math.max(0, current - 1)
        const expiresRound = effect >= 5 ? null : round + roll1D6()

        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : {
              ...sh,
              criticalTracks: { ...sh.criticalTracks, [system]: next },
              criticalRepairExpiry: { ...sh.criticalRepairExpiry, [system]: expiresRound },
            },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: expiresRound == null
              ? `🔧 ${ship.profile.name}: ${system} repaired to severity ${next} (lasts rest of combat).`
              : `🔧 ${ship.profile.name}: ${system} repaired to severity ${next} (holds until round ${expiresRound}).`,
          })],
        }))
      },
    ),

    /**
     * Restore hull points (from emergency repair action).
     * @param {string} shipId
     * @param {number} amount
     */
    repairHull: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, amount) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const newHull = Math.min(ship.hullPoints, ship.currentHull + amount)
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, currentHull: newHull, isDestroyed: false },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: `🔧 ${ship.profile.name}: repaired ${amount} hull (${newHull}/${ship.hullPoints}).`,
          })],
        }))
      },
    ),

    /**
     * Deploy Defensive Screens for the first time this battle — free, no reload
     * consumed. A Gunner Action, mutually exclusive with firing that round // 2300AD B3 p.55, p.62
     * (the GM advances the turn via advanceActor() same as for a normal attack).
     * @param {string} shipId
     */
    deployScreens: wh(
      (shipId) => {
        const ship = get().ships.find((s) => s.id === shipId)
        return !!(ship && ship.screenRating > 0 && !ship.screenDeployed)
      },
      (shipId) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh, screenDeployed: true, screenCurrentRating: sh.screenRating,
          }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: `🛡️ ${ship.profile.name}: Defensive Screens deployed (Rating ${ship.screenRating}).`,
          })],
        }))
      },
    ),

    /**
     * Recharge depleted Defensive Screens using a carried reload — a Gunner
     * Action, mutually exclusive with firing that round. // 2300AD B3 p.55, p.62
     * @param {string} shipId
     */
    rechargeScreens: wh(
      (shipId) => {
        const ship = get().ships.find((s) => s.id === shipId)
        return !!(ship && ship.screenDeployed && ship.screenCurrentRating < ship.screenRating && ship.screenReloads > 0)
      },
      (shipId) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        const newReloads = ship.screenReloads - 1
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh, screenCurrentRating: sh.screenRating, screenReloads: newReloads,
          }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: `🛡️ ${ship.profile.name}: Defensive Screens recharged to Rating ${ship.screenRating} (${newReloads} reload(s) left).`,
          })],
        }))
      },
    ),

    /**
     * Deplete a ship's active screen by 1 — triggered by any hit against it,
     * regardless of damage dealt. // 2300AD B3 p.62
     * @param {string} shipId
     */
    depleteScreens: wh(
      (shipId) => {
        const ship = get().ships.find((s) => s.id === shipId)
        return !!(ship && ship.screenCurrentRating > 0)
      },
      (shipId) => {
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh, screenCurrentRating: sh.screenCurrentRating - 1,
          }),
        }))
      },
    ),

    /**
     * Patch arbitrary fields on a ship instance (used for crew/assignment updates).
     * If the patch touches crew or crewAssignments, recompute actionsRemaining in
     * the same call so a mid-round crew reassignment takes effect immediately.
     * // 2300AD B3 p.53
     * @param {string} shipId
     * @param {object} patch
     */
    updateShip: (shipId, patch) => {
      set((s) => ({
        ships: s.ships.map((sh) => {
          if (sh.id !== shipId) return sh
          const next = { ...sh, ...patch }
          if ('crew' in patch || 'crewAssignments' in patch) {
            next.actionsRemaining = buildActionBudget(next.crewAssignments, next.crew)
          }
          return next
        }),
      }))
    },

    /**
     * Toggle a signature-modifier flag on a ship. // 2300AD B3 p.57
     * Allowed flags: radiatorsRetracted, heatSinkActive, solarPanelsExtended,
     *                spinHabitatRetracted, reactionDriveActive, activeSensorsOn, stealthActive
     * Also used for isStationary — not a Signature modifier, but an attack-DM/damage
     * condition on the target (DM+2, ×2 damage — 2300AD B3 p.56, see getEasyTargetAttackDm).
     * @param {string} shipId
     * @param {string} flag
     */
    toggleShipFlag: wh((shipId, _flag) => !!get().ships.find((s) => s.id === shipId), (shipId, flag) => {
      const { round, phase } = get()
      const ship = get().ships.find((s) => s.id === shipId)
      if (!ship) return
      // Heat Sink running out while radiators are retracted: "the ship will take double the
      // critical hits" (B3 p.57) — informational, the GM applies it. // issue #82
      const heatSinkEndsRetracted = flag === 'heatSinkActive' && ship.heatSinkActive && ship.radiatorsRetracted
      set((s) => ({
        ships: s.ships.map((sh) => {
          if (sh.id !== shipId) return sh
          const next = { ...sh, [flag]: !sh[flag] }
          // Track WHEN the radiators were retracted so only rounds after the first owe a crit.
          if (flag === 'radiatorsRetracted') next.radiatorsRetractedSince = next.radiatorsRetracted ? round : null
          return next
        }),
        log: heatSinkEndsRetracted
          ? [...s.log, makeLogEntry({
              round, phase, type: 'critical', shipId,
              message: `🔥 ${ship.profile.name}: heat sink exhausted with radiators retracted — double critical hits until they are extended (B3 p.57).`,
            })]
          : s.log,
      }))
    }),

    /**
     * Record that a weapon slot's laser focal array started deploying this round: the
     * first Gunner check from a retracted array takes DM-2 that round only, then the array
     * stays deployed. No-op if already deployed (so repeat rolls don't churn undo history).
     * // 2300AD B3 p.53, issue #83
     * @param {string} shipId
     * @param {number} slotIdx — index into ship.weapons[]
     */
    markArrayDeployed: wh(
      (shipId, slotIdx) => get().ships.find((s) => s.id === shipId)?.weapons?.[slotIdx]?.arrayDeployedRound === null,
      (shipId, slotIdx) => {
        const { round } = get()
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh,
            weapons: sh.weapons.map((w, i) => i === slotIdx ? { ...w, arrayDeployedRound: round } : w),
          }),
        }))
      },
    ),

    /**
     * GM toggle: mark every weapon slot's laser array as already deployed before the battle
     * (deployed = true) or retracted (false). // 2300AD B3 p.53, issue #83
     * @param {string} shipId
     * @param {boolean} deployed
     */
    setArraysDeployed: wh((shipId) => !!get().ships.find((s) => s.id === shipId), (shipId, deployed) => {
      set((s) => ({
        ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
          ...sh,
          weapons: sh.weapons.map((w) => ({ ...w, arrayDeployedRound: deployed ? ARRAY_PRE_DEPLOYED : null })),
        }),
      }))
    }),

    /**
     * Clear a ship's pending per-round heat-crit reminders — rolled via the crit modal or
     * waived by the GM (e.g. Power already reduced). // 2300AD B3 p.57–58, issue #82
     * @param {string} shipId
     */
    dismissHeatCrit: wh((shipId) => !!get().ships.find((s) => s.id === shipId), (shipId) => {
      set((s) => ({
        ships: s.ships.map((sh) => sh.id !== shipId ? sh : { ...sh, pendingHeatCrits: [] }),
      }))
    }),

    /**
     * Consume the first pending heat-crit reason once its critical step is finished (applied or
     * skipped) — so closing the chained crit modal midway leaves the unresolved ones owed.
     * // 2300AD B3 p.57–58, issue #98
     * @param {string} shipId
     */
    resolveHeatCrit: wh((shipId) => !!get().ships.find((s) => s.id === shipId)?.pendingHeatCrits?.length, (shipId) => {
      set((s) => ({
        ships: s.ships.map((sh) => sh.id !== shipId ? sh : { ...sh, pendingHeatCrits: sh.pendingHeatCrits.slice(1) }),
      }))
    }),

    /**
     * Reduce current armour (from armour critical hit effects).
     * @param {string} shipId
     * @param {number} reduction
     */
    reduceArmour: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, reduction) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const newArmour = Math.max(0, ship.currentArmour - reduction)
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, currentArmour: newArmour },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'critical', shipId,
            message: `🛡 ${ship.profile.name}: armour reduced to ${newArmour}.`,
          })],
        }))
      },
    ),

    /**
     * Reduce current TAC Speed (from stutterwarp critical hit effects).
     * @param {string} shipId
     * @param {number} reduction
     */
    reduceTacSpeed: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, reduction) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        if (!ship) return

        const newTacSpeed = Math.max(0, ship.currentTacSpeed - reduction)
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, currentTacSpeed: newTacSpeed },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'critical', shipId,
            message: `⚡ ${ship.profile.name}: TAC Speed reduced to ${newTacSpeed}.`,
          })],
        }))
      },
    ),

    /**
     * Set a weapon's offline/destroyed status.
     * @param {string} shipId
     * @param {number} weaponIndex — index in ship.weapons[]
     * @param {{ offline?: boolean, destroyed?: boolean }} status
     */
    setWeaponStatus: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, weaponIndex, status) => {
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : {
              ...sh,
              weapons: sh.weapons.map((w, i) =>
                i !== weaponIndex ? w : { ...w, ...status },
              ),
            },
          ),
        }))
      },
    ),

    // === ACTIONS PHASE ===

    /**
     * Apply Electronic Warfare against a target. // 2300AD B3 p.54
     * Effect 1–4 → target suffers DM−1; Effect 5–6 → DM−2 (capped, not
     * linear with Effect). Effect ≤−5 → the jam backfires and the target
     * instead gains DM+1, having triangulated the jammer's emissions.
     * @param {string} attackerId
     * @param {string} targetId
     * @param {number} effect — check effect
     */
    applyEW: wh(
      (attackerId, targetId) =>
        !!get().ships.find((s) => s.id === attackerId) &&
        !!get().ships.find((s) => s.id === targetId),
      (attackerId, targetId, effect) => {
        const { round, phase } = get()
        const attacker = get().ships.find((s) => s.id === attackerId)
        const target   = get().ships.find((s) => s.id === targetId)
        const penalty  = effect >= 5 ? -2 : effect >= 0 ? -1 : effect <= -5 ? 1 : 0

        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== attackerId ? sh : { ...sh, ewTarget: targetId, ewEffect: penalty },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId: attackerId,
            message: penalty < 0
              ? `📡 ${attacker?.profile.name} jamming ${target?.profile.name} (DM${penalty} to ${target?.profile.name}'s attacks).`
              : penalty > 0
                ? `📡 ${attacker?.profile.name}'s jam on ${target?.profile.name} backfired — ${target?.profile.name} gains DM+1 to attacks.`
                : `📡 ${attacker?.profile.name} jamming attempt on ${target?.profile.name} had no effect.`,
          })],
        }))
      },
    ),

    /**
     * Captain issues a Command to one crew role of their own ship. // 2300AD B3 p.54
     * "A captain can issue one command per combat round PER LEVEL OF THEIR LEADERSHIP SKILL...
     * On Effect 1–4, the recipient gains DM+1 to their actions for that combat round. On
     * Effect 5–6, they receive DM+2." A Captain with Leadership 3 can therefore issue three
     * separate Commands to three different crew roles in the same round — the per-round cap
     * is the Captain's shared actionsRemaining.captain budget, enforced in ActionModal.jsx, not
     * here. Applies immediately, THIS round, matching B3's literal "for that combat round" —
     * the Captain "always acts first among the crew" (B3 p.53), so a Command issued early in
     * a ship's turn is available to other roles' actions later that same round.
     * Re-issuing to a role already commanded this round replaces that role's DM.
     *
     * A negative dm (-1) represents a crew member disobeying the order instead — B3 p.54:
     * "Crew members who disobey the order suffer DM-1 to their actions for that combat
     * round." No check, no action spent (it's the disobeying crew member's own choice, not
     * a Captain action) — set directly from ActionModal's markDisobeyed, bypassing the
     * Leadership-roll UI. // issue #39
     * @param {string} shipId
     * @param {string} role — crew role receiving the order (pilot, gunner_turret, etc.)
     * @param {number} dm — 1, 2, or -1 (disobeyed)
     */
    applyCommand: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, role, dm) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        set((s) => ({
          ships: s.ships.map((sh) => sh.id !== shipId ? sh : {
            ...sh,
            commandBonus: [
              ...(sh.commandBonus ?? []).filter((cb) => cb.role !== role),
              { role, dm },
            ],
          }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: dm < 0
              ? `⚠ ${ship?.profile.name}: ${role} disobeyed the Captain's order — DM${dm} this round.`
              : `🎖 ${ship?.profile.name}: Command issued to ${role} — DM+${dm} this round.`,
          })],
        }))
      },
    ),

    /**
     * Add a GM-defined hazard to a ship (fire, breach, fuel leak, etc.).
     * Purely GM-managed bookkeeping, no B3/CRB mechanic behind it — see issue #53. // issue #74
     * @param {string} shipId
     * @param {string} label
     */
    addHazard: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, label) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        const hazard = { id: uuidv7(), label }
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, hazards: [...(sh.hazards ?? []), hazard] },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'system', shipId,
            message: `⚠ ${ship?.profile.name}: hazard added — ${label}.`,
          })],
        }))
      },
    ),

    /**
     * Remove a hazard from a ship — purely GM-managed, no skill check gates this (issue #53).
     * @param {string} shipId
     * @param {string} hazardId
     */
    removeHazard: wh(
      (shipId) => !!get().ships.find((s) => s.id === shipId),
      (shipId, hazardId) => {
        const { round, phase } = get()
        const ship = get().ships.find((s) => s.id === shipId)
        const hazard = (ship?.hazards ?? []).find((h) => h.id === hazardId)
        set((s) => ({
          ships: s.ships.map((sh) =>
            sh.id !== shipId ? sh : { ...sh, hazards: (sh.hazards ?? []).filter((h) => h.id !== hazardId) },
          ),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action', shipId,
            message: `🔧 ${ship?.profile.name}: hazard cleared — ${hazard?.label ?? hazardId}.`,
          })],
        }))
      },
    ),

    // === DRONES / MISSILES — 2300AD B3 p.55–56, p.61 ===
    // See doc/drone-combat-redesign-spec.md — each launched drone/missile is an
    // individually tracked unit that closes range on its own TAC Speed and resolves
    // its own 3-step Firing Solution, rather than an abstract CRB-style "salvo".

    /**
     * Launch a single combat drone/missile at a target. // 2300AD B3 p.61
     * Each unit is tracked individually — launch multiple times for a multi-drone strike.
     * @param {string} ownerId — launching ship
     * @param {string} targetId
     * @param {string} weaponId — 'ritage1' | 'ritage2' | 'whiskey' | 'aero12' | 'kingfisher'
     */
    launchDrone: wh(
      (ownerId, targetId) =>
        !!get().ships.find((s) => s.id === ownerId) &&
        !!get().ships.find((s) => s.id === targetId),
      (ownerId, targetId, weaponId) => {
        const { round, phase, rangeBands } = get()
        const weapon      = WEAPONS[weaponId]
        const launchBand  = rangeBands[pairKey(ownerId, targetId)] ?? 'Long'
        const owner       = get().ships.find((s) => s.id === ownerId)
        const target      = get().ships.find((s) => s.id === targetId)

        const drone = {
          id: uuidv7(),
          ownerId,
          targetId,
          weaponId,
          currentBand:      launchBand,
          ownerBand:        'Adjacent', // distance from owner — grows each round via advanceDroneOneRound, B3 p.55 lightspeed lag, issue #49
          roundsElapsed:    0,
          enduranceRounds:  weapon?.enduranceRounds ?? 10,
          shotsRemaining:   weapon?.magazine ?? 1, // Ritage-1: 5, Whiskey (battery): 3, Ritage-2/detonation: 1 // B3 p.61, issue #62
          destroyed:        false,
          detonated:        false,
          launchedRound:    round,
        }

        set((s) => ({
          drones: [...s.drones, drone],
          log: [...s.log, makeLogEntry({
            round, phase, type: 'attack', shipId: ownerId,
            message: `🚀 ${owner?.profile.name} launched ${weapon?.name ?? weaponId} at ${target?.profile.name} from ${launchBand}.`,
          })],
        }))
      },
    ),

    /**
     * Point Defence intercepts a single drone/missile. // 2300AD B3 p.55–56
     * One check per target — a PDC can attempt up to TL-4 of these per round (GM-tracked).
     * @param {string} droneId
     */
    interceptDrone: wh(
      (droneId) => !!get().drones.find((d) => d.id === droneId),
      (droneId) => {
        const { round, phase } = get()
        const drone  = get().drones.find((d) => d.id === droneId)
        const weapon = WEAPONS[drone?.weaponId]
        set((s) => ({
          drones: s.drones.map((d) => d.id !== droneId ? d : { ...d, destroyed: true }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'action',
            message: `🛡 Point Defence destroyed ${weapon?.name ?? drone?.weaponId ?? 'drone'}.`,
          })],
        }))
      },
    ),

    /**
     * Consume one shot from a drone/missile's magazine after its attack resolves (hit or
     * miss). Ritage-1 (5 shots) and Whiskey battery-laser mode (3 shots) survive to attack
     * again in a later round until their magazine is exhausted; Ritage-2 and Whiskey's
     * detonation mode are always single-use — a nuclear warhead that destroys the drone
     * regardless of any remaining battery charge. // 2300AD B3 p.56, p.61, issue #62
     * Damage itself is applied by the caller via applyDamage, same as AttackModal.
     * @param {string} droneId
     * @param {boolean} [usedDetonationMode] — Whiskey's single-use nuclear warhead this shot
     */
    detonateDrone: wh(
      (droneId) => !!get().drones.find((d) => d.id === droneId),
      (droneId, usedDetonationMode = false) => {
        const { round, phase } = get()
        const drone  = get().drones.find((d) => d.id === droneId)
        const weapon = WEAPONS[drone?.weaponId]
        const shotsLeft = Math.max(0, (drone?.shotsRemaining ?? 1) - 1)
        const exhausted  = usedDetonationMode || shotsLeft <= 0
        set((s) => ({
          drones: s.drones.map((d) => d.id !== droneId ? d : {
            ...d,
            shotsRemaining: shotsLeft,
            detonated: exhausted,
          }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'attack', shipId: drone?.targetId,
            message: exhausted
              ? `${weapon?.name ?? drone?.weaponId ?? 'Drone'} attack resolved — magazine exhausted.`
              : `${weapon?.name ?? drone?.weaponId ?? 'Drone'} attack resolved — ${shotsLeft} shot(s) remaining.`,
          })],
        }))
      },
    ),

    /**
     * Apply the Effect of an opposed Pilot check between a drone and its target. Opening is
     * the target moving away, so `ownerBand` holds; closing goes through `closeDrone`. // 2300AD B3 p.54–55, issue #95
     * @param {string} droneId
     * @param {'closer' | 'farther'} direction
     * @param {number} bandsChanged
     */
    manoeuvreDrone: wh(
      (droneId, direction, bandsChanged) => {
        const drone = get().drones.find((d) => d.id === droneId)
        return !!drone && isDroneActive(drone) &&
          moveBands(drone.currentBand, direction, bandsChanged) !== drone.currentBand
      },
      (droneId, direction, bandsChanged) => {
        const { round, phase } = get()
        const drone   = get().drones.find((d) => d.id === droneId)
        const moved   = direction === 'closer'
          ? closeDrone(drone, bandsChanged)
          : { currentBand: moveBands(drone.currentBand, direction, bandsChanged) }
        const newBand = moved.currentBand
        const target  = get().ships.find((s) => s.id === drone.targetId)

        set((s) => ({
          drones: s.drones.map((d) => d.id !== droneId ? d : { ...d, ...moved }),
          log: [...s.log, makeLogEntry({
            round, phase, type: 'manoeuvre', shipId: drone.targetId,
            message: `${target?.profile.name} ↔ ${WEAPONS[drone.weaponId]?.name ?? drone.weaponId}: ${drone.currentBand} → ${newBand} (Pilot Effect ${bandsChanged})`,
          })],
        }))
      },
    ),

    // === ROUND / PHASE ADVANCEMENT ===

    /**
     * Start the next round (alias for advancePhase called from Actions).
     */
    startNextRound: wh(() => {
      set((s) => buildNextRoundState(s))
    }),

    // === LOG ===

    /** Add a free-form GM log entry. */
    addLogEntry: (message) => {
      set((s) => ({
        log: [...s.log, makeLogEntry({
          round: s.round, phase: s.phase, type: 'info', message,
        })],
      }))
    },

    clearLog: () => set({ log: [] }),

    // === RESET / IMPORT / EXPORT ===

    resetBattle: () => set({
      id:                    uuidv7(),
      name:                  'New Battle',
      round:                 1,
      phase:                 'setup',
      savedAt:               null,
      initiativeOrder:       [],
      currentActorIndex:     0,
      ships:                 [],
      drones:                [],
      rangeBands:            {},
      distantPursuit:        {},
      log:                   [],
      undoStack:             [],
      redoStack:             [],
    }),

    exportBattleState: () => {
      const {
        id, name, round, phase, initiativeOrder, currentActorIndex,
        ships, drones, rangeBands, distantPursuit, log,
      } = get()
      exportBattle({
        id, name, round, phase, initiativeOrder, currentActorIndex,
        ships, drones, rangeBands, distantPursuit, log,
        savedAt: new Date().toISOString(),
      })
    },

    importBattleState: async (file) => {
      const battle = await importBattle(file)
      set({
        id:                    battle.id ?? uuidv7(),
        name:                  battle.name ?? 'Imported Battle',
        round:                 battle.round ?? 1,
        phase:                 battle.phase ?? 'setup',
        initiativeOrder:       battle.initiativeOrder ?? [],
        currentActorIndex:     battle.currentActorIndex ?? 0,
        ships:                 battle.ships ?? [],
        drones:                battle.drones ?? [],
        rangeBands:            battle.rangeBands ?? {},
        distantPursuit:        battle.distantPursuit ?? {},
        log:                   battle.log ?? [],
        undoStack:             [],
        redoStack:             [],
      })
    },

    // === SELECTORS (derived, not stored) ===

    /** Get the range band between two ships. */
    getRangeBand: (shipAId, shipBId) => {
      return get().rangeBands[pairKey(shipAId, shipBId)] ?? 'Long'
    },

    /** Whether any drones/missiles are in engagement range awaiting resolution. */
    hasPendingImpacts: () => get().drones.some((d) =>
      isDroneActive(d) && isDogfightRange(d.currentBand),
    ),
  }
})
