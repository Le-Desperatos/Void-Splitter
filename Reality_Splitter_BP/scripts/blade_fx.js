// ---------- the drawn blade's aura: broken space circles you, then grows wings and a halo as sanity falls ----------
import { world, system } from "@minecraft/server";
import { add, rand, flat, mix, UP, holding, isSheathed, survival, busy, dying, bladePreview as preview } from "./config.js";
import { emit } from "./effects.js";
import { getSanity, sourStage } from "./sanity.js";
import { executing } from "./insanity.js";
import { isRending } from "./rend.js";
import { hasSwordInHotbar } from "./offhand.js";
import { sheatheFx } from "./sheath_fx.js";

// by stage: 0 calm, 1 uneasy, 2 fracturing, 3 breaking.  turn = degrees a second, the rest are ticks between.
// feathers = [degrees above level, length] for one wing; the other side mirrors it.  beat = ticks between heartbeats
const STAGES = [
  { rgb: [0.66, 0.45, 1.0], shards: 3, turn: 95, radius: 0.95, flame: 4, glint: 36, beat: 60 },
  { rgb: [0.88, 0.38, 1.0], shards: 4, turn: 130, radius: 0.98, flame: 2, glint: 28, beat: 44,
    feathers: [[30, 0.5], [2, 0.4]], fade: 0.7 },
  { rgb: [1.0, 0.26, 0.62], shards: 5, turn: 175, radius: 1.02, flame: 1, glint: 20, beat: 30,
    feathers: [[38, 0.76], [13, 0.66], [-13, 0.48]], fade: 0.85, halo: 0.34, arc: 4, eyes: 30 },
  { rgb: [1.0, 0.12, 0.17], shards: 7, turn: 240, radius: 1.1, flame: 1, glint: 14, beat: 20,
    feathers: [[46, 1.02], [23, 0.92], [0, 0.74], [-24, 0.54]], fade: 0.9, halo: 0.38, arc: 2, eyes: 14 },
];
const state = new Map();   // player id -> { stage, tip }
// the darkness around the drawn blade eases in with the stage and eases back out after you sheathe (fogs/reality_kuro_N.json)
const GOAL = [0, 1 / 3, 2 / 3, 1]; // darkness each stage asks for
const dark = new Map();            // player id -> { level, step }

// /scriptevent reality:bladefx 0..3 shows a stage in any game mode; "off" goes back to sanity
system.afterEvents.scriptEventReceive.subscribe(({ id, message, sourceEntity: p }) => {
  if (id !== "reality:bladefx" || p?.typeId !== "minecraft:player") return;
  const n = Number(message);
  if (message.trim() !== "" && n >= 0 && n <= 3) preview.set(p.id, Math.floor(n));
  else preview.delete(p.id);
});

const rad = (deg) => deg * Math.PI / 180;

// the body of the aura: dark fire licking off your back and sides, over a heartbeat that quickens as your mind slips
function body(player, now, stage, s, { fx, base, f, right, low, v, beat }) {
  const still = { vx: 0, vy: 0, vz: 0 }, [cr, cg, cb] = s.rgb;
  const pale = { cr: (cr + 1) / 2, cg: (cg + 1) / 2, cb: (cb + 1) / 2 };
  // a point around you; turn = degrees away from straight behind, so nothing starts in front of your eyes
  const around = (turn, r, h) => add(add(UP(base, h - low * Math.min(1, h)), f, -Math.cos(rad(turn)) * r), right, Math.sin(rad(turn)) * r);
  // the light stacks where flames overlap, so each one gets fainter as they grow in number
  const flame = (turn, r, h, size, life) =>
    fx("flame", around(turn, r, h), { size, life, al: 0.9 - stage * 0.13 });
  const since = now - beat, thump = since === 0 || (stage >= 2 && since === 4); // lub, then dub once you are fracturing

  if (now % Math.max(2, s.flame) === 0) {
    for (const side of [-1, 1]) // low fire around your legs
      flame(side * (35 + Math.random() * 75), 0.42 + Math.random() * 0.16, 0.1 + Math.random() * 0.5,
        0.1 + stage * 0.008 + Math.random() * 0.02, 0.5 + Math.random() * 0.25);
    // a taller plume up your back, so the shape of it shows past your shoulders
    flame(rand(65), 0.38 + Math.random() * 0.12, 0.65 + Math.random() * 0.6, 0.09 + stage * 0.012, 0.5 + Math.random() * 0.2);
  }
  // black smoke behind the fire, so it still reads against a bright sky
  if (now % Math.max(3, s.flame * 2) === 0)
    fx("soot", around(rand(80), 0.45 + Math.random() * 0.15, 0.05 + Math.random() * 0.5),
      { cr: cr * 0.18, cg: cg * 0.18, cb: cb * 0.18, al: 0.65, size: 0.11 + stage * 0.02, life: 0.7 });

  if (thump) {
    const soft = since === 0 ? 1 : 0.6;
    if (player.isOnGround)
      for (let i = 0; i < 12; i++)
        fx("ribbon", base, { a: i * 30 + stage * 7, w: 40, rad: 0.45, out: (2.4 + stage * 0.5) * soft, h: 0.08, al: 0.75 * soft, life: 0.35 });
    for (let i = 0; i < 4 + stage; i++) // the fire surges with it
      flame((i % 2 ? 1 : -1) * (20 + Math.random() * 90), 0.42 + Math.random() * 0.2, 0.2 + Math.random() * 0.8,
        (0.13 + stage * 0.01) * soft, 0.55 + Math.random() * 0.2);
  }

  if (now % s.glint === 0)
    fx("glint", around(rand(150), 0.6 + Math.random() * 0.35, 0.4 + Math.random() * 1.5),
      { ...pale, size: 0.08 + stage * 0.012, life: 0.35 });

  // the air breaks around you: short jagged arcs from fracturing onward
  if (s.arc && now % s.arc === 0)
    fx("arc", around(rand(120), 0.4 + Math.random() * 0.25, 0.3 + Math.random() * 1.3),
      { ...pale, dx: rand(0.7), dy: 1, dz: rand(0.7), len: 0.16 + Math.random() * 0.16, frame: Math.floor(Math.random() * 4), life: 0.12 });

  // running tears streaks of it off behind you
  const speed = Math.hypot(v.x, v.z);
  if (speed > 0.23) {
    const dx = v.x / speed, dz = v.z / speed, side = rand(0.35), feet = player.location;
    fx("wake", { x: feet.x - dx * 0.7 - dz * side, y: feet.y + 0.3 + Math.random() * 1.1, z: feet.z - dz * 0.7 + dx * side },
      { dx, dy: 0, dz, wide: 0.05 + stage * 0.008, len: 0.35 + stage * 0.05, al: 0.7, life: 0.25, ...still });
  }
}

function aura(player, now) {
  const stage = preview.get(player.id) ?? (survival(player) ? sourStage(getSanity(player)) : 0);
  const s = STAGES[stage], dim = player.dimension, feet = player.location, v = player.getVelocity();
  const [cr, cg, cb] = s.rgb;
  // lead a moving player a little, and let each particle drift with him until the next one replaces it
  const base = { x: feet.x + v.x * 2, y: feet.y + v.y, z: feet.z + v.z * 2 };
  const drift = { vx: v.x * 20, vy: v.y * 20, vz: v.z * 20 };
  const still = { vx: 0, vy: 0, vz: 0 };
  const fx = (name, pos, values = {}) =>
    emit(dim, "reality:edge_" + name, pos, { cr, cg, cb, al: 1, life: 0.12, ...drift, ...values });

  const { x: pitch, y: yaw } = player.getRotation();
  const f = flat({ x: -Math.sin(rad(yaw)), y: 0, z: Math.cos(rad(yaw)) }), right = { x: -f.z, y: 0, z: f.x };
  const low = player.isSneaking ? 0.25 : 0;
  const hilt = add(add(UP(base, 0.95 - low), f, 0.35), right, 0.4), tip = add(add(UP(base, 0.95 - low), f, 1.35), right, 0.45);
  const along = { x: tip.x - hilt.x, y: tip.y - hilt.y, z: tip.z - hilt.z };
  // the blade is what he looks at; eyes only come over his shoulder when his gaze turns away from it
  const head = player.getHeadLocation(), view = { x: -Math.sin(rad(yaw)) * Math.cos(rad(pitch)), y: -Math.sin(rad(pitch)), z: Math.cos(rad(yaw)) * Math.cos(rad(pitch)) };
  const toBlade = { x: tip.x - head.x, y: tip.y - head.y, z: tip.z - head.z }, bl = Math.hypot(toBlade.x, toBlade.y, toBlade.z) || 1;
  const away = Math.acos(Math.max(-1, Math.min(1, (view.x * toBlade.x + view.y * toBlade.y + view.z * toBlade.z) / bl)));
  const was = state.get(player.id);

  // shards rush in as the blade comes out, and burst outward when your mind slips a stage
  if (!was || stage > was.stage) {
    for (let i = 0; i < 12; i++)
      fx("shard", base, { a: i * 30, w: was ? 60 : 220, rad: was ? 0.5 : 2.4, out: was ? 4 : -3.2, h: 0.5 + (i % 4) * 0.3 - low,
        size: 0.11, frame: i % 4, spin: i * 70, life: 0.45, ...still });
    if (was) try { dim.playSound("random.glass", feet, { pitch: 0.55, volume: 0.6 }); } catch {}
  }

  // wings, halo and orbiting shards are part of the sword's model (models/entity/aura.geo.json)
  // the seal underfoot only while standing still: one long particle, so it cannot blink
  if (now % 10 === 0 && player.isOnGround && Math.hypot(v.x, v.z) < 0.02)
    fx("seal", UP(feet, 0.04), { size: 1.0 + stage * 0.08, frame: stage < 2 ? 0 : 1, al: 0.45 + stage * 0.07,
      spin: (now * (1.5 + stage)) % 360, w: (1.5 + stage) * 20, life: 0.52, vx: 0, vz: 0, vy: 0 });

  // a double helix of light climbing around you
  for (const turn of [0, 180])
    fx("helix", base, { a: (now * (16 + stage * 5) + turn) % 360, rad: 0.62, h: 0.05, size: 0.032 + stage * 0.006, life: 0.8 });

  // Kurobushi's eyes open over the shoulder that faces away from the blade, only while you look away from it
  if (s.eyes && away > rad(55) && now % s.eyes === 0) {
    const side = (Math.random() < 0.5 ? -1 : 1);
    const at = add(add(UP(base, 1.45 - low + Math.random() * 0.35), right, side * (0.35 + Math.random() * 0.3)), f, -0.45 - Math.random() * 0.4);
    fx("eye", at, { life: 0.8, ...still });
  }
  // skill cutscenes keep the frame to themselves; a heartbeat fires on the draw and on every slip
  let beat = was?.beat ?? now;
  if (!was || stage > was.stage || now - beat >= s.beat) beat = now;
  if (!busy.has(player.id)) body(player, now, stage, s, { fx, base, f, right, low, v, beat });
  state.set(player.id, { stage, tip, beat });
}

// no aura at all: in a death scene (or dead), or in a cutscene that has the screen
const gone = (p) => executing.has(p.id) || dying.has(p.id) || isRending(p)
  || (p.getComponent("minecraft:health")?.currentValue ?? 1) <= 0;
// the blade is home: in the saya, or put back on the hip because you switched slots
const away = (p) => isSheathed(p) || (!holding(p) && hasSwordInHotbar(p));
const calmEnough = (p) => !gone(p) && !busy.has(p.id) && away(p);

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      if (holding(player) && !isSheathed(player) && !gone(player)) { aura(player, now); continue; }
      const was = state.get(player.id);
      state.delete(player.id);
      // it was showing a tick ago and you put the blade away: draw it in after the sword
      if (was && calmEnough(player)) sheatheFx(player, was.stage, STAGES[was.stage], calmEnough);
    } catch (e) { console.warn(e); }
  }
}, 1);
world.afterEvents.playerLeave.subscribe(({ playerId }) => { state.delete(playerId); preview.delete(playerId); });

// darkness eases toward its stage and back to clear after the blade goes away, one fog step at a time
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    try {
      const drawn = state.get(player.id);
      const want = drawn && holding(player) && !isSheathed(player) && !executing.has(player.id) ? GOAL[drawn.stage] : 0;
      const entry = dark.get(player.id) ?? { level: 0, step: 0 };
      entry.level += Math.max(-0.008, Math.min(0.02, want - entry.level)); // rises faster than it clears
      const step = Math.round(entry.level * 12);
      if (step !== entry.step) {
        if (entry.step) player.runCommand(`fog @s remove reality_kuro_${entry.step}`);
        if (step) player.runCommand(`fog @s push reality:kuro_fog_${step} reality_kuro_${step}`);
        entry.step = step;
      }
      if (step || entry.level > 0.001) dark.set(player.id, entry); else dark.delete(player.id);
    } catch {}
  }
}, 1);
world.afterEvents.playerLeave.subscribe(({ playerId }) => dark.delete(playerId));
