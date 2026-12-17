# Changelog

All notable changes to Tac & Lock are documented here.  
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).  
Versioning follows [Semantic Versioning](https://semver.org/).
___

## [Unreleased]

___

## [1.7.5] — 2026-12-17

Drone and ship-card audit fixes.

### Fixed

- **[#96](https://github.com/wolfmanIII/tac-and-lock/issues/96)** — Drones aimed at a destroyed ship now go inert instead of staying "IN RANGE" and attackable until their endurance runs out.
- **[#97](https://github.com/wolfmanIII/tac-and-lock/issues/97)** — `DroneTracker` shows remaining endurance rounds and the lightspeed-lag DM−1 flag (owner at Long or beyond, B3 p.55) per drone, prints band labels (`Very Long`) instead of ids, and gains `motion-reduce`, an `aria-label` on the in-range button and a narrow store selector.
- **[#98](https://github.com/wolfmanIII/tac-and-lock/issues/98)** — Heat crits owed are consumed one at a time as each step of the crit modal finishes (new `resolveHeatCrit`), so closing the chain midway no longer loses the unresolved ones. `HullBar` no longer renders `width: NaN%` on old saves missing `currentHull`/`hullPoints`. Crit badges use explicit abbreviation maps (surface `surfaceWeapon`/`surfaceSensors` both rendered `SUR` before) and `ShipBentoCard` uses narrow `useUIStore` selectors.

___

## [1.7.4] — 2026-12-17

Captain's Command scope and drone owner distance.

### Fixed

- Captain's Command DM (B3 p.54) now applies to every check of the targeted role, not only Gunner, Evade and Open/Close: Sensor and Pilot steps (ship and drone), Engineer assists, Point Defence, Operate UTES Array, Crew Action checks and Boarding totals.
- A drone that closes through an opposed Pilot check now also moves away from its controlling ship, as in the automatic closing (project ruling for lightspeed lag).

___

## [1.7.3] — 2026-12-16

Drone model choices closed — issues #94, #95.

### Added

- **[#95](https://github.com/wolfmanIII/tac-and-lock/issues/95)** — A targeted ship can Open against an incoming drone (opposed Pilot check, from the Manoeuvre modal).

### Fixed

- **[#94](https://github.com/wolfmanIII/tac-and-lock/issues/94)** — Drones of a destroyed ship lose control instead of attacking with the wreck's action budget.

___

## [1.7.2] — 2026-12-16

Eighth audit pass (ship cards, drone tracker) — issues #90, #92, #93.

### Fixed

- **[#90](https://github.com/wolfmanIII/tac-and-lock/issues/90)** — A disobeyed order showed on the ship card as a green `CMD +-1`; it now reads `DISOBEY -1`.
- **[#92](https://github.com/wolfmanIII/tac-and-lock/issues/92)** — A destroyed ship holding the initiative slot could still act from the context menu.
- **[#93](https://github.com/wolfmanIII/tac-and-lock/issues/93)** — A drone running out of endurance vanished without a battle log entry.

### Changed

- Test tooling upgraded to vitest 5, jsdom 31, jest-dom 8; the three `set-state-in-effect` lint warnings are gone.

___

## [1.7.1] — 2026-12-16

Sixth and seventh audit passes (initiative, roster, boarding, crew actions) — issues #85–89.

### Fixed

- **[#85](https://github.com/wolfmanIII/tac-and-lock/issues/85)** — The initiative-order log entry was blank (wrong `makeLogEntry` signature).
- **[#86](https://github.com/wolfmanIII/tac-and-lock/issues/86)** — Removing a ship mid-combat could skip the current actor; its range pairs, pursuit
  entries, drones and EW links are now cleared too.
- **[#87](https://github.com/wolfmanIII/tac-and-lock/issues/87)** — A ship added mid-combat never got an initiative slot; it now joins the end of the order.
- **[#88](https://github.com/wolfmanIII/tac-and-lock/issues/88)** — Boarding carry-over DM was zeroed at the round change. It now applies to the next
  round, is consumed by the Boarding Action and expires after one round.
- **[#89](https://github.com/wolfmanIII/tac-and-lock/issues/89)** — A failed crew check could not be applied, so the action was never spent.

### Changed

- Dependencies updated within semver ranges, clearing 9 `npm audit` advisories (all in
  development tooling).

___

## [1.7.0] — 2026-12-15

Fifth rules-fidelity audit pass against 2300AD B3 p.44–62 — issues #79–84. Found a serious
functional bug that survived four earlier "fully closed" audit cycles: no attack could ever
open an internal critical hit.

### Fixed

- **[#79](https://github.com/wolfmanIII/tac-and-lock/issues/79)** — `AttackModal` and
  `DroneAttackModal` used `if (surface) … else if (internal)`. Any Effect ≥ 6 is also ≥ 3, so the
  Surface Fixture branch always won and the internal Critical Hit never opened from an attack
  (and Improve Critical's lowered threshold was inert). B3 p.58 treats them as two separate
  rolls. New `buildCritChain()` returns the ordered steps (surface → internal → EM) and
  `CriticalHitModal` walks them through a queue in the modal payload. The preview banners now
  show both outcomes.
- **[#81](https://github.com/wolfmanIII/tac-and-lock/issues/81)** — The 3rd radiator
  Surface Fixture hit's Signature +2 existed only as data; `computeEffectiveSignature` now
  applies it (once, for hits 3+), so it feeds the enemy Sensor Operator's check and the UI
  breakdowns.
- **[#84](https://github.com/wolfmanIII/tac-and-lock/issues/84)** — Help screen said the
  Commands cap was the Captain's action budget; it is one command per level of Leadership
  (B3 p.54). Hardened (B3 p.59) is now documented as not implemented.

### Added

- **[#80](https://github.com/wolfmanIII/tac-and-lock/issues/80)** — Weapon trait **EM** (B3 p.59):
  an internal critical hit from an EM weapon (Allen BMZ-50) grants one additional internal
  critical roll. Surface Fixture is a separate table and does not trigger it.
- **[#82](https://github.com/wolfmanIII/tac-and-lock/issues/82)** — Per-round **heat critical**
  reminders (B3 p.57–58): radiators retracted for more than one round, and a radiator at its
  4th/5th hit, each owe an internal critical per round. Power is not tracked, so nothing is
  applied automatically: the ship card shows **HEAT CRIT OWED** with ROLL CRIT (one chained step
  per reason) or WAIVE. A heat sink ending with radiators retracted logs the "double critical
  hits" warning.
- **[#83](https://github.com/wolfmanIII/tac-and-lock/issues/83)** — **Laser focal array
  deployment** (B3 p.53): ship laser arrays start retracted; the first Gunner check from a slot
  (Firing Solution step 3 or any Point Defence mode) takes DM−2 for that round only, then the
  array stays deployed. GM toggle "LASER ARRAYS" in the ship sheet. Saves from before this
  version load with arrays treated as deployed.

___

## [1.6.1] — 2026-09-09

Fourth rules-fidelity audit pass against 2300AD B3 p.52–62 — issues #69–78, six parallel audit
agents re-extracting the B3/CRB PDF text fresh, plus one follow-up issue filed after a
reverse-engineering pass on ship sensor data. Found two real functional bugs even after three
prior "fully closed" audit cycles.

### Fixed

- **[#69](https://github.com/wolfmanIII/tac-and-lock/issues/69)** — Boarding Action's "-7 or
  less" result described a DM+4 counter-attack bonus for the defender in its UI text, but
  `carryDm` was hardcoded to 0 on that branch, so the bonus was never actually applied to
  `boardingDmNextRound`.
- **[#70](https://github.com/wolfmanIII/tac-and-lock/issues/70)** — `defaultProfiles.js`'s
  Signature field for four canonical ships had never been checked against the printed B3 stat
  blocks (`shipCatalog.js` already had the correct values): Martel 60-ton Fighter 4→2, UOC70
  Long Boat 3→2, Aconit-class Frigate 5→3, Anjou Cargo Ship 4→5.
- **[#78](https://github.com/wolfmanIII/tac-and-lock/issues/78)** — Martel's `sensors.dm: 4`
  double-counted the Advanced Military sensor tier — B3's only printed rule is Basic+0/
  Improved+1/Advanced+2, no stacking. Cross-checked against the only other Advanced-Military
  ship in the catalog (SSV-21) to confirm +2 is correct, not +4; corrected in both
  `defaultProfiles.js` and `shipCatalog.js`. The rest of the `sensors.dm` field (DSS/GADS/
  Telescope/Survey contributions) has no B3 source at all — confirmed via full-text search, no
  such DM table exists in the book — left untouched and now documented as an undocumented house
  balance value in both files' JSDoc, not a formula to blindly re-derive.
- **[#71](https://github.com/wolfmanIII/tac-and-lock/issues/71)** — `CriticalHitModal.jsx`'s UI
  still showed the stale "CRB p.158–159" citation to the GM on every internal-crit roll; issue
  #67 fixed `criticalHits.js` but missed this string.
- **[#72](https://github.com/wolfmanIII/tac-and-lock/issues/72)** — `crew.js` fabricated a "B3
  documents INT/EDU" citation for Damage Control's characteristic — B3 p.57 states INT only. The
  resolved value was already correct, only the citation comment was invented.
- **[#73](https://github.com/wolfmanIII/tac-and-lock/issues/73)** — `field-manual.md` listed
  Electronic Warfare's characteristic as INT; B3 states EDU consistently (p.54 and the duplicate
  Enemy Actions text p.58–59) — documentation only, no code-behavior impact.
- **[#74](https://github.com/wolfmanIII/tac-and-lock/issues/74)** — `battleStore.js`'s
  `addHazard` JSDoc carried a fabricated "B3 p.55" citation contradicting issue #53's own
  established finding that hazards are pure GM bookkeeping with no B3 mechanic behind them.
- **[#75](https://github.com/wolfmanIII/tac-and-lock/issues/75)** — `field-manual.md`'s Step 3
  Gunner DM table was missing Range Modifiers, atmospheric/planetary condition, and Ortillery
  rows entirely — zero mentions anywhere in the file despite being live DM sources applied on
  every attack.

### Changed

- **[#76](https://github.com/wolfmanIII/tac-and-lock/issues/76)** — `isInternalCriticalHit`'s
  hull-reduced-to-0 auto-crit trigger has no B3/CRB basis (neither source grants a crit on a
  killing blow). Kept the behavior — reasonable for narrating ship destruction — but relabeled
  it explicitly as a deliberate house-rule addition rather than presenting it as B3-sourced.
- **[#77](https://github.com/wolfmanIII/tac-and-lock/issues/77)** — Overload Stutterwarp's
  difficulty label said "Difficult (10+)"; B3 p.54 literally prints "Very Difficult (10+)" at
  that same threshold — likely a B3 erratum (every other "Very Difficult" elsewhere in the book
  is 12+). Matched the printed label; the numeric threshold (10) is unchanged.
- `CLAUDE.md`'s "Blast X: Close range only" phrasing reworded — B3's own Weapon Traits table
  doesn't restrict the trait to Close range (true for every current Blast weapon incidentally,
  the trait itself is unimplemented) — doc-only, no issue filed.

___

## [1.6.0] — 2026-09-09

Third full rules-fidelity audit pass against 2300AD B3 p.52–62 — issues #50–68, six parallel
audit agents each re-extracting the B3/CRB PDF text fresh, every finding re-verified against
the source PDF before being fixed. The audit process caught one of its own prior fixes as wrong
(#55 reverting #35) — a reminder that audit findings, including this project's own, aren't
infallible.

### Added

- **[#52](https://github.com/wolfmanIII/tac-and-lock/issues/52)** — Added Damage Control as its
  own crew role (B3 p.53 Crew Actions table lists it separately from Engineer) — Emergency
  Repair's action budget was wrongly gated by Engineer (stutterwarp) skill instead of Mechanic.
- **[#57](https://github.com/wolfmanIII/tac-and-lock/issues/57)** — Implemented computer-run
  Point Defence Cluster mode (B3 p.56): Difficult (10+) Gunner + Fire Control + DM+4, up to
  TL−4 simultaneous intercepts per round, doesn't consume the shared Gunnery action budget —
  distinct from the existing gunner-managed single-intercept mode. New `ship.TL` field
  (verified against all 26 canonical stat blocks) and `ship.pdcInterceptsUsed`.
- **[#62](https://github.com/wolfmanIII/tac-and-lock/issues/62)** — Implemented Combat Drones
  Magazine capacity (B3 p.61): Ritage-1 (5 shots) and Whiskey's battery-laser mode (3 shots)
  now survive a hit/miss and can be re-attacked across rounds until exhausted; Ritage-2 and
  Whiskey's detonation mode stay single-use nuclear warheads regardless of remaining charge.
- **[#66](https://github.com/wolfmanIII/tac-and-lock/issues/66)** — Implemented Encrypted Comms
  (B3 p.58): DM+2 to the target of an Electronic Warfare jamming attempt, folded in as a DM−2
  penalty on the jammer's roll (this engine resolves EW as a single roll vs. threshold, not a
  full opposed check) — new `ship.encryptedComms` toggle.

### Changed

- **[#64](https://github.com/wolfmanIII/tac-and-lock/issues/64)** — Emergency Repair's Critical
  System mode is now temporary, not permanent: Effect < 5 holds for 1D rounds then relapses
  (severity +1, capped), Effect 5+ holds for the rest of combat. New
  `ship.criticalRepairExpiry` tracked per system, checked in `buildNextRoundState`.
- **[#61](https://github.com/wolfmanIII/tac-and-lock/issues/61)** — Drone's flat DM+2 "to all
  Pilot checks" (B3 p.55) was only applied at Firing Solution Step 2 — now also applied at
  Step 1 for self-generated (Remote Pilot) sensor checks.

### Removed

- **[#53](https://github.com/wolfmanIII/tac-and-lock/issues/53)** — Removed the invented
  `damage_control` crew action ("halt a hull breach/fuel leak") — zero occurrences of either
  phrase across all three 2300AD core books. The real B3 mechanic for this role is Emergency
  Repair (issue #52); the ACTIVE HAZARDS panel stays as GM-managed bookkeeping with no fake
  skill check gating it.

### Fixed

- **[#50](https://github.com/wolfmanIII/tac-and-lock/issues/50)**,
  **[#51](https://github.com/wolfmanIII/tac-and-lock/issues/51)** — `aero12`'s damage (4D→8D)
  and traits (AP5→AP16/One Use/Overhead/Smart) corrected against the printed stat block; both
  `aero12` and `kingfisher` were missing the Smart trait; `weapons.test.js`'s blanket ban on
  the Smart trait (previously believed universally invented) narrowed accordingly.
- **[#54](https://github.com/wolfmanIII/tac-and-lock/issues/54)** — `boardingDmNextRound`
  carry-over was computed and stored on a winning boarding party but never read or applied
  anywhere — now wired into the UI.
- **[#55](https://github.com/wolfmanIII/tac-and-lock/issues/55)** — Restored Surface Fixture
  Damage's 3rd-hit "destroyed" tier for Fire Control, Sensors, and Weapon — issue #35's earlier
  fix had wrongly removed it.
- **[#56](https://github.com/wolfmanIII/tac-and-lock/issues/56)** — Cargo internal-crit severity
  6 fabricated a "+1D" Hull Severity escalation not present in B3; corrected to a flat +1.
- **[#58](https://github.com/wolfmanIII/tac-and-lock/issues/58)** — Fire Control software
  ratings on Martel, UOC70, and Aconit didn't match the printed B3 stat blocks and disagreed
  between `defaultProfiles.js` and `shipCatalog.js`; corrected in both files.
- **[#59](https://github.com/wolfmanIII/tac-and-lock/issues/59)** — Corrected stale Trav2022 CRB
  page citations off by 1–3 pages (Weapon Traits, multi-weapon bonus, combat steps, crew
  duties) — documentation only.
- **[#60](https://github.com/wolfmanIII/tac-and-lock/issues/60)** — `scan_target`'s Effect-tier
  table cited CRB p.151 (unrelated content); corrected to p.160, the real Sensor Target/Sensor
  Detail tables — documentation only, the mechanic itself was already genuine B3 p.54 text.
- **[#63](https://github.com/wolfmanIII/tac-and-lock/issues/63)** — Bay Gunner (issue #45) has
  zero 2300AD B3 basis — it's a Trav2022 CRB-only concept and no canonical ship uses it. Kept
  for homebrew ships, but docs no longer imply B3 sourcing.
- **[#65](https://github.com/wolfmanIII/tac-and-lock/issues/65)** — `HelpScreen.jsx` had
  re-conflated Fire Control software with the Targeting System DM−8 penalty (a regression of
  issue #25's own doc split) — split back apart.
- **[#67](https://github.com/wolfmanIII/tac-and-lock/issues/67)** — `field-manual.md` still
  cited the stale CRB p.158–159 internal-critical-hit pages, never updated for issue #23's
  p.169/p.170 correction.
- **[#68](https://github.com/wolfmanIII/tac-and-lock/issues/68)** — Low-confidence grab-bag (8
  items, one commit): widened the distant-pursuit trigger wording, corrected Evade's
  description (compares against a hardcoded baseline, not a live opposed roll), fixed a
  combat-drone table wrongly listing Smart on all three entries plus added the missing
  Magazine column, added Targeting System and Defensive Screens rows to the Step 3 Gunner
  table, and removed dead code (`isDogfightRound()` consolidated 4+ duplicated inline checks;
  unused `drone.sensorLockSource` field removed). Also recorded three explicit non-fixes as
  intentional, documented decisions rather than gaps: Sustained Damage (out of this project's
  CRB-authorization scope), Issue Order's Leadership-cap ambiguity (genuinely ambiguous B3
  text, left as-is), and Signature's ">50%"/"50%+" self-contradiction (code follows the table
  header reading).

___

## [1.5.0] — 2026-07-17

Rules-fidelity fixes and features from closed GitHub issues #28–#43 and #45–#49 — the second
full audit pass against 2300AD B3 p.52–62, plus four "flag-only" findings individually
re-verified against the source PDF before being filed and fixed.

### Added

- **[#37](https://github.com/wolfmanIII/tac-and-lock/issues/37)** — Implemented **Boost Power
  Output** as a distinct Engineer action (Difficult 10+, Engineer (power) EDU): a % Power
  increase, informational since no Power resource is tracked, but with a real failure
  consequence B3 gives it and not Overload Stutterwarp — Effect ≤−5 applies an automatic
  critical hit to the Power Plant.
- **[#39](https://github.com/wolfmanIII/tac-and-lock/issues/39)** — Implemented the "disobey
  order" DM−1 penalty (B3 p.53–54): a new Crew Discipline control marks a crew member as having
  disobeyed the Captain's Command — no check, no action spent, and it doesn't count against the
  Captain's per-round Leadership cap.
- **[#45](https://github.com/wolfmanIII/tac-and-lock/issues/45)** — `gunner_bay` was assignable
  as a crew role but never actually wired into attack resolution — `AttackModal.jsx` hardcoded
  `gunner_turret` everywhere regardless of which weapon slot was firing, so no ship could ever
  fire two batteries in the same round. Added a `mount: 'turret' | 'bay'` field per weapon slot
  (editable in the profile form) and routed every skill/budget/Command lookup through it,
  including Point Defence intercept/engage.
- **[#46](https://github.com/wolfmanIII/tac-and-lock/issues/46)** — Implemented "combat ends one
  round after the range becomes Distant, if the pursuing ship cannot successfully close" (B3
  p.54, under Open). Tracked per ship-pair; informational only (log entry, a COMBAT ENDED badge
  on the DISTANCES row, and a ManoeuvreModal banner) — doesn't auto-end the battle or block
  attacks, and a GM Override always re-engages the pair.
- **[#48](https://github.com/wolfmanIII/tac-and-lock/issues/48)** — Boarding Action and Repel
  Boarders gained checkboxes for the CRB p.175 modifier list (Superior Armour/Weaponry/Skills &
  Tactics, a mutually-exclusive Numbers tier, and a defender-only "no Marines on duty"), summed
  automatically into the flat 2D6 roll instead of requiring the GM to add them up by hand.
- **[#49](https://github.com/wolfmanIII/tac-and-lock/issues/49)** — Implemented drone lightspeed
  lag (B3 p.55): a flat DM−1 to a drone's own self-generated Sensor check, Position Vessel, and
  Gunner rolls once it's Long range or farther from its **owner/controller** — distinct from the
  already-implemented Sensor Time-Lag, which is range-to-**target**. A Sensor hand-off is exempt,
  per B3's own text. New `drone.ownerBand` field grows one band per round in parallel with the
  drone closing on its target.

### Changed

- **[#28](https://github.com/wolfmanIII/tac-and-lock/issues/28)** — Captain's Commands are now
  capped at one per round per **Leadership** skill level (B3 p.54), not by the Tactics
  (naval)-based action budget they were incorrectly keyed to.

### Removed

- **[#38](https://github.com/wolfmanIII/tac-and-lock/issues/38)** — Removed "EW Countermeasures",
  an invented counter-jam action using a non-existent "Electronics (countermeasures)"
  specialization — B3's Electronic Warfare rules (p.53, p.56) name only Electronics (comms) for
  jamming and Electronics (sensors) for other EW tasks; no action to cancel an active jam exists
  in B3 p.52–62.
- **[#43](https://github.com/wolfmanIII/tac-and-lock/issues/43)** — Removed the dead "Improve
  Initiative" mechanic, which re-sorted the fixed initiative order — B3 p.54 states initiative
  order is "for the duration of the combat"; no re-sort mechanic exists in the source.

### Fixed

- **[#29](https://github.com/wolfmanIII/tac-and-lock/issues/29)** — Boarding Action was modeled
  as an Average (8+) Gun Combat/Melee opposed skill check. Trav2022 CRB p.175 ("Resolving a
  Boarding Action", referenced by B3 p.57) has no skill, no characteristic DM, and no difficulty
  threshold — it's a flat 2D + modifiers roll on both sides. Replaced the skill-check UI with a
  flat roll for both the attacker and, via Repel Boarders, the defender.
- **[#30](https://github.com/wolfmanIII/tac-and-lock/issues/30)** — Darlan G2 and Quinn Type 17
  PDC (both Range: Adjacent) fired normally at Close range instead of being out of range —
  `rangeDm.Close` corrected from 0 to −20.
- **[#31](https://github.com/wolfmanIII/tac-and-lock/issues/31)**,
  **[#32](https://github.com/wolfmanIII/tac-and-lock/issues/32)**,
  **[#33](https://github.com/wolfmanIII/tac-and-lock/issues/33)**,
  **[#34](https://github.com/wolfmanIII/tac-and-lock/issues/34)** — `DroneAttackModal` was
  missing four DM sources `AttackModal` already had, despite B3 p.55 saying drones/fighters "use
  the same Firing Solution process": the Captain's Tactics assist at Step 3, the Engineer (power)
  assist at Steps 1 and 2, the Captain's Command bonus for `remote_pilot`, and the target's
  Evasion DM at Step 1 (Step 3 already had it). Ported verbatim from `AttackModal`'s existing
  formulas.
- **[#35](https://github.com/wolfmanIII/tac-and-lock/issues/35)** — Surface Fixture Damage had a
  fabricated 3rd-hit "destroyed" tier for Fire Control, Sensors, and Weapon — B3's table only
  defines two hit tiers for those systems. Corrected to "no further effect", matching the pattern
  already used for Discharge Vanes and Other System.
- **[#36](https://github.com/wolfmanIII/tac-and-lock/issues/36)** — Documentation fix: Commands'
  difficulty was mislabeled "Average (8+)" instead of B3's actual "Routine (8+)" in Help and
  `doc/space-combat-rules.md`.
- **[#40](https://github.com/wolfmanIII/tac-and-lock/issues/40)** — Verified multi-battery
  single-sensor-check sharing (B3 p.56) is already correctly modeled by the existing per-role
  action budget (`sensor_operator` isn't capped at 1 action/round like Gunnery); documentation
  only, no code change. Uncovered the real blocker instead: see #45 above.
- **[#41](https://github.com/wolfmanIII/tac-and-lock/issues/41)** — Documentation fix: Evasion
  was widely cited as B3 p.55; the actual rule (opposed Pilot check, banded DM table) is on p.54.
- **[#42](https://github.com/wolfmanIII/tac-and-lock/issues/42)** — Documentation fix: Auto X /
  Blast X trait definitions were cited as CRB p.75 (copied from B3's own incorrect
  cross-reference); direct PDF extraction confirms the real "Weapon Traits" section is p.78.
- **[#47](https://github.com/wolfmanIII/tac-and-lock/issues/47)** — `aero12`, `kingfisher`, and
  `missile_rack` had a flat `rangeDm: 0` at every band, including Distant, unlike every other
  weapon in the file. Gave all three a graduated table matching `particle_barbette` (same
  `optimalRange: 'Long'`), the file's existing convention for weapons sharing an optimal range.

___

## [1.4.0] — 2026-07-14

### Changed

- **[#44](https://github.com/wolfmanIII/tac-and-lock/issues/44)** — Retheme: replaced the
  generic dark-sci-fi slate/zinc + neon-cyan palette (blindly reused from the sibling project
  thrust-and-drift) with a palette actually sourced from the official 2300AD sourcebooks —
  sampled directly from the core book covers and interior pages (gunmetal steel, bronze/gold
  metallic accents, warm near-black ink; no cyan/neon anywhere in the real print identity). Kept
  a dark UI, synthesized from the same sampled tones, since the books' own light parchment page
  background isn't suitable for a live-session GM HUD. Touches `src/index.css`'s `@theme` token
  block and all 28 component files; semantic status colors (danger/warning/success) unchanged.

___

## [1.3.0] — 2026-07-12

Rules-fidelity fixes and features from closed GitHub issues #4–#27, each verified against the
2300AD B3 (Core Book 3: Vehicles and Spacecraft, p.52–62) source PDF, with Trav2022 CRB used
only where B3 itself sanctions it (internal crit tables p.158–159, weapon traits p.75,
Boarding Actions p.175).

### Added

- **[#26](https://github.com/wolfmanIII/tac-and-lock/issues/26)** — Implemented the Firing
  Solution's Engineer assist at both Step 1 (Sensor Operator) and Step 2 (Pilot) — documented in
  CLAUDE.md but never built, only the Step 3 Captain Tactics assist existed. Step 1's assist adds
  its raw Effect as a DM (B3 gives no banded table for it, same treatment as the Captain assist);
  Step 2's adds a banded TAC Speed bonus (Effect 1–4→+1, Effect 5–6→+2) for that one Pilot check
  only — a genuinely distinct check (Engineer (power), Routine 8+) from the standalone "Boost Tac
  Speed" crew action (Engineer (stutterwarp), Difficult 10+), though it stacks for free with it.
- **[#24](https://github.com/wolfmanIII/tac-and-lock/issues/24)** — Added the "Point Defence"
  weapon trait's own DM+2 (Close range only) as a new proactive Gunner action — a single check
  against an already-tracked incoming drone/missile during the ship's own turn, distinct from the
  existing reactive intercept.
- **[#16](https://github.com/wolfmanIII/tac-and-lock/issues/16)** — Targeting Systems (Light
  TTA/TTA/UTES/Drone Controller) added as a per-weapon-mount hardware DM, separate and stackable
  from Fire Control software. Implemented **Operate UTES Array** (Gunner Action): a UTES-equipped
  mount can develop its Firing Solution without a Sensor Operator, at the cost of a 2-round
  solution-then-fire split under this engine's Gunnery hard cap of 1 action/round.
- **[#11](https://github.com/wolfmanIII/tac-and-lock/issues/11)** — 'Auto X' weapon trait gained
  a real Single/Burst/Full Auto fire-mode selector (Burst: flat +Auto score damage, one roll;
  Full Auto: N separate damage rolls, armour applied per volley — CRB p.75, cross-referenced
  from B3 p.59). Confirmed 'Rapid Fire' (Quinn Type 17 PDC) has no numeric B3/CRB rating and
  correctly stays decorative.
- **[#18](https://github.com/wolfmanIII/tac-and-lock/issues/18)** — Added the Engineer action
  "Re-route Power" (Average 8+ Engineer(power) EDU) — informational per B3 (no numeric Effect
  table given in the source), used to narrate restoring a system taken offline by a power-related
  critical.
- **[#17](https://github.com/wolfmanIII/tac-and-lock/issues/17)** — Added the Sensor Operator
  actions "Scan Target" (Routine 8+, DM−1/range band, informational) and "Improve Critical" (Very
  Difficult 12+, DM−1/range band; on success lowers the crit threshold to Effect 5+, or 4+ if the
  check itself had Effect 6+, for this ship's next shot this round).
- **[#15](https://github.com/wolfmanIII/tac-and-lock/issues/15)** — Defensive Screens modeled for
  the first time: Rating 1–3 ship field, attack-roll DM against laser weapons, per-hit
  depletion, and a Deploy/Recharge Gunner action (free first deploy, Recharge consumes a
  carried reload).
- **[#12](https://github.com/wolfmanIII/tac-and-lock/issues/12)** — Implemented the
  stationary/reaction-drive target bonus (DM+2 attack, ×2 damage) via a GM-toggleable
  `isStationary`/`reactionDriveActive` condition — previously documented as implemented but
  absent from the code entirely.
- **[#13](https://github.com/wolfmanIII/tac-and-lock/issues/13)** — Range Modifiers table gained
  its three missing situational rows: planetary surface with atmosphere (DM−6), planetary
  surface without atmosphere (DM−4), atmospheric flight (DM−2) — now pairs correctly with the
  already-implemented Ortillery trait (DM+4 vs. planetary-surface targets).
- **[#7](https://github.com/wolfmanIII/tac-and-lock/issues/7)** — Added the missing canonical
  weapon: Mitraille (Grape Shot) submunition launcher, TL11, 2D damage, Auto 4/Blast 4/Radiation.
- **[#6](https://github.com/wolfmanIII/tac-and-lock/issues/6)** — Added the missing Stealth
  Signature condition (−4) — GM toggle and calculation were both entirely absent despite being
  documented.

### Changed

- **[#19](https://github.com/wolfmanIII/tac-and-lock/issues/19)** — Crew action economy rebuilt
  around B3 p.53: each crew role now gets its own per-round action budget equal to that member's
  skill level (`buildActionBudget`), replacing the old one-action-per-ship-per-phase model.
  Gunnery is hard-capped to 1 action/round regardless of skill. The round structure collapsed
  from a fixed Manoeuvre/Attack/Actions phase cycle to three stages (setup → initiative →
  combat) with open-ended per-ship turns, ended via END SHIP'S TURN.

### Fixed

- **[#27](https://github.com/wolfmanIII/tac-and-lock/issues/27)** — Removed a fabricated failure
  clause on Overload Stutterwarp ("Boost Tac Speed"): B3 p.54 has no consequence for a failed
  roll, only a success table (already correct). The code forced a Stutterwarp critical hit on any
  failed roll and cited a "DM-2 roll on stutterwarp critical track" mechanic that doesn't exist in
  B3 — that crit-on-fail rule belongs to a different, unimplemented action ("Boost Power Output").
- **[#25](https://github.com/wolfmanIII/tac-and-lock/issues/25)** — The DM−8 "no fire control"
  attack penalty was keyed to the wrong system: B3 p.62 places it in the Targeting System hardware
  table (TTA/UTES/etc.), not the separate Fire Control software table (p.44). `getFireControlDm`
  is now software-only (0/+1/+2/+3); the −8 lives in `TARGETING_SYSTEMS`'s `'none'` entry instead,
  and now also applies to both Point Defence variants (reactive and proactive, B3 explicitly says
  "including point defence"). Since most canonical weapon slots had no Targeting System assigned,
  backfilled them with Light TTA (DM 0) so default ship data stays usable.
- **[#24](https://github.com/wolfmanIII/tac-and-lock/issues/24)** — Fixed a bug found while
  building the new engage action above: the reactive intercept's DM+4/−2 was computed from the
  incoming drone's own weapon traits instead of the defending ship's intercepting weapon, so a
  Quinn Type 17 PDC's bonus never actually applied — both variants now use a proper weapon-slot
  picker on the defender's own mounts.
- **[#23](https://github.com/wolfmanIII/tac-and-lock/issues/23)** — Rebuilt the Internal Critical
  Hit tables to match the actual CRB source (verified against the PDF twice) instead of an
  independently-invented system: only 3 of 11 locations previously coincided with the real table,
  "Cargo" was missing, "Computer" was a fabricated location, and the Reaction Drive / Stutterwarp
  Drive substitutions were swapped (Reaction Drive needs its own binary inoperable/destroyed
  mechanic, not a severity ladder). Also implemented the real severity formula — Effect − 5, or
  previous severity + 1 if higher — replacing a flat +1-per-hit that ignored the triggering
  attack's Effect entirely.
- **[#21](https://github.com/wolfmanIII/tac-and-lock/issues/21)** — Radiation trait no longer
  bypasses armour entirely. `resolveArmour` forced armour to 0 for any weapon carrying
  `Radiation` (an invented "AP∞" reading); B3 defines Radiation as rads-only (Effect × 10), no
  armour interaction. Fixes Grape Shot, Ritage-2, and Whiskey's detonation mode, which were all
  bypassing target armour. Also fixes Defensive Screens depleting from **any** hit instead of
  laser fire only (`weapon.isLaser` now gates `depleteScreens`, matching the DM's existing gate)
  — merges and closes **[#22](https://github.com/wolfmanIII/tac-and-lock/issues/22)**, filed for
  the same screen bug.
- **[#20](https://github.com/wolfmanIII/tac-and-lock/issues/20)** — `DroneAttackModal` now
  applies the weapon trait attack DM (Accurate +1 / Slow −2) in its Step 3 Gunner check, matching
  the behavior `AttackModal` already had. Found while implementing #13.
- **[#14](https://github.com/wolfmanIII/tac-and-lock/issues/14)** — The DM−8 "no fire control"
  attack-roll penalty is now actually applied when a ship has no `fire_control_N` software
  installed (previously silently resolved to DM+0).
- **[#10](https://github.com/wolfmanIII/tac-and-lock/issues/10)** — Drone Pilot checks
  (`DroneAttackModal` Step 2) now get the flat DM+2 bonus B3 grants to remote-piloted drones.
  (The DM+1 case for crewed fighters under 100 tons is not yet modeled — no such unit type exists
  in the project yet.)
- **[#9](https://github.com/wolfmanIII/tac-and-lock/issues/9)** — Emergency Repair corrected on
  three counts at once: skill Engineer → **Mechanic**, difficulty Average (8+) → **Difficult
  (10+)**, hull-mode repair 1 → **5** Hull Points.
- **[#8](https://github.com/wolfmanIII/tac-and-lock/issues/8)** — Weapon data cleanup: dropped
  the invented `'Smart'` trait from Ritage-1/2 and Whiskey (not in B3's Combat Drones table),
  dropped the invented `'Reaction'` trait from the Quinn Type 17 PDC, and renamed `ll98` from the
  invented "LL98 Liquid Laser" to its canonical name, **Darlan LL-98**.
- **[#5](https://github.com/wolfmanIII/tac-and-lock/issues/5)** — Reaction Drive Signature bonus
  now varies by drive type (rocket +4 / thruster +6 / nuclear +8) instead of a flat +4 regardless
  of type.
- **[#4](https://github.com/wolfmanIII/tac-and-lock/issues/4)** — Captain's Commands now scale
  with Leadership skill level (one command per level, each to a different crew member) instead of
  being capped at a single command per round.

___

## [1.2.1] — 2026-07-09

### Removed

- **[#3](https://github.com/wolfmanIII/tac-and-lock/issues/3)** — Removed the invented "Sensor
  Lock" captain action, which granted a persistent flat attack DM with no B3 p.54 equivalent;
  confirmed as not implementable as-is and documented as intentionally absent.

### Fixed

- **[#2](https://github.com/wolfmanIII/tac-and-lock/issues/2)** — Electronic Warfare crew action
  corrected: moved from the Captain to the **Sensor Operator** role, difficulty Average (8+) →
  **Difficult (10+)**, and the DM formula fixed from an unbounded linear scale to B3's banded
  table (Effect 1–4 → DM−1, Effect ≥5 → DM−2, Effect ≤−5 → **DM+1 to the jammed ship**, a failure
  case the old formula could never produce).

___

## [1.2.0] — 2026-07-08

### Changed

- **[#1](https://github.com/wolfmanIII/tac-and-lock/issues/1)** — Movement between range bands
  is now a contested Pilot (DEX) check with TAC Speed as a fixed DM and a variable Effect-based
  outcome, replacing a fully deterministic TAC-Speed-cost-accumulation model that had no basis in
  B3.
