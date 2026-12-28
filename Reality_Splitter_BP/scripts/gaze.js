import { quip } from "./quips.js";
// ---------- the eye's gaze: drains the sanity of everything under the giant rift ----------
import { world, system, GameMode, MolangVariableMap } from "@minecraft/server";
import { dying, holding, add, flat, UP, yawOf, particle, sfx, glass, shake, finisher } from "./config.js";
import { setVictim, notify } from "./sanity.js";
import { spawnFx, remove, crescent } from "./effects.js";
import { sever, severPlayer } from "./combat_fx.js";
import { triggerInsanity, executing, hideSwords, showSwords } from "./insanity.js";
import { gazes, setPulseHandler } from "./sky.js";
import { isMindbreaker, setInsanityCheck } from "./entangle.js";

const RADIUS = 40, HEIGHT = 40;
const PULSE_COST = 5, MB_PULSE_COST = 7;
const HIT_COST = 6, MB_HIT_COST = 11, HIT_GAP = 10; // gap: a flurry counts at most twice a second
const VICTIM_HIT_RECOVER = 6, VICTIM_RECOVER_GAP = 10;
const VICTIM_MEDITATE_AFTER = 20, VICTIM_MEDITATE_GAIN = 3.5; // crouch still 1 s, then recover every 1 s
const minds = new Map();   // entity id -> { e, value, hitAt, recoverAt, voiceAt }
const doomed = new Set();  // entity ids being severed
const still = new Map();   // victim player id -> { at, since }

setInsanityCheck((id) => {
  const m = minds.get(id);
  return Boolean(m && m.value < 100);
});

function recover(e, amount) {
  const m = minds.get(e.id);
  if (!m || doomed.has(e.id)) return;
  m.value = Math.min(100, m.value + amount);
  if (isPlayer(e)) setVictim(e, m.value > 50 ? undefined : m.value);
  if (m.value >= 100) minds.delete(e.id);
}

const inGaze = (g, e) => {
  const l = e.location;
  return e.dimension.id === g.dim.id && Math.hypot(l.x - g.center.x, l.z - g.center.z) <= RADIUS && Math.abs(l.y - g.center.y) <= HEIGHT;
};
const isPlayer = (e) => e.typeId === "minecraft:player";
function canSuffer(e, owner) {
  if (!e?.isValid || e.id === owner || doomed.has(e.id) || e.typeId.startsWith("reality:")) return false;
  if (isPlayer(e)) return !executing.has(e.id) && [GameMode.Survival, GameMode.Adventure].includes(e.getGameMode());
  return !!e.getComponent("minecraft:health") && !e.getComponent("minecraft:type_family")?.hasTypeFamily("inanimate");
}
function drain(e, cost) {
  const m = minds.get(e.id) ?? { e, value: 100, hitAt: -99, recoverAt: -99, voiceAt: 0 };
  minds.set(e.id, m);
  m.value = Math.max(0, m.value - cost);
  if (isPlayer(e)) setVictim(e, m.value);
  particle(e.dimension, "reality:glitch", UP(e.location, 1));
  particle(e.dimension, "reality:gaze_mark", UP(e.location, 0.15));
  if (m.value <= 0) execute(e);
}

setPulseHandler((caster) => {
  const g = gazes().find((x) => x.owner === caster.id);
  if (!g) return;
  pulseRings(g, system.currentTick);
  let found = [];
  try { found = g.dim.getEntities({ location: g.center, maxDistance: RADIUS * 1.5 }); } catch { return; }
  for (const e of found) {
    try { if (canSuffer(e, g.owner) && inGaze(g, e)) drain(e, isMindbreaker(e.id) ? MB_PULSE_COST : PULSE_COST); } catch {}
  }
});

// being cut by the sword under the gaze costs more; damaging the attacker restores victim sanity
world.afterEvents.entityHurt.subscribe(({ hurtEntity: e, damageSource }) => {
  try {
    if (still.has(e.id)) still.set(e.id, { at: undefined, since: system.currentTick + 60 });
    const p = damageSource.damagingEntity;
    if (!p) return;
    const now = system.currentTick;
    // victim strikes the rift's owner -> victim regains sanity
    if (minds.has(p.id) && gazes().some((g) => g.owner === e.id)) {
      const m = minds.get(p.id);
      if (m && now - (m.recoverAt ?? -99) >= VICTIM_RECOVER_GAP) {
        m.recoverAt = now;
        recover(p, VICTIM_HIT_RECOVER);
        if (isPlayer(p)) try { p.playSound("beacon.activate", { volume: 0.35, pitch: 1.5 }); } catch {}
        particle(p.dimension, "reality:aura", UP(p.location, 1));
      }
      return;
    }
    if (damageSource.cause !== "entityAttack" || p.typeId !== "minecraft:player" || !holding(p) || !canSuffer(e, p.id)) return;
    if (!gazes().some((g) => g.owner === p.id && inGaze(g, e))) return;
    if (now - (minds.get(e.id)?.hitAt ?? -99) < HIT_GAP) return;
    drain(e, isMindbreaker(e.id) ? MB_HIT_COST : HIT_COST);
    const m = minds.get(e.id);
    if (m) m.hitAt = now;
  } catch {}
});

// ---------- the rings: a glowing border with runners, and a wave on every pulse ----------
const SEGMENTS = 64, COMETS = 3, LAP = 120; // ticks for a runner to circle the area once
const HALF = Math.PI * RADIUS / SEGMENTS;   // half the length of one stretch of border
const grounds = new Map(); // owner id -> { key, at, heights }

function fx(dim, id, pos, values) {
  try {
    const vars = new MolangVariableMap();
    for (const [key, value] of Object.entries(values)) vars.setFloat(`variable.${key}`, value);
    dim.spawnParticle(id, pos, vars);
  } catch {}
}
function floorAt(dim, x, y, z) {
  try {
    const hit = dim.getBlockFromRay({ x, y: y + 14, z }, { x: 0, y: -1, z: 0 }, { maxDistance: 40, includeLiquidBlocks: true });
    if (hit) return hit.block.location.y + 1.15;
  } catch {}
  return y + 0.15;
}
const rim = (g, a, y) => ({ x: g.center.x + Math.cos(a) * RADIUS, y, z: g.center.z + Math.sin(a) * RADIUS });
// the ground under the border, looked up once and refreshed every 5 s
function groundOf(g, tick) {
  const key = `${g.dim.id} ${g.center.x} ${g.center.z}`;
  let found = grounds.get(g.owner);
  if (!found || found.key !== key || tick - found.at >= 100) {
    const heights = Array.from({ length: SEGMENTS }, (_, i) => {
      const p = rim(g, (i / SEGMENTS) * Math.PI * 2, g.center.y);
      return floorAt(g.dim, p.x, g.center.y, p.z);
    });
    found = { key, at: tick, heights, middle: floorAt(g.dim, g.center.x, g.center.y, g.center.z) };
    grounds.set(g.owner, found);
  }
  return found;
}
function border(g, tick, flare) {
  const { heights } = groundOf(g, tick);
  for (let i = 0; i < SEGMENTS; i++) { // a ribbon of runes, with a flame on every other stretch
    const a = (i / SEGMENTS) * Math.PI * 2;
    fx(g.dim, "reality:gaze_edge", rim(g, a, heights[i] + 0.35), { dx: -Math.sin(a), dz: Math.cos(a), len: HALF * 1.02, flare });
    if (i % 2 === 0) fx(g.dim, "reality:gaze_flame", rim(g, a, heights[i] + 1.65 + flare * 1.2), { phase: (i * 3 + tick * 0.7) % 8, flare });
  }
  if (flare) return;
  for (let i = 0; i < 8; i++) { // eight watchers float over the border, blinking in turn
    const turn = (i + 0.25) / 8, step = (Math.floor(tick / 10) + i * 3) % 8;
    const pos = rim(g, turn * Math.PI * 2, heights[Math.floor(turn * SEGMENTS)] + 4.6);
    fx(g.dim, "reality:gaze_watch", pos, { frame: step < 4 ? step : 0 });
  }
}
// motes, runes and light coming off the watched ground
function motes(g, tick, y) {
  const at = (dx = 0, dz = 0, up = 0) => ({ x: g.center.x + dx, y: y + up, z: g.center.z + dz });
  if (tick % 4 === 0) {
    fx(g.dim, "reality:seal_ember", at(), {});
    fx(g.dim, "reality:gaze_field", at(), {});
  }
  if (tick % 6 === 0) {
    const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 8;
    fx(g.dim, "reality:seal_glyph", at(Math.cos(a) * r, Math.sin(a) * r, 0.5), {});
  }
  if (tick % 10 === 0) fx(g.dim, "reality:seal_helix", at(0, 0, 0.3), {});
  if (tick % 3 === 0) {
    const a = ((tick / 3) % 8) / 8 * Math.PI * 2 + tick * 0.004;
    fx(g.dim, "reality:seal_beam", at(Math.cos(a) * 14.4, Math.sin(a) * 14.4), { h: 3.5 });
  }
}
function pulseRings(g, tick) {
  const pos = { x: g.center.x, y: groundOf(g, tick).middle + 0.2, z: g.center.z };
  fx(g.dim, "reality:gaze_wave", pos, { size: RADIUS });
  fx(g.dim, "reality:gaze_dust", pos, { size: RADIUS });
  system.runTimeout(() => fx(g.dim, "reality:gaze_echo", pos, { size: RADIUS }), 5);
  system.runTimeout(() => border(g, system.currentTick, 1), 16); // the border flares as the wave reaches it
}
system.runInterval(() => {
  const tick = system.currentTick, open = gazes();
  for (const g of open) {
    const { heights, middle } = groundOf(g, tick);
    if (tick % 10 === 0) border(g, tick, 0);
    motes(g, tick, middle);
    if (tick % 2 === 0) { // sparks lifting off the border
      const turn = Math.random();
      fx(g.dim, "reality:gaze_spark", rim(g, turn * Math.PI * 2, heights[Math.floor(turn * SEGMENTS)]), {});
    }
    if (tick % 40 === 0) // the eye's seal, turning slowly at the heart of the gaze
      fx(g.dim, "reality:sky_sigil", { x: g.center.x, y: middle, z: g.center.z },
        { size: 14, life: 2.05, grow: 1, spin: (tick * 0.45) % 360 });
    for (let n = 0; n < COMETS; n++) {
      const turn = (tick / LAP + n / COMETS) % 1, a = turn * Math.PI * 2;
      const head = rim(g, a, heights[Math.floor(turn * SEGMENTS)] + 0.2);
      fx(g.dim, "reality:gaze_comet", head, { dx: -Math.sin(a), dz: Math.cos(a), len: 1.6 });
      if (tick % 2 === 0) fx(g.dim, "reality:gaze_trail", head, {});
    }
  }
  for (const owner of grounds.keys()) if (!open.some((g) => g.owner === owner)) grounds.delete(owner);
}, 1);

// ---------- execution: one phantom steps in and severs them out of reality ----------
function hold(p, locked) {
  try { p.runCommand(`inputpermission set @s movement ${locked ? "disabled" : "enabled"}`); } catch {}
}
function execute(e) {
  const id = e.id, dim = e.dimension, origin = { ...e.location }, player = isPlayer(e);
  const caster = [...world.getAllPlayers()].find((p) => gazes().some((g) => g.owner === p.id && inGaze(g, e)));
  doomed.add(id);
  if (player) { hold(e, true); dying.add(id); hideSwords(e); } // no blade and no aura while he is cut down
  const reveal = () => { if (dying.delete(id) && e.isValid) showSwords(e); };
  const view = flat(e.getViewDirection());
  const tall = Math.max(0.8, e.getHeadLocation().y - origin.y);
  const spot = add(origin, view, -(1.2 + tall * 0.3)); // behind them
  const yaw = yawOf(view), chest = UP(origin, tall * 0.6);
  let age = 0, phantom;
  const end = () => {
    system.clearRun(run);
    doomed.delete(id);
    minds.delete(id);
    if (player && e.isValid) { hold(e, false); setVictim(e, undefined); }
  };
  const run = system.runInterval(() => {
    try {
      if (!e.isValid) { remove(phantom); reveal(); return end(); }
      age++;
      if (age < 24) e.teleport(origin); // rooted
      if (age === 1) {
        phantom = spawnFx("reality:phantom", dim, spot, { yaw, pose: 2, life: 1.6 });
        particle(dim, "reality:glitch", UP(spot, 1));
        sfx(dim, spot, 0.6);
      }
      if (age === 18) {
        crescent(dim, chest, { yaw, roll: 40, size: Math.min(5, tall * 2), variant: 3 }, 12);
        particle(dim, "reality:flash", chest);
        finisher(dim, chest, 0.8);
        glass(dim, chest, 0.6, 2);
        if (player) shake(e, 0.6, 0.4);
      }
      if (age < 24) return;
      system.runTimeout(() => remove(phantom), 8);
      const name = player ? e.name : undefined;
      if (player) {
        severPlayer(e, origin, yaw);
        end();
        system.runTimeout(() => {
          reveal(); // so what drops is a real sword
          if (!e.isValid) return;
          const rules = world.gameRules, showed = rules.showDeathMessages;
          try { rules.showDeathMessages = false; } catch {}
          try { e.kill(); } catch {}
          if (showed) world.sendMessage(`§4§o${name} was severed from reality.`);
          system.runTimeout(() => { try { rules.showDeathMessages = showed; } catch {} }, 4);
        }, 30);
        return;
      }
      // bosses keep their own death; everything else is cut out of the world
      if (e.typeId === "minecraft:ender_dragon" || e.typeId === "minecraft:wither" || !caster) e.kill();
      else sever(e, caster);
      end();
    } catch (err) { console.warn(err); remove(phantom); reveal(); end(); }
  }, 1);
}

// minds mend outside the gaze, 1 point every 1.5 s
system.runInterval(() => {
  const open = gazes();
  for (const [id, m] of minds) {
    try {
      if (!m.e.isValid) { minds.delete(id); continue; }
      if (doomed.has(id) || open.some((g) => inGaze(g, m.e))) continue;
      m.value = Math.min(100, m.value + 1);
      if (isPlayer(m.e)) setVictim(m.e, m.value > 50 ? undefined : m.value);
      if (m.value >= 100) minds.delete(id);
    } catch {}
  }
}, 30);

// the same whispers the swordsman hears, keyed to the victim's three phases
system.runInterval(() => {
  const tick = system.currentTick;
  for (const m of minds.values()) {
    try {
      if (!m.e.isValid || !isPlayer(m.e) || doomed.has(m.e.id) || m.value > 50 || tick < m.voiceAt) continue;
      const [mood, wait] = m.value <= 20 ? [-30, 36] : m.value <= 35 ? [-5, 60] : [20, 110];
      triggerInsanity(m.e, mood, tick);
      m.voiceAt = tick + wait;
    } catch {}
  }
}, 5);

// victim meditation: crouch still for 1 s to regain sanity
system.runInterval(() => {
  const now = system.currentTick;
  for (const [id, m] of minds) {
    try {
      if (!m.e?.isValid || !isPlayer(m.e) || doomed.has(id) || m.value >= 100 || executing.has(id)) { still.delete(id); continue; }
      const p = m.e, loc = p.location;
      let s = still.get(id);
      const moved = s?.at && Math.hypot(loc.x - s.at.x, loc.y - s.at.y, loc.z - s.at.z) > 0.1;
      if (!p.isSneaking) { still.delete(id); continue; }
      if (!s || !s.at || moved) { still.set(id, { at: { ...loc }, since: Math.max(now, s?.since ?? 0) }); continue; }
      if (now - s.since < VICTIM_MEDITATE_AFTER) continue;
      if (now % 4 === 0) particle(p.dimension, "reality:infall", add(loc, { x: 0, y: 0.8, z: 0 }));
      if (now % 20 === 0) {
        recover(p, VICTIM_MEDITATE_GAIN);
        notify(p, "\u00a7b\u00a7oMeditating...", { soft: true });
          quip(p, "meditate");
        try { p.playSound("reality.chime", { volume: 0.4, pitch: 0.8 }); } catch {}
      }
    } catch {}
  }
}, 1);

function forget(id) { minds.delete(id); doomed.delete(id); still.delete(id); }
world.afterEvents.entityDie.subscribe(({ deadEntity: e }) => {
  try {
    const id = e.id;
    forget(id);
    if (isPlayer(e)) { hold(e, false); setVictim(e, undefined); }
  } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => forget(playerId));
