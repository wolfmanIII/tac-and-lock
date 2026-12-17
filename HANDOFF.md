# TAC & LOCK — Handoff Document

> Stato del progetto al 2026-12-17. Da leggere all'inizio di ogni nuova sessione prima di iniziare.

---

## Stato Attuale

**Versione**: 1.7.5

**Test**: 632 unit test (Vitest, 8 file) e 271 test E2E (Playwright, 14 spec file) — entrambe
le suite eseguite in questa sessione, tutte verdi.

**Issue tracker**: nessuna issue aperta. **Sesto e settimo audit (2026-12-15/16)**: #85–89,
rilasciate come v1.7.1 — log iniziativa vuoto (#85), rimozione/aggiunta nave a combattimento in
corso (#86, #87), DM carry-over boarding azzerato al cambio round (#88: ora `boardingDmNextRound`
diventa `boardingDm` al round successivo), check crew fallito che non spendeva l'azione (#89).
Dipendenze aggiornate (solo minor/patch).

**Ottavo audit (2026-12-16)**: #90, #92, #93 (badge Crew Discipline, nave distrutta nel menu
contestuale, log endurance droni), rilasciate come v1.7.2.
Debito precedente chiuso: audit di `ShipBentoCard`/`DroneTracker`, 3 warning oxlint, major dei
test tool (vitest 5, jsdom 31, jest-dom 8). Ora 260 test E2E (13 spec file), lint pulito.

**#91 chiusa come non valida**: il bottone "IN RANGE" di `DroneTracker` è volutamente libero dal
turno — la HUD blocca avanzamento stage/round finché ci sono droni in range (anche in `initiative`
a inizio round), quindi gateare il bottone manda la battaglia in deadlock.

**Due scelte di modello chiuse (v1.7.3)**: #94 — i droni di una nave distrutta
perdono il controllo (B3 p.53); #95 — il bersaglio può fare Open contro un drone con check
contrapposto (B3 p.54–55). Regola su `ownerBand`: vedi nota sotto.

**v1.7.5**: audit di `ShipBentoCard`/`DroneTracker` — #96 (droni verso nave distrutta diventano inerti), #97 (`DroneTracker`: endurance residua, flag lag DM−1, label fasce), #98 (heat crit consumati per step via `resolveHeatCrit`, guard NaN su `HullBar`, mappe abbreviazioni crit). Test: 632 unit, 271 E2E. `field-manual.pdf` da rigenerare.

**v1.7.4**: il DM di Commands (B3 p.54) ora vale per ogni check del ruolo
destinatario; un drone che chiude con check Pilot fa crescere `ownerBand` (decisione di progetto,
B3 non definisce la geometria). Test: 632 unit (8 file), 269 E2E (14 spec file). `field-manual.pdf` da
rigenerare.

**Quinto audit rules-fidelity (2026-12-15)**: issue #79–84
tutte risolte e rilasciate come v1.7.0 (2026-12-15). Bug grave trovato anche
dopo quattro audit "chiusi": **#79** — `AttackModal`/`DroneAttackModal` usavano
`if (surface) … else if (internal)`, e ogni Effect ≥ 6 è anche ≥ 3, quindi **nessun attacco apriva
mai un crit interno** (Improve Critical inerte); gli E2E non lo vedevano perché aprivano il modal
direttamente. Ora `buildCritChain` concatena surface → internal → EM tramite `payload.queue`.
Altri gap: #80 trait EM (extra roll interno), #81 Radiator 3° hit Signature +2 mai applicato, #82
promemoria crit da calore per round (radiatori retratti, radiator 4°/5° hit — `pendingHeatCrits`,
badge su `ShipBentoCard`, nessun crit automatico perché Power non è tracciata), #83 DM−2 per array
laser in dispiegamento (`arrayDeployedRound` per weapon slot, default retratto, toggle GM), #84
doc (Hardened dichiarato non implementato; testo help del cap Commands era sbagliato). Lezione:
per i flussi a più step i test E2E devono partire dal punto di innesco reale, non aprire il modal
a metà. Quarto audit rules-fidelity (2026-09-09, post-v1.6.0)
completamente chiuso — issue #69–78 tutte risolte (6 agenti paralleli, ri-estrazione fresca PDF,
più un follow-up mirato). Due bug funzionali reali trovati anche dopo tre audit "completamente
chiusi": #69 (Boarding "-7 o meno" non applicava mai il DM+4 contrattacco, `carryDm` era hardcoded
a 0) e #70 (Signature sbagliata su 4 navi in `defaultProfiles.js` — Martel/UOC70/Aconit/Anjou —
mai verificata a stampa, `shipCatalog.js` aveva già i valori giusti). #78 (follow-up): Martel
`sensors.dm` raddoppiava il bonus Advanced Military (4 invece di 2, B3 p.56) — trovato per
confronto incrociato con l'unica altra nave Advanced Military del catalogo (SSV-21); il resto del
campo `sensors.dm` (contributi DSS/GADS/Telescope/Survey) non ha invece nessuna formula B3
recuperabile — house-balance non documentata, ora dichiarata come tale nel JSDoc, non ritoccarla
alla cieca. Il resto (#71–75) erano citazioni/doc fantasma; #76–77 decisioni di giudizio
documentate (hull=0 auto-crit rietichettato come house-rule non B3-sourced; Overload Stutterwarp
allineato al "Very Difficult (10+)" stampato da B3, soglia invariata).
Terzo audit rules-fidelity (2026-07-28/29): issue #50–68 tutte risolte (l'audit trovò anche una
propria fix precedente sbagliata — #55 correggeva #35). Prossimo lavoro: nessuno pianificato, in
attesa di richiesta utente o di un nuovo audit.

**Nota**: questo file era rimasto fermo al 2026-07-17 (stato pre-audit3) per ~2 mesi — vedi
`feedback_handoff_doc` in memoria: va rinfrescato ad ogni bump versione o batch di fix grosso,
non lasciato driftare.

---

## Cosa è Implementato (completo)

### Meccaniche di gioco core
- 7 range bands (Adjacent → Distant, scala light-second) — movimento via check Pilot (DEX)
  contrapposto Open/Close, TAC Speed come DM fisso mai speso — B3 p.54
- **Combat ends one round after Distant**: se una coppia resta a Distant per un round intero dopo
  un Open riuscito, badge/log informativo (`distantPursuit` in `battleStore.js`) — B3 p.54, issue #46
- Iniziativa: 2D6 + Tactics(naval) + INT DM, check opposto, fisso per tutta la battaglia — B3 p.54
- Round structure: nessuna fase Manoeuvre/Attack/Actions — economia azioni per-ruolo
  (`ship.actionsRemaining`, `buildActionBudget` in `utils/crew.js`), Gunnery cap 1/round
  (Turret e Bay indipendenti — issue #45, ma Bay Gunner **non ha base 2300AD B3**, concetto
  solo Trav2022 CRB, tenuto solo per navi homebrew — issue #63), turno nave chiuso da
  END SHIP'S TURN
- Firing Solution 3-step: Sensor Operator (12+) → Pilot (10+) → Gunner (10+) — B3 p.56, con
  Engineer assist opzionale a Step 1/2 e Captain Tactics assist a Step 3
- Drone/missili: unità individuali (`launchDrone`, non un modello a salvo), Firing Solution
  identica ma con hand-off sensori, DM+2 Pilot droni (ora applicato anche a Step 1
  self-generated, non solo Step 2 — issue #61), e **lightspeed lag** DM−1 (owner↔drone a
  Long+, `drone.ownerBand`, distinto dal Sensor Time-Lag drone↔bersaglio) — B3 p.55, issue #49
- **Magazine capacity droni** (issue #62): Ritage-1 (5 colpi) e Whiskey batteria (3 colpi)
  sopravvivono a un tentativo (hit o miss) e possono riattaccare in round successivi finché
  `drone.shotsRemaining` non si esaurisce (`detonateDrone`); Ritage-2 e Whiskey detonazione
  restano single-use indipendentemente dalla carica residua.
- Signature effettiva: base + condizioni dinamiche (hull <50%, EW, reaction drive per tipo,
  stealth, ecc.) — `computeEffectiveSignature`
- Defensive Screens (Rating 1–3, solo laser), Targeting Systems (Light TTA/TTA/UTES/Drone
  Controller, DM−8 se assente), Fire Control software (0/+1/+2/+3)
- Point Defence: reazione intercettazione (DM+4 PDC/−2) + azione proattiva `engage` (trait Point
  Defence, DM+2, solo Close) + **modalità computer-run** (issue #57): Difficult (10+) Gunner +
  Fire Control + DM+4 fisso, fino a TL−4 intercettazioni/round (`getPdcComputerCap(ship.TL)`,
  campo `ship.TL` verificato su tutte le 26 navi canoniche), non consuma il budget Gunnery
  condiviso (`recordPdcIntercept` invece di `spendCrewAction`), tracciato in
  `ship.pdcInterceptsUsed`
- Weapon traits: Accurate, Slow, Advanced, Obsolete, AP X, Auto X (Single/Burst/Full Auto),
  Radiation, Ortillery, Point Defence, Hardened, Inefficient, EM
- Critical hits: Surface Fixture (2D, hit su Effect≥3, incl. 3° hit "destroyed" restaurato —
  issue #55) + Internal (location 2D, severity = Effect−5 o precedente+1, cap 6/2; Cargo
  severity 6 corretta a +1 flat, non +1D — issue #56) — tabelle corrette contro il PDF CRB
  p.169–170
- Boarding Actions: flat 2D6 + modificatori CRB p.175 (nessuno skill check), checkbox per
  Superior Armour/Weaponry/Skills&Tactics/Numbers + "no Marines" difensore — issue #29, #48;
  `boardingDmNextRound` carry-over ora effettivamente applicato in UI (issue #54)

### Azioni Crew (`data/crewActions.js`, tutte implementate in `battleStore.js`/`ActionModal.jsx`)
| Azione | Ruolo | Store action | Campo nave |
| --- | --- | --- | --- |
| Commands (+ disobey-order) | captain | `applyCommand(shipId, role, dm)` | `commandBonus[]` (dm<0 = disobbedienza, issue #39) |
| Issue Order | captain | `grantExtraAction(shipId, role)` | `actionsRemaining[role]` +1 |
| Re-route Power | engineer | — (informativo, nessuna tabella B3) | — |
| Overload Stutterwarp | engineer | `updateShip({ currentTacSpeed })` | nessun fallimento (issue #27) |
| Boost Power Output | engineer | `addCriticalHit` su Effect≤−5 | `criticalTracks.powerPlant` (issue #37) |
| Active Sensors | sensor_operator | `updateShip({ activeSensorsOn: true })` | +1 Signature |
| Electronic Warfare | sensor_operator | `applyEW(attId, tgtId, effect)` | `ewEffect`, `ewTarget`; DM−2 se il bersaglio ha Encrypted Comms attivo (issue #66) |
| Scan Target | sensor_operator | — (informativo) | — |
| Improve Critical | sensor_operator | `updateShip({ improveCriticalThreshold })` | consumato al prossimo colpo |
| Emergency Repair | **damage_control** (Mechanic, non più engineer — issue #52) | `repairHull` (Hull, permanente) / `reduceCriticalSeverity` (System, **temporaneo** — Effect<5 → `criticalRepairExpiry` = round+1D, poi relapse +1; Effect≥5 → resto del combattimento — issue #64) | `criticalRepairExpiry{}` |
| Boarding Action | marine | `applyDamage`, `updateShip({ boardingDmNextRound })` | — |
| Repel Boarders | marine | helper roll condiviso, nessun check proprio | — |

Non esistono più (rimosse perché inventate, non B3): Sensor Lock (issue #3), Leading Fire
(sostituita da Commands), EW Countermeasures (issue #38), Deploy Sand, Improve Initiative
(issue #43), l'azione `damage_control` inventata su hull breach/fuel leak (issue #53 — il pannello
ACTIVE HAZARDS resta GM-managed puro, nessun check finto lo protegge). Tutti i campi per-round si
resettano in `buildNextRoundState`.

### ShipDetailModal
- Pannello ACTIVE HAZARDS: add (testo libero) / remove
- Toggle SIGNATURE CONDITIONS + atmospheric/planetary condition + **Encrypted Comms**
  (`ship.encryptedComms`, sezione COMMUNICATIONS — issue #66)
- Critical tracks, Commands attivi (incl. disobbedienza in rosso), Improve Critical banner,
  banner "REPAIR HOLDING (TEMPORARY)" quando un critical repair è in scadenza (issue #64)

---

## Struttura Chiave

```
src/store/battleStore.js   ← stato battaglia, tutte le action, undo/redo, export/import/autosave whitelist
src/components/modals/
  ActionModal.jsx          ← tutte le azioni Crew (Commands, Boarding, ecc.)
  AttackModal.jsx          ← Firing Solution nave, DM breakdown step 3, mount turret/bay
  DroneAttackModal.jsx     ← Firing Solution drone/missile, Point Defence (gunner-managed + computer-run PDC), engage
  ManoeuvreModal.jsx       ← Open/Close/Evade, GM override, banner combat-ended
  ShipDetailModal.jsx      ← sheet nave + hazards + signature/comms toggles
src/data/crewActions.js    ← definizioni azioni (id, skill, difficulty, requiresTarget, reaction); damage_control è un ruolo a sé (issue #52)
src/data/weapons.js        ← armi canoniche B3 + extended + CRB legacy, rangeDm per fascia, magazine per drone (issue #62)
src/utils/combat.js        ← getWeaponTraitAttackDm, computeEffectiveSignature, computeAttackDMs, rollDamage, getPdcComputerDm/getPdcComputerCap
src/utils/rangeBands.js    ← moveBands, pairKey, computeEndedPursuits, getDroneLightspeedLagDm (data/rangeBands.js)
e2e/09-crew-actions.spec.js← test per tutte le azioni store-level
e2e/08-drones.spec.js      ← test drone/missile, Point Defence, lightspeed lag, magazine
e2e/06-manoeuvre.spec.js   ← test Open/Close/Evade, distant pursuit
e2e/11-critical-hits.spec.js← test critical hits (Surface Fixture, Internal, severity)
```

---

## Prossimi Passi Possibili

Nessuno pianificato — il backlog delle issue rules-fidelity è a zero. Possibili aree future,
mai discusse con l'utente:
- Boarding multi-round tracker più esplicito (oggi `boardingDmNextRound` è un promemoria
  GM-applicato manualmente, non automatico)
- Ship catalog espanso (`data/shipCatalog.js`)
- Nuovo giro di audit rules-fidelity se emergono dubbi durante il play-test

---

## Note Tecniche

- `store.setState({...})` nei test Playwright per iniettare stato direttamente (evita
  `importBattleState` che richiede un `File` reale)
- `window.__ZUSTAND_*_STORE__` esposti solo in build non-production
- Boarding carry-over: `boardingDmNextRound` — applicato in UI (issue #54), non più solo un
  promemoria manuale
- Ogni nuovo campo di stato nave/drone va verificato nel round-trip export/import JSON +
  autosave IndexedDB (`exportBattleState`/`importBattleState`/`useAutosave` hanno whitelist
  esplicite dei campi battle-level; `drones[]`/`ships[]` sono invece salvati per intero, quindi
  nuovi campi *dentro* quegli oggetti non richiedono plumbing aggiuntivo, solo verifica) — vedi
  `feedback_save_autosave_check` in memoria
- Versioning: `package.json`, `package-lock.json` (solo i due campi "version" del progetto, MAI
  con replace_all cieco — rischio di toccare dipendenze omonime), `README.md`, `doc/field-manual.md`
  (header **e** footer — il footer era rimasto a v1.4.0 mentre l'header era già a 1.5.0, drift da
  correggere sempre insieme), `CHANGELOG.md` (Keep a Changelog) — vedi `feedback_release_workflow`
- Hosting: Netlify, sito `tac-and-lock` collegato solo via CLI (nessun repo GitHub), dominio
  `tac.nav-fi-3.space` (CNAME in Google Cloud DNS, zona `nav-fi-3-space`). Deploy **manuale**:
  `npx netlify-cli deploy --prod --dir=dist` dopo lint/test/build verdi; il push non deploya.
  `netlify.toml` contiene build config + 301 da `tac-and-lock.netlify.app` al dominio custom.
  SEO (meta, JSON-LD, fallback statico in `#root`, robots, sitemap, og-image) in `index.html` e
  `public/`
  in memoria
