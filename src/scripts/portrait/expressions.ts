import { clamp, rest, still, type Expression, type Pose } from './pose';

// Positive slope draws the inner brow down. A positive ear angle folds the tips outward.
// Only a quiet subset is used by the 404. The others are available to the studio.
export const moods = {
  calm: {},
  attentive: { lid: .36, brow: .24, slope: .08, smile: .02, roll: .009, pitch: -.24, ear: -.085 },
  friendly: { lid: .04, brow: .15, slope: -.15, smile: .73, roll: -.063, flush: .3, ear: -.05 },
  joy: { lid: -.19, brow: .16, slope: -.47, smile: .95, closed: 1, flush: .61, pitch: -.24, roll: .046, ear: -.1 },
  thoughtful: { lid: -.19, gazeX: .6, gazeY: -.52, yaw: .45, pitch: -.42, smile: -.16, asymmetry: .75, roll: .036, ear: .035 },
  shy: { lid: -.37, brow: -.15, slope: -.4, smile: .54, flush: .93, gazeX: -.87, gazeY: .64, yaw: -.48, pitch: .5, roll: -.062, ear: .11 },
  surprised: { lid: .96, brow: .9, smile: -.18, open: .7, pitch: -.43, roll: -.007, ear: -.14 },
  worried: { lid: .16, brow: .37, slope: -.86, smile: -.42, open: .32, pitch: .4, roll: -.038, ear: .085 },
  serious: { lid: -.31, brow: -.26, slope: .79, smile: -.2, flush: 0, pitch: .54, roll: 0, ear: -.03 },
  displeased: { lid: -.56, slope: .4, brow: -.23, smile: -.42, flush: .31, gazeX: .77, yaw: -.41, roll: .031, asymmetry: .58, ear: .092 },
  sympathy: { lid: .01, brow: .15, slope: -.49, smile: .44, pitch: .29, roll: -.058, ear: .057 },
} satisfies Record<string, Partial<Expression>>;
export type Mood = keyof typeof moods;
export const channels = Object.keys(rest) as (keyof Expression)[];

export function expression(mood: Mood, intensity = 1): Pose {
  const pose = { ...still };
  const target: Partial<Expression> = moods[mood];
  for (const key of channels) pose[key] += ((target[key] ?? rest[key]) - rest[key]) * clamp(intensity, 0, 1);
  pose.leftEar = pose.rightEar = pose.ear;
  return pose;
}

// Exact pose shared by the poster, first paint and reduced-motion recovery.
export function poster() {
  return expression('sympathy', .66);
}
