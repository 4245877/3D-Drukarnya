// Studio-only exposure sheet. Each row uses the same ink and proportions
// as the live portrait. Changes are authored per drawing, not cross-fades.
import { expression, type Mood } from './expressions';
import { blinkKeys } from './timing';
import type { Pose } from './pose';

function cel(mood: Mood = 'calm', adjustment: Partial<Pose> = {}, strength = 1): Pose {
  return { ...expression(mood, strength), ...adjustment };
}

function turn(side: number) {
  return [
    cel(),
    cel('attentive', { gazeX: side * .78, yaw: side * .13, pitch: -.1, leftEar: -.1 }, .52),
    cel('attentive', { gazeX: side * .95, yaw: side * .57, lock: side * .58, trailing: side * .35 }, .76),
    cel('friendly', { gazeX: side * .82, yaw: side * .96, roll: .035 * side, lock: side * .31, trailing: side * .54 }, .43),
    cel('friendly', { gazeX: side * .74, yaw: side, roll: .04 * side, pitch: -.12, trailing: side * .2 }, .58),
    cel('friendly', { gazeX: side * .17, yaw: side * .77, lock: -.31 * side, pitch: .11 }, .37),
    cel('calm', { yaw: side * .32, lock: -.44 * side, trailing: -.5 * side, pitch: .08 }),
    cel('calm', { lock: side * .12, trailing: -.18 * side }),
  ];
}

const look = [
  [0, -.94], [.36, -.85], [.71, -.64], [.91, -.32],
  [1, 0], [.94, .34], [.69, .72], [.38, .94],
  [0, 1], [-.39, .93], [-.73, .74], [-.95, .39],
  [-1, 0], [-.93, -.4], [-.7, -.72], [-.38, -.93],
].map(([x, y]) => cel('attentive', {
  yaw: x, pitch: y, gazeX: x * .76, gazeY: y * .74,
  roll: x * .05, lid: -y * .38, lock: y * .33, trailing: y * .52, forelock: y * .14,
}, .5));

export const sheets = [
  { name: 'Покой', frames: blinkKeys.map(([, blink], i) => cel('calm', {
    blink, breath: [0, .4, .72, .94, .56, 0][i], pitch: [0, 0, .07, .14, .09, 0][i],
  })) },
  { name: 'Вправо', frames: turn(1) },
  { name: 'Влево', frames: turn(-1) },
  { name: 'Приветствие', frames: [
    cel(), cel('friendly', { leftEar: .14, rightEar: .09, roll: -.044 }),
    cel('friendly', { wink: 1, leftEar: .15, rightEar: .13, roll: -.08, smile: .91 }), cel('friendly', {}, .48),
  ] },
  { name: 'Радость', frames: [
    cel(), cel('friendly', { pitch: .14, breath: -.48 }), cel('joy', { breath: .93, pitch: -.42, lock: .35 }),
    cel('friendly', { pitch: -.14, breath: .4, lock: -.17, blink: .22 }), cel(),
  ] },
  { name: 'Недовольство', frames: [
    cel('serious', {}, .31), cel('displeased', { pitch: .18 }, .48),
    cel('displeased', { blink: .57, leftEar: .15, rightEar: .12, pitch: .32 }),
    cel('displeased', { blink: 1, pitch: .48, flush: .49 }),
    cel('displeased', { blink: 1, pitch: .51, leftEar: .15, flush: .64 }),
    cel('displeased', { pitch: .31, blink: .48 }), cel('displeased', {}, .52), cel(),
  ] },
  { name: 'Ожидание', frames: [
    cel('attentive'), cel('surprised', {}, .6), cel('surprised'),
    cel('surprised', { blink: 1, rightEar: -.02 }), cel('surprised', { blink: .19 }, .69), cel('attentive'),
  ] },
  { name: 'Размышление', frames: [
    cel(), cel('thoughtful', { gazeX: .82 }, .48), cel('thoughtful'),
    cel('thoughtful', { blink: 1, pitch: -.17 }), cel('thoughtful', { gazeX: .88 }, .78), cel(),
  ] },
  { name: 'Проверка', frames: [
    cel('attentive'), cel('serious', { pitch: .78, gazeY: .9 }), cel('serious', { pitch: .91, blink: 1 }),
    cel('serious', { pitch: .65, gazeY: .69 }), cel('attentive', { gazeY: -.79, pitch: -.51 }), cel(),
  ] },
  { name: 'Взгляд по кругу', frames: look },
];

export const duration = (count: number, i: number) => count === 16 ? 150 : i === count - 1 ? 360 : 130;

export const exposures = sheets.flatMap(({ name, frames }) => frames.map((pose, i) => ({
  name, pose, i, duration: duration(frames.length, i),
})));
