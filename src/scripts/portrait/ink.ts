// Artwork coordinates in drawing units, independent of device pixels.
// Only literal, immutable contours are cached. Animated paths never enter the map.
type Paint = string;
export const ink = '#38232b';
const paths = new Map<string, Path2D>();

function shape(d: string) {
  let path = paths.get(d);
  if (!path) {
    path = new Path2D(d);
    paths.set(d, path);
  }
  return path;
}

export class Pen {
  readonly ctx: CanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  fill(d: string | Path2D, color: Paint, width = 0, line = ink) {
    const c = this.ctx;
    const path = typeof d === 'string' ? shape(d) : d;
    c.fillStyle = color;
    c.fill(path);
    if (width) this.stroke(path, line, width);
  }

  stroke(d: string | Path2D, line = ink, width = 2.6) {
    const c = this.ctx;
    c.strokeStyle = line;
    c.lineWidth = width * .77;
    c.stroke(typeof d === 'string' ? shape(d) : d);
  }

  oval(x: number, y: number, rx: number, ry: number, color: Paint, angle = 0) {
    const c = this.ctx;
    c.beginPath();
    c.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  }

  // Each part is drawn in its own local frame. Pivots stay inside opaque overlaps.
  pivot(x: number, y: number, radians: number) {
    this.ctx.translate(x, y);
    this.ctx.rotate(radians);
    this.ctx.translate(-x, -y);
  }
}
