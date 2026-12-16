/**
 * AttackModal — 3-step Firing Solution per 2300AD B3 p.56.
 * Step 1: Sensor Op, Very Difficult (12+) Electronics(sensors) INT.
 * Step 2: Pilot, Difficult (10+) Pilot DEX.
 * Step 3: Gunner, Difficult (10+) Gunner INT.
 * Each step's positive Effect carries as DM to the next step.
 */

import { useState, useMemo } from 'react'
import { useBattleStore } from '../../store/battleStore.js'
import { useUIStore }     from '../../store/uiStore.js'
import { WEAPONS }        from '../../data/weapons.js'
import { SENSOR_TIME_LAG_DM } from '../../data/rangeBands.js'
import { pairKey }        from '../../utils/rangeBands.js'
import { getAssignedSkill, getAssignedCharacteristic, getCommandDm } from '../../utils/crew.js'
import { getCharDM, roll2D6, fmtDm } from '../../utils/dice.js'
import { getRangeDM, rollDamage, rollFullAuto, getAutoScore, isSurfaceFixtureDamage, isInternalCriticalHit, buildCritChain, getWeaponTraitAttackDm, computeEffectiveSignature, getEasyTargetAttackDm, getEasyTargetDamageMultiplier, getAtmosphericTargetDm, getOrtilleryDm, getFireControlDm, getScreenDm, getTargetingSystemDm, getArrayDeploymentDm } from '../../utils/combat.js'
import { DiceInput } from '../forms/DiceInput.jsx'

// ── Constants ─────────────────────────────────────────────────────────────────

const STEP_SETUP  = 0
const STEP_SENSOR = 1
const STEP_PILOT  = 2
const STEP_GUNNER = 3

const STEP_LABELS = {
  [STEP_SENSOR]: 'STEP 1 — SENSOR OPERATOR',
  [STEP_PILOT]:  'STEP 2 — PILOT',
  [STEP_GUNNER]: 'STEP 3 — GUNNER',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── Sub-components ────────────────────────────────────────────────────────────

function DmRow({ label, value }) {
  if (value === 0) return null
  return (
    <div className="flex items-center justify-between text-xs font-mono">
      <span className="text-gunmetal-400">{label}</span>
      <span className={value > 0 ? 'text-emerald-400' : 'text-red-400'}>{fmtDm(value)}</span>
    </div>
  )
}

function DmBreakdown({ rows, total }) {
  return (
    <div className="bg-gunmetal-800/60 border border-gunmetal-700 rounded px-3 py-2 space-y-1">
      {rows.map(([label, value]) => <DmRow key={label} label={label} value={value} />)}
      <div className="border-t border-gunmetal-700 pt-1 mt-1 flex items-center justify-between text-xs font-mono">
        <span className="text-gunmetal-300 tracking-widest">TOTAL DM</span>
        <span className={`font-bold ${total >= 0 ? 'text-bronze-300' : 'text-red-400'}`}>{fmtDm(total)}</span>
      </div>
    </div>
  )
}

function StepIndicator({ current }) {
  return (
    <div className="flex items-center gap-1.5 mb-1">
      {[STEP_SENSOR, STEP_PILOT, STEP_GUNNER].map((s) => (
        <div key={s}
          className={`h-1.5 flex-1 rounded-full transition-colors ${
            current > s  ? 'bg-emerald-600' :
            current === s ? 'bg-bronze-400' :
                            'bg-gunmetal-700'
          }`}
        />
      ))}
    </div>
  )
}

function RollBlock({ dm, onRoll, onManual, result, target, disabled = false }) {
  const [showManual, setShowManual] = useState(false)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <button
          className="px-3 py-1.5 text-xs font-display tracking-widest text-bronze-400 border border-bronze-400/40 hover:bg-bronze-400/10 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          onClick={onRoll}
          disabled={disabled}
        >
          ROLL 2D6
        </button>
        <button
          className="text-xs font-mono text-gunmetal-500 hover:text-gunmetal-400 transition-colors underline"
          onClick={() => setShowManual((v) => !v)}
          disabled={disabled}
        >
          {showManual ? 'hide' : 'enter manually'}
        </button>
      </div>

      {showManual && <DiceInput dm={dm} onChange={onManual} />}

      {result !== null && (
        <div className={`rounded px-3 py-2 border text-xs font-mono space-y-0.5
          ${result.total >= target ? 'bg-emerald-950/60 border-emerald-800' : 'bg-red-950/40 border-red-900/60'}`}>
          <div className="flex items-center justify-between">
            <span className="font-display tracking-widest text-sm">
              {result.total >= target
                ? <span className="text-emerald-400">SUCCESS</span>
                : <span className="text-red-400">FAILURE</span>}
            </span>
            <span className="text-gunmetal-400">
              {result.dice[0]}+{result.dice[1]}{dm !== 0 ? ` ${fmtDm(dm)}` : ''} = {result.total}
            </span>
          </div>
          <div className="text-gunmetal-400">
            Effect: <span className={result.effect >= 0 ? 'text-emerald-400' : 'text-red-400'}>
              {fmtDm(result.effect)}
            </span>
            {result.effect > 0 && (
              <span className="ml-2 text-bronze-400">→ carries as DM to next step</span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────

export function AttackModal({ payload, onClose }) {
  const { attackerId } = payload ?? {}
  const ships          = useBattleStore((s) => s.ships)
  const rangeBands     = useBattleStore((s) => s.rangeBands)
  const applyDamage    = useBattleStore((s) => s.applyDamage)
  const depleteScreens  = useBattleStore((s) => s.depleteScreens)
  const deployScreens   = useBattleStore((s) => s.deployScreens)
  const rechargeScreens = useBattleStore((s) => s.rechargeScreens)
  const spendCrewAction = useBattleStore((s) => s.spendCrewAction)
  const updateShip      = useBattleStore((s) => s.updateShip)
  const round           = useBattleStore((s) => s.round)
  const markArrayDeployed = useBattleStore((s) => s.markArrayDeployed)
  const { openModal }  = useUIStore()

  const attacker = ships.find((s) => s.id === attackerId) ?? ships[0]
  const targets  = ships.filter((s) => s.id !== attacker?.id && !s.isDestroyed)
  const budget   = attacker?.actionsRemaining ?? {}
  // Tracks which roles have already spent an action this Firing Solution session,
  // so re-rolling via ← BACK doesn't double-spend. // 2300AD B3 p.53
  // `key` defaults to `role` for every existing single-use-per-role call site, but the
  // two Engineer assists (Step 1 sensor, Step 2 pilot — issue #26) both draw from the
  // same 'engineer' role and need distinct dedup keys so a second legitimate use isn't
  // silently blocked by the first.
  const [spentRoles, setSpentRoles] = useState(new Set())
  function spendOnce(role, key = role) {
    if (spentRoles.has(key)) return
    spendCrewAction(attacker.id, role)
    setSpentRoles((prev) => new Set(prev).add(key))
  }

  const [step,          setStep]          = useState(STEP_SETUP)
  const [targetId,      setTargetId]      = useState(targets[0]?.id ?? '')
  const [weaponIdx,     setWeaponIdx]     = useState(0)
  const [weaponCount,   setWeaponCount]   = useState(1)
  // Auto X fire mode — Single/Burst/Full Auto selector, Burst default (inert on non-Auto weapons)
  // // 2300AD B3 p.59, Trav2022 CRB p.79
  const [autoMode,      setAutoMode]      = useState('burst')
  // evasionDm auto-reads target.evasionDm (set by ManoeuvreModal's opposed Pilot check // B3 p.54);
  // GM can still override manually for untracked crew — null override means "use the auto value"
  const [evasionDmOverride, setEvasionDmOverride] = useState(null)
  const [step1Result,   setStep1Result]   = useState(null)
  const [step2Result,   setStep2Result]   = useState(null)
  const [step3Result,   setStep3Result]   = useState(null)
  const [damageResult,  setDamageResult]  = useState(null)
  const [applied,       setApplied]       = useState(false)
  // Captain Tactics assist — optional, specific to this single Gunner check // 2300AD B3 p.54, p.56
  const [captainAssistResult, setCaptainAssistResult] = useState(null)
  // Engineer assist — optional, Routine (8+) Engineer (power) INT, one at Step 1 (Sensor)
  // and one at Step 2 (Pilot), each specific to that single check // 2300AD B3 p.56, issue #26
  const [sensorAssistResult, setSensorAssistResult] = useState(null)
  const [pilotAssistResult,  setPilotAssistResult]  = useState(null)

  const target  = ships.find((s) => s.id === targetId)
  const bandKey = attacker && target ? pairKey(attacker.id, target.id) : null
  const band    = bandKey ? (rangeBands[bandKey] ?? 'Long') : 'Long'

  const evasionDm = evasionDmOverride ?? (target?.evasionDm ?? 0)

  const shipWeapons = attacker?.weapons ?? []
  const weaponSlot  = shipWeapons[weaponIdx] ?? { weaponId: 'll98', count: 1, label: '' }
  const weaponId    = weaponSlot.weaponId
  const weapon      = WEAPONS[weaponId]
  const weaponTargetingSystem = weaponSlot.targetingSystem ?? 'none'
  const weaponArrayRound = weaponSlot.arrayDeployedRound // undefined = legacy save, treated as deployed // B3 p.53
  // Which Gunner role's skill/action budget fires this weapon slot — Turret or Bay, each
  // independent (both hard-capped at 1 action/round — Gunnery, B3 p.53). Defaults to
  // 'turret' for slots with no mount set (backward compat). // issue #45
  const gunnerRole  = weaponSlot.mount === 'bay' ? 'gunner_bay' : 'gunner_turret'
  const gunnerLabel = weaponSlot.mount === 'bay' ? 'Bay Gunner' : 'Turret Gunner'

  // ── DM calculations ────────────────────────────────────────────────────────

  // Engineer assist — Routine (8+) Engineer (power) INT, same skill/role regardless of
  // which step it assists // 2300AD B3 p.56, issue #26
  const engineerAssistDms = useMemo(() => {
    if (!attacker) return { skill: 0, intDm: 0, total: 0 }
    const skill = getAssignedSkill('engineer', attacker.crewAssignments, attacker.crew)
    const intDm = getCharDM(getAssignedCharacteristic('engineer', attacker.crewAssignments, attacker.crew))
    const commandDm = getCommandDm(attacker, 'engineer') // B3 p.54
    return { skill, intDm, commandDm, total: skill + intDm + commandDm }
  }, [attacker])

  // Step 1: no Effect band given in B3 for this assist — same raw-Effect pattern as the
  // Step 3 Captain Tactics assist below.
  const sensorAssistDm = sensorAssistResult?.success ? Math.max(0, sensorAssistResult.effect) : 0
  // Step 2: B3 explicitly cross-references the "Boost Tac Speed" Effect bands (p.54) —
  // Effect 1-4 → +1, Effect 5-6 → +2 — for how much this assist raises TAC Speed, just
  // for this one Pilot check (not a persistent ship.currentTacSpeed change).
  const pilotAssistDm = pilotAssistResult?.success
    ? (pilotAssistResult.effect >= 5 ? 2 : pilotAssistResult.effect >= 1 ? 1 : 0)
    : 0

  const step1Dms = useMemo(() => {
    if (!attacker || !target) return { rows: [], total: 0 }
    const sensorSkill = getAssignedSkill('sensor_operator', attacker.crewAssignments, attacker.crew)
    const intChar     = getAssignedCharacteristic('sensor_operator', attacker.crewAssignments, attacker.crew)
    const intDm       = getCharDM(intChar)
    const sig       = computeEffectiveSignature(target) // // 2300AD B3 p.57
    const sensorQDm = attacker.sensors?.dm ?? 0
    const timeLagDm = SENSOR_TIME_LAG_DM[band] ?? 0
    // Evade penalizes both Electronics(sensors) and Gunner checks // 2300AD B3 p.54
    const commandDm = getCommandDm(attacker, 'sensor_operator') // B3 p.54
    const total = sensorSkill + intDm + sig.effective + sensorQDm + timeLagDm + evasionDm + sensorAssistDm + commandDm
    const sigLabel = sig.delta !== 0
      ? `Target Signature (${sig.base}${sig.delta > 0 ? '+' : ''}${sig.delta})`
      : 'Target Signature'
    return {
      rows: [
        ['Sensors skill',      sensorSkill],
        ['INT DM',             intDm],
        [sigLabel,             sig.effective],
        ['Sensor quality',     sensorQDm],
        [`Time-lag (${band})`, timeLagDm],
        ['Target evasion',     evasionDm],
        ...(sensorAssistDm !== 0 ? [['Engineer assist', sensorAssistDm]] : []),
        ...(commandDm !== 0 ? [['Command (Captain)', commandDm]] : []),
      ],
      total,
    }
  }, [attacker, target, band, evasionDm, sensorAssistDm])

  const step1CarryEffect = step1Result ? Math.max(0, step1Result.effect) : 0

  const step2Dms = useMemo(() => {
    if (!attacker) return { rows: [], total: 0 }
    const pilotSkill = getAssignedSkill('pilot', attacker.crewAssignments, attacker.crew)
    const dexChar    = getAssignedCharacteristic('pilot', attacker.crewAssignments, attacker.crew, 'DEX')
    const dexDm      = getCharDM(dexChar)
    const tacSpeed   = attacker.currentTacSpeed ?? attacker.tacSpeed ?? 1
    const commandDm  = getCommandDm(attacker, 'pilot') // B3 p.54
    const total = pilotSkill + dexDm + tacSpeed + step1CarryEffect + pilotAssistDm + commandDm
    return {
      rows: [
        ['Pilot skill',       pilotSkill],
        ['DEX DM',            dexDm],
        ['TAC Speed',         tacSpeed],
        ['Carry (Step 1)',    step1CarryEffect],
        ...(pilotAssistDm !== 0 ? [['Engineer assist (TAC Speed)', pilotAssistDm]] : []),
        ...(commandDm !== 0 ? [['Command (Captain)', commandDm]] : []),
      ],
      total,
    }
  }, [attacker, step1CarryEffect, pilotAssistDm])

  const step2CarryEffect = step2Result ? Math.max(0, step2Result.effect) : 0

  // Captain Tactics assist DM — only counts on a successful roll, using its Effect (min 0) // B3 p.54, p.56
  const captainAssistDm = captainAssistResult?.success ? Math.max(0, captainAssistResult.effect) : 0

  const captainAssistDms = useMemo(() => {
    if (!attacker) return { skill: 0, intDm: 0, total: 0 }
    const skill  = getAssignedSkill('captain', attacker.crewAssignments, attacker.crew)
    const intDm  = getCharDM(getAssignedCharacteristic('captain', attacker.crewAssignments, attacker.crew))
    return { skill, intDm, total: skill + intDm }
  }, [attacker])

  // Operate UTES Array — Gunner develops a Firing Solution alone for this weapon slot,
  // bypassing the Sensor Operator (Very Difficult 12+, Gunner EDU). // 2300AD B3 p.53
  const hasUtesSolution = attacker?.utesSolutionSlotIdx === weaponIdx && attacker?.utesSolutionDm != null
  const utesDevDms = useMemo(() => {
    if (!attacker) return { skill: 0, eduDm: 0, total: 0 }
    const skill = getAssignedSkill(gunnerRole, attacker.crewAssignments, attacker.crew)
    const eduDm = getCharDM(getAssignedCharacteristic(gunnerRole, attacker.crewAssignments, attacker.crew, 'EDU'))
    const commandDm = getCommandDm(attacker, gunnerRole) // B3 p.54
    return { skill, eduDm, commandDm, total: skill + eduDm + commandDm }
  }, [attacker, gunnerRole])
  const [utesDevResult, setUtesDevResult] = useState(null)

  function rollUtesDev() {
    const dice  = roll2D6()
    const base  = dice[0] + dice[1]
    const total = base + utesDevDms.total
    setUtesDevResult({ dice, base, total, effect: total - 12 })
  }

  function manualUtesDev({ dice, total }) {
    setUtesDevResult({ dice, base: dice[0] + dice[1], total, effect: total - 12 })
  }

  function confirmUtesDev() {
    if (!utesDevResult) return
    spendCrewAction(attacker.id, gunnerRole)
    if (utesDevResult.total >= 12) {
      updateShip(attacker.id, { utesSolutionDm: utesDevResult.effect >= 6 ? 2 : 1, utesSolutionSlotIdx: weaponIdx })
    }
    onClose()
  }

  const step3Dms = useMemo(() => {
    if (!attacker || !weapon) return { rows: [], total: 0 }
    const gunnerSkill    = getAssignedSkill(gunnerRole, attacker.crewAssignments, attacker.crew)
    const intChar        = getAssignedCharacteristic(gunnerRole, attacker.crewAssignments, attacker.crew)
    const intDm          = getCharDM(intChar)
    const fireControlDm  = getFireControlDm(attacker.software)
    const rangeDm        = getRangeDM(weaponId, band)
    const weaponTraitDm  = getWeaponTraitAttackDm(weapon.traits) // Accurate +1, Slow −2 // B3 p.59
    // EW penalty: find any ship currently jamming the attacker // B3 p.55
    const jammer = ships.find((s) => s.ewTarget === attacker.id)
    const jammerPenalty = jammer?.ewEffect ?? 0 // already negative
    // Captain's Command this round, if it targeted this weapon's Gunner role // B3 p.54
    const commandDm = getCommandDm(attacker, gunnerRole)
    // Stationary or reaction-drive target — Firing Solution is trivial // B3 p.56
    const easyTargetDm = getEasyTargetAttackDm(target)
    // Planetary surface / atmospheric flight range modifiers, and Ortillery vs. surface targets // B3 p.56, p.59
    const atmosphericDm = getAtmosphericTargetDm(target)
    const ortilleryDm   = getOrtilleryDm(weapon.traits, target)
    // Defensive Screens — negative DM equal to target's active Rating, laser weapons only // B3 p.62
    const screenDm = getScreenDm(target, weapon)
    // Targeting System hardware on this mount (Light TTA/TTA/UTES) — separate, stackable
    // DM from Fire Control software above. // 2300AD B3 p.62
    const targetingSystemDm = getTargetingSystemDm({ targetingSystem: weaponTargetingSystem })
    // Operate UTES Array — a Gunner-developed solution from a previous round, tied to
    // this specific weapon slot, consumed after the next Gunner check. // 2300AD B3 p.53
    const utesSolutionDm = attacker.utesSolutionSlotIdx === weaponIdx ? (attacker.utesSolutionDm ?? 0) : 0
    // Laser focal array still deploying: DM-2 to Gunner checks for that round only. // 2300AD B3 p.53, issue #83
    const arrayDm = getArrayDeploymentDm(weapon, { arrayDeployedRound: weaponArrayRound }, round)
    const total = gunnerSkill + intDm + fireControlDm + rangeDm + step2CarryEffect + evasionDm + weaponTraitDm + jammerPenalty + commandDm + captainAssistDm + easyTargetDm + atmosphericDm + ortilleryDm + screenDm + targetingSystemDm + utesSolutionDm + arrayDm
    return {
      rows: [
        ['Gunner skill',      gunnerSkill],
        ['INT DM',            intDm],
        ['Fire Control',      fireControlDm],
        [`Range (${band})`,   rangeDm],
        ['Carry (Step 2)',    step2CarryEffect],
        ['Evasion penalty',   evasionDm],
        ['Weapon trait',      weaponTraitDm],
        ...(jammerPenalty !== 0 ? [['EW jamming',       jammerPenalty]] : []),
        ...(commandDm     !== 0 ? [['Command (Captain)', commandDm]] : []),
        ...(captainAssistDm !== 0 ? [['Tactics assist',  captainAssistDm]] : []),
        ...(easyTargetDm  !== 0 ? [['Stationary/reaction-drive target', easyTargetDm]] : []),
        ...(atmosphericDm !== 0 ? [['Planetary/atmospheric condition', atmosphericDm]] : []),
        ...(ortilleryDm   !== 0 ? [['Ortillery',         ortilleryDm]] : []),
        ...(screenDm      !== 0 ? [['Defensive Screens', screenDm]] : []),
        ...(targetingSystemDm !== 0 ? [['Targeting System', targetingSystemDm]] : []),
        ...(utesSolutionDm    !== 0 ? [['UTES solution (prev. round)', utesSolutionDm]] : []),
        ...(arrayDm           !== 0 ? [['Array deploying', arrayDm]] : []),
      ],
      total,
    }
  }, [attacker, weaponId, weaponIdx, weaponTargetingSystem, gunnerRole, band, step2CarryEffect, evasionDm, weapon, weaponArrayRound, round, ships, captainAssistDm, target])

  // ── Roll handlers ──────────────────────────────────────────────────────────

  function rollStep1() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + step1Dms.total
    const effect = total - 12  // Very Difficult
    setStep1Result({ dice, base, total, effect })
    spendOnce('sensor_operator')
  }

  function manualStep1({ dice, total }) {
    setStep1Result({ dice, base: dice[0] + dice[1], total, effect: total - 12 })
    spendOnce('sensor_operator')
  }

  function rollStep2() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + step2Dms.total
    const effect = total - 10  // Difficult
    setStep2Result({ dice, base, total, effect })
    spendOnce('pilot')
  }

  function manualStep2({ dice, total }) {
    setStep2Result({ dice, base: dice[0] + dice[1], total, effect: total - 10 })
    spendOnce('pilot')
  }

  function rollCaptainAssist() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + captainAssistDms.total
    const effect = total - 10  // Difficult
    setCaptainAssistResult({ dice, base, total, effect, success: total >= 10 })
    spendOnce('captain')
  }

  function manualCaptainAssist({ dice, total }) {
    setCaptainAssistResult({ dice, base: dice[0] + dice[1], total, effect: total - 10, success: total >= 10 })
    spendOnce('captain')
  }

  function rollSensorAssist() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + engineerAssistDms.total
    const effect = total - 8  // Routine
    setSensorAssistResult({ dice, base, total, effect, success: total >= 8 })
    spendOnce('engineer', 'engineer_sensor')
  }

  function manualSensorAssist({ dice, total }) {
    setSensorAssistResult({ dice, base: dice[0] + dice[1], total, effect: total - 8, success: total >= 8 })
    spendOnce('engineer', 'engineer_sensor')
  }

  function rollPilotAssist() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + engineerAssistDms.total
    const effect = total - 8  // Routine
    setPilotAssistResult({ dice, base, total, effect, success: total >= 8 })
    spendOnce('engineer', 'engineer_pilot')
  }

  function manualPilotAssist({ dice, total }) {
    setPilotAssistResult({ dice, base: dice[0] + dice[1], total, effect: total - 8, success: total >= 8 })
    spendOnce('engineer', 'engineer_pilot')
  }

  // Auto X fire mode — Single/Burst/Full Auto // 2300AD B3 p.59, Trav2022 CRB p.79
  function resolveDamage() {
    const autoScore = getAutoScore(weapon?.traits)
    const armour    = target?.currentArmour ?? 0
    const mult      = getEasyTargetDamageMultiplier(target)
    if (autoMode === 'full' && autoScore > 0) {
      return rollFullAuto(weaponId, weaponCount, armour, null, mult, autoScore)
    }
    return rollDamage(weaponId, weaponCount, armour, null, mult, autoMode === 'burst' ? autoScore : 0)
  }

  function rollStep3() {
    const dice   = roll2D6()
    const base   = dice[0] + dice[1]
    const total  = base + step3Dms.total
    const effect = total - 10  // Difficult
    setStep3Result({ dice, base, total, effect })
    spendOnce(gunnerRole)
    if (weapon?.focalArray) markArrayDeployed(attacker.id, weaponIdx) // array is now deployed — DM-2 holds this round only // B3 p.53
    if (total >= 10) {
      setDamageResult(resolveDamage())
    }
  }

  function manualStep3({ dice, total }) {
    const effect = total - 10
    setStep3Result({ dice, base: dice[0] + dice[1], total, effect })
    spendOnce(gunnerRole)
    if (weapon?.focalArray) markArrayDeployed(attacker.id, weaponIdx) // B3 p.53
    if (total >= 10) {
      const dmgResult = resolveDamage()
      setDamageResult(dmgResult)
    }
  }

  function applyResults() {
    if (!damageResult || !target || applied) return
    applyDamage(target.id, damageResult.net, attacker?.id)
    if (weapon?.isLaser) depleteScreens(target.id) // only laser fire depletes screens // B3 p.62
    const effect = step3Result?.effect ?? 0
    // Improve Critical (Sensor Operator) lowers the threshold for this ship's next shot
    // this round — "next shot" is singular, so it's consumed here regardless of whether
    // it actually produced a crit. // 2300AD B3 p.54
    const critThreshold = attacker.improveCriticalThreshold ?? 6
    if (attacker.improveCriticalThreshold != null) updateShip(attacker.id, { improveCriticalThreshold: null })
    // UTES solution DM applied to "the following Gunner check" (singular) — consumed here
    // the same way, regardless of hit/miss on the roll it fed. // 2300AD B3 p.53
    if (hasUtesSolution) updateShip(attacker.id, { utesSolutionDm: null, utesSolutionSlotIdx: null })
    // Surface Fixture and internal crits are separate rolls — open them in sequence. // B3 p.58, issue #79
    const critChain = buildCritChain({ effect, netDamage: damageResult.net, hullCurrent: target.currentHull, critThreshold, traits: weapon?.traits ?? [] })
    if (critChain.length > 0) {
      openModal('critical-hit', { shipId: target.id, ...critChain[0], queue: critChain.slice(1), step: 0 })
    }
    setApplied(true)
    onClose()
  }

  // ── Early exit ─────────────────────────────────────────────────────────────

  if (!attacker) {
    return (
      <div className="p-6">
        <p className="text-gunmetal-400 font-mono text-sm">No ships in battle.</p>
        <button onClick={onClose} className="mt-4 px-4 py-2 text-xs font-display text-gunmetal-300 border border-gunmetal-600 rounded">CLOSE</button>
      </div>
    )
  }

  // ── Setup screen ───────────────────────────────────────────────────────────

  if (step === STEP_SETUP) {
    return (
      <div className="p-5 space-y-4">
        <div>
          <p className="font-display text-xs text-gunmetal-500 tracking-widest uppercase mb-0.5">FIRING SOLUTION</p>
          <p className="font-display text-bronze-400 text-base tracking-widest">
            {attacker.profile?.name ?? attacker.id}
          </p>
        </div>

        {/* Target selection */}
        <div className="space-y-1">
          <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">TARGET</p>
          <select
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value)
              // The manual evasion override belongs to the previous target
              setEvasionDmOverride(null)
            }}
            className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1.5 focus:border-bronze-400/60 outline-none"
          >
            {targets.map((t) => <option key={t.id} value={t.id}>{t.profile?.name ?? t.id}</option>)}
          </select>
          {target && (
            <p className="font-mono text-[10px] text-gunmetal-500">
              Range: <span className="text-gunmetal-300">{band}</span>
              {' '}· Signature: <span className="text-bronze-400">+{computeEffectiveSignature(target).effective}</span>
              {' '}· Hull: <span className="text-gunmetal-300">{target.currentHull}/{target.hullPoints}</span>
              {' '}· Armour: <span className="text-gunmetal-300">{target.currentArmour ?? target.armour ?? 0}</span>
            </p>
          )}
        </div>

        {/* Weapon selection */}
        <div className="space-y-1">
          <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">WEAPON</p>
          {shipWeapons.length > 0 ? (
            <div className="flex gap-2">
              <select
                value={weaponIdx}
                onChange={(e) => setWeaponIdx(Number(e.target.value))}
                className="flex-1 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1.5 focus:border-bronze-400/60 outline-none"
              >
                {shipWeapons.map((w, i) => (
                  <option key={i} value={i}>
                    {WEAPONS[w.weaponId]?.name ?? w.weaponId}
                    {w.label ? ` — ${w.label}` : ''}
                    {` (${w.mount === 'bay' ? 'Bay' : 'Turret'})`}
                  </option>
                ))}
              </select>
              <select
                value={weaponCount}
                onChange={(e) => setWeaponCount(Number(e.target.value))}
                className="w-16 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1.5 focus:border-bronze-400/60 outline-none"
              >
                <option value={1}>×1</option>
                <option value={2}>×2</option>
                <option value={3}>×3</option>
              </select>
            </div>
          ) : (
            <p className="text-red-400 font-mono text-xs">No weapons mounted.</p>
          )}
          {weapon && (
            <p className="font-mono text-[10px] text-gunmetal-500">
              {weapon.damage}{weaponCount > 1 ? ` (×${weaponCount})` : ''}
              {weapon.traits.length > 0 ? ` · ${weapon.traits.join(', ')}` : ''}
            </p>
          )}
        </div>

        {/* Auto X fire-mode selector — Single/Burst/Full Auto // 2300AD B3 p.59, Trav2022 CRB p.79 */}
        {weapon && getAutoScore(weapon.traits) > 0 && (
          <div className="bg-gunmetal-800/40 border border-gunmetal-700 rounded p-3 space-y-2">
            <p className="font-mono text-[10px] text-gunmetal-400 tracking-widest uppercase">
              Fire Mode ({weapon.name} — Auto {getAutoScore(weapon.traits)})
            </p>
            <div className="flex gap-3">
              {[
                ['single', 'Single'],
                ['burst',  `Burst (+${getAutoScore(weapon.traits)} dmg)`],
                ['full',   `Full Auto (×${getAutoScore(weapon.traits)})`],
              ].map(([mode, label]) => (
                <label key={mode} className="flex items-center gap-1.5 font-mono text-xs text-gunmetal-300 cursor-pointer">
                  <input
                    type="radio"
                    name="autoMode"
                    checked={autoMode === mode}
                    onChange={() => setAutoMode(mode)}
                    className="accent-bronze-400"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Defensive Screens — Gunner Action, alternative to firing this round // B3 p.55, p.62.
            Ship-wide, not tied to a specific weapon mount — deliberately always drawn from
            gunner_turret's budget regardless of the weaponIdx selected above, unlike the
            Firing Solution and Operate UTES Array below (both routed via gunnerRole). // issue #45 */}
        {attacker.screenRating > 0 && (
          <div className="bg-bronze-950/20 border border-bronze-900/50 rounded p-3 space-y-2">
            <p className="font-mono text-[10px] text-bronze-400 tracking-widest uppercase">
              Defensive Screens (Gunner Action — instead of firing this round)
            </p>
            <p className="font-mono text-[10px] text-gunmetal-400">
              Rating {attacker.screenCurrentRating}/{attacker.screenRating} · {attacker.screenReloads} reload(s) left
              {!attacker.screenDeployed && <span className="text-amber-400"> · not yet deployed</span>}
            </p>
            {budget.gunner_turret <= 0 && (
              <p className="font-mono text-[10px] text-red-400">Gunner has no actions left this round (Gunnery cap — B3 p.53).</p>
            )}
            <div className="flex gap-2">
              {!attacker.screenDeployed && (
                <button
                  onClick={() => { spendCrewAction(attacker.id, 'gunner_turret'); deployScreens(attacker.id); onClose() }}
                  disabled={budget.gunner_turret <= 0}
                  className="flex-1 py-1.5 text-xs font-display tracking-widest text-bronze-400 border border-bronze-800 hover:bg-bronze-900/20 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  DEPLOY SCREENS
                </button>
              )}
              {attacker.screenDeployed && attacker.screenCurrentRating < attacker.screenRating && attacker.screenReloads > 0 && (
                <button
                  onClick={() => { spendCrewAction(attacker.id, 'gunner_turret'); rechargeScreens(attacker.id); onClose() }}
                  disabled={budget.gunner_turret <= 0}
                  className="flex-1 py-1.5 text-xs font-display tracking-widest text-bronze-400 border border-bronze-800 hover:bg-bronze-900/20 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  RECHARGE SCREENS (−1 reload)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Evasion DM — auto-read from target.evasionDm (set by ManoeuvreModal's opposed Pilot check), overridable */}
        <div className="space-y-1">
          <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">
            TARGET EVASION DM <span className="text-gunmetal-600 normal-case">(opposed Pilot check // B3 p.54 — applies to Sensor + Gunner checks)</span>
          </p>
          <div className="flex items-center gap-2">
            <input
              type="number" min={-10} max={2} value={evasionDm}
              onChange={(e) => setEvasionDmOverride(Math.min(2, Number(e.target.value) || 0))}
              className="w-20 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1.5 focus:border-bronze-400/60 outline-none"
            />
            {evasionDmOverride === null && (target?.evasionDm ?? 0) !== 0 ? (
              <span className="font-mono text-[10px] text-bronze-400">auto from Manoeuvre action</span>
            ) : (
              <span className="font-mono text-[10px] text-gunmetal-500">0 if no evasion; −1/−2, or +1 vs a badly-failed evasion</span>
            )}
          </div>
        </div>

        {/* Operate UTES Array — Gunner Action, bypasses Sensor Operator for this weapon // B3 p.53 */}
        {weaponSlot.targetingSystem === 'utes' && !hasUtesSolution && (
          <div className="bg-violet-950/20 border border-violet-900/50 rounded p-3 space-y-2">
            <p className="font-mono text-[10px] text-violet-400 tracking-widest uppercase">
              Operate UTES Array (Gunner Action — develop Firing Solution alone, no Sensor Operator needed)
            </p>
            <p className="font-mono text-[10px] text-gunmetal-400">
              Very Difficult (12+) · Gunner · EDU — success applies DM+1 (Effect 1–4) or DM+2
              (Effect 5–6) to this weapon's Gunner check next round.
            </p>
            {budget[gunnerRole] <= 0 && (
              <p className="font-mono text-[10px] text-red-400">{gunnerLabel} has no actions left this round (Gunnery cap — B3 p.53).</p>
            )}
            {utesDevDms.commandDm !== 0 && (
              <p className="font-mono text-[10px] text-bronze-400">incl. Command DM{fmtDm(utesDevDms.commandDm)}</p>
            )}
            <RollBlock
              dm={utesDevDms.total}
              onRoll={rollUtesDev}
              onManual={manualUtesDev}
              result={utesDevResult}
              target={12}
              disabled={budget[gunnerRole] <= 0}
            />
            {utesDevResult && (
              <button
                onClick={confirmUtesDev}
                className="w-full py-1.5 text-xs font-display tracking-widest text-violet-400 border border-violet-800 hover:bg-violet-900/20 rounded transition-colors"
              >
                CONFIRM (ends this ship's Firing Solution this round)
              </button>
            )}
          </div>
        )}

        {hasUtesSolution && (
          <div className="bg-violet-950/20 border border-violet-900/50 rounded p-3">
            <p className="font-mono text-[10px] text-violet-400 tracking-widest uppercase">
              UTES Solution Ready — DM{attacker.utesSolutionDm > 0 ? `+${attacker.utesSolutionDm}` : attacker.utesSolutionDm} on this weapon's next Gunner check
            </p>
          </div>
        )}

        {!hasUtesSolution && weaponSlot.targetingSystem !== 'utes' && budget.sensor_operator <= 0 && (
          <p className="font-mono text-[10px] text-red-400">
            Sensor Operator has no actions left this round — Firing Solution can't start.
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button onClick={onClose}
            className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
            CANCEL
          </button>
          <button onClick={() => setStep(hasUtesSolution ? STEP_PILOT : STEP_SENSOR)}
            disabled={!target || !weapon || (!hasUtesSolution && budget.sensor_operator <= 0)}
            className="flex-1 py-2 text-xs font-display tracking-widest text-bronze-400 border border-bronze-400/40 hover:bg-bronze-400/10 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
            {hasUtesSolution ? 'BEGIN FIRING SOLUTION (SKIP SENSOR STEP) →' : 'BEGIN FIRING SOLUTION →'}
          </button>
        </div>
      </div>
    )
  }

  // ── Step 1: Sensor Operator ────────────────────────────────────────────────

  if (step === STEP_SENSOR) {
    return (
      <div className="p-5 space-y-3">
        <StepIndicator current={STEP_SENSOR} />
        <div>
          <p className="font-display text-xs text-gunmetal-500 tracking-widest uppercase">{STEP_LABELS[STEP_SENSOR]}</p>
          <p className="font-mono text-[10px] text-gunmetal-500 mt-0.5">
            Very Difficult (12+) · Electronics (sensors) · INT // 2300AD B3 p.56
          </p>
        </div>

        {/* Engineer assist — optional, before the main Sensor roll // 2300AD B3 p.56, issue #26 */}
        {!step1Result && (
          <div className="bg-gunmetal-800/40 border border-gunmetal-700 rounded px-3 py-2 space-y-2">
            <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">
              Engineer assist (optional) · Routine (8+) · Engineer (power) · INT
              {budget.engineer <= 0 && <span className="text-red-400 normal-case"> — Engineer has no actions left this round</span>}
            </p>
            {engineerAssistDms.commandDm !== 0 && (
              <p className="font-mono text-[10px] text-bronze-400">incl. Command DM{fmtDm(engineerAssistDms.commandDm)}</p>
            )}
            <RollBlock
              dm={engineerAssistDms.total}
              onRoll={rollSensorAssist}
              onManual={manualSensorAssist}
              result={sensorAssistResult}
              target={8}
              disabled={budget.engineer <= 0}
            />
          </div>
        )}

        <DmBreakdown rows={step1Dms.rows} total={step1Dms.total} />

        <RollBlock
          dm={step1Dms.total}
          onRoll={rollStep1}
          onManual={manualStep1}
          result={step1Result}
          target={12}
        />

        <div className="flex gap-2 pt-1">
          <button onClick={() => setStep(STEP_SETUP)}
            className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
            ← BACK
          </button>
          <button
            onClick={() => setStep(STEP_PILOT)}
            disabled={!step1Result || budget.pilot <= 0}
            title={budget.pilot <= 0 ? 'Pilot has no actions left this round' : undefined}
            className="flex-1 py-2 text-xs font-display tracking-widest text-bronze-400 border border-bronze-400/40 hover:bg-bronze-400/10 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
            NEXT → PILOT
          </button>
        </div>
        {step1Result && budget.pilot <= 0 && (
          <p className="font-mono text-[10px] text-red-400">Pilot has no actions left this round — Firing Solution can't continue.</p>
        )}
      </div>
    )
  }

  // ── Step 2: Pilot ──────────────────────────────────────────────────────────

  if (step === STEP_PILOT) {
    return (
      <div className="p-5 space-y-3">
        <StepIndicator current={STEP_PILOT} />
        <div>
          <p className="font-display text-xs text-gunmetal-500 tracking-widest uppercase">{STEP_LABELS[STEP_PILOT]}</p>
          <p className="font-mono text-[10px] text-gunmetal-500 mt-0.5">
            Difficult (10+) · Pilot · DEX // 2300AD B3 p.56
          </p>
        </div>

        {step1CarryEffect > 0 && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-bronze-950/50 border border-bronze-800/60 rounded text-xs font-mono">
            <span className="text-bronze-400">Step 1 Effect {fmtDm(step1Result.effect)}</span>
            <span className="text-gunmetal-500">→ carry</span>
            <span className="text-bronze-300">DM{fmtDm(step1CarryEffect)}</span>
          </div>
        )}

        {/* Engineer assist — optional, before the main Pilot roll // 2300AD B3 p.56, issue #26 */}
        {!step2Result && (
          <div className="bg-gunmetal-800/40 border border-gunmetal-700 rounded px-3 py-2 space-y-2">
            <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">
              Engineer assist (optional) · Routine (8+) · Engineer (power) · INT
              {budget.engineer <= 0 && <span className="text-red-400 normal-case"> — Engineer has no actions left this round</span>}
            </p>
            {engineerAssistDms.commandDm !== 0 && (
              <p className="font-mono text-[10px] text-bronze-400">incl. Command DM{fmtDm(engineerAssistDms.commandDm)}</p>
            )}
            <RollBlock
              dm={engineerAssistDms.total}
              onRoll={rollPilotAssist}
              onManual={manualPilotAssist}
              result={pilotAssistResult}
              target={8}
              disabled={budget.engineer <= 0}
            />
          </div>
        )}

        <DmBreakdown rows={step2Dms.rows} total={step2Dms.total} />

        <RollBlock
          dm={step2Dms.total}
          onRoll={rollStep2}
          onManual={manualStep2}
          result={step2Result}
          target={10}
        />

        <div className="flex gap-2 pt-1">
          <button onClick={() => { setStep(STEP_SENSOR); setStep2Result(null); setPilotAssistResult(null) }}
            className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
            ← BACK
          </button>
          <button
            onClick={() => setStep(STEP_GUNNER)}
            disabled={!step2Result || budget[gunnerRole] <= 0}
            title={budget[gunnerRole] <= 0 ? `${gunnerLabel} has no actions left this round` : undefined}
            className="flex-1 py-2 text-xs font-display tracking-widest text-bronze-400 border border-bronze-400/40 hover:bg-bronze-400/10 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
            NEXT → GUNNER
          </button>
        </div>
        {step2Result && budget[gunnerRole] <= 0 && (
          <p className="font-mono text-[10px] text-red-400">{gunnerLabel} has no actions left this round (Gunnery cap) — Firing Solution can't continue.</p>
        )}
      </div>
    )
  }

  // ── Step 3: Gunner ─────────────────────────────────────────────────────────

  if (step === STEP_GUNNER) {
    const hit    = step3Result?.total >= 10
    const effect = step3Result?.effect ?? 0
    const critThreshold = attacker.improveCriticalThreshold ?? 6

    return (
      <div className="p-5 space-y-3">
        <StepIndicator current={STEP_GUNNER} />
        <div>
          <p className="font-display text-xs text-gunmetal-500 tracking-widest uppercase">{STEP_LABELS[STEP_GUNNER]}</p>
          <p className="font-mono text-[10px] text-gunmetal-500 mt-0.5">
            Difficult (10+) · {gunnerLabel} · INT · {weapon?.name ?? weaponId} // 2300AD B3 p.56
          </p>
        </div>

        {step2CarryEffect > 0 && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-bronze-950/50 border border-bronze-800/60 rounded text-xs font-mono">
            <span className="text-bronze-400">Step 2 Effect {fmtDm(step2Result.effect)}</span>
            <span className="text-gunmetal-500">→ carry</span>
            <span className="text-bronze-300">DM{fmtDm(step2CarryEffect)}</span>
          </div>
        )}

        {critThreshold < 6 && (
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-red-950/40 border border-red-800/60 rounded text-xs font-mono">
            <span className="text-red-400">Improve Critical active</span>
            <span className="text-gunmetal-400">— this shot crits at Effect {critThreshold}+ instead of 6+ // B3 p.54</span>
          </div>
        )}

        {/* Captain Tactics assist — optional, before the main Gunner roll // 2300AD B3 p.54, p.56 */}
        {!step3Result && (
          <div className="bg-gunmetal-800/40 border border-gunmetal-700 rounded px-3 py-2 space-y-2">
            <p className="font-mono text-[10px] text-gunmetal-500 tracking-widest uppercase">
              Captain assist (optional) · Difficult (10+) · Tactics (naval) · INT
              {budget.captain <= 0 && <span className="text-red-400 normal-case"> — Captain has no actions left this round</span>}
            </p>
            <RollBlock
              dm={captainAssistDms.total}
              onRoll={rollCaptainAssist}
              onManual={manualCaptainAssist}
              result={captainAssistResult}
              target={10}
              disabled={budget.captain <= 0}
            />
          </div>
        )}

        <DmBreakdown rows={step3Dms.rows} total={step3Dms.total} />

        <RollBlock
          dm={step3Dms.total}
          onRoll={rollStep3}
          onManual={manualStep3}
          result={step3Result}
          target={10}
        />

        {/* Damage result */}
        {hit && damageResult && (
          <div className="bg-red-950/40 border border-red-900/60 rounded px-3 py-2 space-y-1.5">
            <p className="font-display text-xs text-red-400 tracking-widest uppercase">Damage</p>
            <p className="font-mono text-xs text-gunmetal-300">
              {weapon?.name}: {damageResult.rolls.join('+')}
              {damageResult.bonus !== 0 ? ` ${fmtDm(damageResult.bonus)}` : ''} = {damageResult.gross}
              {damageResult.volleys > 1 ? ` (Full Auto ×${damageResult.volleys})` : ''}
            </p>
            <p className="font-mono text-xs text-gunmetal-400">
              ARM {damageResult.armour} → Net: <span className="text-red-400 font-bold">{damageResult.net}</span>
            </p>
            {getEasyTargetDamageMultiplier(target) > 1 && (
              <p className="text-amber-400 font-mono text-xs">×2 damage — stationary/reaction-drive target // B3 p.56</p>
            )}
            {isSurfaceFixtureDamage(effect) && (
              <p className="text-amber-400 font-mono text-xs">⚠ Effect ≥ 3 — Surface Fixture roll // B3 p.58</p>
            )}
            {isInternalCriticalHit(effect, damageResult.net, target?.currentHull ?? 999, critThreshold) && (
              <p className="text-red-400 font-mono text-xs">⚠ INTERNAL CRITICAL HIT — roll on location table // B3 p.58</p>
            )}
          </div>
        )}

        {step3Result && !hit && (
          <div className="flex gap-2 pt-1">
            <button onClick={() => { setStep(STEP_PILOT); setStep3Result(null); setDamageResult(null); setCaptainAssistResult(null) }}
              className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
              ← BACK
            </button>
            <button onClick={() => {
              // "Next shot this round" / "the following Gunner check" are consumed by this
              // attempt whether it hit or not.
              if (attacker.improveCriticalThreshold != null) updateShip(attacker.id, { improveCriticalThreshold: null })
              if (hasUtesSolution) updateShip(attacker.id, { utesSolutionDm: null, utesSolutionSlotIdx: null })
              onClose()
            }}
              className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-700 hover:bg-gunmetal-800 rounded transition-colors">
              MISS — CLOSE
            </button>
          </div>
        )}

        {!step3Result && (
          <div className="flex gap-2 pt-1">
            <button onClick={() => { setStep(STEP_PILOT); setStep3Result(null); setDamageResult(null); setCaptainAssistResult(null) }}
              className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
              ← BACK
            </button>
          </div>
        )}

        {hit && damageResult && (
          <div className="flex gap-2">
            <button onClick={onClose}
              className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-600 hover:border-gunmetal-500 rounded transition-colors">
              SKIP
            </button>
            <button onClick={applyResults}
              className="flex-1 py-2 text-xs font-display tracking-widest text-red-400 border border-red-700 hover:bg-red-900/20 rounded transition-colors">
              APPLY DAMAGE
            </button>
          </div>
        )}
      </div>
    )
  }

  return null
}
