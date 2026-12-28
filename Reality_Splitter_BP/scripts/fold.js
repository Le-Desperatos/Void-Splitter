// ---------- Fold: sheathed, hold use until ready, then hotbar slot 3 ----------
// Space folds every nearby mob round one point; a clone there whirls a full circle, and its sheathe lands it.
import { quip } from "./quips.js";
import { debug } from "./config.js";
import { world, system } from "@minecraft/server";
import { busy, charges, acting, survival, yawOf, add, rand, flat, UP, particle, glass, shake, finisher } from "./config.js";
import { hitbox, sphere, fair } from "./hitbox.js";
import { comboBurst } from "./sword.js";
import { fits } from "./skills.js";
import { emit, ground, fracture, crescent, facing, omen, spawnFx, remove } from "./effects.js";
import { spend, notify, getSanity, sourStage } from "./sanity.js";
import { executing } from "./insanity.js";
import { startCooldown } from "./cooldowns.js";
import { rending, setFoldSkill } from "./rend.js";
import { strand } from "./entangle.js";

const COOLDOWN = 500, RANGE = 14, MAX = 16, DAMAGE = 16;
const PULL = 6, CLONE = 20, PACKED = 23, SPIN = 30, SWEEP = 6, SHEATHE = 39, CLICK = 48, END = 60;
const REACH = 4.5; // radius of the whirl, and of what it cuts
const UNMOVED = new Set(["minecraft:ender_dragon", "minecraft:wither", "minecraft:warden", "reality:primordial"]);
const ready = new Map(); // player id -> tick it can be used again
const run = (p, command) => { try { p.runCommand(command); } catch {} };

function fold(player) {
  const id = player.id, now = system.currentTick, dim = player.dimension, slot = player.selectedSlotIndex;
  if (busy.has(id) || (!debug.has(id) && now < (ready.get(id) ?? 0))) return;
  const dir = flat(player.getViewDirection());
  let point = { ...player.location };
  for (let d = 0.5; d <= 6; d += 0.5) {
    const next = add(player.location, dir, d);
    if (!fits(dim, next, false)) break;
    point = next;
  }
  const prey = [];
  for (const e of dim.getEntities({ location: point, maxDistance: RANGE,
    excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx", "inanimate"] })) {
    try {
      if (prey.length >= MAX || !fair(e, player) || !e.getComponent("minecraft:health")) continue;
      prey.push({ e, from: { ...e.location } });
    } catch {}
  }
  if (!prey.length) return notify(player, "§7Nothing near enough to fold");
  // packed round an empty middle for the clone, left open toward the caster so it can be seen
  prey.forEach((p, i) => {
    const count = i < 8 ? Math.min(8, prey.length) : prey.length - 8, r = i < 8 ? 1.5 : 2.5;
    const a = Math.atan2(dir.z, dir.x) + ((i % 8 + 0.5) / count - 0.5) * Math.PI * 1.5;
    p.to = { x: point.x + Math.cos(a) * r, y: point.y, z: point.z + Math.sin(a) * r };
  });

  ready.set(id, now + COOLDOWN);
  startCooldown(id, "fold", COOLDOWN);
  rending.set(id, now); // counts as a scene: no draws, swings or other skills until it ends
  busy.add(id);
  charges.delete(id);
  acting.delete(id);
  spend(player, "fold");
  if (executing.has(id)) return rending.delete(id);
  quip(player, "fold");

  const core = UP(point, 1.25), sour = survival(player) ? sourStage(getSanity(player)) : 0;
  const fx = (name, pos, values = {}) => emit(dim, "reality:" + name, pos, { sour, ...values });
  const play = (name, pos, pitch = 1, volume = 3) => { try { dim.playSound(name, pos, { pitch, volume }); } catch {} };
  // the one who does the cutting; its blade starts out to its right, a quarter turn on from where it faces
  const ahead = yawOf(dir), start = ((ahead + 90 + 540) % 360) - 180;
  const made = [];
  let clone;
  const tint = (e) => { if (e) { e.setProperty("reality:sour", sour); made.push(e); } return e; };
  const whirl = (size, yaw, height) => tint(spawnFx("reality:spin_slash", dim, UP(point, height), { yaw, size }));
  const move = (p, at) => { try { p.e.clearVelocity(); p.e.tryTeleport(at, { checkForBlocks: true }); } catch {} };
  for (const p of prey) try { p.e.addEffect("slowness", END, { amplifier: 10, showParticles: false }); p.e.addEffect("weakness", END, { amplifier: 10, showParticles: false }); } catch {}
  try { player.addEffect("resistance", END, { amplifier: 4, showParticles: false }); } catch {}

  omen(player, "§5§l空間折畳", "§dFold");
  fx("rend_sigil", UP(point, 0.08), { size: 4, life: 2.2 });
  play("reality.windup", point);
  run(player, "camera @s fov_set 62 0.9 in_out_sine");

  let age = 0;
  const loop = system.runInterval(() => {
    age++;
    const mine = rending.get(id) === now;
    if (!mine || !player.isValid || executing.has(id) || player.dimension.id !== dim.id || age >= END) {
      system.clearRun(loop);
      made.forEach(remove);
      for (const p of prey) try { p.e.removeEffect("slowness"); p.e.removeEffect("weakness"); } catch {}
      if (!mine) return; // died or left: rend.js has already let go
      rending.delete(id);
      if (executing.has(id)) return;
      busy.delete(id);
      if (player.isValid) run(player, "camera @s fov_clear 0.4 out_cubic");
      return;
    }
    try {
      if (player.selectedSlotIndex !== slot) player.selectedSlotIndex = slot;
      // 1: threads reach out to every mob, then space creases and drags them in
      if (age < PACKED && age % 3 === 1) {
        for (const p of prey) if (p.e.isValid) strand(dim, core, UP(p.e.location, 0.9), 0.03);
        fx("rend_gather", core, { radius: 3.5 - age * 0.12, count: 18 });
        fx("flurry_swirl", UP(point, 0.2), { size: 3.5 - age * 0.1, spin: 500 + age * 30 });
      }
      if (age >= PULL && age < PACKED) {
        const k = Math.pow((age - PULL + 1) / (PACKED - PULL), 2);
        for (const p of prey) {
          if (UNMOVED.has(p.e.typeId)) continue;
          move(p, { x: p.from.x + (p.to.x - p.from.x) * k, y: p.from.y + (p.to.y - p.from.y) * k, z: p.from.z + (p.to.z - p.from.z) * k });
          if (age % 2 === 0 && p.e.isValid) particle(dim, "reality:glitch", UP(p.e.location, 0.8));
        }
      }
      // held where they were put until the cut lands
      if (age >= PACKED && age < CLICK && age % 2 === 0) for (const p of prey) if (!UNMOVED.has(p.e.typeId)) move(p, p.to);
      if (age === PACKED) { particle(dim, "reality:implode", core); fracture(dim, core, 1.6, rand(90), 10); glass(dim, point, 0.6, 1); shake(player, 0.3, 0.25); }
      // 2: a clone glitches into the middle of them, hand on its hilt
      if (age === CLONE) {
        clone = tint(spawnFx("reality:echo", dim, point, { yaw: ahead, pose: 12, life: (CLICK - CLONE) / 20 / 0.66 }));
        particle(dim, "reality:glitch", UP(point, 1));
        play("reality.ready", point, 1.2);
      }
      // 3: one full turn, flat, through all of them
      if (age === SPIN) {
        if (clone?.isValid) clone.setProperty("reality:pose", 13);
        whirl(REACH, start, 1.25);
        fx("rend_wave", UP(point, 0.12), { size: 9 });
        play("reality.draw", point);
        play("reality.slash", core, 0.6, 4);
        run(player, "camera @s fov_set 88 0.1 out_cubic");
        shake(player, 0.4, 0.2);
      }
      if (age === SPIN + 2) { // its echo a beat behind, tighter and higher
        const e = whirl(REACH * 0.62, ((start + 360) % 360) - 180, 1.65);
        if (e) play("reality.slash", core, 1.15);
      }
      if (age >= SPIN && age < SPIN + SWEEP) for (const step of [0.5, 1]) { // sparks ride the blade's edge
        const t = (age - SPIN + step) / SWEEP, yaw = (start + 360 * (1 - (1 - t) ** 2)) * Math.PI / 180;
        const at = { x: core.x - Math.sin(yaw) * REACH, y: core.y, z: core.z + Math.cos(yaw) * REACH };
        fx("rend_streak", at, { dx: -Math.cos(yaw), dy: 0, dz: -Math.sin(yaw), len: 2 });
        fx("rend_glass", at, { spread: 0.25, power: 1.6, count: 5 });
      }
      if (age === SPIN + 5) run(player, "camera @s fov_set 58 0.3 out_cubic");
      // 4: the clone sheathes while the ring hangs in the air
      if (age === SHEATHE) {
        if (clone?.isValid) clone.setProperty("reality:pose", 12);
        play("reality.sheathe_finish", point);
      }
      if (age === CLICK) {
        for (const e of made) if (e !== clone && e.isValid) e.setProperty("reality:out", 1);
        particle(dim, "reality:glitch", UP(point, 1));
        const struck = hitbox(player, dim, sphere(core, REACH), DAMAGE, new Set());
        for (const { e } of struck) {
          try {
            const dx = e.location.x - point.x, dz = e.location.z - point.z, l = Math.hypot(dx, dz) || 1;
            if (!UNMOVED.has(e.typeId)) e.applyKnockback({ x: dx / l * 1.4, z: dz / l * 1.4 }, 0.45);
          } catch {}
        }
        for (const roll of [40, -40]) crescent(dim, core, { ...facing(player.getHeadLocation(), core), roll, size: 7, variant: 3 }, 8);
        fracture(dim, core, 4.5, rand(90), 30);
        fx("rend_glass", core, { spread: 1.8, power: 3, count: 36 });
        fx("rend_flare", core, { size: 12 });
        fx("rend_wave", UP(point, 0.12), { size: 8 });
        fx("tear_debris", UP(ground(dim, core), 0.1));
        comboBurst(dim, core);
        finisher(dim, core, 0.9);
        play("reality.break", core, 1);
        play("reality.land", player.location, 1, 2);
        shake(player, 1, 0.45);
      }
    } catch (e) { console.warn(e); }
  }, 1);
}
setFoldSkill(fold);
world.afterEvents.playerLeave.subscribe(({ playerId }) => ready.delete(playerId));
