import { Pen } from './ink';
import { face, features } from './face';
import { backHair, cheekLocks, ears, front, locks, scalp } from './hair';
import { costume } from './costume';
import type { Pose } from './pose';

export const size = 560;

export function draw(c: CanvasRenderingContext2D, pose: Pose) {
  const p = new Pen(c);
  c.setTransform(c.canvas.width / size, 0, 0, c.canvas.height / size, 0, 0);
  c.clearRect(0, 0, size, size);
  c.translate(-75, 9);
  backHair(p, pose);
  costume(p, pose);
  locks(p, pose);
  c.save();
  c.translate(pose.yaw * 10, -pose.breath * 1.7 + pose.pitch * 10);
  p.pivot(350, 379, pose.roll);
  ears(p, pose);
  scalp(p);
  face(p, pose);
  front(p, pose);
  features(p, pose);
  cheekLocks(p, pose);
  c.restore();
}
