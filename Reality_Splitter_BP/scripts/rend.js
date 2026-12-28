// ---------- Rend Space: sheathe, hold use until ready, then hotbar slot 2 ----------
// Timed to the voice (sounds/reality/voice/rend_full.ogg): the first line over the stillness,
// the shout on the draw, the last line while the screen is cut apart. 20 ticks = 1 s.
import { sceneLine } from "./quips.js";
import { debug } from "./config.js";
import { voice } from "./voice.js";
import { startCooldown, clearCooldown } from "./cooldowns.js";
import { world, system } from "@minecraft/server";
import { BASE, SHEATHED, busy, charges, acting, sheathedAt, hushed, add, rand, flat, yawOf, particle, glass, shake, finisher, inventory } from "./config.js";
import { setSword, draw, comboBurst } from "./sword.js";
import { fits } from "./skills.js";
import { echo } from "./combat_fx.js";
import { addSlash, shatter, fracture, voidfall, flashScreen, omen, crescent, facing, lightning, emit, CUT_ANGLES } from "./effects.js";
import { hitbox, lane } from "./hitbox.js";
import { spend, notify, setCutsceneHud, clearHudNow } from "./sanity.js";
import { executing } from "./insanity.js";
import { breakSeal } from "./seals.js";

export const CHARGE = 20, GRACE = 20, COOLDOWN = 400, DASH = 16, LENGTH = 180;
const DRAW = 62, NOTO = 110, CLICK = 128; // the draw, the sheathe, the click that lands everything
const CUTS = [95, 102, 104, 111, 116, 121]; // one cut across the screen for each beat of the last line
export const holds = new Map();   // player id -> the sheathed use being held
export const rending = new Map(); // player id -> stamp of the Rend Space in progress
const ready = new Map();   // player id -> tick it can be used again

const slotType = (p) => inventory(p)?.getItem(p.selectedSlotIndex)?.typeId;
let slotSkill; // sheathed skill 1, registered by ties.js
export const setSlotSkill = (fn) => { slotSkill = fn; };
let foldSkill; // sheathed skill 3, registered by fold.js
export const setFoldSkill = (fn) => { foldSkill = fn; };
export const isRending = (p) => rending.has(p.id);
export function startHold(player) {
  if (busy.has(player.id)) return;
  holds.set(player.id, { start: system.currentTick, slot: player.selectedSlotIndex });
}
// a short press still just draws, as before
export function stopHold(player) {
  const h = holds.get(player.id);
  if (!h) return false;
  h.stopped = system.currentTick;
  if (h.stopped - h.start < CHARGE) { holds.delete(player.id); if (slotType(player) === SHEATHED) draw(player); }
  return true;
}
export function tryRend(player) {
  const h = holds.get(player.id), now = system.currentTick;
  if (!h) return false;
  holds.delete(player.id);
  if (h.slot !== player.selectedSlotIndex || busy.has(player.id)) return false;
  if ((h.stopped ?? now) - h.start < CHARGE) return false;
  if (!debug.has(player.id) && now < (ready.get(player.id) ?? 0)) return false; // its icon shows the wait
  rendSpace(player);
  return true;
}
export function tickHold(player, tick) {
  const h = holds.get(player.id);
  if (!h) return;
  // ready, then a hotbar key: 1 = Severed Ties, 2 = Rend Space, 3 = Fold
  const key = player.selectedSlotIndex;
  if (key < 3 && h.slot >= 3 && (h.stopped ?? tick) - h.start >= CHARGE &&
      (h.stopped === undefined || tick - h.stopped <= 3)) {
    player.selectedSlotIndex = h.slot;
    if (key === 1) return tryRend(player);
    holds.delete(player.id);
    (key === 2 ? foldSkill : slotSkill)?.(player);
    return;
  }
  if (h.slot !== player.selectedSlotIndex || slotType(player) !== SHEATHED) return holds.delete(player.id);
  if (h.stopped !== undefined) {
    // some devices ignore attack while use is held, so there is a moment to attack after letting go
    if (tick - h.stopped > GRACE) { holds.delete(player.id); draw(player); }
    return;
  }
  if (tick % 3) return;
  const charged = tick - h.start >= CHARGE;
  notify(player, charged ? (h.slot >= 3 ? "§5§lReady: 1 = Severed Ties, 2 = Rend Space, 3 = Fold" : "§7Move the sword to slot 4-9") : `§d${"||".repeat(Math.floor((tick - h.start) / 4))}§8${"||".repeat(5 - Math.floor((tick - h.start) / 4))}`);
}
export function dropHold(id) { holds.delete(id); rending.delete(id); ready.delete(id); clearCooldown(id, "rend"); }

// ---------- the Rend Space cutscene ----------
const SCENE_FLAG = "reality:rend_scene"; // set while camera, input and HUD are taken over
const run = (p, command) => { try { p.runCommand(command); } catch {} };
export function takeControl(player) {
  player.setDynamicProperty(SCENE_FLAG, true);
  run(player, "inputpermission set @s movement disabled");
  run(player, "inputpermission set @s camera disabled");
  run(player, "hud @s hide all");
  setCutsceneHud(player, "§0§0RCLEAR");
}
export function giveControl(player) {
  run(player, "fog @s remove reality_grey");
  run(player, "fog @s remove reality_ult");
  player.setDynamicProperty(SCENE_FLAG, undefined);
  run(player, "camera @s clear");
  run(player, "camera @s fov_clear");
  run(player, "inputpermission set @s movement enabled");
  run(player, "inputpermission set @s camera enabled");
  run(player, "hud @s reset all");
  clearHudNow(player);
}
// pull the camera in front of any wall instead of letting it sink into the block
export function clearSpot(dim, look, spot) {
  const d = { x: spot.x - look.x, y: spot.y - look.y, z: spot.z - look.z };
  const far = Math.hypot(d.x, d.y, d.z) || 1, dir = { x: d.x / far, y: d.y / far, z: d.z / far };
  try {
    const hit = dim.getBlockFromRay(look, dir, { maxDistance: far });
    if (hit) {
      const at = add(hit.block.location, hit.faceLocation);
      return add(look, dir, Math.max(0.8, Math.hypot(at.x - look.x, at.y - look.y, at.z - look.z) - 0.4));
    }
  } catch {}
  return spot;
}
export function view(player, spot, look, seconds) {
  const n = (v) => `${v.x.toFixed(2)} ${v.y.toFixed(2)} ${v.z.toFixed(2)}`;
  const ease = seconds ? `ease ${seconds} in_out_sine ` : "";
  const at = clearSpot(player.dimension, look, spot);
  run(player, `camera @s set minecraft:free ${ease}pos ${n(at)} facing ${n(look)}`);
  return at;
}

// lens zoom: instant, or eased over some seconds
export const lens = (p, fov, seconds) => run(p, `camera @s fov_set ${fov}${seconds ? ` ${seconds} out_cubic` : ""}`);
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return { dx: x / l, dy: y / l, dz: z / l }; };

function rendSpace(player) {
  const id = player.id, stamp = system.currentTick, slot = player.selectedSlotIndex, dim = player.dimension;
  rending.set(id, stamp);
  ready.set(id, stamp + COOLDOWN);
  startCooldown(id, "rend", COOLDOWN);
  busy.add(id);
  charges.delete(id);
  acting.delete(id); // a finishing skill must not swap the sword mid-scene
  spend(player, "rend");
  if (executing.has(id)) return rending.delete(id); // that cost broke the mind: the execution owns the scene
  breakSeal(player, "rend");

  const dir = flat(player.getViewDirection()), side = { x: -dir.z, y: 0, z: dir.x };
  // a point f blocks ahead of p, r to the side, h up
  const rel = (p, f, r, h) => ({ x: p.x + dir.x * f + side.x * r, y: p.y + h, z: p.z + dir.z * f + side.z * r });
  let from, to;
  const plan = () => {
    from = { ...player.location };
    to = from;
    for (let i = 0; i < DASH * 2; i++) {
      const next = add(to, dir, 0.5);
      if (!fits(dim, next, false)) break;
      to = next;
    }
  };
  const point = (k) => add({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k },
    { x: 0, y: 1.3, z: 0 });
  const along = (fn) => { for (let k = 0; k <= 5; k++) fn(point(k / 5), k); };
  const play = (name, pos, pitch = 1, volume = 3) => { try { dim.playSound(name, pos, { pitch, volume }); } catch {} };
  const fx = (name, pos, values = {}) => emit(dim, "reality:rend_" + name, pos, values);
  const low = (pos) => add(pos, { x: 0, y: -1.2, z: 0 }); // from blade height down to the floor
  const heading = () => {
    const x = to.x - from.x, z = to.z - from.z;
    return Math.hypot(x, z) > 0.5 ? unit(x, to.y - from.y, z) : unit(side.x, 0, side.z);
  };

  plan();
  takeControl(player);
  hushed.set(id, stamp + LENGTH); // insanity titles wait their turn
  try { player.addEffect("resistance", LENGTH + 20, { amplifier: 4, showParticles: false }); } catch {}
  // everything in the path is held still until the cut lands, and remembered for the phantoms
  const prey = new Map();
  along((pos) => {
    try {
      for (const e of dim.getEntities({ location: pos, maxDistance: 5,
        excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx"] })) {
        e.addEffect("slowness", LENGTH, { amplifier: 10, showParticles: false });
        prey.set(e.id, { e, last: { ...e.location } });
      }
    } catch {}
  });
  const targets = [...prey.values()].slice(0, 8);
  // where a phantom strikes: a held mob (or where it fell), else somewhere along the path
  const mark = (i) => {
    const t = targets[i % targets.length];
    if (!t) return low(point((i * 0.41 + 0.15) % 1));
    try { if (t.e.isValid) t.last = { ...t.e.location }; } catch {}
    return t.last;
  };

  voice(player, "rend");
  omen(player, "§5§l空間断裂", "§dRend Space");
  voidfall(player, LENGTH - 10);

  let age = 0, loop, eye = from, sideShot = 1, wide = 8;
  const cutaway = (spot, look) => { eye = view(player, spot, look); }; // hard cut
  const glide = (spot, look, seconds) => { eye = view(player, spot, look, seconds); };
  const hud = (code) => setCutsceneHud(player, `§0§0REND:${code}`);

  // what lies over the screen, tick by tick
  const screen = new Map([[1, "c"], [44, "g"], [DRAW + 9, "c"], [CLICK + 15, "c"]]);
  for (let i = 0; i < 6; i++) screen.set(DRAW + Math.floor(i * 1.5), `d${i}`);
  CUTS.forEach((t, i) => screen.set(t, `${i + 1}`));
  for (let i = 0; i < 10; i++) screen.set(CLICK + Math.floor(i * 1.5), `s${i}`);

  // a violet copy of the swordsman steps in from around the mark and cuts through it
  const phantom = (i, at, reach = 2.2, ticks = 14) => {
    const a = i * 2.4, o = { x: Math.cos(a), y: 0, z: Math.sin(a) };
    const y = at.y + (i % 3 === 2 ? 1.5 : 0); // some come from above
    echo(dim, { x: at.x + o.x * reach, y, z: at.z + o.z * reach }, yawOf({ x: -o.x, z: -o.z }), (i * 5) % 12, ticks);
  };
  const slash = (i, at) => {
    const chest = add(at, { x: 0, y: 1.2, z: 0 }), look = facing(eye, chest);
    crescent(dim, chest, { ...look, roll: CUT_ANGLES[i % CUT_ANGLES.length], size: 3.4, variant: 3 }, 9);
    fx("cross", chest, { size: 1.6 + Math.random() });
    fx("glass", chest, { spread: 0.3, power: 1.2, count: 6 });
    play("reality.slash", chest, 0.85 + (i % 6) * 0.03, 2);
  };

  const BEATS = {
    // 1: low and close on the sheathed blade, two rings turning on the floor
    1() {
      cutaway(rel(from, 2.6, 1.5, 0.4), rel(from, 0, 0, 0.9));
      lens(player, 60);
      fx("halo", rel(from, 0, 0, 0.1), { size: 3.2, life: 2.3, spin: 80 });
      fx("halo", rel(from, 0, 0, 0.16), { size: 1.9, life: 2.3, spin: -150 });
    },
    2() { glide(rel(from, 1.5, 0.8, 0.6), rel(from, 0, 0, 0.9), 1.2); lens(player, 44, 1.2); },
    22() { play("reality.rend_in", from); },
    // 2: tight on the face
    28() {
      cutaway(rel(from, 1.3, -1.2, 1.55), rel(from, 0, 0, 1.5));
      lens(player, 50);
      play("mob.warden.heartbeat", from, 0.7);
    },
    29() { glide(rel(from, 0.9, -0.9, 1.55), rel(from, 0, 0, 1.5), 0.7); },
    // 3: the world drains to grey; a wide side view so the draw crosses the whole frame
    44() {
      plan();
      const mid = point(0.5);
      wide = Math.max(6, Math.hypot(to.x - from.x, to.z - from.z) * 0.6 + 3);
      const room = (s) => { const c = clearSpot(dim, mid, rel(mid, 0, s * wide, 0.8)); return Math.hypot(c.x - mid.x, c.z - mid.z); };
      sideShot = room(1) >= room(-1) ? 1 : -1;
      cutaway(rel(mid, 0, sideShot * wide, 0.8), mid);
      lens(player, 70);
      play("mob.warden.heartbeat", from, 0.6);
    },
    45() { glide(rel(point(0.5), 0, sideShot * wide * 0.82, 0.6), point(0.5), 0.8); },
    48() { fx("flare", rel(from, 0.4, 0, 1.1), { size: 1.6 }); },
    54() { fx("flare", rel(from, 0.4, 0, 1.1), { size: 3 }); },
    59() { fx("flare", rel(from, 0.4, 0, 1.1), { size: 5 }); },
    60() { play("reality.rend_out", to); },
    // 4: the draw: cross the distance in one step
    [DRAW]() {
      setSword(player, slot, BASE);
      try { player.playAnimation("animation.reality.unsheathe"); } catch {}
      player.teleport(to, { keepVelocity: false, facingLocation: rel(to, 8, 0, 1.6) });
      shake(player, 1.1, 0.5);
      along((pos) => {
        addSlash(player, pos, { roll: 8, size: 6 }, dir, true);
        fx("streak", pos, heading());
      });
      hitbox(player, dim, lane(point(0), point(1), 3, 2.5, 2), 5, new Set());
      // the cut stays open behind him
      const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      fx("rift", point(0.5), { ...heading(), len: length / 2 + 2, width: 1.3, life: (CLICK - DRAW) / 20 });
      fx("flare", point(0.5), { size: 11 });
      crescent(dim, point(0.5), { ...facing(eye, point(0.5)), roll: 8, size: 9, variant: 3 }, 16);
      fx("wave", low(point(0)), { size: 5 });
      fx("wave", low(point(1)), { size: 5 });
      lens(player, 95);
    },
    [DRAW + 1]() { lens(player, 70, 0.5); },
    // 5: the phantoms: looking down the path, then from above, then back from the far end
    72() { cutaway(rel(from, -2, 1.4, 2.2), point(0.6)); lens(player, 80); },
    80() { cutaway(rel(point(0.5), -2.5, sideShot * 6, 4), point(0.5)); lens(player, 70); },
    81() { glide(rel(point(0.5), 2.5, sideShot * 6, 3.5), point(0.5), 0.45); },
    88() { cutaway(rel(to, 3.5, -2.2, 0.5), point(0.45)); lens(player, 85); },
    // 6: close on him as the last line starts
    94() {
      cutaway(rel(to, 2.4, 0.6, 1.2), rel(to, 0, 0, 1.3));
      lens(player, 55);
    },
    // high and wide while the screen begins to split
    102() { cutaway(rel(to, 4, 3.5, 3), point(0.5)); lens(player, 80); },
    103() { glide(rel(to, 7, 5, 4.5), point(0.5), 0.35); },
    // 7: the blade goes home
    109() {
      cutaway(rel(to, 2.2, -1.2, 1.3), rel(to, 0, 0, 1.2));
      lens(player, 50);
      fx("petal", rel(to, 0, 0, 2.4), { spread: 2.5, count: 36 });
    },
    [NOTO]() {
      sheathedAt.set(id, system.currentTick);
      setSword(player, slot, SHEATHED);
      try { player.playAnimation("animation.reality.noto"); } catch {}
      play("reality.sheathe_finish", to);
    },
    111() { glide(rel(to, 1.5, -0.8, 1.2), rel(to, 0, 0, 1.2), 0.85); },
    // 8: click. the screen breaks and every cut lands at once
    [CLICK]() {
      const mid = point(0.5);
      hitbox(player, dim, lane(point(0), point(1), 5, 4, 5), 8, new Set());
      cutaway(rel(to, 8, 5, 6), mid);
      lens(player, 100);
      play("reality.land", to);
      shatter(player, true, false); // the frozen cuts land; no black fade over the breaking screen
      along((pos, k) => {
        fracture(dim, pos, 3.5, rand(90), 20);
        fx("glass", pos, { spread: 1.5, power: 2.2, count: 16 });
        fx("pillar", add(low(pos), { x: 0, y: 6, z: 0 }), { width: 0.8, height: 6 });
        if (k % 2) fx("wave", low(pos), { size: 8 });
        if (k) lightning(dim, point((k - 1) / 5), pos);
        lightning(dim, pos, add(pos, { x: rand(3), y: 6, z: rand(3) }));
        phantom(k * 2 + 1, low(pos), 2.8, 22); // the afterimages all arrive together
      });
      const look = facing(eye, mid);
      crescent(dim, mid, { ...look, roll: 45, size: 11, variant: 3 }, 26);
      crescent(dim, mid, { ...look, roll: -45, size: 11, variant: 3 }, 26);
      const centre = add(mid, { x: 0, y: 2.5, z: 0 });
      for (const s of [1, -1]) fx("rift", centre, { ...unit(side.x * s, 1, side.z * s), len: 7, width: 1.2, life: 1.5 });
      fx("flare", mid, { size: 16 });
      shake(player, 1.6, 0.9);
      play("reality.break", mid, 0.9);
      omen(player, "§5§l斬", "§dSpace gives way.");
    },
    [CLICK + 1]() { lens(player, 75, 0.6); glide(rel(to, 9, 6, 7), point(0.5), 1.5); },
    // the wound folds shut and takes what is left
    [CLICK + 12]() {
      hitbox(player, dim, lane(point(0), point(1), 5.5, 4, 5), 6, new Set());
      along((pos, k) => {
        comboBurst(dim, pos);
        fx("glass", pos, { spread: 0.5, power: 3, count: 12 });
        fx("ember", low(pos), { spread: 2.5, count: 16 });
        if (k % 2 === 0) fx("wave", low(pos), { size: 7 });
      });
      fx("flare", point(0.5), { size: 18 });
      fx("petal", add(point(0.5), { x: 0, y: 2, z: 0 }), { spread: 4, count: 45 });
      finisher(dim, point(0.5), 0.8);
      play("reality.rend_final", point(0.5));
      shake(player, 1, 0.5);
    },
    // 9: settle back behind the shoulder
    152() { glide(rel(to, -3, 0.8, 2.2), rel(to, 4, 0, 1.4), 1); lens(player, 70, 1); },
    168() { setCutsceneHud(player, "§0§0RCLEAR"); },
  };

  const stop = () => {
    system.clearRun(loop);
    if (rending.get(id) !== stamp) return;
    rending.delete(id);
    hushed.delete(id);
    if (executing.has(id)) return; // the execution has taken camera and controls
    busy.delete(id);
    if (player.isValid) giveControl(player);
  };

  loop = system.runInterval(() => {
    age++;
    if (rending.get(id) !== stamp) return system.clearRun(loop); // died or left
    if (!player.isValid || executing.has(id) || player.dimension.id !== dim.id || age >= LENGTH) return stop();
    try {
      if (player.selectedSlotIndex !== slot) player.selectedSlotIndex = slot; // the scene can't be scrolled away
      sceneLine(player, "rend", age);
      if (screen.has(age)) hud(screen.get(age));
      // gathering: violet flame climbs off him while space leans inward
      if (age < 44 && age % 4 === 0) fx("gather", add(from, { x: 0, y: 1, z: 0 }), { radius: 2.8, count: 14 });
      if (age < 44 && age % 6 === 4) {
        particle(dim, "reality:implode", add(from, { x: 0, y: 1, z: 0 }));
        shake(player, 0.05 + age * 0.003, 0.3);
      }
      if (age < DRAW && age % 3 === 0) fx("aura", rel(from, 0, 0, 0.1));
      if (age > DRAW && age < CLICK && age % 3 === 0) fx("aura", rel(to, 0, 0, 0.1));
      // the swarm: a phantom steps in every 3 ticks, its cut lands 2 ticks later
      if (age >= 66 && age <= 93 && age % 3 === 0) {
        const i = (age - 66) / 3, at = mark(i);
        phantom(i, at);
        system.runTimeout(() => {
          if (rending.get(id) !== stamp) return;
          slash(i, at);
          shake(player, 0.25, 0.2);
        }, 2);
      }
      // each cut on the screen has its twin in the world, hanging there until the click
      const cut = CUTS.indexOf(age);
      if (cut >= 0) {
        const at = add(point((cut * 0.37 + 0.2) % 1), { x: rand(1.5), y: rand(1) + 0.8, z: rand(1.5) });
        const turn = cut * 1.9;
        fx("rift", at, { ...unit(side.x * Math.cos(turn) + dir.x * 0.3, Math.sin(turn), side.z * Math.cos(turn) + dir.z * 0.3),
          len: 6, width: 0.4, life: (CLICK - age) / 20 + 0.1 });
        fx("cross", at, { size: 2.5 });
        glass(dim, at, 0.7 + cut * 0.12, 0.6);
        shake(player, 0.25 + cut * 0.07, 0.25);
      }
      // afterwards, what is left of the space drifts down
      if (age > CLICK + 16 && age % 5 === 0) {
        const at = point(Math.random());
        fx("petal", add(at, { x: 0, y: 2, z: 0 }), { spread: 3, count: 10 });
        fx("ember", low(at), { spread: 2, count: 6 });
      }
      BEATS[age]?.();
    } catch (e) { console.warn(e); }
  }, 1);
}

// left or reloaded mid-scene: hand camera, controls and HUD back
function recover(player) {
  if (player.getDynamicProperty(SCENE_FLAG) && !rending.has(player.id)) giveControl(player);
}
world.afterEvents.playerSpawn.subscribe(({ player }) => { try { recover(player); } catch {} });
system.run(() => { for (const p of world.getAllPlayers()) try { recover(p); } catch {} });

world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try {
    if (deadEntity.typeId !== "minecraft:player") return;
    holds.delete(deadEntity.id);
    if (rending.delete(deadEntity.id)) { busy.delete(deadEntity.id); hushed.delete(deadEntity.id); giveControl(deadEntity); }
  } catch {}
});
