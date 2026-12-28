// ---------- hitboxes: every attack is a shape, tested against the target's real body box ----------
import { world, system, GameMode } from "@minecraft/server";
import { severed, setSkillDamage, add } from "./config.js";

// against players a skill does half damage, and never more than this in one hit
const PLAYER_SCALE = 0.5, PLAYER_CAP = 8;
const PAD = 8; // the search is by feet, so reach this much further for large bodies
const LIGHTS = Array.from({ length: 16 }, (_, i) => `minecraft:light_block_${i}`); // our own glow isn't a wall

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const size = (a) => Math.hypot(a.x, a.y, a.z);
const unit = (a) => { const l = size(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const clamp = (v, c, e) => Math.max(c - e, Math.min(c + e, v));
// the point of a body box { center, extent } closest to p
const closest = ({ center: c, extent: e }, p) => ({ x: clamp(p.x, c.x, e.x), y: clamp(p.y, c.y, e.y), z: clamp(p.z, c.z, e.z) });
const line = (a, b, n = 10) => Array.from({ length: n + 1 }, (_, i) => add(a, sub(b, a), i / n));
const ring = (c, r, u, v, n = 24) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return add(add(c, u, Math.cos(a) * r), v, Math.sin(a) * r);
});
const X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, Z = { x: 0, y: 0, z: 1 };

export const sphere = (center, r) => ({
  center, reach: r,
  test: (b) => size(sub(closest(b, center), center)) <= r,
  points: () => [...ring(center, r, X, Z), ...ring(center, r, X, Y), ...ring(center, r, Z, Y)],
});

// a standing drum round `base`, from `down` below it to `up` above
export const cylinder = (base, r, down, up) => ({
  center: add(base, Y, (up - down) / 2), reach: Math.hypot(r, (up + down) / 2),
  test: (b) => {
    const p = closest(b, base);
    return Math.hypot(p.x - base.x, p.z - base.z) <= r &&
      b.center.y + b.extent.y >= base.y - down && b.center.y - b.extent.y <= base.y + up;
  },
  points: () => [...ring(add(base, Y, -down), r, X, Z), ...ring(add(base, Y, up), r, X, Z),
    ...ring(base, r, X, Z, 8).flatMap((p) => line(add(p, Y, -down), add(p, Y, up), 6))],
});

// a box running from `from` to `to`, its ends pushed out by `cap`
export const lane = (from, to, halfW, halfH, cap = 0) => {
  const d = sub(to, from), f = size(d) > 0.01 ? unit(d) : Z;
  const side = Math.abs(f.y) > 0.99 ? X : unit(cross(f, Y)), up = cross(side, f);
  const center = add(from, d, 0.5), halfL = size(d) / 2 + cap;
  const axes = [[f, halfL], [side, halfW], [up, halfH]];
  return {
    center, reach: Math.hypot(halfL, halfW, halfH),
    test: (b) => {
      const rel = sub(b.center, center), e = b.extent;
      return axes.every(([a, half]) => Math.abs(dot(rel, a)) <= half + Math.abs(a.x) * e.x + Math.abs(a.y) * e.y + Math.abs(a.z) * e.z);
    },
    points: () => [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [
      ...line(add(add(add(center, f, -halfL), side, i * halfW), up, j * halfH), add(add(add(center, f, halfL), side, i * halfW), up, j * halfH)),
      ...line(add(add(add(center, f, i * halfL), side, -halfW), up, j * halfH), add(add(add(center, f, i * halfL), side, halfW), up, j * halfH), 5),
      ...line(add(add(add(center, f, i * halfL), side, j * halfW), up, -halfH), add(add(add(center, f, i * halfL), side, j * halfW), up, halfH), 5),
    ])),
  };
};

// a swing: everything within `reach` of the eye and within `degrees` of where you look
export const cone = (eye, look, reach, degrees) => {
  const dir = unit(look), half = degrees * Math.PI / 180;
  const side = Math.abs(dir.y) > 0.99 ? X : unit(cross(dir, Y)), up = cross(side, dir);
  return {
    center: eye, reach,
    test: (b) => {
      if (size(sub(closest(b, eye), eye)) > reach) return false;
      const to = sub(b.center, eye), d = size(to) || 0.01, r = Math.max(b.extent.x, b.extent.y, b.extent.z);
      return Math.acos(Math.max(-1, Math.min(1, dot(to, dir) / d))) - Math.asin(Math.min(1, r / d)) <= half;
    },
    points: () => {
      const rim = ring(add(eye, dir, Math.cos(half) * reach), Math.sin(half) * reach, side, up);
      return [...rim, ...rim.filter((_, i) => i % 6 === 0).flatMap((p) => line(eye, p, 8))];
    },
  };
};

export function fair(e, player) {
  if (e.id === player.id) return false;
  if (e.typeId === "minecraft:player")
    return world.gameRules.pvp && [GameMode.Survival, GameMode.Adventure].includes(e.getGameMode());
  return e.getComponent("minecraft:tameable")?.tamedToPlayerId !== player.id; // your own pets are safe
}
function inSight(dim, eye, body) {
  const to = sub(body.center, eye), reach = size(to) - Math.max(body.extent.x, body.extent.z);
  if (reach <= 0.5) return true;
  try { return !dim.getBlockFromRay(eye, unit(to), { maxDistance: reach, excludeTypes: LIGHTS }); } catch { return true; }
}

// ---------- /scriptevent reality:hitbox  shows you the shapes as they strike ----------
const viewers = new Set();
system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity: p }) => {
  if (id !== "reality:hitbox" || p?.typeId !== "minecraft:player") return;
  const on = !viewers.delete(p.id);
  if (on) viewers.add(p.id);
  p.sendMessage(`§dHitbox view ${on ? "on" : "off"}`);
});
function show(shape) {
  const points = shape.points();
  for (const wait of [0, 4, 8]) system.runTimeout(() => { // the dots are short-lived, so draw three times
    for (const p of world.getAllPlayers()) {
      if (!viewers.has(p.id)) continue;
      for (const at of points) try { p.spawnParticle("reality:thread_dot", at); } catch {}
    }
  }, wait);
}

// hurt one thing as the blade's own damage
export function wound(player, e, damage) {
  severed.set(e.id, system.currentTick);
  setSkillDamage(true); // skills ignore the melee cooldown
  try { e.applyDamage(damage, { cause: "entityAttack", damagingEntity: player }); } catch {}
  setSkillDamage(false);
}

// hurt everything inside the shape once (per `done` set); returns what was hit.
// hold(e, damage) returning true keeps that damage back, for the caller to land later
export function hitbox(player, dim, shape, amount, done, { full = false, sight, hold } = {}) {
  const struck = [];
  if (viewers.size) show(shape);
  let found = [];
  try {
    found = dim.getEntities({ location: shape.center, maxDistance: shape.reach + PAD,
      excludeTypes: ["minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx"] });
  } catch { return struck; }
  for (const e of found) {
    try {
      if (done?.has(e.id) || !fair(e, player)) continue;
      const body = e.getAABB();
      if (!shape.test(body) || (sight && !inSight(dim, sight, body))) continue;
      done?.add(e.id);
      const damage = !full && e.typeId === "minecraft:player"
        ? Math.min(PLAYER_CAP, Math.max(1, Math.round(amount * PLAYER_SCALE))) : amount;
      struck.push({ e, at: body.center });
      if (!hold?.(e, damage)) wound(player, e, damage);
    } catch {}
  }
  return struck;
}
