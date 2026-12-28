/**
 * The moving demos behind the drills: who runs where, and when. Pure data, so the
 * 3D stage only has to ask where everyone is at a given moment.
 *
 * Positions are on the 3D ground's own scale: one unit is ten metres, the centre
 * spot is 0, 0 and the goals stand at x = ±5.25.
 */

/** Seconds, x, z, and how high the thing rises on its way to this point. */
export type Key = [t: number, x: number, z: number, arc?: number];

export interface Actor {
  kind: "you" | "mate" | "ball";
  keys: Key[];
  /** A keeper: goes to ground when they leave their feet. */
  dives?: boolean;
}

export interface Scene {
  /** Seconds before it starts again. */
  loop: number;
  /** What the camera looks at, and how wide an area it must show. */
  focus: { x: number; z: number; span: number };
  /** Camera placement, as in the 3D pitch: azimuth and polar angle. */
  view: { az: number; pol: number };
  cones: [x: number, z: number][];
  /** A wall to play against. It faces along x. */
  wall?: { x: number; z: number; length: number };
  /** From when to when everyone is only getting back to the start. Left out of the lines on the grass. */
  resets?: [from: number, to: number][];
  actors: Actor[];
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Direction and speed of travel, in units a second. */
  vx: number;
  vz: number;
}

/** Where something is, `t` seconds into its loop. */
export function poseAt(keys: Key[], t: number): Pose {
  const first = keys[0];
  if (t <= first[0]) return { x: first[1], y: 0, z: first[2], vx: 0, vz: 0 };
  for (let i = 1; i < keys.length; i++) {
    const [t1, x1, z1, arc = 0] = keys[i];
    if (t > t1) continue;
    const [t0, x0, z0] = keys[i - 1];
    const span = t1 - t0;
    const u = span > 0 ? (t - t0) / span : 1;
    return {
      x: x0 + (x1 - x0) * u,
      y: arc * 4 * u * (1 - u),
      z: z0 + (z1 - z0) * u,
      vx: span > 0 ? (x1 - x0) / span : 0,
      vz: span > 0 ? (z1 - z0) / span : 0,
    };
  }
  const last = keys[keys.length - 1];
  return { x: last[1], y: 0, z: last[2], vx: 0, vz: 0 };
}

// ---------------------------------------------------------------- building blocks

type Point = [x: number, z: number];

const JOG = 0.55;
const DRIBBLE = 0.5;
const SPRINT = 1.15;
const CENTRE_VIEW = { az: 0.45, pol: 1.02 };
/** From behind the player, looking at the goal. */
const GOAL_VIEW = { az: -1.12, pol: 1.08 };
const GOAL_LINE = 5.25;

/** Runs through the points at a steady speed (units a second). */
function run(points: Point[], speed: number, from = 0): Key[] {
  let t = from;
  return points.map(([x, z], i) => {
    if (i > 0) t += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) / speed;
    return [t, x, z];
  });
}

const endOf = (keys: Key[]) => keys[keys.length - 1][0];

/** A ball kept just ahead of whoever is running these keys. */
function atFeet(keys: Key[], lead = 0.09): Actor {
  return {
    kind: "ball",
    keys: keys.map(([t, x, z], i) => {
      const [, nx, nz] = keys[i + 1] ?? keys[i];
      const d = Math.hypot(nx - x, nz - z) || 1;
      return [t, x + ((nx - x) / d) * lead, z + ((nz - z) / d) * lead];
    }),
  };
}

const flip = (keys: Key[], from: number): Key[] => keys.map(([t, x, z, arc = 0]) => [t + from, x, -z, arc]);

/** The same move twice, the second time on the other side. */
const bothSides = (keys: Key[], half: number): Key[] => [...keys, ...flip(keys, half + 0.001)];

// ---------------------------------------------------------------- the scenes

/** Weave through a line of cones with the ball, round the end and back. */
export function slalom(cones = 6, gap = 0.36): Scene {
  const x0 = (-(cones - 1) * gap) / 2;
  const line = Array.from({ length: cones }, (_, i): Point => [x0 + i * gap, 0]);
  const out = line.map(([x], i): Point => [x, i % 2 ? 0.15 : -0.15]);
  const end = x0 + cones * gap;
  const back = line.map(([x], i): Point => [x, i % 2 ? -0.15 : 0.15]).reverse();
  const you = run([[x0 - gap, 0], ...out, [end, 0], ...back, [x0 - gap, 0]], DRIBBLE);
  return {
    loop: endOf(you) + 0.4,
    focus: { x: 0, z: 0, span: (cones + 1) * gap },
    view: CENTRE_VIEW,
    cones: line,
    actors: [{ kind: "you", keys: you }, atFeet(you)],
  };
}

/** Sprint to each marker and back to the start, a little further every time. */
export function shuttle(distances: number[], pause = 0.5): Scene {
  const x0 = -Math.max(...distances) / 2;
  const keys: Key[] = [[0, x0, 0]];
  for (const d of distances) {
    const start = endOf(keys) + pause;
    keys.push([start, x0, 0], ...run([[x0, 0], [x0 + d, 0], [x0, 0]], SPRINT, start).slice(1));
  }
  return {
    loop: endOf(keys) + 1,
    focus: { x: 0, z: 0, span: Math.max(...distances) + 0.5 },
    view: CENTRE_VIEW,
    cones: [[x0, 0.16], [x0, -0.16], ...distances.flatMap((d): Point[] => [[x0 + d, 0.16], [x0 + d, -0.16]])],
    actors: [{ kind: "you", keys }],
  };
}

/** Play the ball off a wall and take it on the move. `arc` lifts it, for volleys and catches. */
export function wallPass({ distance = 0.7, arc = 0, shuffle = 0.22, dives = false } = {}): Scene {
  const wall = 0.55;
  const x = wall - distance;
  const beat = 0.95;
  const you: Key[] = [[0, x, -shuffle]];
  const ball: Key[] = [[0, x + 0.08, -shuffle]];
  for (let i = 0; i < 4; i++) {
    const to = i % 2 ? -shuffle : shuffle;
    const t = i * beat;
    ball.push([t + 0.35, wall - 0.04, 0, arc], [t + 0.75, x + 0.08, to, arc], [t + beat, x + 0.08, to]);
    you.push([t + 0.2, x, -to], [t + 0.75, x, to, dives ? 0.05 : 0], [t + beat, x, to]);
  }
  return {
    loop: beat * 4,
    focus: { x: wall - distance / 2 - 0.05, z: 0, span: distance + 0.75 },
    view: { az: -0.75, pol: 1.05 },
    cones: [],
    wall: { x: wall, z: 0, length: 1.5 },
    actors: [{ kind: "you", keys: you, dives }, { kind: "ball", keys: ball }],
  };
}

/** Two players passing over a distance; `arc` makes it a lofted ball. */
export function passPair({ distance = 1.4, arc = 0, step = 0 } = {}): Scene {
  const x = distance / 2;
  const fly = arc ? 1.1 : 0.7;
  const beat = fly + 0.5;
  return {
    loop: beat * 2,
    focus: { x: 0, z: 0, span: distance + 0.7 },
    view: CENTRE_VIEW,
    cones: [[-x, 0.2], [-x, -0.2], [x, 0.2], [x, -0.2]],
    actors: [
      { kind: "you", keys: [[0, -x - step, 0], [0.3, -x, 0], [beat, -x - step, 0], [beat + fly, -x, 0], [beat * 2, -x - step, 0]] },
      { kind: "mate", keys: [[0, x + step, 0], [fly, x, 0], [beat, x + step, 0], [beat + 0.3, x, 0], [beat * 2, x + step, 0]] },
      {
        kind: "ball",
        keys: [[0, -x + 0.09, 0], [0.3, -x + 0.09, 0], [0.3 + fly, x - 0.09, 0, arc], [beat + 0.3, x - 0.09, 0], [beat + 0.3 + fly - 0.31, -x + 0.09, 0, arc], [beat * 2, -x + 0.09, 0]],
      },
    ],
  };
}

/** Pass, run past the marker, take the return. */
export function giveAndGo(): Scene {
  const half = 3.4;
  const you: Key[] = [[0, -1, 0.35], [0.5, -0.65, 0.35], [1.9, 0.75, 0.35], [2.5, 1.05, 0.3], [half, 1.05, 0.3]];
  const back: Key[] = [[half + 0.5, 0.7, 0.35], [half + 1.9, -0.7, 0.35], [half + 2.5, -1, 0.35], [half * 2, -1, 0.35]];
  const ball: Key[] = [
    [0, -0.91, 0.35], [0.5, -0.56, 0.35], [1, -0.02, -0.38], [1.2, 0.02, -0.38], [1.9, 0.84, 0.35], [2.5, 1.1, 0.3], [half, 0.96, 0.3],
    [half + 0.5, 0.6, 0.35], [half + 1, 0.02, -0.38], [half + 1.2, -0.02, -0.38], [half + 1.9, -0.79, 0.35], [half + 2.5, -1.05, 0.35], [half * 2, -0.91, 0.35],
  ];
  return {
    loop: half * 2,
    focus: { x: 0, z: 0, span: 2.6 },
    view: CENTRE_VIEW,
    cones: [[0, 0.35]],
    actors: [{ kind: "you", keys: [...you, ...back] }, { kind: "mate", keys: [[0, 0, -0.45]] }, { kind: "ball", keys: ball }],
  };
}

/** Run on to the ball and finish into the corner, from one side and then the other. */
export function shot({ depth = 1.5, wide = 0.55, arc = 0.1, cutIn = false } = {}): Scene {
  const x = GOAL_LINE - depth;
  const half = 3.8;
  const strike: Point = cutIn ? [x + 0.35, wide * 0.35] : [x, wide];
  const you: Key[] = cutIn
    ? [[0, x - 0.5, wide * 1.6], [0.9, x + 0.05, wide * 1.5], [1.55, ...strike], [2.15, strike[0] + 0.15, strike[1]], [half, x - 0.5, -wide * 1.6]]
    : [[0, x - 0.75, wide * 1.2], [1.2, strike[0] - 0.08, strike[1]], [1.8, strike[0] + 0.15, strike[1] * 0.9], [half, x - 0.75, -wide * 1.2]];
  const hit = cutIn ? 1.55 : 1.2;
  const lead: Key[] = cutIn
    ? [[0, x - 0.41, wide * 1.6], [0.9, x + 0.14, wide * 1.45], [hit, strike[0] + 0.08, strike[1]]]
    : [[0, ...strike], [hit, ...strike]];
  const ball: Key[] = [...lead, [hit + 0.55, GOAL_LINE + 0.2, -0.4, arc], [half, GOAL_LINE + 0.22, -0.4]];
  const over = cutIn ? 2.15 : 1.8;
  return {
    loop: half * 2,
    resets: [[over, half], [half + over, half * 2 + 0.01]],
    focus: { x: x + depth / 2 - 0.15, z: 0, span: depth + 1 },
    view: GOAL_VIEW,
    cones: cutIn ? [[x + 0.15, wide * 1.75], [x + 0.15, -wide * 1.75]] : [],
    actors: [{ kind: "you", keys: bothSides(you, half) }, { kind: "ball", keys: bothSides(ball, half) }],
  };
}

/** An attacker brings the ball forward, changing direction; you back off and stay goal-side. */
export function jockey(): Scene {
  const start: Point = [-1.1, 0];
  const mate = run([start, [-0.7, 0.28], [-0.25, -0.28], [0.2, 0.28], [0.65, -0.2], [0.9, 0]], 0.42);
  const you: Key[] = mate.map(([t, x, z]) => [t, x + 0.34, z * 0.8]);
  const end = endOf(mate);
  const ball = atFeet(mate).keys;
  // You win it and carry it away, then both walk back.
  you.push([end + 0.35, 1, 0.02], [end + 1.4, 0.4, 0.42], [end + 3.2, start[0] + 0.34, 0]);
  mate.push([end + 1.2, 0.9, 0], [end + 3.2, ...start]);
  ball.push([end + 0.35, 1.02, 0.02], [end + 1.4, 0.36, 0.48]);
  return {
    loop: end + 3.4,
    resets: [[end + 1.2, end + 3.2]],
    focus: { x: 0, z: 0, span: 2.6 },
    view: CENTRE_VIEW,
    cones: [[-1.1, 0.45], [-1.1, -0.45], [1.25, 0.45], [1.25, -0.45]],
    actors: [{ kind: "you", keys: you }, { kind: "mate", keys: mate }, { kind: "ball", keys: ball }],
  };
}

/** Side shuffles between two markers, then a sprint out to a third. */
export function shuffleAndGo(): Scene {
  const you = [
    ...run([[-0.5, -0.4], [-0.5, 0.4], [-0.5, -0.4], [-0.5, 0.1]], 0.75),
  ];
  const t = endOf(you);
  you.push([t + 0.9, 0.55, 0.1], [t + 1.2, 0.55, 0.1], [t + 2.7, -0.5, -0.4]);
  return {
    loop: t + 3,
    resets: [[t + 1.2, t + 2.7]],
    focus: { x: 0, z: 0, span: 1.7 },
    view: CENTRE_VIEW,
    cones: [[-0.5, -0.5], [-0.5, 0.5], [0.65, 0.1]],
    actors: [{ kind: "you", keys: you }],
  };
}

/** Shots to either side of a keeper on the line. */
export function saves({ arc = 0.16, reach = 0.36 } = {}): Scene {
  const half = 2.8;
  const line = GOAL_LINE - 0.18;
  const from = GOAL_LINE - 1.35;
  const you: Key[] = [[0, line, 0], [0.75, line, 0.02], [1.2, line, reach, 0.12], [1.7, line, reach], [2.5, line, 0], [half, line, 0]];
  const ball: Key[] = [[0, from + 0.1, 0], [0.7, from + 0.1, 0], [1.2, line - 0.07, reach + 0.05, arc], [1.7, line - 0.07, reach + 0.03], [2.5, from + 0.1, 0], [half, from + 0.1, 0]];
  return {
    loop: half * 2,
    resets: [[1.7, 2.5], [half + 1.7, half + 2.51]],
    focus: { x: GOAL_LINE - 0.65, z: 0, span: 1.9 },
    view: GOAL_VIEW,
    cones: [],
    actors: [
      { kind: "you", keys: bothSides(you, half), dives: true },
      { kind: "mate", keys: [[0, from - 0.15, 0], [0.7, from, 0], [1.3, from + 0.05, 0], [half, from - 0.15, 0], [half + 0.7, from, 0], [half + 1.3, from + 0.05, 0], [half * 2, from - 0.15, 0]] },
      { kind: "ball", keys: bothSides(ball, half) },
    ],
  };
}

/** Quick steps across the goal, set, and out to meet the ball. */
export function keeperSteps(): Scene {
  const line = GOAL_LINE - 0.15;
  const you: Key[] = [[0, line, -0.4], [0.9, line, 0.4], [1.1, line, 0.4], [2, line, -0.4], [2.2, line, -0.4], [2.7, line, 0], [3.3, line - 0.6, 0], [3.7, line - 0.6, 0, 0.14], [4.9, line, -0.4]];
  return {
    loop: 5.1,
    resets: [[3.7, 4.9]],
    focus: { x: GOAL_LINE - 0.55, z: 0, span: 1.8 },
    view: GOAL_VIEW,
    cones: [[line, -0.48], [line, 0.48], [line - 0.7, 0]],
    actors: [{ kind: "you", keys: you }],
  };
}

/** On the spot with the ball moving quickly between the feet. */
export function quickFeet(width = 0.09, beat = 0.28): Scene {
  const ball: Key[] = Array.from({ length: 9 }, (_, i) => [i * beat, 0.09, i === 8 || i % 2 === 0 ? -width : width]);
  const you: Key[] = Array.from({ length: 9 }, (_, i) => [i * beat, 0, i === 8 || i % 2 === 0 ? -width * 0.35 : width * 0.35, 0.02]);
  return {
    loop: 8 * beat,
    focus: { x: 0.03, z: 0, span: 0.85 },
    view: { az: 0.9, pol: 1.1 },
    cones: [],
    actors: [{ kind: "you", keys: you }, { kind: "ball", keys: ball }],
  };
}

/** Out with the ball, a sharp turn at the marker, and away again. */
export function turnAndGo(): Scene {
  const keys: Key[] = [];
  let t = 0;
  for (const x of [0.75, -0.75]) {
    const leg = run([[-x, 0], [x - Math.sign(x) * 0.12, 0]], 0.62, t);
    keys.push(...leg, [endOf(leg) + 0.3, x, 0.1], [endOf(leg) + 0.55, x, 0]);
    t = endOf(keys);
  }
  return {
    loop: t + 0.1,
    focus: { x: 0, z: 0, span: 2 },
    view: CENTRE_VIEW,
    cones: [[0.95, 0], [-0.95, 0]],
    actors: [{ kind: "you", keys }, atFeet(keys)],
  };
}

/** Powerful jumps forward, then a walk back. */
export function bounds(count = 4, length = 0.32): Scene {
  const x0 = (-count * length) / 2;
  const you: Key[] = [[0, x0, 0]];
  for (let i = 1; i <= count; i++) {
    const t = i * 0.85;
    you.push([t - 0.35, x0 + (i - 1) * length, 0], [t, x0 + i * length, 0, 0.17]);
  }
  const t = endOf(you);
  you.push([t + 0.5, x0 + count * length, 0], [t + 2.6, x0, 0]);
  return {
    loop: t + 3,
    resets: [[t, t + 2.6]],
    focus: { x: 0, z: 0, span: count * length + 0.6 },
    view: CENTRE_VIEW,
    // Jumping on the spot needs no markers.
    cones: count * length > 0.5 ? [[x0, 0.2], [-x0, 0.2]] : [],
    actors: [{ kind: "you", keys: you }],
  };
}

/** Laps of a square: hard along two sides, easy along the others. */
export function laps(size = 1.5): Scene {
  const s = size / 2;
  const corners: Point[] = [[-s, -s], [s, -s], [s, s], [-s, s]];
  const keys: Key[] = [[0, ...corners[0]]];
  for (let i = 1; i <= 4; i++) {
    const [x, z] = corners[i % 4];
    keys.push([endOf(keys) + size / (i % 2 ? SPRINT : JOG), x, z]);
  }
  return {
    loop: endOf(keys),
    focus: { x: 0, z: 0, span: size + 0.6 },
    view: { az: 0.45, pol: 0.85 },
    cones: corners,
    actors: [{ kind: "you", keys }],
  };
}
