/**
 * CriticalHitModal — Surface Fixture (B3 p.58) + Internal Critical Hit
 * (CRB location/effects tables + 2300AD substitutions, rebuilt for issue #23).
 */

import { test, expect } from '@playwright/test'
import { clearAppState, gotoBattle, fullCrew } from './helpers.js'

/** Inject a single ship and open the CriticalHitModal directly with the given payload. */
async function openCriticalHit(page, payload) {
  const shipId = await page.evaluate(({ crewInfo }) => {
    const store = window.__ZUSTAND_BATTLE_STORE__
    store.getState().addShip(
      {
        name: 'ISV-2 Trilon', class: 'Test class', hullPoints: 20, armour: 3,
        tacSpeed: 4, signature: 2,
        sensors: { type: 'Basic Military', dm: 0 },
        computer: { model: 'TL-10', bandwidth: 20 },
        weapons: [], software: ['fire_control_1'],
        ...crewInfo,
      },
      'players', 'Close',
    )
    return store.getState().ships[0].id
  }, { crewInfo: fullCrew() })

  await page.evaluate(({ shipId, payload }) => {
    window.__ZUSTAND_UI_STORE__.getState().openModal('critical-hit', { shipId, ...payload })
  }, { shipId, payload })

  return shipId
}

test.describe('CriticalHitModal — Surface Fixture (regression)', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
  })

  test('opens and shows the SURFACE FIXTURE header', async ({ page }) => {
    await openCriticalHit(page, { mode: 'surface', effect: 4 })
    await expect(page.getByText('SURFACE FIXTURE')).toBeVisible()
  })

  // B3 p.58 prose (separate from the table): "All systems except radiators are destroyed on
  // the third hit." Issue #35 removed this as fabricated (table-only reading); issue #55
  // restored it after independent re-verification directly against the PDF text.
  test('Fire Control 3rd hit is destroyed, not "no further effect" // issue #55', async ({ page }) => {
    const shipId = await page.evaluate(({ crewInfo }) => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      store.getState().addShip(
        {
          name: 'ISV-2 Trilon', class: 'Test class', hullPoints: 20, armour: 3,
          tacSpeed: 4, signature: 2,
          sensors: { type: 'Basic Military', dm: 0 },
          computer: { model: 'TL-10', bandwidth: 20 },
          weapons: [], software: ['fire_control_1'],
          surfaceFixtureTracks: { fireControl: 2 }, // already hit twice — next is the 3rd
          ...crewInfo,
        },
        'players', 'Close',
      )
      return store.getState().ships[0].id
    }, { crewInfo: fullCrew() })
    await page.evaluate(({ shipId }) => {
      window.__ZUSTAND_UI_STORE__.getState().openModal('critical-hit', { shipId, mode: 'surface', effect: 4 })
    }, { shipId })

    await page.locator('input[type="number"]').first().fill('2') // Fire Control on the table
    await expect(page.getByText('Fire Control destroyed', { exact: false })).toBeVisible()
    await expect(page.getByText('No further effect.')).not.toBeVisible()
  })
})

test.describe('CriticalHitModal — chained steps // issue #79', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
  })

  // Regression: AttackModal used `if (surface) … else if (internal)` so an Effect ≥ 6 hit only
  // ever opened Surface Fixture and the internal crit never appeared. B3 p.58: separate rolls.
  test('surface step → NEXT opens the queued internal step', async ({ page }) => {
    await openCriticalHit(page, {
      mode: 'surface', effect: 7, step: 0,
      queue: [{ mode: 'internal', effect: 7 }],
    })
    await expect(page.getByText('SURFACE FIXTURE')).toBeVisible()
    await page.getByRole('button', { name: /SKIP → NEXT CRITICAL/ }).click()
    await expect(page.getByText('INTERNAL CRITICAL')).toBeVisible()
    await expect(page.getByText('SURFACE FIXTURE')).not.toBeVisible()
    // last step in the chain: plain SKIP, no further chaining
    await expect(page.getByRole('button', { name: 'SKIP', exact: true })).toBeVisible()
  })

  test('EM step shows the EM CASCADE header // issue #80', async ({ page }) => {
    await openCriticalHit(page, { mode: 'internal', effect: 7, source: 'em', step: 2 })
    await expect(page.getByText('EM CASCADE — INTERNAL CRITICAL')).toBeVisible()
  })

  test('without a queue the surface step closes the modal', async ({ page }) => {
    await openCriticalHit(page, { mode: 'surface', effect: 4 })
    await page.getByRole('button', { name: 'SKIP', exact: true }).click()
    await expect(page.getByText('SURFACE FIXTURE')).not.toBeVisible()
  })
})

test.describe('Heat crit reminders // issue #82', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
  })

  async function addShipWith(page, patch) {
    return page.evaluate(({ crewInfo, patch }) => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      store.getState().addShip(
        {
          name: 'ISV-2 Trilon', class: 'Test class', hullPoints: 20, armour: 3,
          tacSpeed: 4, signature: 2,
          sensors: { type: 'Basic Military', dm: 0 },
          computer: { model: 'TL-10', bandwidth: 20 },
          weapons: [], software: ['fire_control_1'],
          ...crewInfo,
        },
        'players', 'Close',
      )
      const id = store.getState().ships[0].id
      if (patch.retract) store.getState().toggleShipFlag(id, 'radiatorsRetracted')
      if (patch.radiatorHits) {
        store.setState((s) => ({
          ships: s.ships.map((sh) => sh.id !== id ? sh : { ...sh, surfaceFixtureTracks: { ...sh.surfaceFixtureTracks, radiator: patch.radiatorHits } }),
        }))
      }
      return id
    }, { crewInfo: fullCrew(), patch })
  }

  test('retracted radiators: no reminder the round they retract, badge the round after, ROLL CRIT opens the modal', async ({ page }) => {
    const shipId = await addShipWith(page, { retract: true })
    // Same round it was retracted: "every round AFTER the first" — nothing owed yet.
    expect(await page.evaluate((id) => window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).pendingHeatCrits.length, shipId)).toBe(0)

    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    await expect(page.getByText('HEAT CRIT OWED ×1')).toBeVisible()

    await page.getByRole('button', { name: 'ROLL CRIT' }).click()
    await expect(page.getByText('HEAT — INTERNAL CRITICAL')).toBeVisible()
    // Reminder stays owed until the step is finished — closing midway must not lose it. // issue #98
    await expect(page.getByText('HEAT CRIT OWED ×1')).toBeVisible()
    await page.getByRole('button', { name: 'SKIP', exact: true }).click()
    await expect(page.getByText('HEAT CRIT OWED')).not.toBeVisible()
  })

  test('failing radiator (4th hit) owes a crit each round and WAIVE clears it', async ({ page }) => {
    await addShipWith(page, { radiatorHits: 4 })
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    await expect(page.getByText('HEAT CRIT OWED ×1')).toBeVisible()
    await page.getByRole('button', { name: 'WAIVE' }).click()
    await expect(page.getByText('HEAT CRIT OWED')).not.toBeVisible()
    // Still failing next round → owed again
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    await expect(page.getByText('HEAT CRIT OWED ×1')).toBeVisible()
  })

  test('retracted + failing radiator owes two crits chained through the modal', async ({ page }) => {
    await addShipWith(page, { retract: true, radiatorHits: 4 })
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    await expect(page.getByText('HEAT CRIT OWED ×2')).toBeVisible()
    await page.getByRole('button', { name: 'ROLL CRIT' }).click()
    await expect(page.getByText('HEAT CRIT OWED ×2')).toBeVisible()
    await page.getByRole('button', { name: /SKIP → NEXT CRITICAL/ }).click()
    // First step finished: one reason consumed, the second is still owed.
    await expect(page.getByText('HEAT CRIT OWED ×1')).toBeVisible()
    await page.getByRole('button', { name: 'SKIP', exact: true }).click()
    await expect(page.getByText('HEAT CRIT OWED')).not.toBeVisible()
  })

  test('closing the heat crit chain midway keeps the unresolved crits owed', async ({ page }) => {
    const shipId = await addShipWith(page, { retract: true, radiatorHits: 4 })
    await page.evaluate(() => window.__ZUSTAND_BATTLE_STORE__.getState().startNextRound())
    await page.getByRole('button', { name: 'ROLL CRIT' }).click()
    await page.keyboard.press('Escape')
    expect(await page.evaluate((id) => window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).pendingHeatCrits.length, shipId)).toBe(2)
  })
})

test.describe('CriticalHitModal — Internal Critical Hit', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
  })

  test('rolling location 2 shows Sensors', async ({ page }) => {
    await openCriticalHit(page, { mode: 'internal', effect: 8 })
    await page.locator('input[type="number"]').first().fill('2')
    await expect(page.locator('p.text-red-300').filter({ hasText: 'Sensors' })).toBeVisible()
  })

  test('location 8 shows Reaction Drive, not Stutterwarp Drive', async ({ page }) => {
    await openCriticalHit(page, { mode: 'internal', effect: 8 })
    await page.locator('input[type="number"]').first().fill('8')
    await expect(page.locator('p.text-red-300').filter({ hasText: 'Reaction Drive' })).toBeVisible()
  })

  test('location 10 shows Stutterwarp Drive', async ({ page }) => {
    await openCriticalHit(page, { mode: 'internal', effect: 8 })
    await page.locator('input[type="number"]').first().fill('10')
    await expect(page.locator('p.text-red-300').filter({ hasText: 'Stutterwarp Drive' })).toBeVisible()
  })

  test('location 9 shows Cargo (previously missing entirely)', async ({ page }) => {
    await openCriticalHit(page, { mode: 'internal', effect: 8 })
    await page.locator('input[type="number"]').first().fill('9')
    await expect(page.locator('p.text-red-300').filter({ hasText: 'Cargo' })).toBeVisible()
  })

  test('Effect 8 on a fresh system computes Severity 3 (Effect-5), not a flat +1', async ({ page }) => {
    const shipId = await openCriticalHit(page, { mode: 'internal', effect: 8 })
    await page.locator('input[type="number"]').first().fill('2') // Sensors
    await page.getByText('APPLY CRITICAL').click()
    const severity = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).criticalTracks.sensors
    , shipId)
    expect(severity).toBe(3)
  })

  test('stacking rule: a repeat low-Effect hit still bumps severity by previous+1', async ({ page }) => {
    // First hit: Effect 6 → severity 1
    const shipId = await openCriticalHit(page, { mode: 'internal', effect: 6 })
    await page.locator('input[type="number"]').first().fill('2') // Sensors
    await page.getByText('APPLY CRITICAL').click()
    await page.getByText('CLOSE').click()

    // Second hit: same low Effect 6 (would compute to 1 again from Effect-5 alone),
    // but the stacking rule (previous+1) should push it to 2, not leave it at 1.
    await page.evaluate((id) =>
      window.__ZUSTAND_UI_STORE__.getState().openModal('critical-hit', { shipId: id, mode: 'internal', effect: 6 })
    , shipId)
    await page.locator('input[type="number"]').first().fill('2')
    await page.getByText('APPLY CRITICAL').click()
    const severity = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).criticalTracks.sensors
    , shipId)
    expect(severity).toBe(2)
  })

  test('a system already at max severity shows the overflow note instead of APPLY CRITICAL', async ({ page }) => {
    const shipId = await openCriticalHit(page, { mode: 'internal', effect: 12 })
    await page.locator('input[type="number"]').first().fill('2') // Sensors → severity 7 capped to 6
    await page.getByText('APPLY CRITICAL').click()
    await page.getByText('CLOSE').click()

    await page.evaluate((id) =>
      window.__ZUSTAND_UI_STORE__.getState().openModal('critical-hit', { shipId: id, mode: 'internal', effect: 6 })
    , shipId)
    await page.locator('input[type="number"]').first().fill('2')
    await expect(page.getByText('APPLY CRITICAL')).not.toBeVisible()
    await expect(page.getByText('already at max severity')).toBeVisible()
  })

  test('Reaction Drive: first hit shows INOPERABLE, never exceeds severity 2', async ({ page }) => {
    const shipId = await openCriticalHit(page, { mode: 'internal', effect: 6 })
    await page.locator('input[type="number"]').first().fill('8') // Reaction Drive
    await expect(page.locator('span.text-red-400').filter({ hasText: 'INOPERABLE' })).toBeVisible()
    await page.getByText('APPLY CRITICAL').click()
    const severity = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).criticalTracks.reactionDrive
    , shipId)
    expect(severity).toBe(1)
  })

  test('Reaction Drive: second hit shows DESTROYED and caps at severity 2', async ({ page }) => {
    const shipId = await openCriticalHit(page, { mode: 'internal', effect: 12 })
    await page.locator('input[type="number"]').first().fill('8')
    await page.getByText('APPLY CRITICAL').click()
    await page.getByText('CLOSE').click()

    await page.evaluate((id) =>
      window.__ZUSTAND_UI_STORE__.getState().openModal('critical-hit', { shipId: id, mode: 'internal', effect: 12 })
    , shipId)
    await page.locator('input[type="number"]').first().fill('8')
    await expect(page.locator('span.text-red-400').filter({ hasText: 'DESTROYED' })).toBeVisible()
    await page.getByText('APPLY CRITICAL').click()
    const severity = await page.evaluate((id) =>
      window.__ZUSTAND_BATTLE_STORE__.getState().ships.find((s) => s.id === id).criticalTracks.reactionDrive
    , shipId)
    expect(severity).toBe(2)
  })
})
