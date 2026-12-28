// ---------- Entanglement: red threads of fate on whatever the blade hits ----------
// hit 1 = 10 seconds. Hits 2 and 3 add 10 more each. At level 3 the clock is never touched again.
// Severed Ties cuts the threads, using the marks up.
import { world, system } from "@minecraft/server";
import { UP, add, rand, mix, holding, severed, particle, survival } from "./config.js";
import { born, emit, sourAt } from "./effects.js";
import { notify, drawHud, setAfflictProvider } from "./sanity.js";
import { setRiftOpenHandler } from "./sky.js";

const STEP = 200, MB_STEP = 100, MAX_LEVEL = 3, LOCKOUT = 10; // normal: 10s/step; Mindbreaker: 5s/step (15s max)
const WARN = 60; // the mark blinks for its last 3 seconds
const ROMAN = ["", "I", "II", "III"];
const LINK = 8, MAX_LINKS = 10; // bound mobs this close are tied to each other
const NATURAL_IMMUNE = 300; // 15 s immunity after natural shatter
const TIES_IMMUNE = 600;    // 30 s immunity after Severed Ties (sheathed skill 1) shatter
const DAMAGE_MULT = 1.2;    // normal entangled targets take 1.2x damage
const MB_DAMAGE_MULT = 1.4; // Entanglement: Mindbreaker targets take 1.4x damage
const TANGLE_PLAYERS = true; // false = mobs only, as before
const FRESH_TICKS = 8;       // how long the lash-in effect plays
const RELEASE_TICKS = 10;    // how long the victim sees the threads part
const SLOW_AMP = 1;         // slowness II = -30% speed (0.7x movement speed)
export const marks = new Map(); // mob id -> { e, level, until, hit, at, mindbreaker }
export const quiet = new Set(); // players whose damage leaves no mark (during Severed Ties)
const immuneUntil = new Map();  // mob id -> tick until which entanglement cannot be reapplied
const mindbreakerUsed = new Set(); // mob ids locked out of Mindbreaker until the next giant rift opens

let isInsane = () => false;
export function setInsanityCheck(fn) { isInsane = fn; }
setRiftOpenHandler(() => { mindbreakerUsed.clear(); });

export const isEntangled = (id) => {
  const m = marks.get(id);
  return Boolean(m && system.currentTick < m.until);
};
export const isMindbreaker = (id) => {
  const m = marks.get(id);
  return Boolean(m && m.mindbreaker && system.currentTick < m.until);
};

// invisible codes ui/hud_screen.json matches: kind + level, just lashed, about to part
setAfflictProvider((id) => {
  const m = marks.get(id), now = system.currentTick;
  if (!m || now >= m.until) {
    const r = released.get(id);
    return r && now - r.at < RELEASE_TICKS ? `§u§${r.cut ? "c" : "b"}§${r.kind}§u` : "";
  }
  return `§u§${m.mindbreaker ? 2 : 1}§${m.level}§u` + (now - m.grew < FRESH_TICKS ? "§u§a§u" : "") + (m.until - now <= WARN ? "§u§f§u" : "");
});

// the victim's screen shows the threads snapping back, or cut clean by Severed Ties
const released = new Map(); // player id -> { at, kind, cut }
function release(m, cut) {
  const p = m.e;
  if (!p?.isValid || p.typeId !== "minecraft:player") return;
  released.set(p.id, { at: system.currentTick, kind: m.mindbreaker ? 2 : 1, cut });
  drawHud(p);
  system.runTimeout(() => { if (p.isValid) drawHud(p); }, RELEASE_TICKS);
}

export const alive = (e) => {
  try { return e.isValid && (e.getComponent("minecraft:health")?.currentValue ?? 0) > 0; } catch { return false; }
};
const clock = (ticks) => {
  const s = Math.ceil(ticks / 20);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
// where a mob's body is, and how wide the threads wind round it
const locate = (e) => {
  const feet = { ...e.location }, h = Math.max(0.6, e.getHeadLocation().y - feet.y + 0.3);
  return { dim: e.dimension, feet, h, mid: UP(feet, h * 0.5), r: Math.min(1.8, Math.max(0.65, h * 0.36)) };
};
const around = (p, angle, radius, y) => ({ x: p.x + Math.cos(angle) * radius, y: p.y + y, z: p.z + Math.sin(angle) * radius });
const play = (dim, id, pos, pitch, volume) => { try { dim.playSound(id, pos, { pitch, volume }); } catch {} };

// one taut thread between two points
export function strand(dim, from, to, width = 0.02) {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, len = Math.hypot(d.x, d.y, d.z) || 1;
  emit(dim, "reality:tangle_strand", mix(from, to, 0.5), { dx: d.x / len, dy: d.y / len, dz: d.z / len, len, width });
}

// the threads themselves are a model (reality:bind) that stays on the mob
function wrap(m) {
  try {
    if (m.bind?.isValid && m.bind.dimension.id === m.at.dim.id) return;
    unwrap(m, false);
    m.bind = m.at.dim.spawnEntity("reality:bind", m.at.feet); born.add(m.bind.id);
    m.shown = {};
    dress(m, system.currentTick);
  } catch (err) { console.warn(err); }
}
function dress(m, now) {
  const b = m.bind;
  if (!b?.isValid || !m.at) return;
  const set = (key, value) => { if (m.shown[key] !== value) { b.setProperty("reality:" + key, value); m.shown[key] = value; } };
  const fit = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100;
  set("level", m.level);
  set("r", fit(m.at.r, 0.5, 3));
  set("h", fit(m.at.h, 0.6, 8));
  set("slack", now - m.grew < 4 ? 1.9 : 1); // thrown wide, then pulled tight
  set("fray", m.until - now <= WARN);
  set("mindbreaker", Boolean(m.mindbreaker));
}
// snap = the loops burst outward before they go
function unwrap(m, snap = true) {
  const b = m.bind;
  m.bind = undefined;
  try {
    if (!b?.isValid) return;
    if (!snap) return b.remove();
    b.setProperty("reality:snapped", true);
    system.runTimeout(() => { try { if (b.isValid) b.remove(); } catch {} }, 7);
  } catch {}
}

// what drifts round the threads, redrawn every 4 ticks
function bindings(m, now) {
  const { dim, feet, h, r } = (m.at = locate(m.e));
  wrap(m);
  try { m.e.addEffect("slowness", 12, { amplifier: SLOW_AMP, showParticles: false }); } catch {}
  const sealId = m.mindbreaker ? "reality:mindbreaker_seal" : "reality:tangle_seal";
  emit(dim, sealId, UP(feet, 0.06), { size: r + 0.3 + m.level * 0.15, spin: (now * 3) % 360 });
  if (m.mindbreaker) {
    if (Math.random() < 0.16 * m.level) particle(dim, "reality:glitch", add(m.at.mid, { x: rand(r * 0.5), y: rand(h * 0.3), z: rand(r * 0.5) }));
    if (Math.random() < 0.12 * m.level) particle(dim, "reality:gaze_mark", UP(feet, 0.15));
    if (Math.random() < 0.08 * m.level) particle(dim, "reality:insane_eyes", add(UP(feet, h + 0.3), { x: rand(0.6), y: rand(0.3), z: rand(0.6) }));
  } else if (Math.random() < 0.08 * m.level) emit(dim, "reality:tangle_bar", m.at.mid, { h: h * 0.5, count: m.level * 2 });
  // red motes climb the bound body, more of them at each level
  for (let i = 0; i < m.level; i++) {
    const t = ((now + i * 17) % 40) / 40, angle = now * 0.09 + i * 2.1;
    particle(dim, "reality:thread_dot", around(feet, angle, r * (1.1 - t * 0.5), t * (h + 0.4)));
  }
  if (m.until - now <= WARN && !m.frayed) { m.frayed = true; play(dim, "random.bow", m.at.mid, 0.5, 0.8); }
}
// entangled mobs that stand near each other share a thread
function links() {
  const list = [...marks.values()].filter((m) => m.at && alive(m.e));
  let made = 0;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length && made < MAX_LINKS; j++) {
      const a = list[i].at, b = list[j].at;
      if (a.dim.id !== b.dim.id || Math.max(list[i].level, list[j].level) < 2) continue;
      if (Math.hypot(a.mid.x - b.mid.x, a.mid.y - b.mid.y, a.mid.z - b.mid.z) > LINK) continue;
      strand(a.dim, a.mid, b.mid, 0.014);
      particle(a.dim, "reality:thread_dot", mix(a.mid, b.mid, (system.currentTick % 20) / 20));
      made++;
    }
}

// the threads lash on: a crack, threads snapping in from all round, a knot pulled tight
function lash(m) {
  const { dim, feet, h, mid, r } = m.at;
  for (let i = 0; i < 3 + m.level * 2; i++) {
    const angle = Math.random() * Math.PI * 2;
    strand(dim, around(feet, angle, r + 1.6 + Math.random(), Math.random() * (h + 1.2)),
      add(mid, { x: rand(0.2), y: rand(h * 0.3), z: rand(0.2) }), 0.035);
  }
  emit(dim, "reality:crack", mid, { size: h * 0.55, roll: rand(90) });
  emit(dim, "reality:rend_flare", mid, { size: 0.7 + m.level * 0.35 });
  emit(dim, "reality:tangle_bar", mid, { h: h * 0.6, count: 10 });
  emit(dim, m.mindbreaker ? "reality:mindbreaker_seal" : "reality:tangle_seal", UP(feet, 0.07), { size: r + 0.9 + m.level * 0.15, spin: rand(180) });
  play(dim, "leashknot.place", mid, 0.8 + m.level * 0.2, 1);
  play(dim, "random.glass", mid, 1.3 + m.level * 0.2, 0.5);
}
// the threads give way and whip apart
function snap({ dim, h, mid }, count, loud) {
  emit(dim, "reality:tangle_snap", mid, { count, speed: 3 + count * 0.12, spread: h * 0.25 });
  if (loud) play(dim, "leashknot.break", mid, 1.1, 1);
}

function clearSlow(e) {
  try {
    const fx = e.getEffect("slowness");
    if (fx && fx.amplifier === SLOW_AMP) e.removeEffect("slowness");
  } catch {}
}

// Severed Ties uses the marks up: every thread is cut clean through (30 s immunity)
export function cutTies(ids) {
  let loud = 3; // a crowd does not need a crowd of sounds
  const until = system.currentTick + TIES_IMMUNE;
  for (const id of ids) {
    const m = marks.get(id);
    if (!m) continue;
    marks.delete(id);
    immuneUntil.set(id, until);
    release(m, true);
    if (m.mindbreaker) mindbreakerUsed.add(id);
    unwrap(m);
    clearSlow(m.e);
    try {
      const at = alive(m.e) ? locate(m.e) : m.at;
      if (!at) continue;
      const { dim, feet, h, mid, r } = at, sour = sourAt(dim, mid);
      for (const roll of [35, -50]) emit(dim, "reality:iai_line", mid, { roll, len: r * 2.6, width: 0.12, sour });
      emit(dim, "reality:rend_flare", mid, { size: 2.6 });
      emit(dim, "reality:rend_glass", mid, { spread: 0.4, power: 1.4, count: 8 });
      emit(dim, "reality:tangle_sever", UP(feet, h + 0.55), {});
      snap(at, 34, loud > 0);
      if (loud-- > 0) play(dim, "random.glass", mid, 0.8, 0.8);
    } catch {}
  }
}

export function entangle(player, e) {
  const now = system.currentTick;
  let m = marks.get(e.id);
  if (m && now >= m.until) {
    marks.delete(e.id);
    immuneUntil.set(e.id, now + NATURAL_IMMUNE);
    release(m, false);
    if (m.mindbreaker) mindbreakerUsed.add(e.id);
    unwrap(m);
    clearSlow(e);
    m = undefined;
  }
  if (now < (immuneUntil.get(e.id) ?? 0)) return;
  if (m && now - m.hit < LOCKOUT) return;
  const canMB = isInsane(e.id) && !mindbreakerUsed.has(e.id);
  let grew = false;
  if (!m) {
    const step = canMB ? MB_STEP : STEP;
    marks.set(e.id, (m = { e, level: 1, until: now + step, hit: now, mindbreaker: canMB }));
    m.grew = now;
    grew = true;
  } else {
    m.hit = now;
    if (!m.mindbreaker && canMB) {
      m.mindbreaker = true;
      m.grew = now;
      m.until = Math.min(m.until, now + MB_STEP * m.level);
      grew = true;
    }
    if (m.level < MAX_LEVEL) {
      m.level++;
      m.until = Math.min(now + (m.mindbreaker ? MB_STEP : STEP) * MAX_LEVEL, m.until + (m.mindbreaker ? MB_STEP : STEP));
      m.grew = now;
      m.frayed = false;
      grew = true;
    }
  }
  if (grew && alive(e)) {
    m.at = locate(e);
    wrap(m);
    lash(m);
    if (m.mindbreaker) {
      particle(m.at.dim, "reality:glitch", m.at.mid);
      particle(m.at.dim, "reality:gaze_mark", UP(m.at.feet, 0.15));
    }
    try { e.addEffect("slowness", 12, { amplifier: SLOW_AMP, showParticles: false }); } catch {}
  }
  notify(player, m.mindbreaker
    ? `§d§l縁 Entanglement: Mindbreaker ${ROMAN[m.level]} §d${clock(m.until - now)}`
    : `§c縁 §dEntanglement ${ROMAN[m.level]} §7${clock(m.until - now)}`, { soft: true });
  if (grew && e.typeId === "minecraft:player") {
    notify(e, m.mindbreaker ? `§d§l縁 Your mind is bound ${ROMAN[m.level]}` : `§c縁 §dYou are Entangled ${ROMAN[m.level]}`, { soft: true });
    drawHud(e);
    system.runTimeout(() => { if (e.isValid) drawHud(e); }, FRESH_TICKS);
  }
}

world.beforeEvents.entityHurt?.subscribe((ev) => {
  try {
    const m = marks.get(ev.hurtEntity.id);
    if (ev.cancel || !m || system.currentTick >= m.until) return;
    const mult = m.mindbreaker ? MB_DAMAGE_MULT : DAMAGE_MULT;
    ev.damage = Math.round(ev.damage * mult * 10) / 10;
  } catch {}
});
world.afterEvents.entityHurt.subscribe(({ hurtEntity: e, damageSource }) => {
  try {
    const p = damageSource.damagingEntity;
    if (damageSource.cause !== "entityAttack" || p?.typeId !== "minecraft:player" || quiet.has(p.id)) return;
    if (e.typeId.startsWith("reality:") || !alive(e)) return;
    if (e.typeId === "minecraft:player" && !(TANGLE_PLAYERS && survival(e))) return;
    // the sword in hand, or one of its cuts landing this instant
    if (!holding(p) && system.currentTick - (severed.get(e.id) ?? -99) > 2) return;
    entangle(p, e);
  } catch (err) { console.warn(err); }
});
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try {
    immuneUntil.delete(deadEntity.id);
    const m = marks.get(deadEntity.id);
    if (!m) return;
    marks.delete(deadEntity.id);
    unwrap(m);
    if (m.at) snap(m.at, 20, true);
  } catch {}
});

system.runInterval(() => {
  const now = system.currentTick;
  for (const [id, m] of marks) {
    try {
      if (now >= m.until) { // time is up: the threads go slack and part (15 s immunity)
        marks.delete(id);
        immuneUntil.set(id, now + NATURAL_IMMUNE);
        release(m, false);
        if (m.mindbreaker) mindbreakerUsed.add(id);
        unwrap(m);
        clearSlow(m.e);
        if (alive(m.e)) snap(locate(m.e), 14, true);
        continue;
      }
      if (alive(m.e)) bindings(m, now); // unloaded mobs keep their mark until it runs out
    } catch {}
  }
  links();
}, 4);

// every tick the threads and the mark keep pace with the mob
system.runInterval(() => {
  const now = system.currentTick;
  for (const m of marks.values()) {
    try {
      if (!alive(m.e)) continue;
      m.at = locate(m.e);
      if (m.bind?.isValid && m.bind.dimension.id === m.at.dim.id) {
        m.bind.teleport(m.at.feet);
        dress(m, now);
      }
      if (now % 2 === 0 && (m.until - now > WARN || Math.floor(now / 4) % 2 === 0))
        emit(m.at.dim, m.mindbreaker ? "reality:mindbreaker_mark" : "reality:tangle_mark", UP(m.at.feet, m.at.h + 0.55), { level: m.level });
    } catch {}
  }
}, 1);
