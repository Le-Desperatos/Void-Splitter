// ---------- Severed Ties: sheathed, hold use until ready, then hotbar slot 1 ----------
// Hunts the nearest Entangled mob. If it dies mid-scene the swordsman moves to the next one.
import { sceneLine } from "./quips.js";
import { debug } from "./config.js";
import { world, system } from "@minecraft/server";
import { BASE, SHEATHED, busy, charges, acting, sheathedAt, hushed, add, rand, flat, UP, yawOf, particle, sfx, glass, shake, finisher } from "./config.js";
import { hitbox, lane } from "./hitbox.js";
import { setSword, comboBurst } from "./sword.js";
import { fits } from "./skills.js";
import { hurt, emit, ground, flashScreen, omen, fracture, addSlash, shatter, lightning, crescent, facing, sourAt } from "./effects.js";
import { spend, notify, setCutsceneHud } from "./sanity.js";
import { executing } from "./insanity.js";
import { echo, wisps, startWisps, addWisp, releaseWisps } from "./combat_fx.js";
import { voice } from "./voice.js";
import { startCooldown } from "./cooldowns.js";
import { marks, quiet, alive, cutTies } from "./entangle.js";
import { rending, setSlotSkill, takeControl, giveControl, view, lens, clearSpot } from "./rend.js";

const LENGTH = 240, COOLDOWN = 600, RANGE = 32, NEXT_RANGE = 24;
const LAST_HIT = 178; // no point moving on after the last cut
const CLONE_HITS = [32, 43, 54, 65, 76, 87]; // a mob can only be hurt every half second
const ANGLES = [20, -35, 65, -70, 8, -15];
const ready = new Map(); // player id -> tick it can be used again

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const run = (p, command) => { try { p.runCommand(command); } catch {} };

export function nearestMarked(dim, from, range) {
  let best, near = range;
  for (const m of marks.values()) {
    try {
      if (system.currentTick >= m.until || !alive(m.e) || m.e.dimension.id !== dim.id) continue;
      const d = gap(m.e.location, from);
      if (d <= near) { best = m.e; near = d; }
    } catch {}
  }
  return best;
}

// open ground a few blocks from the target, on the swordsman's side of it if possible
function stanceSpot(dim, at, from) {
  const base = Math.atan2(from.z - at.z, from.x - at.x);
  for (const reach of [6, 5, 4, 3, 2])
    for (const turn of [0, 35, -35, 70, -70, 110, -110, 180]) {
      const a = base + turn * Math.PI / 180;
      const spot = { x: at.x + Math.cos(a) * reach, y: at.y, z: at.z + Math.sin(a) * reach };
      const floor = ground(dim, UP(spot, 1.5));
      if (floor.y !== spot.y + 1.5 && Math.abs(floor.y - spot.y) <= 2.5 && fits(dim, floor, false)) return floor;
    }
}

export function severTies(player) {
  const id = player.id, now = system.currentTick, dim = player.dimension;
  if (busy.has(id)) return false;
  if (!debug.has(id) && now < (ready.get(id) ?? 0)) return false; // its icon shows the wait
  let target = nearestMarked(dim, player.location, RANGE);
  if (!target) { notify(player, "§7Nothing Entangled is nearby"); return false; }

  const slot = player.selectedSlotIndex, stamp = now;
  ready.set(id, stamp + COOLDOWN);
  startCooldown(id, "ties", COOLDOWN);
  rending.set(id, stamp); // counts as a cutscene everywhere Rend Space does
  busy.add(id);
  charges.delete(id);
  acting.delete(id);
  spend(player, "ties");
  // the skill uses the ties up: hold every one in reach so none fades mid-scene, then cut them all
  const bound = new Set();
  const claim = (mobId) => {
    const m = marks.get(mobId);
    if (!m || system.currentTick >= m.until) return;
    m.until = Math.max(m.until, now + LENGTH);
    bound.add(mobId);
  };
  for (const [mobId, m] of marks) {
    try { if (alive(m.e) && m.e.dimension.id === dim.id && gap(m.e.location, player.location) <= RANGE) claim(mobId); } catch {}
  }
  if (executing.has(id)) { rending.delete(id); cutTies(bound); return true; }

  let focus = { ...target.location }, home = focus;
  let stand = { ...player.location }, dir, side, turn = 1;
  const rel = (p, f, r, h) => ({ x: p.x + dir.x * f + side.x * r * turn, y: p.y + h, z: p.z + dir.z * f + side.z * r * turn });
  const between = (k, h = 1.1) => ({ x: stand.x + (focus.x - stand.x) * k, y: stand.y + (focus.y - stand.y) * k + h, z: stand.z + (focus.z - stand.z) * k });
  const fx = (name, pos, values = {}) =>
    emit(dim, "reality:" + name, pos, name.startsWith("iai_") ? { sour: sourAt(dim, stand), ...values } : values);
  const play = (name, pos, pitch = 1, volume = 3) => { try { dim.playSound(name, pos, { pitch, volume }); } catch {} };
  const hold = (e) => {
    try {
      e.addEffect("slowness", LENGTH, { amplifier: 10, showParticles: false });
      e.addEffect("weakness", LENGTH, { amplifier: 10, showParticles: false });
    } catch {}
  };
  // step up to the current target and face it
  const approach = () => {
    stand = stanceSpot(dim, focus, player.location) ?? { ...player.location };
    dir = flat({ x: focus.x - stand.x, z: focus.z - stand.z });
    side = { x: -dir.z, y: 0, z: dir.x };
    // film from whichever side has more room
    const mid = between(0.5);
    const room = (s) => gap(clearSpot(dim, mid, { x: mid.x + side.x * 9 * s, y: mid.y + 1, z: mid.z + side.z * 9 * s }), mid);
    turn = room(1) >= room(-1) ? 1 : -1;
    player.teleport(stand, { keepVelocity: false, facingLocation: UP(focus, 1) });
  };

  // every shot is a function, so it can be framed again after a jump to the next target
  let shot = () => {};
  const cut = (spot, look) => { shot = () => view(player, spot(), look()); shot(); };
  const glide = (spot, look, seconds) => { view(player, spot(), look(), seconds); shot = () => view(player, spot(), look()); };
  const wide = () => cut(() => rel(between(0.5, 0), 0, Math.max(7, gap(stand, focus) * 0.9 + 3), 2.4), () => between(0.5));

  const aura = (bars) => {
    fx("iai_flame", UP(stand, 0.2), { count: 5 });
    particle(dim, "reality:aura", add(UP(stand, 1), { x: rand(0.6), y: rand(0.8), z: rand(0.6) }));
    if (bars) fx("tangle_bar", UP(stand, 1), { h: 0.9, count: 6 });
  };
  const slashLine = (pos, roll, len, width = 0.16) => fx("iai_line", pos, { roll, len, width });
  // a cut that flies outward, stops dead and hangs there until the blade goes home
  const freeze = (pos, out, roll, size, variant) => addSlash(player, add(pos, out, -2.2),
    { yaw: Math.atan2(-out.x, out.z) * 180 / Math.PI, pitch: -Math.asin(out.y) * 180 / Math.PI, roll, size, variant }, out, true);
  const outward = (angle, rise = 0) => {
    const level = Math.sqrt(1 - rise * rise);
    return { x: Math.cos(angle) * level, y: rise, z: Math.sin(angle) * level };
  };
  const scar = (pos, size) => {
    const floor = ground(dim, pos);
    if (floor !== pos) fx("heavy_scar", UP(floor, -0.04), { size, rot: Math.atan2(dir.z, dir.x) * 180 / Math.PI + rand(40) });
  };
  const gather = (pos, radius, count) => fx("rend_gather", pos, { radius, count });
  const strike = (pos, radius, damage, done = new Set()) => { hurt(player, dim, pos, radius, damage, done); return done; };
  const clone = (angle, reach, pose) => {
    const at = { x: focus.x + Math.cos(angle) * reach, y: focus.y, z: focus.z + Math.sin(angle) * reach };
    echo(dim, at, yawOf(flat({ x: focus.x - at.x, z: focus.z - at.z })), pose, 14);
    particle(dim, "reality:glitch", UP(at, 1));
  };
  const assault = (i) => {
    const mid = UP(focus, 1), a = i * 2.4;
    clone(a, 2.3, i % 4);
    fx("iai_ring", mid, { size: 2.4 + i * 0.2, roll: ANGLES[i] });
    slashLine(mid, ANGLES[i] + 55, 4.5);
    if (i % 2) slashLine(mid, ANGLES[i] - 45, 3.5);
    fx("rend_flare", mid, { size: 3 });
    fx("rend_glass", mid, { spread: 0.4, power: 1.5, count: 8 });
    sfx(dim, mid, 0.7 + i * 0.06);
    const out = outward(a + 2);
    freeze(add(mid, out, 1.4), out, ANGLES[i], 2.4 + i * 0.15, i % 2 ? 1 : 5);
    fracture(dim, mid, 1.1 + i * 0.15, ANGLES[i], 6);
    addWisp(player, mid);
    if (i % 2) scar(mid, 1.8);
    if (i === CLONE_HITS.length - 1) comboBurst(dim, mid);
    shake(player, 0.12 + i * 0.03, 0.2);
    strike(mid, 3, 2);
  };

  const BEATS = {
    // 1: the world drains to grey and he settles into the stance
    1() {
      cut(() => rel(stand, 2.6, 3.4, 1.3), () => UP(stand, 0.9));
      lens(player, 65);
      try { player.playAnimation("animation.reality.ties_iai"); } catch {}
      fx("rend_sigil", UP(stand, 0.1), { size: 4, life: 1.5 });
      gather(UP(stand, 1), 3.5, 30);
      play("mob.warden.heartbeat", stand, 0.6);
    },
    8() { fx("flurry_swirl", UP(stand, 0.3), { size: 2.2, spin: 520 }); },
    20() { fx("flurry_swirl", UP(stand, 0.7), { size: 2.6, spin: -640 }); gather(rel(stand, 0.5, 0, 1), 1.6, 18); },
    2() { glide(() => rel(stand, 1.3, 2.2, 0.9), () => UP(stand, 0.9), 1.3); lens(player, 45, 1.3); },
    16() { fx("rend_flare", rel(stand, 0.6, 0.2, 0.9), { size: 1.4 }); play("reality.ready", stand, 0.85); },
    // 2: afterimages close in from every side
    30() { wide(); lens(player, 70); voice(player, "flurry"); },
    54() { cut(() => rel(focus, -2.5, 5, 2), () => UP(focus, 1)); lens(player, 62); },
    76() { wide(); lens(player, 72); },
    // 3: tight on the guard as the edge wakes
    90() {
      cut(() => rel(stand, 1.5, 1.1, 1.2), () => rel(stand, 0.3, 0, 1));
      lens(player, 34);
      play("mob.warden.heartbeat", stand, 0.7);
      gather(rel(stand, 0.5, 0, 1), 2.2, 34);
    },
    98() { play("reality.windup", stand); },
    // 4: one draw, straight through
    104() {
      setSword(player, slot, BASE);
      try { player.playAnimation("animation.reality.unsheathe"); } catch {}
      voice(player, "rend2");
      wide();
      lens(player, 92);
      const from = UP(stand, 1.1), to = add(UP(focus, 1), dir, 6);
      const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, length = Math.hypot(d.x, d.y, d.z) || 1;
      const heading = { dx: d.x / length, dy: d.y / length, dz: d.z / length, len: length / 2 };
      const centre = add(from, d, 0.5);
      fx("iai_beam", centre, { ...heading, width: 1.5 });
      fx("iai_beam", centre, { ...heading, width: 0.5 });
      fx("iai_ring", from, { size: 2.6, roll: 90 });
      hitbox(player, dim, lane(from, to, 2, 2, 1), 6, new Set());
      for (let k = 1; k <= 6; k++) {
        const pos = add(from, d, k / 6);
        fx("rend_glass", pos, { spread: 0.6, power: 2, count: 7 });
        fx("rend_streak", pos, heading);
        scar(pos, 2);
      }
      fx("rend_rift", centre, { ...heading, width: 1.1, life: 4.4 });
      fx("rend_wave", UP(stand, 0.15), { size: 5 });
      fx("rend_wave", UP(focus, 0.15), { size: 7 });
      lightning(dim, from, to);
      freeze(UP(focus, 1), dir, 8, 5.5, 3);
      fx("rend_flare", UP(focus, 1), { size: 10 });
      setCutsceneHud(player, "§0§0RVIG2:");
      flashScreen(player);
      shake(player, 1.1, 0.4);
      play("reality.break", focus, 1.2);
      finisher(dim, UP(focus, 1), 1);
    },
    105() { lens(player, 72, 0.6); },
    118() { setCutsceneHud(player, "§0§0RCLEAR"); },
    // 5: held breath
    122() {
      fx("rend_ember", focus, { spread: 2.5, count: 22 });
      fx("rend_petal", UP(focus, 2.6), { spread: 2.5, count: 34 });
    },
    // 6: the blade goes up
    134() {
      cut(() => rel(stand, 3.4, 0.5, 1.4), () => UP(stand, 1.5));
      lens(player, 58);
      try { player.playAnimation("animation.reality.ties_raise"); } catch {}
      omen(player, "§5§l縁断ち", "§dSevered Ties");
      play("reality.windup", stand);
      fx("rend_sigil", UP(stand, 0.1), { size: 3.5, life: 2.2 });
      fx("rend_sigil", UP(focus, 0.1), { size: 6, life: 2.4 });
      fx("void_eye", add(UP(focus, 5), dir, 3), { size: 2.3 });
    },
    140() { lightning(dim, add(UP(focus, 8), side, 4), add(focus, side, 3)); },
    147() { lightning(dim, add(UP(focus, 8), side, -4), add(focus, side, -3)); },
    135() { glide(() => rel(stand, 2.4, 0.3, 1.2), () => UP(stand, 1.7), 0.8); },
    146() { fx("rend_flare", UP(stand, 2.4), { size: 3.5 }); },
    // 7: every line at once
    152() { cut(() => rel(focus, -3.5, 7, 3), () => UP(focus, 1)); lens(player, 80); },
    154() { strike(UP(focus, 1), 3.5, 2); },
    166() {
      strike(UP(focus, 1), 3.5, 2);
      fx("flurry_swirl", UP(focus, 0.4), { size: 4, spin: 900 });
      particle(dim, "reality:vortex", UP(focus, 0.2));
      flashScreen(player);
      lens(player, 95, 0.5);
    },
    // 8: space gives way
    178() {
      cutTies(bound); // every thread parts on the great cross
      const mid = UP(focus, 1);
      strike(mid, 5, 4);
      // a cage of standing tears, then the great cross
      for (let i = 0; i < 6; i++) {
        const post = add(focus, outward(i * Math.PI / 3), 3.6);
        fx("rend_pillar", UP(post, 3), { width: 0.55, height: 3 });
        fx("rend_rift", UP(post, 1.8), { dx: 0, dy: 1, dz: 0, len: 2.6, width: 0.5, life: 1.3 });
        scar(UP(post, 1), 2);
        lightning(dim, UP(post, 4), post);
      }
      const look = facing(rel(focus, -3.5, 7, 3), mid);
      for (const roll of [45, -45]) crescent(dim, mid, { ...look, roll, size: 8, variant: 3 }, 16);
      for (let i = 0; i < 8; i++) slashLine(mid, i * 22.5, 8, 0.3);
      fracture(dim, mid, 3.5, rand(90), 24);
      fx("void_shard", mid, { size: 1.6, count: 30 });
      fx("rend_glass", mid, { spread: 2, power: 3, count: 34 });
      fx("rend_flare", mid, { size: 14 });
      fx("rend_wave", UP(focus, 0.15), { size: 9 });
      comboBurst(dim, mid);
      glass(dim, mid, 0.6, 2);
      finisher(dim, mid, 0.8);
      play("reality.ties_final", mid);
      flashScreen(player);
      shake(player, 1.3, 0.5);
    },
    179() { lens(player, 70, 0.8); },
    // 9: the blade goes home
    188() {
      cut(() => rel(stand, 2.4, -1.2, 1.3), () => UP(stand, 1.1));
      lens(player, 52);
      sheathedAt.set(id, system.currentTick);
      setSword(player, slot, SHEATHED);
      try { player.playAnimation("animation.reality.noto"); } catch {}
      play("reality.sheathe_finish", stand);
      releaseWisps(player); // the wisps follow the blade into the saya
      gather(UP(stand, 1), 2.5, 28);
    },
    196() {
      fx("rend_flare", rel(stand, 0.4, 0, 1.1), { size: 3.5 });
      play("reality.land", stand, 1.1);
      shatter(player);
    },
    // 10: over the shoulder as the frozen cuts give way
    199() { cut(() => rel(stand, -3.4, 2, 2.8), () => UP(focus, 1.2)); lens(player, 74); },
    200() { glide(() => rel(stand, -5, 3, 3.6), () => UP(focus, 1.2), 1.8); },
  };

  let age = 0, lost, loop;
  const stop = () => {
    system.clearRun(loop);
    quiet.delete(id);
    cutTies(bound); // an interrupted scene still spends them
    if (rending.get(id) !== stamp) return;
    rending.delete(id);
    hushed.delete(id);
    if (executing.has(id)) return;
    busy.delete(id);
    if (!player.isValid) return;
    releaseWisps(player);
    shatter(player); // nothing left hanging (does nothing after the normal click)
    giveControl(player);
  };

  quiet.add(id); // the scene's own cuts leave the marks as they are
  takeControl(player);
  hushed.set(id, stamp + LENGTH);
  try { player.addEffect("resistance", LENGTH + 20, { amplifier: 4, showParticles: false }); } catch {}
  run(player, "fog @s push reality:grey_fog reality_grey");
  try {
    player.camera.fade({ fadeColor: { red: 0.17, green: 0.13, blue: 0.22 }, fadeTime: { fadeInTime: 0.1, holdTime: 0.1, fadeOutTime: 0.3 } });
  } catch {}
  try { approach(); } catch (e) { console.warn(e); dir = flat(player.getViewDirection()); side = { x: -dir.z, y: 0, z: dir.x }; }
  hold(target);
  startWisps(player);
  voice(player, "rend1");

  loop = system.runInterval(() => {
    age++;
    if (rending.get(id) !== stamp) { quiet.delete(id); cutTies(bound); return system.clearRun(loop); } // died or left
    if (!player.isValid || executing.has(id) || player.dimension.id !== dim.id || age >= LENGTH) return stop();
    try {
      if (player.selectedSlotIndex !== slot) player.selectedSlotIndex = slot;
      sceneLine(player, "ties", age);
      if (target) {
        if (alive(target) && target.dimension.id === dim.id) {
          focus = { ...target.location };
          // knockback must not carry it out of frame
          if (age < LAST_HIT && target.typeId !== "minecraft:ender_dragon" && target.typeId !== "reality:primordial" && Math.hypot(focus.x - home.x, focus.z - home.z) > 0.6) {
            try { target.clearVelocity(); } catch {} // not allowed on players
            focus = { x: home.x, y: focus.y, z: home.z };
            target.teleport(focus);
          }
        } else { target = undefined; lost = age; }
      }
      // it died: a beat to watch it fall apart, then on to the next marked one
      if (lost !== undefined && age - lost >= 6 && age < LAST_HIT) {
        lost = undefined;
        target = nearestMarked(dim, focus, NEXT_RANGE);
        if (target) {
          particle(dim, "reality:glitch", UP(stand, 1));
          focus = home = { ...target.location };
          approach();
          hold(target);
          claim(target.id);
          particle(dim, "reality:glitch", UP(stand, 1));
          fx("tangle_bar", UP(stand, 1), { h: 1, count: 20 });
          play("reality.warp_in", stand, 1.1, 1.5);
          shot();
        }
      }
      if (age < 30 && age % 3 === 0) aura(age % 9 === 0);
      if (CLONE_HITS.includes(age)) assault(CLONE_HITS.indexOf(age));
      if (age > 34 && age < 90 && age % 11 === 4) clone(age * 0.7, 3.2, (age % 4)); // more of them than cuts
      if (age >= 30 && age < 104 && age % 4 === 0) aura(false);
      if (age >= 92 && age < 104 && age % 3 === 0) fx("rend_flare", rel(stand, 0.5, 0, 1), { size: 0.5 + (age - 92) * 0.18 });
      if (age >= 134 && age < 152 && age % 3 === 0) { aura(true); gather(UP(stand, 2.3), 1.8, 10); fx("iai_ring", UP(stand, 1), { size: 1.3, roll: rand(20) }); }
      if (age >= 152 && age < LAST_HIT && age % 2 === 0) {
        const pos = add(UP(focus, 1), { x: rand(1.8), y: rand(1.2), z: rand(1.8) });
        slashLine(pos, rand(180), 3 + Math.random() * 4);
        const out = outward(age * 1.2, Math.sin(age * 0.9) * 0.7);
        freeze(add(UP(focus, 1.2), out, 2.6), out, rand(180), 2 + Math.random() * 1.6, age % 4 ? 1 : 5);
        if (age % 6 === 0) fracture(dim, pos, 1.6, rand(90), 8);
        if (age % 8 === 4) lightning(dim, UP(focus, 1), pos);
        if (age % 4 === 0) { sfx(dim, pos, 0.75 + Math.random() * 0.25); shake(player, 0.2, 0.15); }
        if (age % 8 === 0) fx("iai_ring", pos, { size: 3.2, roll: rand(90) });
      }
      const w = wisps.get(id);
      if (w && !w.end) w.center = focus;
      BEATS[age]?.();
    } catch (e) { console.warn(e); }
  }, 1);
  return true;
}
setSlotSkill(severTies);

world.afterEvents.entityDie.subscribe(({ deadEntity }) => { try { quiet.delete(deadEntity.id); } catch {} });
world.afterEvents.playerLeave.subscribe(({ playerId }) => { ready.delete(playerId); quiet.delete(playerId); });
