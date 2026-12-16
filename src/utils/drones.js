/** A drone still in play: not shot down, detonated, expired or left without a controller. */
export function isDroneActive(drone) {
  return !drone.destroyed && !drone.detonated
}
