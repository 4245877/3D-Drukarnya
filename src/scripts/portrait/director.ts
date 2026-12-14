import { channels, expression, poster, type Mood } from './expressions';
import { clamp, type Pose } from './pose';
import { eyelid, nod, warmSmile } from './timing';
export { eyelid } from './timing';

interface Point { x: number; y: number }
export interface Action extends Point { mood: 'friendly' | 'attentive' }

const follow = (value: number, goal: number, dt: number, time: number) =>
  value + (goal - value) * (1 - Math.exp(-dt / time));

// Exact damped spring integration, independent of refresh rate. No offsets accumulate
// in the artwork. A new target carries the current velocity through the transition.
class Spring {
  value = 0;
  velocity = 0;

  step(goal: number, dt: number, decay: number, frequency: number) {
    const x = this.value - goal;
    const b = (this.velocity + decay * x) / frequency;
    const cos = Math.cos(frequency * dt);
    const sin = Math.sin(frequency * dt);
    const envelope = Math.exp(-decay * dt);
    this.value = goal + envelope * (x * cos + b * sin);
    this.velocity = envelope * (this.velocity * cos - (frequency * x + decay * b) * sin);
    return this.value;
  }
}

const lag = () => ({ left: new Spring(), right: new Spring(), fringe: new Spring(), curl: new Spring(), back: new Spring() });

export class Director {
  private readonly random: () => number;
  private readonly springs = lag();
  private readonly pose = poster();
  private time = 0;
  private blinkAt: number;
  private second = false;
  private glanceAt = -10;
  private glance: Point = { x: 0, y: 0 };
  private lookAt = 1.6;
  private look: Point = { x: 0, y: 0 };
  private twitchAt = 4.8;
  private twitchSide = 1;
  private lastInput = 0;
  private ponderAt = 16;
  private perkAt = -10;
  private smileAt = -10;
  private pending?: Action;
  private action?: Action;
  private since = 0;

  constructor(random = Math.random) {
    this.random = random;
    this.blinkAt = 2.2 + random() * 1.6;
    this.springs.left.value = this.springs.right.value = this.pose.ear;
    this.springs.fringe.value = this.springs.curl.value = this.springs.back.value = this.pose.roll * 6;
  }

  // Coalesces flutter across the gap between links. A short hover cannot queue a reaction.
  attend(action?: Action) {
    if (this.pending?.mood !== action?.mood) this.since = this.time;
    this.pending = action;
    if (action) this.lastInput = this.time;
  }

  notice(point: Point) {
    this.lastInput = this.time;
    if (this.pending || this.action || this.time - this.glanceAt < 4.6) return;
    this.glance = point;
    this.glanceAt = this.time + .13;
  }

  release() {
    this.pending = this.action = undefined;
    this.glanceAt = this.perkAt = this.smileAt = -10;
    this.lastInput = this.time;
  }

  private target(): Pose {
    const t = this.time;
    if (t - this.since > (this.pending ? .085 : .135)) {
      if (this.pending && this.pending.mood !== this.action?.mood && t - this.perkAt > 1.8) {
        this.perkAt = t;
        if (this.pending.mood === 'friendly' && t - this.smileAt > 7) this.smileAt = t;
      }
      this.action = this.pending;
    }
    let mood: Mood = 'sympathy';
    let amount = .52 + .14 * Math.cos(t * .41);
    let point: Point | undefined;
    if (this.action) {
      this.lastInput = t;
      point = this.action;
      mood = this.action.mood;
      amount = .93;
    } else if (t >= this.glanceAt && t - this.glanceAt < .86) {
      point = this.glance;
      mood = 'attentive';
      amount = .42;
    } else if (t - this.lastInput >= this.ponderAt) {
      const elapsed = t - this.lastInput - this.ponderAt;
      if (elapsed < 2.9) {
        mood = 'thoughtful';
        amount = .65 * Math.sin(Math.PI * elapsed / 2.9);
      } else {
        this.lastInput = t;
        this.ponderAt = 18 + 16 * this.random();
      }
    }
    const goal = expression(mood, amount);
    if (point) {
      goal.gazeX = point.x;
      goal.gazeY = point.y;
      goal.yaw = point.x * (this.action ? .78 : .34);
      goal.pitch += point.y * .56;
      goal.roll += point.x * .017;
    }
    // A small answering nod. Settle in the smile before lifting the eyelids
    // again, instead of firing a separate animation on each pointerenter.
    const beat = t - this.smileAt;
    if (this.action?.mood === 'friendly' && beat < 1.64) {
      const warmth = warmSmile(beat);
      goal.pitch += nod(beat);
      goal.smile += warmth * .26;
      goal.flush += warmth * .22;
      goal.closed = warmth;
    }
    return goal;
  }

  step(elapsed: number): Pose {
    const dt = clamp(elapsed, 0, .05);
    const t = this.time += dt;
    const p = this.pose;
    const goal = this.target();
    if (t > this.blinkAt + .222) {
      this.second = !this.second && this.random() < .14;
      this.blinkAt = t + (this.second ? .082 : 2.7 + 3.5 * this.random());
    }
    if (t > this.lookAt) {
      this.lookAt = t + 1.3 + 3.2 * this.random();
      this.look = { x: (this.random() - .5) * .24, y: (this.random() - .5) * .23 };
    }
    if (t > this.twitchAt + .65) {
      this.twitchAt = t + 5.8 + 7 * this.random();
      this.twitchSide = this.random() < .5 ? 1 : -1;
    }

    p.blink = eyelid(t - this.blinkAt);
    const breath = Math.sin(t * 1.27 + .21 * Math.sin(t * .64));
    p.breath = .85 * breath + .15 * Math.sin(t * 2.54);
    goal.gazeX += this.look.x;
    goal.gazeY += this.look.y;
    goal.yaw += .053 * Math.sin(t * .8);
    goal.roll += .008 * Math.sin(t * .82) + .004 * Math.sin(t * 1.4);
    goal.pitch += .08 * Math.sin(t * 1.27 - .5);
    for (const key of channels) {
      const time = key === 'closed' ? .042 : key === 'gazeX' || key === 'gazeY' ? .073
        : key === 'roll' || key === 'yaw' || key === 'pitch' ? .32 : .19;
      p[key] = follow(p[key], clamp(goal[key]), dt, time);
    }

    if (p.closed > .998) p.closed = 1;
    const offset = p.roll * 6 + p.yaw * .35;
    const { left, right, fringe, curl, back } = this.springs;
    p.forelock = clamp(fringe.step(offset, dt, 11, 16) - offset + breath * .05);
    p.lock = clamp(curl.step(offset, dt, 6, 10) - offset + Math.sin(t * 1.27 - .7) * .07);
    p.trailing = clamp(back.step(offset, dt, 4.8, 8) - offset + Math.sin(t * 1.27 - 1.3) * .09);
    const twitch = (side: number) => {
      const phase = t - this.twitchAt - (side === this.twitchSide ? 0 : .115);
      const twitch = phase < 0 ? 0 : Math.sin(phase * 26) * Math.exp(-phase * 8);
      const perk = t - this.perkAt - (side < 0 ? 0 : .075);
      const lift = perk < 0 ? 0 : Math.sin(Math.min(Math.PI, perk * 9)) * .077;
      return p.ear - lift + twitch * (side === this.twitchSide ? .133 : .042) + side * p.lock * .08;
    };
    p.leftEar = clamp(left.step(twitch(-1), dt, 14, 19), -.155, .16);
    p.rightEar = clamp(right.step(twitch(1), dt, 13, 18), -.155, .16);
    return p;
  }
}
