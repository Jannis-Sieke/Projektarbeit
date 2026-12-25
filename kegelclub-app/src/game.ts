/** Rechenkern des Kegelspiels: eine Bahn von oben, Kugel und Kegel als Kreise. Ohne Zufall, damit er prüfbar bleibt. */
export const LANE = { width: 100, length: 260, gutter: 8 };
export const BALL = 6.2, PIN = 3.6, KING = 4;
const LYING = 3.6; // Reichweite liegender Kegel, stellt die Schwierigkeit ein.

export interface Body { x: number; y: number; vx: number; vy: number }
export interface World { ball: Body & { gutter: boolean; gone: boolean }; pins: (Body & { down: boolean; tilt: number })[]; time: number }

const spots = [[0, -2], [-1, -1], [1, -1], [-2, 0], [0, 0], [2, 0], [-1, 1], [1, 1], [0, 2]] as const;
export const setUp = (x = LANE.width / 2): World => ({
  ball: { x, y: 0, vx: 0, vy: 0, gutter: false, gone: false }, time: 0,
  pins: spots.map(([dx, dy]) => ({ x: 50 + dx * 10, y: 212 + dy * 12, vx: 0, vy: 0, down: false, tilt: 0 })),
});
/** angle in Bogenmaß, 0 ist geradeaus. */
export const roll = (w: World, angle: number, speed: number) => { w.ball.vx = Math.sin(angle) * speed; w.ball.vy = Math.cos(angle) * speed; };

function hit(a: Body, b: Body, reach: number, ma: number, mb: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001;
  if (d >= reach) return false;
  const nx = dx / d, ny = dy / d, closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 6) return false;
  const j = (1.4 * closing) / (1 / ma + 1 / mb);
  a.vx -= (j / ma) * nx; a.vy -= (j / ma) * ny; b.vx += (j / mb) * nx; b.vy += (j / mb) * ny;
  return true;
}

/** Rechnet einen kurzen Zeitschritt in Sekunden weiter. */
export function step(w: World, dt: number) {
  const { ball, pins } = w;
  w.time += dt;
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  if (!ball.gutter && (ball.x < LANE.gutter || ball.x > LANE.width - LANE.gutter)) {
    ball.gutter = true; ball.vx = 0; ball.x = ball.x < 50 ? LANE.gutter / 2 : LANE.width - LANE.gutter / 2;
  }
  if (ball.y > LANE.length || ball.y < -20) ball.gone = true;
  for (const p of pins) if (p.down) {
    const v = Math.hypot(p.vx, p.vy), k = v ? Math.max(0, v - 260 * dt) / v : 0;
    p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.tilt = Math.min(1, p.tilt + dt * 4);
  }
  if (!ball.gutter && !ball.gone) for (const p of pins) if (hit(ball, p, BALL + PIN, 4, 1)) p.down = true;
  for (let i = 0; i < pins.length; i++) for (let k = i + 1; k < pins.length; k++) {
    const a = pins[i]!, b = pins[k]!;
    if ((a.down || b.down) && hit(a, b, (a.down ? LYING : PIN) + (b.down ? LYING : PIN), 1, 1)) a.down = b.down = true;
  }
}
export const settled = (w: World) => w.time > 7 || (w.ball.gone && w.pins.every((p) => !p.down || (Math.hypot(p.vx, p.vy) < 1 && p.tilt === 1)));
export const fallen = (w: World) => w.pins.filter((p) => p.down).length;
export const isKranz = (w: World) => fallen(w) === 8 && !w.pins[KING]!.down;
