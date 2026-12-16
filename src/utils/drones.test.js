import { describe, it, expect } from 'vitest'
import { closeDrone } from './drones.js'

describe('closeDrone', () => {
  it('moves the drone away from its owner by the bands it covers', () => {
    expect(closeDrone({ currentBand: 'Long', ownerBand: 'Adjacent' }, 2))
      .toEqual({ currentBand: 'Short', ownerBand: 'Short' })
  })

  it('counts only the bands actually covered at the end of the track', () => {
    expect(closeDrone({ currentBand: 'Close', ownerBand: 'Long' }, 3))
      .toEqual({ currentBand: 'Adjacent', ownerBand: 'VeryLong' })
  })
})
