import { type Pen } from './ink';
import { clamp, type Pose } from './pose';

const lash = '#251722';
const line = '#543135';
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function face(p: Pen, pose: Pose) {
  const { yaw: turn, pitch: nod } = pose;
  const chin = 352 + 44 * turn;
  const end = 405 + nod * 4 - turn * turn * 5;
  const cheek = turn * 27;
  const skin = new Path2D(`M${240 + cheek} 220L${250 + cheek} 285
    Q${254 + cheek} ${331 + nod * 19} ${278 + cheek} ${350 + nod * 10}
    C${291 + cheek} ${361 + nod * 9} ${chin - 18} ${end - 13} ${chin - 4} ${end - 2}
    Q${chin} ${end + 1} ${chin + 3} ${end - 1}
    C${chin + 22} ${end - 17} ${426 + cheek} ${349 + nod * 11} ${433 + cheek} ${327 + nod * 13}
    Q${450 + cheek} 301 ${448 + cheek} 238L${402 + cheek} 177Q${347 + cheek} 133 ${282 + cheek} 175Z`);
  p.fill(skin, '#ffecdf', 1.23, line);
  const c = p.ctx;
  c.save();
  c.clip(skin);
  c.translate(33 * turn, nod * 12);
  p.fill('M240 206L249 310Q264 333 286 335L275 331L309 362L282 364L228 313Z M395 330Q422 326 426 322L382 364Q421 361 441 331L455 253L423 194L416 282Z', '#d7a196');
  p.fill('M240 261L256 250L270 208L288 221L373 227L405 214L432 247L448 233L421 178L244 182Z', '#dfafa0');
  c.restore();
}

function iris(p: Pen, pose: Pose, side: number) {
  const c = p.ctx;
  c.save();
  // The sides are mirrored in local coordinates. The catchlights stay on the left.
  c.translate(-1 + side * pose.gazeX * 10.1, -3.6 + pose.gazeY * 6.1);
  p.fill('M-17 -19C-20 -8 -19 12 -11 21Q0 27 11 21C20 13 22 -10 15 -21Q0 -35 -17 -19Z', '#281729');
  p.fill('M-14 -18Q-17 9 -10 18Q-1 25 10 19Q18 9 15 -19Z', '#4d203b');
  p.fill('M-14 8L-8 5Q-6 13 2 12L9 5L13 7L16 5Q15 15 10 20Q0 24 -9 20Q-13 17 -14 8', '#b44d6a');
  p.fill('M-12 11Q-6 18 1 14L8 11L13 14L10 20Q0 23 -9 20Z', '#ec8192');
  p.fill('M-6 17Q2 20 10 14L7 19L-3 20Z', '#f89ba3');
  p.oval(0, -1.9, 7.2, 11.7, '#2a1429');
  p.fill('M-15 -17L14 -17L16 0L8 -3Q1 -6 -14 0Z', '#2f162b');
  p.stroke('M-8 11L-7 12M-4 14L-4 15M2 15L2 16M7 12L8 13', '#773354', .77);
  p.oval(-11.5 * side, -3.2, 5.1, 3.8, '#fff6ef', -.14);
  p.oval(15 * side, 6.8, 3.7, 2.1, '#f9bac6', .15);
  c.restore();
}

// Three drawings for the upper and lower lid arcs. The last drawing depends
// on whether the cheek has risen. The iris is hidden by their shared aperture.
function eye(p: Pen, side: number, pose: Pose) {
  const c = p.ctx;
  const { yaw, pitch, lid, slope, smile } = pose;
  const close = Math.max(pose.blink, pose.closed, side < 0 ? pose.wink : 0);
  const cheek = clamp((smile - .46) / .48, 0, 1);
  const far = side * yaw;
  const offset = 343 + yaw * 45;
  c.save();
  c.translate(offset + side * (51 - yaw * yaw * 8), 269 + pitch * 18 - side * 1.7 + far * pitch * 6);
  c.scale(side * (1 - far * .137 - yaw * yaw * .12), 1 - .1 * Math.abs(pitch));
  // A high inner brow softens the eye. On a turn the far canthus recedes.
  const start = lerp(1.3 + slope * 5.8 - lid * 1.6, 7 + cheek * 1.4, close);
  const end = lerp(-7.1 - lid * 2.4 - slope * 3.6, 4 + cheek * 3.1, close);
  const closed = 18 - 30 * cheek;
  const a = lerp(-15 - 13 * lid + slope * 6, closed + .9, close);
  const b = lerp(-18.5 - 11 * lid - slope * 5, closed - 2, close);
  const f = lerp(19.6 + lid * 5 - cheek * 5, closed + .9, close);
  const g = lerp(26.4 + lid * 4 - cheek * 5, closed - 2, close);
  const ridge = `M-27 ${start} C-20 ${a} 12 ${b} 33 ${end}`;
  const aperture = new Path2D(ridge + `C12 ${g} -20 ${f} -27 ${start}Z`);
  if (close < .999) {
    c.save();
    c.clip(aperture);
    p.fill(aperture, '#fffaf5');
    iris(p, pose, side);
    p.fill(new Path2D(`M-30 -40H36V${end + 14}Q5 ${b - 2} -29 ${start + 9}Z`), '#2a102b32');
    c.restore();
    c.save();
    c.globalAlpha = 1 - close;
    const bottom = (start + end + 3 * (f + g)) / 8;
    p.fill(new Path2D(`M-15 ${bottom - 1.8}Q-3 ${bottom + 1} 15 ${bottom - 2.4}Q9 ${bottom + 1.2} -12 ${bottom + .4}Z`), lash);
    p.stroke(new Path2D(`M17 ${bottom - 2}l1.3 1.6M21 ${bottom - 5}l2 1.8M12 ${bottom}l.6 1.3`), lash, .87);
    p.fill(new Path2D(`M-26 ${start - 11}Q-10 ${a - 12} 11 ${b - 4}Q-10 ${a - 10} -26 ${start - 11}
      M-21 ${start - 17}Q-15 ${a - 14} 14 ${b - 11}Q-11 ${a - 12} -21 ${start - 17}`), '#7b4740');
    c.restore();
  }
  const weight = lerp(6.7, 3.7 + 1.3 * cheek, close);
  const tip = 14.6 * (1 - close);
  // One continuous ink shape for the lash, including the outer corner.
  p.fill(new Path2D(`M-28 ${start + 1}
    Q-21 ${(start + a) * .5 - 3} -29 ${start - 5}
    L-21 ${(start + a) * .5 - 3}
    C-10 ${a - weight} 14 ${b - weight} 30 ${end - 4.5}
    Q36 ${end - 4} 42 ${end - 10 + close * 4}
    L34 ${end - 1}L${39 - close * 4} ${end + 1.4}
    Q31 ${end + 3} 24 ${end + 3 + tip}
    Q28 ${end + 4} 26 ${end + .5}
    C11 ${b + 2} -17 ${a + 2} -28 ${start + 1}Z`), lash);
  p.fill(new Path2D(`M15 ${b * .54 + end * .46 - 1}l6 -6l-1.4 6.6Z`), lash);
  c.restore();
}

function brow(p: Pen, side: number, pose: Pose) {
  const c = p.ctx;
  const { yaw, pitch, slope, brow, asymmetry } = pose;
  c.save();
  c.translate(343 + side * (51 - yaw * yaw * 7) + yaw * 43,
    228 - brow * 14 + pitch * 16 + side * (asymmetry * 6 - 2));
  c.scale(side * (1 - side * yaw * .17 - yaw * yaw * .12), 1);
  const inner = -1 + slope * 18;
  const outer = 9 - slope * 11;
  const arch = 5 * slope + 12 * Math.max(-slope, 0);
  p.fill(new Path2D(`M-36 ${inner}C-23 ${inner - 5} 11 ${arch - 11} 42 ${outer}
    C12 ${arch - 8} -20 ${inner - 1} -36 ${inner}Z`), '#9a5844', .87, '#41252b');
  c.restore();
}

function mouth(p: Pen, pose: Pose) {
  const c = p.ctx;
  const { yaw, pitch, smile, open, asymmetry } = pose;
  c.save();
  c.translate(348 + yaw * 57, 353 + pitch * 16 - 1.8 * smile);
  c.scale(1 - yaw * yaw * .16, 1);
  c.rotate(.025 + yaw * pitch * .095);
  const w = 20.3 + smile * 6 - open * 9;
  const l = -9 * smile + 1.8 * asymmetry;
  const r = -11 * smile - 2.1 * asymmetry;
  const h = open * 17;
  if (h > 0) {
    const shape = new Path2D(`M${-w} ${l}C${-w * .59} ${-h * .55 - l * .25} ${w * .6} ${-h * .5 - r * .25} ${w} ${r}
     C${w * .7} ${h - r * .18} ${-w * .65} ${h - l * .15} ${-w} ${l}Z`);
    c.save();
    c.clip(shape);
    p.fill(shape, '#76313f');
    p.oval(-1, h, w * .82, h * .73, '#d67d79');
    c.restore();
    c.globalAlpha = Math.min(1, h / 1.7);
    p.stroke(shape, line, .98);
    c.globalAlpha = 1;
  }
  if (h < 1.7) {
    c.globalAlpha = 1 - h / 1.7;
    p.fill(new Path2D(`M${-w} ${l}Q${-w * .55} ${l * .11 - .9} -4 0Q${-w * .55} ${l * .24 + 1.7} ${-w} ${l}Z
      M1 .2Q${w * .72} ${r * .13 - 1} ${w} ${r}Q${w * .77} ${r * .12 + 1} 1 .2Z`), line, .72, line);
    c.globalAlpha = 1;
  }
  c.translate(0, 6 + h * .78);
  p.fill('M-6 -1Q-1 1 4 .4L6 3Q0 8 -6 -1', '#c8907b');
  p.fill('M-6 -1L4 .2Q-2 1.7 -6 -1', '#734138');
  c.restore();
}

export function features(p: Pen, pose: Pose) {
  const c = p.ctx;
  for (const side of [-1, 1]) {
    c.save();
    c.translate(343 + side * (61 - 6 * pose.yaw ** 2) + pose.yaw * 45,
      300 + 18 * pose.pitch - side * 1.6 - pose.smile * 2);
    // Dry brush blush on the raised cheek, no glossy highlight.
    c.globalAlpha = .012 + pose.flush * .029;
    for (let stroke = 0; stroke < 6; stroke++) p.oval(0, 0, 25 - stroke * 2, 14 - stroke, '#ef7372', -.1);
    c.globalAlpha = .32 + pose.flush * .51;
    p.fill('M-16 5L-7 -9L-14 4Z M-8 8L1 -9L-4 3Z M1 6L9 -8L4 4Z M9 3L15 -6L13 -1Z', '#d67168', .5, '#df8272');
    c.restore();
    eye(p, side, pose);
    brow(p, side, pose);
  }
  c.save();
  c.translate(337 + pose.yaw * 66, 294 + pose.pitch * 19);
  const tip = -2.5 + pose.yaw * 10;
  p.fill(new Path2D(`M${tip} 17L1 32L${(tip + 1) * .5 - 3.5} 25Z`), '#bd8474');
  p.stroke(new Path2D(`M-1 1L${tip} 14M${tip} 18L1 31`), line, 1.07);
  c.restore();
  mouth(p, pose);
}
