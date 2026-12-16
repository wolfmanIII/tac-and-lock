/**
 * Captain's Command DM applies to every check of the commanded role. // 2300AD B3 p.54
 */

import { test, expect } from '@playwright/test'
import { clearAppState, gotoBattle, addShipsToStore } from './helpers.js'

const SHIPS = [
  { name: 'ISV-2 Trilon', faction: 'players', weapons: [{ weaponId: 'll98', count: 1, label: 'Laser', targetingSystem: 'light_tta' }] },
  { name: 'Kaefer Geist', faction: 'npc', weapons: [{ weaponId: 'll88', count: 1, label: 'Laser', targetingSystem: 'light_tta' }] },
]

/** Give ship `shipIdx` a Command on each role, then open a modal built from the ship ids. */
async function commandAndOpen(page, shipIdx, roles, modalId, payloadKey) {
  await page.evaluate(({ shipIdx, roles, modalId, payloadKey }) => {
    const store = window.__ZUSTAND_BATTLE_STORE__
    const ships = store.getState().ships
    for (const [role, dm] of roles) store.getState().applyCommand(ships[shipIdx].id, role, dm)
    const payload = payloadKey === 'droneId' ? { droneId: 'd1' } : { [payloadKey]: ships[shipIdx].id }
    window.__ZUSTAND_UI_STORE__.getState().openModal(modalId, payload)
  }, { shipIdx, roles, modalId, payloadKey })
}

const commandRows = (page) => page.getByText('Command (Captain)', { exact: true })

async function enterDice(page, nth = 0) {
  await page.getByText('enter manually').nth(nth).click()
  await page.locator('input[type="number"]').nth(0).fill('6')
  await page.locator('input[type="number"]').nth(1).fill('6')
}

test.beforeEach(async ({ page }) => {
  await clearAppState(page)
  await gotoBattle(page)
  await addShipsToStore(page, SHIPS)
})

test.describe('Ship Firing Solution', () => {
  test('Sensor, Pilot and both Engineer assists carry the Command DM', async ({ page }) => {
    await commandAndOpen(page, 0, [['sensor_operator', 1], ['pilot', 2], ['engineer', 1]], 'attack', 'attackerId')
    await page.getByText('BEGIN FIRING SOLUTION →').click()
    // Step 1: the Sensor row plus the note on the Engineer assist block.
    await expect(commandRows(page)).toHaveCount(1)
    await expect(page.getByText('incl. Command DM+1')).toBeVisible()
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await expect(commandRows(page)).toHaveCount(1)
    await expect(page.getByText('incl. Command DM+1')).toBeVisible()
  })
})

test.describe('Drone', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const [a, b] = store.getState().ships
      store.setState({ drones: [{
        id: 'd1', ownerId: a.id, targetId: b.id, weaponId: 'ritage1', currentBand: 'Close', ownerBand: 'Adjacent',
        roundsElapsed: 0, enduranceRounds: 60, shotsRemaining: 5, destroyed: false, detonated: false, launchedRound: 1,
      }] })
    })
  })

  test('the defender\'s Point Defence carries its Gunner Command DM', async ({ page }) => {
    await commandAndOpen(page, 1, [['gunner_turret', 2]], 'drone-attack', 'droneId')
    await expect(commandRows(page)).toHaveCount(1)
  })

  test('hand-off Sensor step and Position Vessel carry the Command DM', async ({ page }) => {
    await commandAndOpen(page, 0, [['sensor_operator', 1], ['remote_pilot', 2]], 'drone-attack', 'droneId')
    await page.getByText('NO INTERCEPT → FIRING SOLUTION').click()
    await expect(commandRows(page)).toHaveCount(1)
    await page.getByText('ROLL 2D6').last().click()
    await page.getByText('NEXT → PILOT').click()
    await expect(commandRows(page)).toHaveCount(1)
  })
})

test.describe('Crew actions', () => {
  test('a crew action check adds the commanded role\'s DM to the total', async ({ page }) => {
    await commandAndOpen(page, 0, [['sensor_operator', 2]], 'action', 'shipId')
    await page.getByRole('button', { name: /Electronic Warfare/ }).click()
    await expect(page.getByText(/Command \(Captain\) DM\+2/)).toBeVisible()
    await page.getByRole('button', { name: 'manual', exact: true }).click()
    await page.locator('input[type="number"]').nth(0).fill('3')
    await page.locator('input[type="number"]').nth(1).fill('3')
    // 6 dice + skill 1 (default selector) + 2 Command = 9
    await expect(page.getByText('= 9')).toBeVisible()
  })

  test('a disobeyed Marine order lowers the boarding roll modifiers', async ({ page }) => {
    await commandAndOpen(page, 0, [['marine', -1]], 'action', 'shipId')
    await page.getByRole('button', { name: /Boarding Action/ }).click()
    await expect(page.getByText(/Command \(Captain\) DM-1/)).toBeVisible()
    await expect(page.getByText('net -1')).toBeVisible()
  })
})
