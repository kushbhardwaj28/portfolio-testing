/**
 * Scroll choreography shared by the 3D scene and the depth meter.
 *
 * The first viewport of scroll (the hero) moves the camera from the aerial shot of the boat down to
 * just under the surface. Everything after that is the dive: the camera sinks linearly from
 * CAM_SURFACE_Y to CAM_BOTTOM while the hook leads it, speeding up near the end so it lands on the
 * sea floor at the contact section.
 */
export const CAM_SURFACE_Y = -1.6;
export const CAM_BOTTOM = -44;
/** Scene units to metres for the depth readouts. */
export const METRES_PER_UNIT = 0.6;

export interface DiveState {
  /** 0 → 1 across the hero (aerial shot to just under the surface). */
  hero: number;
  /** 0 → 1 across the rest of the page (surface to sea floor). */
  dive: number;
}

export function diveState(scrollY: number, viewportH: number, maxScroll: number): DiveState {
  const hero = Math.min(1, Math.max(0, scrollY / viewportH));
  const dive = scrollY <= viewportH ? 0 : Math.min(1, (scrollY - viewportH) / Math.max(1, maxScroll - viewportH));
  return { hero, dive };
}

export function diveCameraY(dive: number): number {
  return CAM_SURFACE_Y + (CAM_BOTTOM - CAM_SURFACE_Y) * dive;
}

export function hookY(cameraY: number, dive: number): number {
  return Math.min(-0.5, cameraY - 0.45) - 4.2 * Math.pow(dive, 4);
}

/** Depth of the hook in metres for a given scroll position (what the meter shows). */
export function depthAtScroll(scrollY: number, viewportH: number, maxScroll: number): number {
  const { hero, dive } = diveState(scrollY, viewportH, maxScroll);
  if (hero < 1) return hero * 0.3;
  return -hookY(diveCameraY(dive), dive) * METRES_PER_UNIT;
}

export function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
