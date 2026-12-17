/**
 * Drone/missile flow — individually tracked units (no salvo), launch, tracker,
 * Point Defence, and the 3-step Firing Solution.
 * // 2300AD B3 p.55–56, p.61 — see doc/drone-combat-redesign-spec.md
 */

import { test, expect } from '@playwright/test'
import { clearAppState, addShipsToStore, gotoBattle, startCombat, drainActors, injectDrone } from './helpers.js'

const SHIPS_WITH_DRONES = [
  { name: 'ISV-2 Trilon', faction: 'players', weapons: [{ weaponId: 'ritage1', count: 4, label: 'Drone bay', targetingSystem: 'light_tta' }] },
  { name: 'Kaefer Geist', faction: 'npc',      weapons: [{ weaponId: 'anti_missile_laser', count: 1, label: 'Quinn PDC', targetingSystem: 'light_tta' }] },
]

/** Open DroneLaunchModal for the first ship via store injection. */
async function openDroneLaunch(page) {
  await page.evaluate(() => {
    const ships = window.__ZUSTAND_BATTLE_STORE__.getState().ships
    if (ships.length < 2) throw new Error('Need at least 2 ships')
    window.__ZUSTAND_UI_STORE__.getState().openModal('drone-launch', { attackerId: ships[0].id })
  })
  await expect(page.getByText('LAUNCH DRONE')).toBeVisible()
}

function modalBody(page) {
  return page.locator('text=LAUNCH DRONE').locator('..')
}

/** Launch `count` Ritage-1 units and close the modal. */
async function launchDrones(page, count = 1) {
  await openDroneLaunch(page)
  await modalBody(page).getByRole('button', { name: String(count), exact: true }).click()
  await page.getByText('LAUNCH 🚀').click()
  await expect(page.getByText('LAUNCH DRONE')).not.toBeVisible()
}

test.describe('Drone launch', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('modal shows LAUNCH DRONE header and launcher name', async ({ page }) => {
    await openDroneLaunch(page)
    await expect(modalBody(page).getByText('ISV-2 Trilon')).toBeVisible()
  })

  test('shows the drone weapon with TAC Speed and Endurance', async ({ page }) => {
    await openDroneLaunch(page)
    // Weapon name lives inside a <select><option> — Playwright reports option text as
    // "hidden" until the dropdown is open, so check the selected option value instead.
    // (select #0 = target ship, select #1 = weapon)
    await expect(modalBody(page).locator('select').nth(1)).toHaveValue('0')
    await expect(page.getByText('TAC SPEED')).toBeVisible()
    await expect(page.getByText('ENDURANCE')).toBeVisible()
  })

  test('unit count selector 1–6 all clickable', async ({ page }) => {
    await openDroneLaunch(page)
    for (const n of [1, 2, 3, 4, 5, 6]) {
      await modalBody(page).getByRole('button', { name: String(n), exact: true }).click()
    }
  })

  test('LAUNCH creates N individual drone entities, not a salvo counter', async ({ page }) => {
    await launchDrones(page, 3)
    const drones = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().drones)
    expect(drones).toHaveLength(3)
    expect(drones.every((d) => d.weaponId === 'ritage1')).toBe(true)
    // Each is its own entity with a distinct id — no shared salvo count field
    expect(new Set(drones.map((d) => d.id)).size).toBe(3)
  })

  test('DroneTracker shows DRONES / MISSILES IN FLIGHT after launch', async ({ page }) => {
    await launchDrones(page, 1)
    await expect(page.getByText('DRONES / MISSILES IN FLIGHT')).toBeVisible()
  })

  test('CANCEL closes modal without launching', async ({ page }) => {
    await openDroneLaunch(page)
    await page.getByRole('button', { name: 'CANCEL' }).click()
    await expect(page.getByText('LAUNCH DRONE')).not.toBeVisible()
    const count = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().drones.length)
    expect(count).toBe(0)
  })
})

test.describe('Drone advancing', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('drone closes one band per round until Adjacent', async ({ page }) => {
    await injectDrone(page, { band: 'Short' })
    // Seed initiative so advancePhase can run through a full round
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      store.getState().setInitiativeOrder(store.getState().ships.map((s) => s.id))
    })
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    const band = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === 'test-drone-001')?.currentBand
    )
    expect(band).toBe('Close')
  })

  test('drone past Endurance goes inert (detonated)', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ships = store.getState().ships
      store.setState((s) => ({
        drones: [...s.drones, {
          id: 'test-drone-inert', ownerId: ships[0].id, targetId: ships[1].id, weaponId: 'ritage1',
          currentBand: 'Long', roundsElapsed: 60, enduranceRounds: 60,
          destroyed: false, detonated: false, launchedRound: 1,
        }],
      }))
      store.getState().setInitiativeOrder(ships.map((s) => s.id))
    })
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    const detonated = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === 'test-drone-inert')?.detonated
    )
    expect(detonated).toBe(true)
  })
})

test.describe('Drone attack — Point Defence and Firing Solution', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('in-range drone appears as a resolvable button in the tracker', async ({ page }) => {
    await injectDrone(page, { band: 'Close' })
    await expect(page.getByText(/IN RANGE/)).toBeVisible()
  })

  test('opens with Point Defence panel first', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()
  })

  test('successful intercept destroys the drone', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    // Manual entry: force a high total to guarantee success (Difficult 10+)
    await page.getByText('enter manually').click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('INTERCEPTED — DESTROY DRONE')).toBeVisible()
    await page.getByText('INTERCEPTED — DESTROY DRONE').click()
    const destroyed = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === 'test-drone-001')?.destroyed
    )
    expect(destroyed).toBe(true)
  })

  test('proceeding through all 3 Firing Solution steps applies damage', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)

    // Steps 1-2 just need *a* result (success or failure) to unlock NEXT — real rolls are fine,
    // same pattern as e2e/07-attack.spec.js. Step 3 uses manual entry for a guaranteed hit.
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await expect(page.getByText('STEP 1 — SENSOR / FIRING SOLUTION')).toBeVisible()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()

    await expect(page.getByText('STEP 2 — POSITION VESSEL')).toBeVisible()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()

    await expect(page.getByText(/STEP 3 — GUNNER/)).toBeVisible()
    await page.getByText('enter manually').last().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('Damage', { exact: true })).toBeVisible()

    const hullBefore = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].currentHull
    )
    await page.getByText('APPLY DAMAGE').click()
    const state = await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      return { hull: s.ships[1].currentHull, detonated: s.drones.find((d) => d.id === 'test-drone-001')?.detonated }
    })
    expect(state.hull).toBeLessThanOrEqual(hullBefore)
    expect(state.detonated).toBe(true)
  })

  test('Step 2 (Position Vessel) shows the flat DM+2 drone Pilot bonus // B3 p.55', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()

    await expect(page.getByText('STEP 2 — POSITION VESSEL')).toBeVisible()
    await expect(page.getByText('Drone Pilot bonus')).toBeVisible()
    const row = page.locator('div', { hasText: 'Drone Pilot bonus' }).last()
    await expect(row.getByText('+2', { exact: true })).toBeVisible()
  })

  test('Step 3 (Gunner) shows Stationary/reaction-drive DM+2 and ×2 damage vs a stationary target // B3 p.56', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, { isStationary: true })
    })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()

    await expect(page.getByText('Stationary/reaction-drive target')).toBeVisible()
    await page.getByText('enter manually').last().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('×2 damage', { exact: false })).toBeVisible()
  })

  test('Point Defence: no Fire Control software → no penalty (that DM belongs to Targeting System hardware, issue #25)', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, { software: [] })
    })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()
    await expect(page.getByText('Fire Control', { exact: false })).not.toBeVisible()
  })

  test('Point Defence shows Targeting System -8 when the intercepting weapon has none // B3 p.62, issue #25', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, {
        weapons: [{ weaponId: 'anti_missile_laser', count: 1, label: 'Quinn PDC', targetingSystem: 'none' }],
      })
    })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()
    const row = page.locator('div').filter({ hasText: 'Targeting System' }).last()
    await expect(row).toContainText('-8')
  })

  test('Step 3 (Gunner) applies the Slow trait DM-2 for a Ritage-2 drone // B3 p.59', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', weaponId: 'ritage2' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()

    const row = page.locator('div').filter({ hasText: 'Weapon trait' }).last()
    await expect(row).toContainText('-2')
  })

  test('intercepting weapon picker: Point Defence DM depends on the DEFENDER\'s own weapon, not the drone\'s // issue #24 fix', async ({ page }) => {
    // Target ship has two weapon slots: a non-PDC laser (index 0) and the Quinn PDC (index 1).
    // Before the fix, the DM was read from the incoming drone's own weapon (never a PDC),
    // so it always showed -2 regardless of what the defender had installed.
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, {
        weapons: [
          { weaponId: 'll98', count: 1, label: 'Laser' },
          { weaponId: 'anti_missile_laser', count: 1, label: 'Quinn PDC' },
        ],
      })
    })
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()

    // Default selection (index 0, laser) → DM-2
    let row = page.locator('div').filter({ hasText: 'Point Defence' }).last()
    await expect(row).toContainText('-2')

    // Switch to the Quinn PDC (index 1) → DM+4
    await page.locator('select').filter({ hasText: 'Laser' }).selectOption('1')
    row = page.locator('div').filter({ hasText: 'Point Defence' }).last()
    await expect(row).toContainText('+4')
  })

  test('a bay-mounted intercepting weapon spends gunner_bay, not gunner_turret // issue #45', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, {
        weapons: [
          { weaponId: 'anti_missile_laser', count: 1, label: 'Bay PDC', mount: 'bay' },
        ],
      })
    })
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()
    await expect(page.getByText('Bay Gunner', { exact: false })).toBeVisible()

    await page.getByText('enter manually').last().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')

    const target = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().ships[1])
    const budget = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).actionsRemaining
    , target.id)
    expect(budget.gunner_bay).toBe(0)
    expect(budget.gunner_turret).toBe(1)
  })
})

// === Ship-only Firing Solution DMs ported to the drone modal — issues #31-#34 ===
// Captain Tactics assist (Step 3), Engineer assist (Step 1 + Step 2), Command bonus
// (Step 3), and target Evasion DM (Step 1) were implemented in AttackModal.jsx but
// never ported to DroneAttackModal.jsx. // 2300AD B3 p.54, p.56

test.describe('Drone attack — ported ship-only Firing Solution DMs (issues #31-#34)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('Step 1 shows an Engineer assist roll block; success adds a raw-Effect row // issue #32', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await expect(page.getByText('Engineer assist (optional)')).toBeVisible()

    await page.getByText('enter manually').first().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('Engineer assist', { exact: true })).toBeVisible()
  })

  test('Step 2 shows its own Engineer assist roll block; success adds the banded TAC Speed row // issue #32', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click() // Step 1 main roll, no assist
    await page.getByText('NEXT → PILOT').click()

    await expect(page.getByText('Engineer assist (optional)')).toBeVisible()
    await page.getByText('enter manually').first().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6') // total 12+dm → Effect ≥ 5 → +2
    await expect(page.getByText('Engineer assist (TAC Speed)')).toBeVisible()
    const row = page.locator('div').filter({ hasText: 'Engineer assist (TAC Speed)' }).last()
    await expect(row).toContainText('+2')
  })

  test('Step 3 shows a Captain assist roll block; success adds a Tactics assist row // issue #31', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()

    await expect(page.getByText('Captain assist (optional)')).toBeVisible()
    await page.getByText('enter manually').first().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('Tactics assist', { exact: true })).toBeVisible()
  })

  test('a Command issued to remote_pilot shows a Command (Captain) row in Step 3 // issue #33', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const owner = store.getState().ships[0]
      store.getState().applyCommand(owner.id, 'remote_pilot', 2)
    })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()

    const row = page.locator('div').filter({ hasText: 'Command (Captain)' }).last()
    await expect(row).toContainText('+2')
  })

  test('an evading target\'s DM appears in the drone\'s Step 1 breakdown, not just Step 3 // issue #34', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, { evasionDm: -2 })
    })
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await expect(page.getByText('STEP 1 — SENSOR / FIRING SOLUTION')).toBeVisible()

    const row = page.locator('div').filter({ hasText: 'Target evasion' }).last()
    await expect(row).toContainText('-2')
  })
})

// === Drone lightspeed lag — owner↔drone distance, distinct from Sensor Time-Lag (issue #49) ===
// // 2300AD B3 p.55 — "Drones at Long range have a DM-1 to all actions due to lightspeed
// lag." Depends on drone.ownerBand (distance from owner/controller), not drone.currentBand
// (distance from target, already covered by the #31-#34 tests above).

test.describe('Drone attack — lightspeed lag (issue #49)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('Step 1 self-generated shows Lightspeed lag -1 when ownerBand is Long', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Long' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('Self-Generated (DM−2)').click()
    const row = page.locator('div').filter({ hasText: 'Lightspeed lag' }).last()
    await expect(row).toContainText('-1')
  })

  test('Step 1 hand-off does not show Lightspeed lag, even at Long ownerBand (B3 exemption)', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Long' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    // Hand-off is the default sensorMode — no need to click it.
    await expect(page.getByText('Lightspeed lag')).not.toBeVisible()
  })

  test('Step 2 shows Lightspeed lag -1 when ownerBand is Long (always Remote Pilot, no hand-off)', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Long' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click() // Step 1 main roll (hand-off, no lag)
    await page.getByText('NEXT → PILOT').click()
    const row = page.locator('div').filter({ hasText: 'Lightspeed lag' }).last()
    await expect(row).toContainText('-1')
  })

  test('Step 3 shows Lightspeed lag -1 when ownerBand is Long', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Long' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()
    const row = page.locator('div').filter({ hasText: 'Lightspeed lag' }).last()
    await expect(row).toContainText('-1')
  })

  test('no Lightspeed lag row when ownerBand is under Long', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Short' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('Self-Generated (DM−2)').click()
    await expect(page.getByText('Lightspeed lag')).not.toBeVisible()
  })

  test('ownerBand starts at Adjacent on launch and grows one band farther per round while still closing on target', async ({ page }) => {
    const result = await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ships = store.getState().ships
      store.getState().launchDrone(ships[0].id, ships[1].id, 'ritage1')
      const before = store.getState().drones.at(-1)
      store.getState().startNextRound()
      const after = store.getState().drones.find((d) => d.id === before.id)
      return {
        beforeOwnerBand: before.ownerBand, beforeCurrentBand: before.currentBand,
        afterOwnerBand: after.ownerBand, afterCurrentBand: after.currentBand,
      }
    })
    expect(result.beforeOwnerBand).toBe('Adjacent')
    expect(result.beforeCurrentBand).toBe('Long') // default launch band for injected ships
    expect(result.afterOwnerBand).toBe('Close')   // one band farther from owner
    expect(result.afterCurrentBand).toBe('Medium') // one band closer to target
  })

  test('ownerBand stops growing once the drone holds at Close/Adjacent to its target', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', ownerBand: 'Long' })
    await page.evaluate(() => {
      window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound()
    })
    const ownerBand = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === id)?.ownerBand
    , droneId)
    expect(ownerBand).toBe('Long') // unchanged — currentBand already held at Close
  })
})

// === Step 1 self-generated drone Pilot bonus (issue #61) ===
// // 2300AD B3 p.55: "Drones have DM+2 to all Pilot checks" (unqualified) and the
// self-generated Step 1 is explicitly "a Piloting action... with DM-2 to the check" —
// so the +2 applies here too, netting to +0 alongside the existing -2 term.

test.describe('Drone attack — Step 1 self-generated Pilot bonus (issue #61)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('Step 1 self-generated shows both Self-generated -2 and Drone Pilot bonus +2', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('Self-Generated (DM−2)').click()
    const selfGenRow = page.locator('div').filter({ hasText: 'Self-generated' }).last()
    await expect(selfGenRow).toContainText('-2')
    const droneBonusRow = page.locator('div').filter({ hasText: 'Drone Pilot bonus' }).last()
    await expect(droneBonusRow).toContainText('+2')
  })

  test('Step 1 hand-off does not show the Drone Pilot bonus row (not a Pilot check)', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    // Hand-off is the default sensorMode — no need to click it.
    await expect(page.getByText('Drone Pilot bonus')).not.toBeVisible()
  })
})

// === Combat Drones Magazine capacity — Ritage-1=5, Whiskey=3 (battery), Ritage-2=1 (issue #62) ===
// // 2300AD B3 p.61 Combat Drones table. Ritage-1 and Whiskey's battery-laser mode survive an
// attack attempt (hit or miss) until their magazine is exhausted; Ritage-2 and Whiskey's
// detonation mode are always single-use nuclear warheads regardless of remaining charge.

/** Drive a drone attack (already past NO INTERCEPT) through all 3 steps with a guaranteed hit. */
async function resolveDroneAttack(page) {
  await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
  await page.getByText('ROLL 2D6').last().click()
  await page.getByText('NEXT → PILOT').click()
  await page.getByText('ROLL 2D6').last().click()
  await page.getByText('NEXT → GUNNER').click()
  await page.getByText('enter manually').last().click()
  await page.locator('input[type="number"]').nth(0).fill('6')
  await page.locator('input[type="number"]').nth(1).fill('6')
  await page.getByText('APPLY DAMAGE').click()
}

test.describe('Drone attack — magazine capacity (issue #62)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('Ritage-1 survives a hit with shots remaining and decrements shotsRemaining', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', weaponId: 'ritage1', shotsRemaining: 5 })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await resolveDroneAttack(page)
    const drone = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === id)
    , droneId)
    expect(drone.detonated).toBe(false)
    expect(drone.shotsRemaining).toBe(4)
  })

  test('Ritage-1 on its last shot detonates (magazine exhausted)', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', weaponId: 'ritage1', shotsRemaining: 1 })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await resolveDroneAttack(page)
    const drone = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === id)
    , droneId)
    expect(drone.detonated).toBe(true)
    expect(drone.shotsRemaining).toBe(0)
  })

  test('Ritage-2 (no magazine field) always detonates after one shot', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', weaponId: 'ritage2' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await resolveDroneAttack(page)
    const detonated = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === id)?.detonated
    , droneId)
    expect(detonated).toBe(true)
  })

  test('Whiskey detonation mode always destroys the drone regardless of remaining battery charge', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close', weaponId: 'whiskey', shotsRemaining: 3 })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()
    await page.getByText(/Use detonation mode/).click()
    await page.getByText('enter manually').last().click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await page.getByText('APPLY DAMAGE').click()
    const drone = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().drones.find((d) => d.id === id)
    , droneId)
    expect(drone.detonated).toBe(true)
  })

  test('shots-remaining badge shows on the DroneTracker for a multi-shot drone in range', async ({ page }) => {
    await injectDrone(page, { band: 'Close', weaponId: 'ritage1', shotsRemaining: 3 })
    await expect(page.getByText('(3/5)')).toBeVisible()
  })

  test('shots-remaining is not shown for a single-shot drone (Ritage-2)', async ({ page }) => {
    await injectDrone(page, { band: 'Close', weaponId: 'ritage2' })
    await expect(page.getByText(/\/1\)/)).not.toBeVisible()
  })
})

// === Computer-run PDC intercept — up to TL-4 targets/round (issue #57) ===
// // 2300AD B3 p.56: "The Ship's Computer can also use the Fire Control program to run
// dedicated point-defence systems... up to a maximum number of targets equal to TL-4."
// Distinct from the Gunner-managed mode (existing, still capped at 1/round via the shared
// Gunnery action budget, exercised by every other test in this file).

const SHIPS_PDC = [
  { name: 'ISV-2 Trilon', faction: 'players', weapons: [{ weaponId: 'ritage1', count: 4, label: 'Drone bay', targetingSystem: 'light_tta' }] },
  { name: 'Kaefer Geist', faction: 'npc', TL: 13, weapons: [
    { weaponId: 'anti_missile_laser', count: 1, label: 'Quinn PDC', targetingSystem: 'light_tta' },
    { weaponId: 'll88', count: 1, label: 'Non-PDC laser', targetingSystem: 'light_tta' },
  ] },
]

test.describe('Drone attack — computer-run PDC (issue #57)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_PDC)
  })

  test('mode toggle appears only for a Point-Defence-trait intercepting weapon', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    // Weapon slot 0 (Quinn PDC) is selected by default — toggle should be visible.
    await expect(page.getByText('Computer-run (PDC)')).toBeVisible()

    // Switch to slot 1 (non-PDC laser) — toggle should disappear.
    await page.locator('select').first().selectOption('1')
    await expect(page.getByText('Computer-run (PDC)')).not.toBeVisible()
  })

  test('computer-run roll does not spend the Gunner action budget', async ({ page }) => {
    const droneId = await injectDrone(page, { band: 'Close' })
    const before = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].actionsRemaining.gunner_turret,
    )
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('Computer-run (PDC)').click()
    await page.getByText('enter manually').click()
    await page.locator('input[type="number"]').nth(0).fill('3')
    await page.locator('input[type="number"]').nth(1).fill('4')
    const after = await page.evaluate(() =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].actionsRemaining.gunner_turret,
    )
    expect(after).toBe(before) // unchanged — computer mode bypasses the shared Gunnery budget
    const pdcUsed = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].pdcInterceptsUsed)
    expect(pdcUsed).toBe(1)
  })

  test('computer-run is disabled once pdcInterceptsUsed reaches the TL-4 cap', async ({ page }) => {
    // Kaefer Geist is TL13 → cap 9. Pre-set usage to the cap.
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, { pdcInterceptsUsed: 9 })
    })
    const droneId = await injectDrone(page, { band: 'Close' })
    await page.evaluate((id) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('drone-attack', { droneId: id })
    }, droneId)
    await page.getByText('Computer-run (PDC)').click()
    await expect(page.getByText('used all its computer-run intercepts', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'ROLL 2D6' })).toBeDisabled()
  })

  test('pdcInterceptsUsed resets to 0 at the start of the next round', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const target = store.getState().ships[1]
      store.getState().updateShip(target.id, { pdcInterceptsUsed: 5 })
      store.getState().startNextRound()
    })
    const pdcUsed = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].pdcInterceptsUsed)
    expect(pdcUsed).toBe(0)
  })
})

// === Proactive "engage" action — Point Defence weapon trait DM+2 (issue #24) ===

const SHIPS_ENGAGE = [
  { name: 'ISV-2 Trilon', faction: 'players', weapons: [
    { weaponId: 'll98', count: 1, label: 'Laser', targetingSystem: 'light_tta' },
    { weaponId: 'anti_missile_laser', count: 1, label: 'Quinn PDC', targetingSystem: 'light_tta' },
  ] },
  { name: 'Kaefer Geist', faction: 'npc', weapons: [{ weaponId: 'ritage1', count: 2, label: 'Drone bay', targetingSystem: 'light_tta' }] },
]

/** Inject a drone incoming AT ships[0] (the current actor after startCombat), launched by ships[1]. */
async function injectIncomingDrone(page, { band = 'Close', id = 'incoming-001' } = {}) {
  return page.evaluate(({ band, id }) => {
    const store = window.__ZUSTAND_BATTLE_STORE__
    const ships = store.getState().ships
    store.setState((s) => ({
      drones: [...s.drones, {
        id, ownerId: ships[1].id, targetId: ships[0].id, weaponId: 'ritage1',
        currentBand: band, roundsElapsed: 0, enduranceRounds: 60,
        destroyed: false, detonated: false, launchedRound: 1,
      }],
    }))
    return id
  }, { band, id })
}

test.describe('Drone attack — proactive engage (Point Defence weapon trait, issue #24)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_ENGAGE)
    await startCombat(page) // ISV-2 Trilon (ships[0]) becomes the current actor
  })

  test('context menu shows "Fire at incoming drone (Close)…" for a Close-range drone targeting this ship', async ({ page }) => {
    await injectIncomingDrone(page, { band: 'Close' })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await expect(page.getByText('Fire at incoming drone (Close)…')).toBeVisible()
  })

  test('not shown for the same drone at a non-Close range', async ({ page }) => {
    await injectIncomingDrone(page, { band: 'Adjacent' })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await expect(page.getByText('Fire at incoming drone (Close)…')).toHaveCount(0)
  })

  test('not shown for a drone incoming at a different ship', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ships = store.getState().ships
      store.setState((s) => ({
        drones: [...s.drones, {
          id: 'other-target', ownerId: ships[0].id, targetId: ships[1].id, weaponId: 'ritage1',
          currentBand: 'Close', roundsElapsed: 0, enduranceRounds: 60,
          destroyed: false, detonated: false, launchedRound: 1,
        }],
      }))
    })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await expect(page.getByText('Fire at incoming drone (Close)…')).toHaveCount(0)
  })

  test('DM+2 row appears only when the selected weapon has the Point Defence trait', async ({ page }) => {
    await injectIncomingDrone(page, { band: 'Close' })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await page.getByText('Fire at incoming drone (Close)…').click()
    await expect(page.getByText('FIRE AT INCOMING DRONE')).toBeVisible()

    // Default (index 0, laser, no Point Defence trait) → no DM row
    await expect(page.getByText('Point Defence trait')).not.toBeVisible()

    // Switch to the Quinn PDC (index 1) → DM+2 row appears
    await page.locator('select').filter({ hasText: 'Laser' }).selectOption('1')
    const row = page.locator('div').filter({ hasText: 'Point Defence trait' }).last()
    await expect(row).toContainText('+2')
  })

  test('a successful engage destroys the drone and spends the Gunner action', async ({ page }) => {
    const droneId = await injectIncomingDrone(page, { band: 'Close' })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await page.getByText('Fire at incoming drone (Close)…').click()
    await page.locator('select').filter({ hasText: 'Laser' }).selectOption('1')
    await page.getByText('enter manually').click()
    await page.locator('input[type="number"]').nth(0).fill('6')
    await page.locator('input[type="number"]').nth(1).fill('6')
    await expect(page.getByText('DESTROYED — CLOSE')).toBeVisible()
    await page.getByText('DESTROYED — CLOSE').click()

    const state = await page.evaluate((id) => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      return {
        destroyed: s.drones.find((d) => d.id === id)?.destroyed,
        gunnerBudget: s.ships[0].actionsRemaining.gunner_turret,
      }
    }, droneId)
    expect(state.destroyed).toBe(true)
    expect(state.gunnerBudget).toBe(0)
  })

  test('unavailable once the Gunner has no actions left this round', async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ship = store.getState().ships[0]
      store.getState().updateShip(ship.id, {
        actionsRemaining: { ...ship.actionsRemaining, gunner_turret: 0 },
      })
    })
    await injectIncomingDrone(page, { band: 'Close' })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await page.getByText('Fire at incoming drone (Close)…').click()
    await expect(page.getByText('has no actions left this round')).toBeVisible()
  })
})

test.describe('Context menu — real right-click, drone items', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
  })

  test('right-click the current actor\'s ship in combat shows enabled "Launch drone…"', async ({ page }) => {
    await startCombat(page) // ships[0] (ISV-2 Trilon) becomes the current actor by default
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    const item = page.getByText('Launch drone…')
    await expect(item).toBeVisible()
    await expect(item).toBeEnabled()
  })

  test('right-click a ship that is not the current actor shows disabled "Launch drone…"', async ({ page }) => {
    await startCombat(page) // ships[0] (ISV-2 Trilon) is the current actor — Kaefer Geist is not
    await page.locator('.cursor-context-menu').filter({ hasText: 'Kaefer Geist' }).click({ button: 'right' })
    const item = page.getByText('Launch drone…')
    await expect(item).toBeVisible()
    await expect(item).toBeDisabled()
  })

  test('"Resolve drone attack…" only appears once this ship has a drone in range', async ({ page }) => {
    await startCombat(page)
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await expect(page.getByText('Resolve drone attack…')).toHaveCount(0)
    // ContextMenu closes on outside mousedown (no Escape handler) — left-click the background
    await page.mouse.click(20, 20)

    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ships = store.getState().ships
      store.setState((s) => ({
        drones: [...s.drones, {
          id: 'ctx-menu-drone', ownerId: ships[0].id, targetId: ships[1].id, weaponId: 'ritage1',
          currentBand: 'Close', roundsElapsed: 0, enduranceRounds: 60,
          destroyed: false, detonated: false, launchedRound: 1,
        }],
      }))
    })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await expect(page.getByText(/Resolve drone attack.*Close/)).toBeVisible()
  })

  test('clicking "Resolve drone attack…" opens the DroneAttackModal', async ({ page }) => {
    await startCombat(page)
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const ships = store.getState().ships
      store.setState((s) => ({
        drones: [...s.drones, {
          id: 'ctx-menu-drone-2', ownerId: ships[0].id, targetId: ships[1].id, weaponId: 'ritage1',
          currentBand: 'Adjacent', roundsElapsed: 0, enduranceRounds: 60,
          destroyed: false, detonated: false, launchedRound: 1,
        }],
      }))
    })
    await page.locator('.cursor-context-menu').filter({ hasText: 'ISV-2 Trilon' }).click({ button: 'right' })
    await page.getByText(/Resolve drone attack/).click()
    await expect(page.getByText(/— POINT DEFENCE ·/)).toBeVisible()
  })
})

// ── Drone control loss (#94) and Open vs drone (#95) ────────────────────────
// 2300AD B3 p.53 (drones are operated from a ship), p.54–55 (Open, drone Pilot checks)

/** Make the next d6 rolls return exactly `faces`, then restore the real RNG. */
async function forceDice(page, faces) {
  await page.evaluate((faces) => {
    const real = Math.random
    const queue = [...faces]
    Math.random = () => {
      if (queue.length === 0) { Math.random = real; return real() }
      return (queue.shift() - 0.5) / 6
    }
  }, faces)
}

const droneState = (page) => page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().drones[0])

test.describe('Drone control lost with its owner', () => {
  test('a lethal Firing Solution on the owner makes its drone inert and unblocks the round', async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, [
      { name: 'ISV-2 Trilon', faction: 'players', weapons: [{ weaponId: 'll98', count: 1, label: 'Laser', targetingSystem: 'light_tta' }] },
      { name: 'Kaefer Geist', faction: 'npc', weapons: [] },
    ])
    await startCombat(page)
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const [a, b] = store.getState().ships
      store.getState().setRangeBand(a.id, b.id, 'Close')
      store.getState().updateShip(b.id, { currentHull: 1 })
      store.setState({ drones: [{
        id: 'd1', ownerId: b.id, targetId: a.id, weaponId: 'ritage1', currentBand: 'Close', ownerBand: 'Adjacent',
        roundsElapsed: 0, enduranceRounds: 60, shotsRemaining: 5, destroyed: false, detonated: false, launchedRound: 1,
      }] })
      window.__ZUSTAND_UI_STORE__.getState().openModal('attack', { attackerId: a.id })
    })
    await expect(page.getByText(/Ritage-1.*IN RANGE/)).toBeVisible()

    await page.getByText('BEGIN FIRING SOLUTION →').click()
    await forceDice(page, [6, 6])
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await forceDice(page, [6, 6])
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → GUNNER').click()
    await forceDice(page, [6, 6, 6, 6])
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('APPLY DAMAGE').click()
    await page.evaluate(() => window.__ZUSTAND_UI_STORE__.getState().closeModal())

    expect((await droneState(page)).detonated).toBe(true)
    await expect(page.getByText(/Ritage-1.*IN RANGE/)).toHaveCount(0)
    const log = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().log.map((e) => e.message))
    expect(log).toContain('Ritage-1 Combat Drone: control lost — owner destroyed.')

    await drainActors(page)
    await page.getByText('NEXT ROUND ⟶').click()
    expect(await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().round)).toBe(2)
  })
})

test.describe('Drone target destroyed (#96)', () => {
  test('a drone aimed at a destroyed ship goes inert and leaves the tracker', async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, [
      { name: 'ISV-2 Trilon', faction: 'players', weapons: [] },
      { name: 'Kaefer Geist', faction: 'npc', weapons: [] },
    ])
    await startCombat(page)
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const [a, b] = store.getState().ships
      store.setState({ drones: [{
        id: 'd1', ownerId: a.id, targetId: b.id, weaponId: 'ritage1', currentBand: 'Close', ownerBand: 'Adjacent',
        roundsElapsed: 0, enduranceRounds: 60, shotsRemaining: 5, destroyed: false, detonated: false, launchedRound: 1,
      }] })
    })
    await expect(page.getByText(/Ritage-1.*IN RANGE/)).toBeVisible()

    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      store.getState().applyDamage(store.getState().ships[1].id, 9999)
    })

    expect((await droneState(page)).detonated).toBe(true)
    await expect(page.getByText(/Ritage-1.*IN RANGE/)).toHaveCount(0)
    const log = await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().log.map((e) => e.message))
    expect(log).toContain('Ritage-1 Combat Drone: target destroyed — drone inert.')
  })
})

test.describe('Open against an incoming drone', () => {
  // Own check: dice + Pilot 2 + TAC 4 = +6. Drone: dice + remote ops 2 + TAC 3 + DM+2 = +7.
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS_WITH_DRONES)
    await startCombat(page)
    await injectDrone(page, { band: 'Close' })
    // The drone targets the second ship — make it the current actor.
    await page.getByText("END SHIP'S TURN ⟶").click()
    await page.locator('.cursor-context-menu').filter({ hasText: 'Kaefer Geist' }).click({ button: 'right' })
    await page.getByText('Manoeuvre…').click()
    await expect(page.getByText(/OPEN FROM INCOMING DRONE/)).toBeVisible()
  })

  const pilotActions = (page) =>
    page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().ships[1].actionsRemaining.pilot)

  async function openRoll(page, faces) {
    await forceDice(page, faces)
    await page.getByRole('button', { name: /ROLL OPEN vs DRONE/ }).click()
  }

  test('success pushes the drone out by the Effect and costs a Pilot action', async ({ page }) => {
    await openRoll(page, [6, 6, 5, 4]) // 18 vs 16
    await expect(page.getByText(/succeeds — Effect 2: drone falls 2 band\(s\) behind/)).toBeVisible()
    await page.getByRole('button', { name: 'APPLY vs DRONE' }).click()
    expect((await droneState(page)).currentBand).toBe('Medium')
    expect((await droneState(page)).ownerBand).toBe('Adjacent')
    expect(await pilotActions(page)).toBe(1)
    await expect(page.getByText(/Ritage-1.*IN RANGE/)).toHaveCount(0)

    // Out of range, the drone resumes closing one band per round.
    await drainActors(page)
    await page.getByText('NEXT ROUND ⟶').click()
    expect((await droneState(page)).currentBand).toBe('Short')
  })

  test('failure lets the drone close only if it takes the opportunity', async ({ page }) => {
    await openRoll(page, [3, 3, 4, 4]) // 12 vs 15
    await page.getByLabel('Drone takes the opportunity').check()
    await page.getByRole('button', { name: 'APPLY vs DRONE' }).click()
    expect((await droneState(page)).currentBand).toBe('Adjacent')
    // The drone moved itself one band toward its target, so one band farther from its owner.
    expect((await droneState(page)).ownerBand).toBe('Close')
  })

  test('failure without the opportunity leaves the range unchanged', async ({ page }) => {
    await openRoll(page, [3, 3, 4, 4])
    await page.getByRole('button', { name: 'APPLY vs DRONE' }).click()
    expect((await droneState(page)).currentBand).toBe('Close')
    expect(await pilotActions(page)).toBe(1)
  })
})
