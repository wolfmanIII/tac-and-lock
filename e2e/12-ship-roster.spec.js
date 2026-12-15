/**
 * Mid-battle roster changes — removeShip / addShip vs initiative order and current actor.
 * Issues #86, #87. // 2300AD B3 p.54 (fixed initiative order for the whole combat)
 */

import { test, expect } from '@playwright/test'
import { clearAppState, addShipsToStore, gotoBattle, startCombat } from './helpers.js'

const THREE_SHIPS = [
  { name: 'Alpha',   faction: 'players' },
  { name: 'Bravo',   faction: 'npc'     },
  { name: 'Charlie', faction: 'npc'     },
]

async function storeState(page) {
  return page.evaluate(() => {
    const s = window.__ZUSTAND_BATTLE_STORE__.getState()
    return {
      order:   s.initiativeOrder.map((id) => s.ships.find((sh) => sh.id === id)?.profile.name ?? id),
      current: s.initiativeOrder[s.currentActorIndex]
        ? s.ships.find((sh) => sh.id === s.initiativeOrder[s.currentActorIndex])?.profile.name
        : null,
      index:   s.currentActorIndex,
      names:   s.ships.map((sh) => sh.profile.name),
      bands:   Object.keys(s.rangeBands).length,
      pursuit: Object.keys(s.distantPursuit).length,
      drones:  s.drones.length,
    }
  })
}

test.describe('Roster changes mid-combat', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, THREE_SHIPS)
    await startCombat(page) // order = insertion order: Alpha, Bravo, Charlie
  })

  test('#86 removing a ship BEFORE the current actor keeps the current actor', async ({ page }) => {
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.advanceActor() // Bravo's turn (index 1)
    })
    expect((await storeState(page)).current).toBe('Bravo')

    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.removeShip(s.ships.find((sh) => sh.profile.name === 'Alpha').id)
    })
    const after = await storeState(page)
    expect(after.order).toEqual(['Bravo', 'Charlie'])
    expect(after.current).toBe('Bravo') // before the fix: Charlie (Bravo's turn skipped)
    expect(after.index).toBe(0)
  })

  test('#86 removing the current actor hands the turn to the next ship', async ({ page }) => {
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.advanceActor()
      s.removeShip(s.ships.find((sh) => sh.profile.name === 'Bravo').id)
    })
    const after = await storeState(page)
    expect(after.order).toEqual(['Alpha', 'Charlie'])
    expect(after.current).toBe('Charlie')
  })

  test('#86 removing a ship AFTER the current actor leaves the pointer alone', async ({ page }) => {
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.removeShip(s.ships.find((sh) => sh.profile.name === 'Charlie').id)
    })
    const after = await storeState(page)
    expect(after.current).toBe('Alpha')
    expect(after.index).toBe(0)
  })

  test('#86 removing a ship clears its range pairs, pursuit entries, drones and EW links', async ({ page }) => {
    const result = await page.evaluate(() => {
      const store = window.__ZUSTAND_BATTLE_STORE__
      const byName = (n) => store.getState().ships.find((sh) => sh.profile.name === n).id
      const [a, b, c] = [byName('Alpha'), byName('Bravo'), byName('Charlie')]
      store.getState().launchDrone(b, c, 'ritage1')
      store.getState().launchDrone(a, b, 'ritage1')
      store.getState().updateShip(a, { ewTarget: c, ewEffect: -2 })
      store.setState((s) => ({ distantPursuit: { ...s.distantPursuit, [[b, c].sort().join('::')]: { since: 1, ended: false } } }))
      store.getState().removeShip(c)
      const s = store.getState()
      return {
        bands:   Object.keys(s.rangeBands),
        pursuit: Object.keys(s.distantPursuit).length,
        drones:  s.drones.map((d) => [d.ownerId === b, d.targetId === b]),
        ewTarget: s.ships.find((sh) => sh.id === a).ewTarget,
        ewEffect: s.ships.find((sh) => sh.id === a).ewEffect,
        cId: c,
      }
    })
    expect(result.bands.every((k) => !k.includes(result.cId))).toBe(true)
    expect(result.bands).toHaveLength(1) // only Alpha::Bravo left
    expect(result.pursuit).toBe(0)
    expect(result.drones).toEqual([[false, true]]) // only Alpha→Bravo survives
    expect(result.ewTarget).toBeNull()
    expect(result.ewEffect).toBe(0)
  })

  test('#87 a ship added mid-combat joins the END of the initiative order and can act', async ({ page }) => {
    await addShipsToStore(page, [{ name: 'Delta', faction: 'npc' }])
    const after = await storeState(page)
    expect(after.order).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])

    // Walk the turn to Delta
    await page.evaluate(() => {
      const s = window.__ZUSTAND_BATTLE_STORE__.getState()
      s.advanceActor(); s.advanceActor(); s.advanceActor()
    })
    expect((await storeState(page)).current).toBe('Delta')
  })

  test('#87 a ship added before the order exists is left to the initiative roll', async ({ page }) => {
    await clearAppState(page)
    await gotoBattle(page)
    await addShipsToStore(page, THREE_SHIPS)
    expect((await storeState(page)).order).toEqual([])
  })
})
