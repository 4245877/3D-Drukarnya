// Exposure charts. Times are in seconds. Consecutive equal values hold a drawing.
// Use the same open / passing / shut shapes in the 404 and the animator's sheet.
export const blinkKeys = [[0, 0], [.034, .36], [.074, 1], [.112, 1], [.164, .36], [.222, 0]] as const;
const smileKeys = [[0, 0], [.48, 0], [.64, .27], [.8, 1], [1.13, 1], [1.32, .53], [1.56, 0]] as const;
const nodKeys = [[0, 0], [.15, .08], [.33, .27], [.62, -.17], [.89, -.19], [1.28, 0]] as const;

function sample(keys: readonly (readonly [number, number])[], t: number) {
  if (t <= 0 || t >= keys[keys.length - 1][0]) return 0;
  for (let i = 1; i < keys.length; i++) {
    const [end, b] = keys[i];
    if (t <= end) {
      const [start, a] = keys[i - 1];
      const u = (t - start) / (end - start);
      return a + (b - a) * u * u * (3 - 2 * u);
    }
  }
  return 0;
}

export const eyelid = (t: number) => sample(blinkKeys, t);
export const nod = (t: number) => sample(nodKeys, t);
export const warmSmile = (t: number) => sample(smileKeys, t);
