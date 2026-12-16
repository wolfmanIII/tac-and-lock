import { getBandIndex, moveBands } from './rangeBands.js'

/** A drone still in play: not shot down, detonated, expired or left without a controller. */
export function isDroneActive(drone) {
  return !drone.destroyed && !drone.detonated
}

/**
 * A drone moving itself toward its target also moves that far from its controlling ship.
 * B3 does not define this geometry: project ruling. // 2300AD B3 p.55
 * @param {{ currentBand: string, ownerBand: string }} drone
 * @param {number} bands
 * @returns {{ currentBand: string, ownerBand: string }}
 */
export function closeDrone(drone, bands) {
  const currentBand = moveBands(drone.currentBand, 'closer', bands)
  const covered     = getBandIndex(drone.currentBand) - getBandIndex(currentBand)
  return { currentBand, ownerBand: moveBands(drone.ownerBand, 'farther', covered) }
}
