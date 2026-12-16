import { useState, useMemo } from 'react'
import { useBattleStore } from '../../store/battleStore.js'
import { CREW_ACTIONS } from '../../data/crewActions.js'
import { CREW_SKILLS, getCaptainLeadershipSkill, getCommandDm } from '../../utils/crew.js'
import { roll2D6, formatCheckResult, fmtDm } from '../../utils/dice.js'
import { DiceInput } from '../forms/DiceInput.jsx'

/** Roles a Captain can target with a Command — every crew role except themself. // 2300AD B3 p.54 */
const COMMAND_TARGET_ROLES = Object.keys(CREW_SKILLS).filter((r) => r !== 'captain')

const ALL_ACTIONS = Object.values(CREW_ACTIONS).flat()

/** action.id → owning crew-role bucket (the CREW_ACTIONS object key), for spendCrewAction. */
const ACTION_ROLE = Object.fromEntries(
  Object.entries(CREW_ACTIONS).flatMap(([role, actions]) => actions.map((a) => [a.id, role])),
)

/** Actions with a store effect on failure — every other failed check only spends the action. */
const HAS_FAILURE_EFFECT = new Set(['electronic_warfare', 'boost_power_output'])

/** Boarding result table — diff = attacker_total − defender_total. // Trav2022 CRB p.175 */
function getBoardingResult(diff) {
  if (diff <= -7) return { label: 'ATTACKERS DEFEATED', detail: 'Defender may counter-attack DM+4 next round.', hullDice: 0, armourPiercing: false, carryDm: 4, side: 'defender' }
  if (diff <= -4) return { label: 'ATTACKERS DEFEATED', detail: 'Attackers must retreat or are captured/killed.', hullDice: 0, armourPiercing: false, carryDm: 0, side: 'none' }
  if (diff <= -1) return { label: 'COMBAT CONTINUES', detail: 'Defender DM+2 next round; defending ship takes 2D Hull.', hullDice: 2, armourPiercing: false, carryDm: 2, side: 'defender' }
  if (diff === 0) return { label: 'COMBAT CONTINUES', detail: 'No advantage — roll again next round.', hullDice: 0, armourPiercing: false, carryDm: 0, side: 'none' }
  if (diff <= 3)  return { label: 'COMBAT CONTINUES', detail: 'Attacker DM+2 next round; defending ship takes 2D Hull.', hullDice: 2, armourPiercing: false, carryDm: 2, side: 'attacker' }
  if (diff <= 6)  return { label: 'BOARDING SUCCEEDED', detail: 'Defending ship takes 1D Hull (ignores Armour); 2D rounds to pacify.', hullDice: 1, armourPiercing: true, carryDm: 0, side: 'none' }
  return { label: 'IMMEDIATE BOARDING', detail: 'Control of the defending ship passes to attackers.', hullDice: 0, armourPiercing: false, carryDm: 0, side: 'none' }
}

function roll(n) {
  let total = 0
  for (let i = 0; i < n; i++) total += Math.ceil(Math.random() * 6)
  return total
}

/** CRB p.175 Boarding Actions modifier list — Numbers is a single mutually-exclusive tier. */
const BOARDING_NUMBERS_DM = { none: 0, superior: 1, vastlySuperior: 3 }
const BOARDING_NUMBERS_OPTIONS = [
  ['none',           'None'],
  ['superior',       'Superior Numbers (+1)'],
  ['vastlySuperior', 'Vastly Superior (+3)'],
]

/** Sum of the CRB p.175 checkbox modifiers — added to the free-typed "other mods" override. */
function boardingChecklistDm({ armour, weaponry, skillsTactics, numbers, noMarines }) {
  return (armour ? 1 : 0) + (weaponry ? 1 : 0) + (skillsTactics ? 2 : 0)
    + BOARDING_NUMBERS_DM[numbers] + (noMarines ? -2 : 0)
}

/**
 * CRB p.175 Boarding Actions modifier checkboxes — shared by the attacker's Boarding Action
 * roll and the defender's Repel Boarders roll. "Defender has no Marines on duty" is a
 * defender-only modifier (`showNoMarines`) — it does not apply to the attacker's own roll.
 */
function BoardingModifierChecks({
  armour, setArmour, weaponry, setWeaponry, skillsTactics, setSkillsTactics,
  numbers, setNumbers, noMarines, setNoMarines, showNoMarines,
}) {
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        <label className="flex items-center gap-1.5 text-[10px] font-mono text-gunmetal-400">
          <input type="checkbox" checked={armour} onChange={(e) => setArmour(e.target.checked)} />
          Superior Armour (+1)
        </label>
        <label className="flex items-center gap-1.5 text-[10px] font-mono text-gunmetal-400">
          <input type="checkbox" checked={weaponry} onChange={(e) => setWeaponry(e.target.checked)} />
          Superior Weaponry (+1)
        </label>
        <label className="flex items-center gap-1.5 text-[10px] font-mono text-gunmetal-400 col-span-2">
          <input type="checkbox" checked={skillsTactics} onChange={(e) => setSkillsTactics(e.target.checked)} />
          Superior Skills &amp; Tactics (+2)
        </label>
        {showNoMarines && (
          <label className="flex items-center gap-1.5 text-[10px] font-mono text-red-400 col-span-2">
            <input type="checkbox" checked={noMarines} onChange={(e) => setNoMarines(e.target.checked)} />
            No Marines on duty (−2)
          </label>
        )}
      </div>
      <div className="flex gap-1">
        {BOARDING_NUMBERS_OPTIONS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setNumbers(id)}
            className={`flex-1 py-1 text-[9px] font-mono border rounded transition-colors
              ${numbers === id ? 'border-emerald-500 text-emerald-300 bg-emerald-900/30' : 'border-gunmetal-700 text-gunmetal-400'}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ActionModal({ payload, onClose }) {
  const { shipId } = payload ?? {}

  const ships                = useBattleStore((s) => s.ships)
  const reduceCritical       = useBattleStore((s) => s.reduceCriticalSeverity)
  const repairHull           = useBattleStore((s) => s.repairHull)
  const applyEW              = useBattleStore((s) => s.applyEW)
  const updateShip           = useBattleStore((s) => s.updateShip)
  const applyCommand         = useBattleStore((s) => s.applyCommand)
  const applyDamage          = useBattleStore((s) => s.applyDamage)
  const spendCrewAction      = useBattleStore((s) => s.spendCrewAction)
  const grantExtraAction     = useBattleStore((s) => s.grantExtraAction)
  const addCriticalHit       = useBattleStore((s) => s.addCriticalHit)

  const ship    = ships.find((s) => s.id === shipId)
  const targets = ships.filter((s) => s.id !== shipId && !s.isDestroyed)
  const budget  = ship?.actionsRemaining ?? {}

  // Commands issued so far this round on this ship — capped at one per Leadership level;
  // applies immediately this round (B3 p.53–54, literal "for that combat round"). // B3 p.54
  // Excludes disobeyed-order entries (dm < 0, see markDisobeyed) — disobeying isn't itself a
  // Command the Captain issued, so it must not eat into the Captain's Leadership cap. // issue #39
  const issuedCommands = (ship?.commandBonus ?? []).filter((cb) => cb.dm > 0)
  const availableCommandRoles = COMMAND_TARGET_ROLES.filter(
    (r) => !issuedCommands.some((cb) => cb.role === r),
  )

  const [selectedAction,         setSelectedAction]         = useState(null)
  const [targetId,               setTargetId]               = useState(targets[0]?.id ?? '')
  const [skillLevel,             setSkillLevel]             = useState(1)
  const [rollResult,             setRollResult]             = useState(null)
  const [manualMode,             setManualMode]             = useState(false)
  const [critSystem,             setCritSystem]             = useState('')
  const [repairMode,             setRepairMode]             = useState('system') // 'system' | 'hull'
  // Flat 2D6 + net-modifiers roll helper — used for the attacker's own total on Boarding
  // Action, and reused as a "compute my total" helper on Repel Boarders (the GM then types
  // the result into the attacker's DEFENDER TOTAL field). No skill check either way — CRB
  // p.175 is 2D + modifiers on both sides, full stop. // Trav2022 CRB p.175
  // boardingRollMods is now a free-typed override/extra on top of the CRB p.175 checkbox
  // modifiers below (house-ruled situational DMs not on the CRB list) — issue #48.
  const [boardingRollMods,       setBoardingRollMods]       = useState(0)
  const [boardingArmour,         setBoardingArmour]         = useState(false)
  const [boardingWeaponry,       setBoardingWeaponry]       = useState(false)
  const [boardingSkillsTactics,  setBoardingSkillsTactics]  = useState(false)
  const [boardingNumbers,        setBoardingNumbers]        = useState('none')
  const [boardingNoMarines,      setBoardingNoMarines]      = useState(false) // defender-only // issue #48
  const [boardingRollTotal,      setBoardingRollTotal]      = useState(null)
  const [boardingRollManual,     setBoardingRollManual]     = useState(false)
  const [boardingDefenderTotal,  setBoardingDefenderTotal]  = useState('')
  const [boardingHullDamage,     setBoardingHullDamage]     = useState(null)
  const [commandRole,            setCommandRole]            = useState(COMMAND_TARGET_ROLES[0])
  const [issueOrderRole,         setIssueOrderRole]         = useState(COMMAND_TARGET_ROLES[0])
  const [disobeyRole,            setDisobeyRole]            = useState(COMMAND_TARGET_ROLES[0])

  const action = ALL_ACTIONS.find((a) => a.id === selectedAction)
  const target = ships.find((s) => s.id === targetId)

  // Falls back to the first still-available role once the selected one has been commanded. // B3 p.54
  const effectiveCommandRole = availableCommandRoles.includes(commandRole)
    ? commandRole
    : availableCommandRoles[0]

  // "One command per combat round per level of Leadership skill" (B3 p.54) is a separate cap
  // from the Captain's general per-round action budget (actionsRemaining.captain, Tactics
  // (naval)-based — still gates every captain action via roleBudget/canApply below, since
  // issuing a Command also spends one of those actions). Both constraints apply at once.
  const leadershipSkill = getCaptainLeadershipSkill(ship?.crewAssignments, ship?.crew)
  const commandsRemaining = selectedAction === 'commands'
    ? Math.max(0, leadershipSkill - issuedCommands.length)
    : null

  // Boarding result derived from flat attacker total + defender manual total — no skill
  // check involved, CRB p.175 is 2D + modifiers on both sides. // Trav2022 CRB p.175
  const boardingResult = useMemo(() => {
    if (selectedAction !== 'boarding_action') return null
    if (boardingRollTotal === null || !boardingDefenderTotal) return null
    const defenderTotal = Number(boardingDefenderTotal)
    if (!Number.isFinite(defenderTotal)) return null
    return getBoardingResult(boardingRollTotal - defenderTotal)
  }, [selectedAction, boardingRollTotal, boardingDefenderTotal])

  // Carry-over DM from a previous boarding round's result (CRB p.175 table: the side that
  // "wins" a COMBAT CONTINUES round gets DM+2 into the next one) — this ship's own value,
  // whether it's the attacker (boarding_action) or defender (repel_boarders) rolling here.
  // Earned by applyAction (below) as boardingDmNextRound, promoted to boardingDm at round
  // change. // issues #54, #88
  const boardingCarryDm = ship?.boardingDm ?? 0

  // CRB p.175 checkbox modifiers + the free-typed override + the carry-over above, combined
  // into one net DM applied to the flat 2D6 roll below. // issue #48, #54
  // Command DM covers every check of the commanded role; both boarding rolls are the
  // marines'. // 2300AD B3 p.54
  const actionRole = action ? ACTION_ROLE[action.id] : null
  const commandDm  = ship && actionRole ? getCommandDm(ship, actionRole) : 0

  const boardingTotalMods = boardingChecklistDm({
    armour: boardingArmour, weaponry: boardingWeaponry, skillsTactics: boardingSkillsTactics,
    numbers: boardingNumbers, noMarines: boardingNoMarines,
  }) + boardingRollMods + boardingCarryDm + commandDm

  function rollBoardingFlat() {
    const dice = roll2D6()
    setBoardingRollTotal(dice[0] + dice[1] + boardingTotalMods)
    setBoardingHullDamage(null)
  }

  function manualBoardingFlat({ total }) {
    setBoardingRollTotal(total)
    setBoardingHullDamage(null)
  }

  // Encrypted Comms (B3 p.58, issue #66): "DM+2 to the target of the check" — this engine
  // simplifies EW to a single roll against a fixed threshold rather than a true opposed
  // check, so the target's DM+2 is folded in as DM-2 on the attacker's own roll.
  const encryptedCommsDm = (action?.id === 'electronic_warfare' && target?.encryptedComms) ? -2 : 0

  function doRoll() {
    if (!action) return
    const dice  = roll2D6()
    const total = dice[0] + dice[1] + skillLevel + encryptedCommsDm + commandDm
    const result = formatCheckResult(total, action.difficulty)
    setRollResult({ ...result, dice, total })
    setBoardingHullDamage(null)
  }

  function onManual({ total }) {
    if (!action) return
    const result = formatCheckResult(total, action.difficulty)
    setRollResult({ ...result, dice: [], total })
    setBoardingHullDamage(null)
  }

  // A crew member who acts against the Captain's issued Command suffers DM-1 to their
  // actions this round — no check, no action spent (it's the disobeying crew member's own
  // choice, not a Captain action). Reuses the same commandBonus[] slot as a normal Command,
  // so it replaces any existing DM+1/+2 for that role. // 2300AD B3 p.54, issue #39
  function markDisobeyed() {
    applyCommand(shipId, disobeyRole, -1)
  }

  function rollBoardingHull(result) {
    if (!result || result.hullDice === 0) return 0
    const dmg = roll(result.hullDice)
    setBoardingHullDamage(dmg)
    return dmg
  }

  function applyAction() {
    if (!action) return

    const success = rollResult?.success ?? false
    const effect  = rollResult?.effect  ?? 0

    switch (action.id) {
      case 'electronic_warfare':
        // Effect banding (incl. the Effect ≤−5 backfire) is resolved inside applyEW,
        // so this fires on both success and failure — not gated on `success`. // B3 p.54
        if (target) applyEW(shipId, target.id, effect)
        break

      case 'emergency_repair':
        if (success) {
          if (repairMode === 'hull') repairHull(shipId, 5)
          else if (critSystem) reduceCritical(shipId, critSystem, effect)
        }
        break

      case 'overload_stutterwarp': // B3 p.54 — Effect 1-4 → +1 TAC Speed, Effect 5-6 → +2, no failure consequence
        if (success) {
          if (ship) updateShip(shipId, {
            currentTacSpeed: ship.currentTacSpeed + (effect >= 5 ? 2 : 1),
          })
        }
        break

      case 'boost_power_output': // B3 p.54 — % Power increase is narrative (no Power resource tracked); Effect ≤−5 → automatic crit to Power Plant
        if (!success && effect <= -5) {
          addCriticalHit(shipId, 'powerPlant', effect)
        }
        break

      case 'active_sensors': // B3 p.57 — activeSensorsOn → +1 Signature
        if (success) updateShip(shipId, { activeSensorsOn: true })
        break

      case 'improve_critical': // B3 p.54 — lowers crit threshold for this ship's next Gunner hit, this round
        if (success) updateShip(shipId, { improveCriticalThreshold: effect >= 6 ? 4 : 5 })
        break

      case 'commands': { // B3 p.54 — activates next round, see applyCommand
        if (success) {
          applyCommand(shipId, effectiveCommandRole, effect >= 5 ? 2 : 1)
        }
        spendCrewAction(shipId, 'captain') // spent on failure too // B3 p.53, issue #89
        break
      }

      case 'issue_order': // B3 p.53 — no check; spends one Captain action, grants +1 to another role
        grantExtraAction(shipId, issueOrderRole)
        break

      case 'boarding_action': { // Trav2022 CRB p.175 — flat 2D+mods opposed roll, no skill check
        if (!boardingResult) break
        const hullDmg = boardingHullDamage ?? (boardingResult.hullDice > 0 ? rollBoardingHull(boardingResult) : 0)
        if (hullDmg > 0 && target) {
          const armour = boardingResult.armourPiercing ? 0 : (target.currentArmour ?? 0)
          applyDamage(target.id, Math.max(0, hullDmg - armour), shipId)
        }
        // Both active carries are consumed by this resolution; the latest result
        // replaces any pending carry of either side. // issue #88
        const { side, carryDm } = boardingResult
        updateShip(shipId, { boardingDm: 0, boardingDmNextRound: side === 'attacker' ? carryDm : 0 })
        if (target) updateShip(target.id, { boardingDm: 0, boardingDmNextRound: side === 'defender' ? carryDm : 0 })
        break
      }

      // 'repel_boarders' has no check of its own (CRB p.175 is a single unified opposed
      // roll) — it falls through to the default action-spend below, marking the defending
      // marines as actively engaged this round. The actual resolution happens in the
      // attacker's Boarding Action.
      default:
        break
    }
    // Commands and Issue Order manage their own captain-budget spend above (both draw
    // from the same pool); every other action spends its owning role's action here. // B3 p.53
    if (action.id !== 'commands' && action.id !== 'issue_order') {
      spendCrewAction(shipId, ACTION_ROLE[action.id])
    }
    // A Captain with commands left to give (per Leadership level) keeps the modal open to
    // issue the next one, instead of closing after a single Command. // B3 p.54
    if (action.id === 'commands' && success && commandsRemaining > 1) {
      setRollResult(null)
      return
    }
    onClose()
  }

  const groupedActions = Object.entries(CREW_ACTIONS).map(([role, actions]) => ({ role, actions }))

  // Every action is gated on its owning role having an action left this round — this
  // also covers Commands/Issue Order, since both draw from actionsRemaining.captain. // B3 p.53
  const roleBudget = action ? (budget[ACTION_ROLE[action.id]] ?? 0) : 0

  // A rolled check can always be applied: the action is spent whatever the outcome. // B3 p.53, issue #89
  const canApply = action && roleBudget > 0 && (
    action.id !== 'commands' || commandsRemaining > 0
  ) && (
    action.id === 'boarding_action' ? !!boardingResult :
    action.difficulty === 0 || !!rollResult
  )

  const onlySpends = action?.difficulty > 0 && rollResult && !rollResult.success && !HAS_FAILURE_EFFECT.has(action.id)

  return (
    <div className="p-6 space-y-4" style={{ minWidth: 480 }}>
      <div className="flex items-center justify-between">
        <p className="font-display text-emerald-400 text-sm tracking-widest">CREW ACTION</p>
        <p className="text-xs font-mono text-gunmetal-400">{ship?.profile?.name}</p>
      </div>

      {/* Action picker */}
      <div className="max-h-52 overflow-y-auto space-y-3 pr-1">
        {groupedActions.map(({ role, actions }) => (
          <div key={role}>
            <p className="text-[10px] font-display text-gunmetal-600 tracking-widest mb-1">{role.toUpperCase()}</p>
            {actions.map((a) => (
              <button
                key={a.id}
                className={`w-full text-left px-3 py-2 rounded border mb-1 transition-colors
                  ${selectedAction === a.id
                    ? 'border-emerald-600 bg-emerald-900/20 text-emerald-300'
                    : 'border-gunmetal-800 bg-gunmetal-800/30 hover:border-gunmetal-600 text-gunmetal-300'}`}
                onClick={() => {
                  setSelectedAction(a.id)
                  setRollResult(null)
                  setBoardingHullDamage(null)
                  setBoardingRollTotal(null)
                  setBoardingRollMods(0)
                  setBoardingArmour(false)
                  setBoardingWeaponry(false)
                  setBoardingSkillsTactics(false)
                  setBoardingNumbers('none')
                  setBoardingNoMarines(false)
                  setBoardingRollManual(false)
                  setBoardingDefenderTotal('')
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono">{a.label}</span>
                  {a.reaction && <span className="text-[10px] text-amber-400 border border-amber-800 rounded px-1">REACTION</span>}
                </div>
                {selectedAction === a.id && (
                  <p className="text-[10px] text-gunmetal-400 mt-1">{a.description}</p>
                )}
              </button>
            ))}
          </div>
        ))}
      </div>

      {action && (
        <div className="space-y-3 border-t border-gunmetal-800 pt-3">

          {/* Target ship picker */}
          {action.requiresTarget && (
            <div>
              <p className="text-[10px] font-display text-gunmetal-500 tracking-widest mb-1">TARGET</p>
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)}
                className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none">
                {targets.map((t) => <option key={t.id} value={t.id}>{t.profile?.name}</option>)}
              </select>
            </div>
          )}

          {/* Emergency Repair — hull vs system mode */}
          {action.id === 'emergency_repair' && (
            <div className="space-y-2">
              <p className="text-[10px] font-display text-gunmetal-500 tracking-widest">REPAIR TARGET</p>
              <div className="flex gap-2">
                {['system', 'hull'].map((mode) => (
                  <button key={mode} onClick={() => setRepairMode(mode)}
                    className={`flex-1 py-1 text-xs font-mono border rounded ${repairMode === mode ? 'border-emerald-500 text-emerald-300 bg-emerald-900/30' : 'border-gunmetal-700 text-gunmetal-400'}`}>
                    {mode === 'system' ? 'Critical System' : 'Hull (+5 HP)'}
                  </button>
                ))}
              </div>
              {repairMode === 'system' && (
                <select value={critSystem} onChange={(e) => setCritSystem(e.target.value)}
                  className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none">
                  <option value="">— select system —</option>
                  {Object.entries(ship?.criticalTracks ?? {}).filter(([, sev]) => sev > 0).map(([sys, sev]) => (
                    <option key={sys} value={sys}>{sys} (sev {sev})</option>
                  ))}
                </select>
              )}
            </div>
          )}


          {/* Commands — crew role picker (own ship, not an enemy target) */}
          {action.id === 'commands' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <p className="text-[10px] font-display text-gunmetal-500 tracking-widest">ORDER RECIPIENT (crew role)</p>
                <p className="text-[10px] font-mono text-gunmetal-500">
                  {commandsRemaining} of {leadershipSkill} command(s) left this round
                </p>
              </div>
              {availableCommandRoles.length === 0 ? (
                <p className="text-xs font-mono text-gunmetal-500 italic">Every crew role already has a Command this round.</p>
              ) : (
                <select value={effectiveCommandRole} onChange={(e) => setCommandRole(e.target.value)}
                  className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none">
                  {availableCommandRoles.map((r) => <option key={r} value={r}>{CREW_SKILLS[r]} ({r})</option>)}
                </select>
              )}
              {issuedCommands.length > 0 && (
                <p className="text-[10px] font-mono text-emerald-500 mt-1">
                  Issued: {issuedCommands.map((cb) => `${cb.role} (${cb.dm > 0 ? '+' : ''}${cb.dm})`).join(', ')}
                </p>
              )}

              {/* Disobeyed Order — no check, no action spent (the crew member's own choice,
                  not a Captain action). Reuses the same commandBonus slot, so marking a role
                  disobedient replaces any DM+1/+2 they already have this round. // B3 p.54, issue #39 */}
              <div className="border-t border-gunmetal-800 mt-3 pt-3">
                <p className="text-[10px] font-display text-gunmetal-500 tracking-widest mb-1">
                  CREW DISCIPLINE — disobeyed order (DM−1, no check)
                </p>
                <div className="flex gap-2">
                  <select value={disobeyRole} onChange={(e) => setDisobeyRole(e.target.value)}
                    className="flex-1 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none">
                    {COMMAND_TARGET_ROLES.map((r) => <option key={r} value={r}>{CREW_SKILLS[r]} ({r})</option>)}
                  </select>
                  <button onClick={markDisobeyed}
                    className="px-3 py-1 text-xs font-display tracking-widest text-red-400 border border-red-800 hover:bg-red-900/20 rounded">
                    MARK DISOBEYED
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Issue Order — grant +1 action to another role, no check // B3 p.53 */}
          {action.id === 'issue_order' && (
            <div>
              <p className="text-[10px] font-display text-gunmetal-500 tracking-widest mb-1">RECIPIENT (crew role)</p>
              <select value={issueOrderRole} onChange={(e) => setIssueOrderRole(e.target.value)}
                className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none">
                {COMMAND_TARGET_ROLES.map((r) => <option key={r} value={r}>{CREW_SKILLS[r]} ({r})</option>)}
              </select>
              <p className="text-[10px] font-mono text-gunmetal-500 mt-1">
                Costs one of the Captain's own actions ({budget.captain ?? 0} left this round).
              </p>
            </div>
          )}

          {/* Boarding Action — flat 2D+mods both sides, no skill check // Trav2022 CRB p.175 */}
          {action.id === 'boarding_action' && (
            <div className="space-y-3">
              {commandDm !== 0 && (
                <p className="text-[10px] font-mono text-bronze-400">Command (Captain) DM{fmtDm(commandDm)} included // B3 p.54</p>
              )}
              {boardingCarryDm !== 0 && (
                <p className="text-[10px] font-mono text-bronze-400 bg-bronze-950/30 border border-bronze-800/50 rounded px-2 py-1">
                  Carrying {boardingCarryDm > 0 ? '+' : ''}{boardingCarryDm} into this round from the previous boarding result // CRB p.175
                </p>
              )}
              <div className="space-y-1.5">
                <p className="text-[10px] font-display text-gunmetal-500 tracking-widest">ATTACKER — 2D6 + MODIFIERS // CRB p.175</p>
                <BoardingModifierChecks
                  armour={boardingArmour} setArmour={setBoardingArmour}
                  weaponry={boardingWeaponry} setWeaponry={setBoardingWeaponry}
                  skillsTactics={boardingSkillsTactics} setSkillsTactics={setBoardingSkillsTactics}
                  numbers={boardingNumbers} setNumbers={setBoardingNumbers}
                  noMarines={boardingNoMarines} setNoMarines={setBoardingNoMarines}
                  showNoMarines={false}
                />
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-gunmetal-500">other mods (not on CRB list)</span>
                  <input type="number" value={boardingRollMods}
                    onChange={(e) => setBoardingRollMods(Number(e.target.value) || 0)}
                    className="w-16 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none" />
                  <span className="text-[10px] font-mono text-gunmetal-500 ml-auto">net {boardingTotalMods >= 0 ? '+' : ''}{boardingTotalMods}</span>
                </div>
                <div className="flex items-center gap-3">
                  <button className="px-4 py-2 text-xs font-display tracking-widest text-emerald-400 border border-emerald-800 hover:bg-emerald-900/20 rounded" onClick={rollBoardingFlat}>ROLL 2D6</button>
                  <button className="text-xs font-mono text-gunmetal-400 underline" onClick={() => setBoardingRollManual((m) => !m)}>manual</button>
                  {boardingRollTotal !== null && (
                    <span className="text-xs font-mono text-bronze-300 font-bold">= {boardingRollTotal}</span>
                  )}
                </div>
                {boardingRollManual && <DiceInput dm={boardingTotalMods} onChange={manualBoardingFlat} />}
              </div>

              <div className="space-y-1.5 border-t border-gunmetal-800 pt-2">
                <p className="text-[10px] font-display text-gunmetal-500 tracking-widest">DEFENDER TOTAL (2D + mods)</p>
                <input type="number" min={2} max={24} value={boardingDefenderTotal}
                  onChange={(e) => { setBoardingDefenderTotal(e.target.value); setBoardingHullDamage(null) }}
                  placeholder="enter defender's 2D+mods total (Repel Boarders)"
                  className="w-full bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1.5 focus:border-bronze-400 outline-none" />
              </div>

              {boardingResult && (
                <div className={`rounded p-3 border space-y-1 ${
                  boardingResult.label.includes('SUCCEEDED') || boardingResult.label.includes('IMMEDIATE')
                    ? 'bg-emerald-950/50 border-emerald-800'
                    : boardingResult.label.includes('DEFEATED')
                      ? 'bg-red-950/50 border-red-900'
                      : 'bg-gunmetal-800/60 border-gunmetal-700'
                }`}>
                  <p className="font-display text-xs tracking-widest text-gunmetal-200">{boardingResult.label}</p>
                  <p className="text-[11px] font-mono text-gunmetal-400">{boardingResult.detail}</p>
                  {boardingResult.hullDice > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[10px] font-mono text-red-400">{boardingResult.hullDice}D Hull damage</span>
                      {boardingHullDamage === null ? (
                        <button onClick={() => rollBoardingHull(boardingResult)}
                          className="text-[10px] font-display tracking-widest text-red-400 border border-red-800 rounded px-2 py-0.5 hover:bg-red-900/20">
                          ROLL {boardingResult.hullDice}D
                        </button>
                      ) : (
                        <span className="text-[10px] font-mono text-red-300 font-bold">= {boardingHullDamage}{boardingResult.armourPiercing ? ' (ignores armour)' : ''}</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Repel Boarders — no independent check; same flat 2D6+mods helper as the
              attacker's roll above, just for the defender's own total. The GM copies the
              result into the attacker's Boarding Action modal as DEFENDER TOTAL. // Trav2022 CRB p.175 */}
          {action.id === 'repel_boarders' && (
            <div className="space-y-1.5">
              {commandDm !== 0 && (
                <p className="text-[10px] font-mono text-bronze-400">Command (Captain) DM{fmtDm(commandDm)} included // B3 p.54</p>
              )}
              {boardingCarryDm !== 0 && (
                <p className="text-[10px] font-mono text-bronze-400 bg-bronze-950/30 border border-bronze-800/50 rounded px-2 py-1">
                  Carrying {boardingCarryDm > 0 ? '+' : ''}{boardingCarryDm} into this round from the previous boarding result // CRB p.175
                </p>
              )}
              <p className="text-[10px] font-display text-gunmetal-500 tracking-widest">DEFENDER — 2D6 + MODIFIERS // CRB p.175</p>
              <BoardingModifierChecks
                armour={boardingArmour} setArmour={setBoardingArmour}
                weaponry={boardingWeaponry} setWeaponry={setBoardingWeaponry}
                skillsTactics={boardingSkillsTactics} setSkillsTactics={setBoardingSkillsTactics}
                numbers={boardingNumbers} setNumbers={setBoardingNumbers}
                noMarines={boardingNoMarines} setNoMarines={setBoardingNoMarines}
                showNoMarines={true}
              />
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-gunmetal-500">other mods (not on CRB list)</span>
                <input type="number" value={boardingRollMods}
                  onChange={(e) => setBoardingRollMods(Number(e.target.value) || 0)}
                  className="w-16 bg-gunmetal-800 border border-gunmetal-600 text-gunmetal-200 font-mono text-sm rounded px-2 py-1 focus:border-bronze-400 outline-none" />
                <span className="text-[10px] font-mono text-gunmetal-500 ml-auto">net {boardingTotalMods >= 0 ? '+' : ''}{boardingTotalMods}</span>
              </div>
              <div className="flex items-center gap-3">
                <button className="px-4 py-2 text-xs font-display tracking-widest text-emerald-400 border border-emerald-800 hover:bg-emerald-900/20 rounded" onClick={rollBoardingFlat}>ROLL 2D6</button>
                <button className="text-xs font-mono text-gunmetal-400 underline" onClick={() => setBoardingRollManual((m) => !m)}>manual</button>
                {boardingRollTotal !== null && (
                  <span className="text-xs font-mono text-bronze-300 font-bold">= {boardingRollTotal}</span>
                )}
              </div>
              {boardingRollManual && <DiceInput dm={boardingTotalMods} onChange={manualBoardingFlat} />}
              <p className="text-[10px] font-mono text-gunmetal-500">
                Copy this total into the attacker's Boarding Action as DEFENDER TOTAL.
              </p>
            </div>
          )}

          {roleBudget <= 0 && (
            <p className="text-[10px] font-mono text-red-400">
              {CREW_SKILLS[ACTION_ROLE[action.id]] ?? ACTION_ROLE[action.id]} ({ACTION_ROLE[action.id]}) has no actions left this round.
            </p>
          )}

          {/* Standard skill roll block — self-hides for Boarding Action / Repel Boarders,
              both difficulty 0 now that they have no skill check (CRB p.175, issue #29) */}
          {action.difficulty > 0 && (
            <>
              <div>
                <p className="text-[10px] font-display text-gunmetal-500 tracking-widest mb-1">
                  SKILL LEVEL — {action.skill} ({action.difficultyLabel})
                </p>
                <div className="flex gap-2">
                  {[0,1,2,3,4].map((n) => (
                    <button key={n}
                      className={`flex-1 py-1.5 text-xs font-mono border rounded ${skillLevel === n ? 'border-emerald-500 text-emerald-300 bg-emerald-900/30' : 'border-gunmetal-700 text-gunmetal-400'}`}
                      onClick={() => setSkillLevel(n)}>{n}</button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button className="px-4 py-2 text-xs font-display tracking-widest text-emerald-400 border border-emerald-800 hover:bg-emerald-900/20 rounded" onClick={doRoll}>ROLL DICE</button>
                <button className="text-xs font-mono text-gunmetal-400 underline" onClick={() => setManualMode((m) => !m)}>manual</button>
              </div>
              {action.id === 'electronic_warfare' && encryptedCommsDm !== 0 && (
                <p className="text-[10px] font-mono text-amber-400">
                  {target?.profile?.name} has Encrypted Comms — DM{encryptedCommsDm} to this roll // B3 p.58
                </p>
              )}
              {manualMode && <DiceInput dm={skillLevel + encryptedCommsDm + commandDm} onChange={onManual} />}
              {commandDm !== 0 && (
                <p className="text-[10px] font-mono text-bronze-400">
                  Command (Captain) DM{fmtDm(commandDm)} applied to this roll // B3 p.54
                </p>
              )}
              <p className="text-[9px] font-mono text-gunmetal-600">
                Acting out of the Captain's declared order: mark it in Crew Discipline (DM−1) // 2300AD B3 p.53
              </p>
            </>
          )}

          {rollResult && (
            <div className={`rounded p-3 border ${rollResult.success ? 'bg-emerald-950/50 border-emerald-800' : 'bg-red-950/50 border-red-900'}`}>
              <p className="font-display text-sm tracking-widest">
                {rollResult.success
                  ? <span className="text-emerald-400">SUCCESS — Effect {rollResult.effect}</span>
                  : <span className="text-red-400">FAILURE — Effect {rollResult.effect}</span>}
              </p>
              {action.id === 'boost_power_output' && !rollResult.success && rollResult.effect <= -5 && (
                <p className="text-[10px] font-mono text-red-400 mt-1">
                  Stress from the overload will apply a critical hit to the Power Plant on APPLY.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-2 pt-2">
        <button className="flex-1 py-2 text-xs font-display tracking-widest text-gunmetal-400 border border-gunmetal-700 hover:bg-gunmetal-800 rounded" onClick={onClose}>CANCEL</button>
        {canApply && (
          <button className="flex-1 py-2 text-xs font-display tracking-widest text-emerald-400 border border-emerald-800 hover:bg-emerald-900/20 rounded" onClick={applyAction}>
            {onlySpends ? 'SPEND ACTION (FAILED)' : 'APPLY RESULT'}
          </button>
        )}
      </div>
    </div>
  )
}
