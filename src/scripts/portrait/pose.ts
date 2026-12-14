// Art controls. Positions and expression channels are normalized, roll is in radians.
export const rest = {
  gazeX: 0, gazeY: 0, lid: 0, brow: 0, slope: 0, smile: 0.24, open: 0, closed: 0, flush: 0.04,
  yaw: 0, pitch: 0, roll: -.019, ear: 0, asymmetry: 0,
};
export type Expression = typeof rest;
export const still = {
  ...rest, wink: 0, blink: 0, breath: 0, leftEar: 0, rightEar: 0, forelock: 0, lock: 0, trailing: 0,
};
export type Pose = typeof still;
export const clamp = (n: number, min = -1, max = 1) => Math.max(min, Math.min(max, n));
