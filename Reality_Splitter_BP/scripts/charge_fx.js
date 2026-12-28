// ---------- charge-up effects: the sheathed hold, and further down the drawn blade ----------
import { world, system } from "@minecraft/server";
import { add, rand, flat, UP, particle, shake, charges, busy, acting, holding, lensHeld, releaseLens } from "./config.js";
import { HEAVY_CHARGE } from "./skills.js";
import { emit, fracture, light, sourAt } from "./effects.js";
import { holds, isRending, CHARGE } from "./rend.js";
import { nearestMarked } from "./ties.js";
import { strand } from "./entangle.js";

const DELAY = 5; // a quick tap is still just a draw, so nothing shows yet
const charging = new Map(); // player id -> true once the ready flash has played

const run = (p, command) => { try { p.runCommand(command); } catch {} };

function draw(player, h, held) {
  const dim = player.dimension, feet = player.location, f = flat(player.getViewDirection());
  const side = { x: -f.z, y: 0, z: f.x };
  const guard = add(add(UP(feet, 0.9), f, 0.8), side, -0.3); // the hilt at his hip
  const around = (angle, radius, y) => ({ x: feet.x + Math.cos(angle) * radius, y: feet.y + y, z: feet.z + Math.sin(angle) * radius });
  const sour = sourAt(dim, feet);
  const fx = (name, pos, values = {}) => emit(dim, "reality:" + name, pos, name.startsWith("iai_") ? { sour, ...values } : values);
  const play = (name, pitch, volume) => { try { dim.playSound(name, feet, { pitch, volume }); } catch {} };
  const k = held - DELAY;

  if (held < CHARGE) { // 1: everything is pulled inward
    const p = k / (CHARGE - DELAY);
    if (k === 0) { fx("rend_sigil", UP(feet, 0.08), { size: 2.4, life: 1 }); run(player, "camera @s fov_set 60 0.75 linear"); }
    if (k % 3 === 0) {
      fx("rend_gather", guard, { radius: 3 - p * 1.6, count: 10 + Math.round(p * 14) });
      fx("flurry_swirl", UP(feet, 0.15 + p * 0.5), { size: 2.6 - p * 1.4, spin: 420 + p * 500 });
      fx("iai_flame", UP(feet, 0.2), { count: 2 + Math.round(p * 3) });
      fx("rend_flare", guard, { size: 0.3 + p * 1.3 });
    }
    if (k % 6 === 0) play("mob.warden.heartbeat", 0.7 + p * 0.6, 0.8);
    return;
  }

  if (!charging.get(player.id)) { // 2: the edge wakes, once
    charging.set(player.id, true);
    fx("rend_flare", guard, { size: 4 });
    fx("iai_line", add(UP(feet, 1.3), f, 2.5), { roll: 0, len: 3.5, width: 0.14 });
    fx("iai_ring", UP(feet, 0.9), { size: 2.6, roll: rand(10) });
    fx("rend_wave", UP(feet, 0.12), { size: 4.5 });
    fx("rend_ember", UP(feet, 0.2), { spread: 1.4, count: 20 });
    for (let i = 0; i < 3; i++) fracture(dim, around(i * 2.1 + Math.random(), 2.2, 0.8 + Math.random()), 0.8, rand(90), 5);
    play("reality.click", 1.4, 2);
    play("random.glass", 1.6, 0.7);
    shake(player, 0.18, 0.2);
    run(player, "camera @s fov_set 52 0.12 out_cubic");
  }

  // 3: held still, with time cracking round him and three wisps circling
  if (k % 14 === 0) fx("rend_sigil", UP(feet, 0.08), { size: 2.8, life: 1 });
  if (k % 2 === 0)
    for (let i = 0; i < 3; i++) {
      const pos = around(k * 0.14 + i * 2.09, 1.7, 0.7 + 0.35 * Math.sin(k * 0.12 + i * 2));
      particle(dim, "reality:wisp_core", pos);
      particle(dim, "reality:wisp_trail", pos);
    }
  if (k % 4 === 0) {
    fx("iai_flame", UP(feet, 0.2), { count: 2 });
    fx("iai_line", around(Math.random() * 6.28, 2 + Math.random() * 1.5, 0.5 + Math.random() * 1.8),
      { roll: rand(180), len: 0.5 + Math.random(), width: 0.06 });
    light(dim, player.getHeadLocation(), 6, 8);
  }
  if (k % 11 === 0) fracture(dim, around(Math.random() * 6.28, 2.6, 0.4 + Math.random() * 1.6), 0.6, rand(90), 3);
  if (k % 20 === 0) { // the ground answers each heartbeat
    play("mob.warden.heartbeat", 0.6, 0.7);
    fx("grav_wave", UP(feet, 0.12), { size: 2.8 });
    fx("rend_ember", UP(feet, 0.15), { spread: 1.1, count: 6 });
  }

  // a red thread runs out to whoever Severed Ties would take
  if (h.slot < 3 || k % 4 !== 0) return;
  const target = nearestMarked(dim, feet, 32);
  if (!target) return;
  const to = UP(target.location, 1), d = { x: to.x - guard.x, y: to.y - guard.y, z: to.z - guard.z };
  const length = Math.hypot(d.x, d.y, d.z), shift = (k % 16) / 32;
  strand(dim, guard, to, 0.018);
  for (let s = 0.6 + shift; s < length; s += 1.2) particle(dim, "reality:thread_dot", add(guard, d, s / length));
  fx("rend_sigil", UP(target.location, 0.08), { size: 1.4, life: 0.3 });
  fx("rend_flare", to, { size: 1.2 });
}

// ---------- the drawn charge: power runs into the bare edge, it flashes, then strains to be let go ----------
const BLADE_DELAY = 3; // taps and crouch-taps stay clean

function blade(player, c, held) {
  const dim = player.dimension, feet = player.location;
  const core = UP(feet, 1); // centred on his body, so looking around never drags it
  const around = (angle, radius, y) => ({ x: feet.x + Math.cos(angle) * radius, y: feet.y + y, z: feet.z + Math.sin(angle) * radius });
  const sour = sourAt(dim, feet);
  const fx = (name, pos, values = {}) => emit(dim, "reality:" + name, pos, name.startsWith("iai_") ? { sour, ...values } : values);
  const play = (name, pitch, volume) => { try { dim.playSound(name, feet, { pitch, volume }); } catch {} };
  const lens = (args) => { run(player, "camera @s fov_set " + args); lensHeld.add(player.id); };
  const free = !busy.has(player.id) && !acting.has(player.id); // a skill keeps its own lens
  const k = held - BLADE_DELAY;

  if (k % 3 === 0) particle(dim, "reality:aura", add(feet, { x: rand(1), y: Math.random() * 2, z: rand(1) }));

  if (held < HEAVY_CHARGE) { // 1: a spiral tightens at his feet and sparks rush into him
    const p = k / (HEAVY_CHARGE - BLADE_DELAY);
    if (k === 0) {
      fx("rend_sigil", UP(feet, 0.08), { size: 1.8, life: 0.6 });
      if (free) lens("62 0.35 linear");
    }
    if (k % 2 === 0) {
      fx("rend_gather", core, { radius: 3 - p * 1.6, count: 10 + Math.round(p * 14) });
      fx("flurry_swirl", UP(feet, 0.15 + p * 0.4), { size: 2.6 - p * 1.4, spin: 500 + p * 500 });
      fx("rend_flare", core, { size: 0.3 + p * 1.3 });
      play("reality.click", 0.6 + p * 0.6, 0.35);
    }
    return;
  }

  if (!c.woke) { // 2: ready, once
    c.woke = true;
    fx("rend_flare", core, { size: 4 });
    for (let i = 0; i < 4; i++) fx("iai_line", around(i * 1.57 + 0.4, 2.2, 0.6 + Math.random() * 1.4), { roll: rand(180), len: 1.6 + Math.random(), width: 0.1 });
    fx("iai_ring", UP(feet, 0.9), { size: 2.6, roll: rand(10) });
    fx("rend_wave", UP(feet, 0.12), { size: 4.5 });
    fx("rend_ember", UP(feet, 0.2), { spread: 1.4, count: 20 });
    for (let i = 0; i < 3; i++) fracture(dim, around(i * 2.1 + Math.random(), 2.2, 0.8 + Math.random()), 0.8, rand(90), 5);
    play("reality.click", 1.5, 2);
    play("random.glass", 1.8, 0.5);
    shake(player, 0.14, 0.18);
    if (free) {
      lens("55 0.1 out_cubic");
      system.runTimeout(() => { // the punch eases back while it is held
        if (player.isValid && charges.get(player.id) === c && lensHeld.has(player.id)) lens("60 0.4 out_cubic");
      }, 4);
    }
  }

  // 3: held: the edge crackles and the ground answers each heartbeat
  if (k % 3 === 0) fx("iai_line", around(Math.random() * 6.28, 2 + Math.random() * 1.5, 0.5 + Math.random() * 1.8),
    { roll: rand(180), len: 0.5 + Math.random(), width: 0.06 });
  if (k % 5 === 0) {
    fx("iai_flame", UP(feet, 0.2), { count: 3 });
    fx("rend_gather", core, { radius: 2, count: 8 });
  }
  if (k % 8 === 0) fx("rend_ember", UP(feet, 0.15), { spread: 1.1, count: 6 });
  if (k % 9 === 0) fracture(dim, around(Math.random() * 6.28, 2.6, 0.4 + Math.random() * 1.6), 0.6, rand(90), 3);
  if (held % 12 === 0) {
    play("mob.warden.heartbeat", 0.9, 0.9);
    fx("grav_wave", UP(feet, 0.12), { size: 2.4 });
    fx("rend_sigil", UP(feet, 0.08), { size: 2.1, life: 0.7 });
    fx("rend_flare", core, { size: 1.2 });
  }
}

// one place ends it, however the hold stopped: released, drawn, a skill, a slot change or death
system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const h = holds.get(player.id);
      if (h && h.stopped === undefined && now - h.start >= DELAY) {
        if (!charging.has(player.id)) charging.set(player.id, false);
        draw(player, h, now - h.start);
      } else if (charging.delete(player.id) && !isRending(player)) {
        run(player, "camera @s fov_clear 0.25 out_cubic"); // a scene sets its own lens
      }
      const c = charges.get(player.id);
      if (c && c.stopped === undefined && now - c.start >= BLADE_DELAY && player.selectedSlotIndex === c.slot && holding(player))
        blade(player, c, now - c.start);
      else releaseLens(player);
    } catch (e) { console.warn(e); }
  }
}, 1);
world.afterEvents.playerLeave.subscribe(({ playerId }) => { charging.delete(playerId); lensHeld.delete(playerId); });
