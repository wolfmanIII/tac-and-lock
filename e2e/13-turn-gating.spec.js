/**
 * Ship card badges, DroneTracker / context menu turn gating, drone expiry log.
 * Issues #90–#93. // 2300AD B3 p.53–55
 */

import { test, expect } from '@playwright/test'
import { clearAppState, addShipsToStore, gotoBattle, startCombat } from './helpers.js'

const SHIPS = [
  { name: 'Alpha', faction: 'players' },
  { name: 'Bravo', faction: 'npc' },
]

/** Inject a drone owned by the ship at `ownerIdx`, targeting the other one. */
async function injectDrone(page, { ownerIdx = 0, band = 'Close', roundsElapsed = 0, enduranceRounds = 10 } = {}) {
  await page.evaluate((o) => {
    const store = window.__ZUSTAND_BATTLE_STORE__
    const { ships } = store.getState()
    store.setState({
      drones: [{
        id: 'gate-drone', ownerId: ships[o.ownerIdx].id, targetId: ships[1 - o.ownerIdx].id,
        weaponId: 'ritage1', currentBand: o.band, ownerBand: 'Adjacent',
        roundsElapsed: o.roundsElapsed, enduranceRounds: o.enduranceRounds,
        shotsRemaining: 5, destroyed: false, detonated: false, launchedRound: 1,
      }],
    })
  }, { ownerIdx, band, roundsElapsed, enduranceRounds })
}

test.describe('Turn gating and ship card', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, SHIPS)
    await startCombat(page) // order = insertion order: Alpha, Bravo
  })

  test('#90 a disobeyed order renders as a penalty, not as CMD +-1', async ({ page }) => {
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.applyCommand(s.ships[0].id, 'pilot', -1)
    })
    await expect(page.getByText('DISOBEY -1')).toBeVisible()
    await expect(page.getByText(/\+-1/)).toHaveCount(0)
  })

  test('#91 tracker button is disabled when the drone owner is not the current actor', async ({ page }) => {
    await injectDrone(page, { ownerIdx: 1 })
    await expect(page.getByRole('button', { name: /IN RANGE/ })).toBeDisabled()
  })

  test('#91 tracker button is enabled on the owner turn', async ({ page }) => {
    await injectDrone(page, { ownerIdx: 0 })
    await expect(page.getByRole('button', { name: /IN RANGE/ })).toBeEnabled()
  })

  test('#92 context menu of a destroyed current actor offers no actions', async ({ page }) => {
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.applyDamage(s.ships[0].id, 999)
    })
    await page.getByText('Test class').first().click({ button: 'right' })
    await expect(page.getByRole('button', { name: /Attack…/ })).toBeDisabled()
  })

  test('#93 drone running out of endurance leaves a log entry', async ({ page }) => {
    await injectDrone(page, { roundsElapsed: 2, enduranceRounds: 2 })
    const messages = await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      store.getState().startNextRound()
      return store.getState().log.map((e) => e.message)
    })
    expect(messages.some((m) => /endurance exhausted/.test(m))).toBe(true)
  })
})
