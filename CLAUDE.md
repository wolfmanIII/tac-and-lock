# TAC & LOCK // Space Combat Simulator — Agent Instructions

## TECH STACK

- **Runtime**: Browser-only — no backend, no server, no network calls
- **Framework**: React 19 (JSX, hooks, concurrent features)
- **Build**: Vite 8 + `@vitejs/plugin-react`
- **State**: Zustand 5 (profiles, battle, ui stores)
- **Styling**: Tailwind v4 via `@tailwindcss/vite` plugin (no `tailwind.config.js`)
- **File I/O**: Browser File API — JSON import/export, no persistence layer
- **IDs**: `uuid` v7 (time-ordered, `uuidv7()`)
- **Testing**: Vitest + @testing-library/react (test files colocated with source)
- **Linting**: oxlint (`oxlint` script in package.json)
- **Package Manager**: npm

## PROJECT DESCRIPTION

Local VTT lite (Virtual Tabletop) per il combattimento spaziale di **2300AD** (Mongoose Publishing, 2021), basato sul **Traveller 2022 Core Rulebook**. GM-operated, designed for shared-screen sessions.

Il combattimento usa **fascie di distanza** (range bands) — nessuna griglia esagonale, nessun movimento vettoriale. Le 7 fasce (Adjacent → Distant) definiscono tutte le relazioni spaziali. Il movimento tra fasce è un **check Pilot (DEX) contrapposto** (Open/Close, TAC Speed come DM fisso, mai speso) — l'Effect del check determina quante fasce si guadagnano o si perdono // 2300AD B3 p.54.

Riferimenti regole:

- `// Trav2022 CRB p.xxx` — Traveller 2022 Core Rulebook
- `// 2300AD B1 p.xxx` — 2300AD Core Book 1 (setting, core rules)
- `// 2300AD B3 p.xxx` — 2300AD Core Book 3: Vehicles and Spacecraft (ship stats, starship combat p.52–62)

Regole complete in `doc/space-combat-rules.md`.

> **FONTE PRIMARIA per il combattimento spaziale: 2300AD B3 p.52–62** (non il CRB).
> Il CRB si usa per le tabelle di critical hit interno (p.158–159), weapon traits (p.79 — B3 cita erroneamente p.75, verificato via estrazione diretta del PDF, issue #42/#59), e Boarding Actions (p.175 — B3 p.57 rimanda esplicitamente al CRB per queste regole; risoluzione a 2D+modificatori, nessuno skill check — issue #29).
> Dove B3 e CRB divergono, B3 vince sempre.

## GAME RULES (→ `doc/rules-implementation.md`)

**Prima di toccare qualunque meccanica (DM, danno, TAC Speed, range bands, crit, crew, droni, software, weapon traits) leggere `doc/rules-implementation.md`.** Contiene le regole B3 implementate, le decisioni per issue e le funzioni chiave (`utils/combat.js`, `utils/crew.js`, `battleStore.js`). Indice sezioni: Iniziativa, Round Structure (azioni per ruolo), Fascie, Range Modifiers, Sensor Time-lag, Drone (Lightspeed Lag, controllo, Open), Firing Solution, Signature, Critical Hits, Weapon Traits, Point Defence, Software, Targeting Systems, Defensive Screens, Laser Focal Array, Armi canoniche, Ruoli Crew, 2300AD Specifics.


## CODING GUIDELINES

1. **Conciseness**: Do not explain basic concepts. Only explain complex architectural decisions.
2. **Safety**: Handle all edge cases. Explicit error handling — no `catch(e) {}` swallowing.
3. **Modern JS**: ES2024, named exports preferred, no default exports on stores/utils.
4. **React Patterns**: Functional components only. Custom hooks for logic reuse (`use` prefix). Keep components lean — extract logic to hooks or utils.
5. **State Management**: All game state in Zustand stores (`store/`). UI-only state (hover, focus) may live in component `useState`. No prop drilling past 2 levels — use store selectors.
6. **No Placeholders**: Write full implementations. Never leave TODOs.
7. **SOLID Principles**: Apply to **all** `.js`/`.jsx` files. Single-responsibility for hooks and utils.
8. **Code Organization**: UI (JSX/components) strictly separated from logic (hooks, utils, store).
9. **Industrial Theme**: Sci-fi 2300AD/militare per le stringhe user-facing. Dark palette — slate/zinc base, neon cyan accents.
10. **Imports**: Always explicit. Never `import *`.
11. **Strict Scope**: Stay within discussed scope. Do not add extra features unless requested.
12. **Tailwind v4 Syntax**: Canonical class syntax — `(--var)` not `[var(--var)]`, `bg-linear-to-t` not `bg-gradient-to-t`. No `tailwind.config.js` — use CSS `@theme` for custom tokens.
13. **No External State Libraries**: Do not introduce Redux, Jotai, Context-based state — Zustand only.
14. **Game Rules Fidelity**: tutti i calcoli meccanici devono corrispondere a **2300AD B3 p.52–62** (fonte primaria); CRB solo per tabelle crit interno e weapon traits (p.79). Segnalare ogni ambiguità prima di implementare — verificare contro il PDF in `doc/`, non fidarsi della sola documentazione derivata. Software validi: `stutterwarp_control`, `fire_control_1/2/3`, `auto_repair_1/2`, `operations`, `intellect`, `archive` — NON `manoeuvre` o `evade_N`. Ogni nuovo check crew deve usare `getRoleDms(ship, role, characteristic)` (`utils/crew.js`). Elenco funzioni chiave e azioni crew: `doc/rules-implementation.md`.


## CRITICAL RULES

- DO NOT apologize.
- Prefer technical accuracy over politeness — no hedging, no sycophancy.
- DO NOT remove existing comments or code unless necessary for refactoring.
- DO NOT hallucinate React APIs, Zustand APIs, or Traveller/2300AD rules.
- DO NOT add synchronous heavy computation on the main thread — offload to `setTimeout`/`requestAnimationFrame` if needed.
- DO NOT add Co-Authored-By lines to git commits.
- DO commit frequently — every logical unit (component, hook, store slice, util) is a separate commit.
- DO NOT introduce TypeScript unless explicitly requested — project uses JSX.
- DO NOT exercise operational complacency. Flag suboptimal patterns immediately.

## PROJECT STRUCTURE

```text
src/
├── main.jsx                      ← React entry point
├── App.jsx                       ← Root component, MODAL_MAP, screen routing
├── App.css                       ← Global styles (augments Tailwind)
├── index.css                     ← Tailwind directives + @theme tokens
├── components/
│   ├── dashboard/
│   │   ├── Dashboard.jsx         ← Pre-battle lobby (profiles + session controls)
│   │   └── useProfileImport.js   ← Hook: import profiles from file
│   ├── battle/
│   │   ├── BattleView.jsx        ← Layout principale: fascie + bento cards per nave
│   │   ├── ShipBentoCard.jsx     ← Card nave: hull bar, TAC Speed, SIG effettiva, critici
│   │   └── DroneTracker.jsx      ← Droni/missili individuali in volo o in range (no salvo)
│   ├── modals/
│   │   ├── Modal.jsx             ← Generic modal wrapper
│   │   ├── ShipProfileModal.jsx  ← Crea/modifica profilo nave
│   │   ├── AddShipModal.jsx      ← Aggiunge nave alla battaglia (scegli fascia iniziale)
│   │   ├── ManoeuvreModal.jsx    ← Manovra: approach/flee + costo thrust per coppia + Evade
│   │   ├── AttackModal.jsx       ← Risoluzione attacco (Firing Solution nave) + Captain Tactics Assist
│   │   ├── DroneLaunchModal.jsx  ← Lancio drone/missile individuale (no salvo)
│   │   ├── DroneAttackModal.jsx  ← Firing Solution drone (hand-off/self, remote pilot, gunner) + Point Defence uno-a-uno
│   │   ├── CriticalHitModal.jsx  ← Estrazione location + applicazione effetti severity
│   │   ├── ActionModal.jsx       ← Azioni crew (Overload, Repair, EW, Commands, ecc.)
│   │   ├── CrewAssignmentModal.jsx← Assegna crew a ruoli
│   │   ├── InitiativeModal.jsx   ← Roll iniziativa + Tactics check + ordinamento
│   │   └── ShipDetailModal.jsx   ← Sheet completo + toggle SIGNATURE CONDITIONS
│   ├── ui/
│   │   ├── HUD.jsx               ← Round/stage/iniziativa overlay + budget azioni per-ruolo + END SHIP'S TURN/NEXT ROUND + exit confirm
│   │   ├── BattleLog.jsx         ← Log eventi collassabile, color-coded
│   │   ├── PhaseTracker.jsx      ← Ordine iniziativa, evidenzia la nave attiva (currentActorIndex)
│   │   ├── ContextMenu.jsx       ← Right-click menu (gated su isCurrentActor + stage 'combat'; nessuna fase Manoeuvre/Attack/Actions — vedi Round Structure; Resolve drone attack per drone propri in range)
│   │   ├── Tooltip.jsx           ← Portal-based tooltip generico
│   │   ├── ErrorBoundary.jsx     ← Global React error boundary
│   │   └── LegalFooter.jsx       ← Disclaimer Mongoose Publishing fisso
│   └── forms/
│       ├── ShipProfileForm.jsx   ← Campi profilo nave
│       └── DiceInput.jsx         ← Inserimento manuale 2D6 (player dice)
├── hooks/
│   └── useAutosave.js            ← IndexedDB autosave + restore on mount
├── store/
│   ├── profilesStore.js          ← Ship profiles (CRUD + import/export JSON)
│   ├── battleStore.js            ← Stato battaglia (navi, fascia, drones[] individuali, round, stage setup/initiative/combat, actionsRemaining per-ruolo, commandBonus, undo/redo)
│   └── uiStore.js                ← Modal open state, nave selezionata, context menu
├── utils/
│   ├── combat.js                 ← getWeaponTraitAttackDm, getPointDefenceDm, computeEffectiveSignature, computeAttackDMs, rollDamage, getAutoScore, rollFullAuto, getTargetingSystemDm, crits
│   ├── rangeBands.js             ← Logica fascie: moveBands (Effect → spostamento), pairKey (riusata anche per l'avvicinamento dei droni)
│   ├── crew.js                   ← Crew helpers (getCrewSkill, role assignment, incluso remote_pilot)
│   ├── dice.js                   ← Dice rolling + result formatting
│   ├── drones.js                 ← isDroneActive
│   ├── pilotCheck.js             ← Check Pilot contrapposto (nave e drone)
│   ├── io.js                     ← JSON import/export via File API
│   └── db.js                     ← IndexedDB wrapper (openDB, get, put, delete)
└── data/
    ├── weapons.js                ← Armi canoniche 2300AD: tipo, TL, range, danno, traits, droni (tacSpeed/enduranceRounds)
    ├── rangeBands.js             ← Definizioni 7 fascie: nome, distanza, attackDM, timeLagDM
    ├── criticalHits.js           ← Location table (2D) + effetti per severity 1–6 × 11 sistemi
    ├── crewActions.js            ← Definizioni azioni Actions phase per ruolo
    ├── software.js               ← Software: nome, TL, bandwidth, effetto in combattimento
    ├── factions.js               ← Fazioni disponibili (players/npc/neutral)
    ├── defaultProfiles.js        ← Profili nave preimpostati 2300AD caricati all'avvio
    └── shipCatalog.js            ← Catalogo navi canoniche per quick-add in battaglia
```

## PATTERNS (from sibling project thrust-and-drift)

Il progetto è il sibling diretto di `~/projects/react/thrust-and-drift`. Riusare questi pattern consolidati:

| Pattern | Dove | Descrizione |
| --- | --- | --- |
| **MODAL_MAP** | `App.jsx` | `{ modalId: Component }` — aggiungere modals senza toccare il render |
| **`wh()` wrapper** | `battleStore.js` | Pushes undo snapshot automatico prima di ogni mutazione |
| **`_skipHistory`** | battleStore actions | Evita snapshot cascata su mutazioni interne |
| **`pairKey(id1,id2)`** | `utils/rangeBands.js` | Chiave order-independent per coppie di navi |
| **`buildNextRoundState(s)`** | battleStore | Funzione pura che avanza il round; condivisa tra `advancePhase` e `startNextRound` |
| **`makeLogEntry()`** | utils | Factory per LogEntry con shape consistente |
| **`ShipBentoCard`** | `BasicBattleView.jsx` | Layout bento card per nave — questo È il view principale di tac-and-lock |
| **`uuidv7()`** | ovunque | ID time-ordered per ogni entità |

### Differenza range bands: thrust-and-drift → tac-and-lock

thrust-and-drift ha **6 fasce** (no "Close"). 2300AD ne ha **7** — aggiunge "Close" (≤150.000 km, TAC Speed cost 1) tra Adjacent e Short. Le distanze km sono scala light-second, non CRB.

### Tema visuale (sorgente: manuali ufficiali 2300AD, issue #44)

> La palette **non** è più quella riusata da thrust-and-drift (slate/zinc + neon-cyan, generico dark-sci-fi). È stata ricampionata dai PDF ufficiali (`doc/Ebook - 2300AD core book 1/2/3.pdf` — copertine + pagine interne 5/52/57) via render `pdftoppm` + sampling PIL, poi sintetizzata in due rampe scure (le pagine dei manuali sono chiare, ma questo resta un HUD da tavolo per sessioni lunghe — vedi issue #44 per il ragionamento completo). Nessun cyan/neon nell'identità reale del libro: acciaio gunmetal, bronzo/oro metallico, pergamena, inchiostro nero-caldo.

```css
/* Fonts */
font-display: 'Orbitron' (headers/labels)
font-mono: 'Share Tech Mono' (body/values)

/* Palette @theme — src/index.css */
--color-gunmetal-{50..950}   /* rampa steel/carbone caldo, sostituisce slate. 800 ≈ pannello copertina, 200 ≈ pergamena pagine interne */
--color-bronze-{200..950}    /* rampa oro/ottone, sostituisce sky + il vecchio --neon-cyan. 400 = #d9a94f, campionato dal logotipo di copertina */
--color-steel: #91a3ad;      /* accento metallico freddo, campionato dal bevel del logo — uso manuale sporadico, non parte del replace meccanico */
/* base: gunmetal-950 bg, gunmetal-200 text */
```

I colori semantici (`red`/`amber`/`emerald`/`violet` per danno/successo/warning/EW) restano le classi Tailwind di default — non fanno parte dell'identità grafica del libro, sono scelte funzionali indipendenti.

### Stato navi — differenze rispetto a thrust-and-drift

- Nessun `position: {q,r}` / `vector: {q,r}` — posizione = `rangeBand` (string, chiave coppia)
- Nessun `inDogfight` con hex grid — dogfight attivo quando `rangeBand === 'Adjacent' | 'Close'`
- `jump` → `stutterwarp` (rating motore stutterwarp)
- Critical tracks: 11 sistemi — `sensors`, `powerPlant`, `fuel`, `weapon`, `armour`, `hull`, `reactionDrive`, `cargo`, `stutterwarpDrive`, `crew`, `bridge` (nessun `jumpDrive`/`mDrive` — vedi Internal Critical Hits sopra)

## DEPLOYMENT

- Hosting is Netlify and the deploy is **manual** — `git push` does NOT deploy. Each deploy costs credits: one deploy per release, never deploy unless asked.
- Flow: `npm run lint && npm test && npm run build` green → `npx netlify-cli deploy --prod --dir=dist` (site linked via gitignored `.netlify/state.json`, auth in `~/.config/netlify`) → check the live bundle shows the new `vX.Y.Z` (Dashboard badge) at <https://tac.nav-fi-3.space>.

## DOCUMENTATION

- Code: JSDoc on hooks and complex functions (English, technical tone).
- Project: keep `doc/` updated in Italian Markdown.
- Game rules references: always cite source (e.g. `// Trav2022 CRB p.164`, `// 2300AD B3 p.56`).
- Full combat rules: `doc/space-combat-rules.md`

## TESTING

- **Unit tests** (Vitest + jsdom): `src/**/*.test.js` — colocated with source. Cover `utils/` logic: combat, rangeBands, crew. Run: `npm test`.
- **E2E tests** (Playwright, Chromium): `e2e/*.spec.js` at repo root. 84 tests across 9 spec files. Store injection via `window.__ZUSTAND_*_STORE__` exposed in non-production builds; use `store.setState({...})` to inject state directly (avoids `importBattleState` which requires a File object). Run: `npm run e2e` (requires dev server on :5173).
- **Do NOT write Vitest tests for React components or Zustand stores** — E2E covers those flows. Unit tests are for pure-logic utils only.
- `e2e/helpers.js` exports `clearAppState` (full reset including IndexedDB + profiles), `gotoBattle`, `advanceToPhase`, `drainActors` (exhaust all actor turns before advancing phase).
