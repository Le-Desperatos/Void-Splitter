// ---------- Greater Split: Universe's Final Severance ----------
// Drawn blade, sneak + skill 2, with sanity at -40 or lower and all three seals broken.
// It costs no sanity (that would execute you); it uses up the seals, and then it takes your life.
//
// The sky becomes the universe, the blade stands taller than the clouds, the universe is cut in two,
// a red beam the size of a mountain goes up through it, and everything falls into the wound.
import { world, system } from "@minecraft/server";
import { debug, BASE, SHEATHED, dying, busy, charges, acting, sheathedAt, hushed, slashes, add, rand, flat, UP, shake, finisher } from "./config.js";
import { hitbox, lane, cylinder, fair } from "./hitbox.js";
import { setSword, comboBurst } from "./sword.js";
import { spawnFx, remove, ground, fracture, lightning, omen, moveFx } from "./effects.js";
import { getSanity, setSanity, notify, setCutsceneHud } from "./sanity.js";
import { executing } from "./insanity.js";
import { voice, muted } from "./voice.js";
import { sceneLine } from "./quips.js";
import { priceBeats, owe, owes, collect, PRICE_END } from "./price.js";
import { rending, takeControl, giveControl, view, lens } from "./rend.js";
import { closeTears } from "./ultimate.js";
import { closeSky } from "./sky.js";
import { splitFall } from "./split_fx.js";
import { releaseWisps } from "./combat_fx.js";
import { quiet } from "./entangle.js";
import { kit } from "./final_fx.js";
import { FINAL_SANITY, SEALS, missingSeals, clearSeals } from "./seals.js";

// damage per wave; against players hitbox.js halves it and caps each hit at 8
const ERUPT_DAMAGE = 30, SWING_DAMAGE = 60, BLAST_DAMAGE = 40, PILLAR_DAMAGE = 100;
const REACH = 64, TARGET = 40, BLAST_RADIUS = 30; // the lance runs REACH blocks; the beam stands TARGET ahead
// the beats, in ticks (20 = 1 second)
const FLASH = 100, COSMOS = 140, IGNITE = 188, CLOSE = 240, TALL = 262, PIERCE = 284, BEHIND = 312, EYES = 328,
  SWING = 342, IMPACT = 350, FRAMES = 358, SPLIT = 376, BOOM = 410, HUSH = 450, RISE = 460, BEAM = 476,
  SIDE = 510, FOOT = 548, TOP = 578, COLLAPSE = 606, WHITE = 704, QUIET = 716, NOTO = 726, CLICK = 764, DARK = 818;
const VOID = 20; // the ground under him turns to void
const PRICE_START = DARK + 6; // the voices come once the screen has settled
const LENGTH = PRICE_START + PRICE_END + 30; // backstop: the price ends the scene before this
const SEAL_AT = [20, 38, 52];

const run = (p, command) => { try { p.runCommand(command); } catch {} };
const UNMOVED = new Set(["minecraft:ender_dragon", "minecraft:wither", "minecraft:warden", "reality:primordial"]);

export function finalSever(player) {
  const id = player.id;
  if (busy.has(id)) return false;
  const sanity = getSanity(player), missing = missingSeals(player);
  if (!debug.has(id) && sanity > FINAL_SANITY) { notify(player, `§cSanity must be ${FINAL_SANITY} or lower §7(now ${Math.floor(sanity)})`); return false; }
  if (!debug.has(id) && missing.length) { notify(player, `§cSeals unbroken: §7${missing.map((s) => SEALS[s]).join(", ")}`); return false; }
  if (!debug.has(id)) clearSeals(player);
  scene(player, sanity);
  return true;
}

function scene(player, sanityAtCast) {
  const id = player.id, stamp = system.currentTick, slot = player.selectedSlotIndex, dim = player.dimension;
  const home = { ...player.location }, dir = flat(player.getViewDirection()), side = { x: -dir.z, y: 0, z: dir.x };
  const yaw = player.getRotation().y;
  // a point f blocks ahead, r to the side, h up
  const rel = (f, r, h) => ({ x: home.x + dir.x * f + side.x * r, y: home.y + h, z: home.z + dir.z * f + side.z * r });
  const floorAt = (p) => {
    const from = UP(p, 8), at = ground(dim, from);
    return at !== from && at.y < from.y ? at : { x: p.x, y: home.y + 0.1, z: p.z };
  };
  const mark = floorAt(rel(TARGET, 0, 0)); // where the pillar will stand
  const far = (f, r, h) => ({ x: mark.x + dir.x * f + side.x * r, y: mark.y + h, z: mark.z + dir.z * f + side.z * r });
  const tip = rel(0.15, 0, 2.9); // the raised blade
  const k = kit(dim, dir, side, home.y);
  const fx = k.fx;
  const DOWN = (f, r) => ({ x: dir.x * f + side.x * r, y: -1, z: dir.z * f + side.z * r }); // a way down out of the sky
  const beam = (pos, len, width, life) => k.fx("final_beam", pos, { dx: dir.x, dy: 0, dz: dir.z, len, width, life });

  let eye = player.getHeadLocation(); // where the camera is, so the sound stays with the picture
  const play = (name, pitch = 1, volume = 4) => {
    for (const p of world.getAllPlayers()) {
      if (p.dimension.id !== dim.id) continue;
      const d = Math.hypot(p.location.x - home.x, p.location.z - home.z);
      if (p.id !== id && d > 96) continue;
      const flat = name.startsWith("reality.final_") ? name : name.replace("reality.", "reality.cine_");
      try { p.playSound(flat, { pitch, volume: p.id === id ? 1 : Math.max(0.2, 1 - d / 96) }); } catch {}
    }
  };
  const cut = (spot, look, fov) => { eye = view(player, spot, look); lens(player, fov); };
  const glide = (spot, look, seconds, fov) => {
    eye = view(player, spot, look, seconds);
    if (fov) lens(player, fov, seconds);
  };
  const flash = (red, green, blue, hold = 0.05, out = 0.4) => {
    try { player.camera.fade({ fadeColor: { red, green, blue }, fadeTime: { fadeInTime: 0.05, holdTime: hold, fadeOutTime: out } }); } catch {}
  };
  const quakeAll = (power, time) => {
    for (const p of world.getAllPlayers())
      if (p.dimension.id === dim.id && Math.hypot(p.location.x - home.x, p.location.z - home.z) < 96) shake(p, p.id === id ? power : power * 0.5, time);
  };

  // what lies over the screen: `base` is the letterbox, anything else lasts `ticks` and falls back to it
  let age = 0, base = "c", overlay = "c", overlayUntil = Infinity;
  const hud = (code, ticks) => {
    overlay = code;
    overlayUntil = ticks ? age + ticks : Infinity;
    setCutsceneHud(player, `§0§0REND:${code}`);
  };
  const hush = (...names) => { for (const p of world.getAllPlayers()) for (const n of names) run(p, `stopsound @s reality.${n}`); };
  const title = (name, text) => { try { omen(player, name, text); } catch {} };

  const made = []; // every effect entity this scene owns
  const keep = (e) => { if (e) made.push(e); return e; };
  let blade, cosmos, ray, pillarBeam;
  const sky = (name, value) => { try { cosmos?.setProperty("reality:" + name, value); } catch {} };

  // the floor is flat, so ground that stands higher than his feet gets its own dark tiles
  let raised;
  const findRaised = () => {
    const spots = [];
    const probe = (f, r, size) => {
      const at = ground(dim, rel(f, r, 9)), rise = at.y - home.y;
      if (rise > 0.2 && rise < 8.5) spots.push({ pos: { x: at.x, y: at.y - 0.06, z: at.z }, size });
    };
    for (let f = -11; f <= 11; f += 2) for (let r = -11; r <= 11; r += 2) probe(f, r, 1.03);
    for (let f = -22; f <= 62; f += 4) for (let r = -22; r <= 22; r += 4)
      if (Math.abs(f) > 12 || Math.abs(r) > 12) probe(f, r, 2.06);
    return spots.slice(0, 260);
  };
  const coverGround = () => {
    raised ??= findRaised();
    for (const { pos, size } of raised) fx("final_floor", pos, { size, life: 2.1 });
  };

  rending.set(id, stamp); // counts as a cutscene everywhere Rend Space does
  busy.add(id);
  charges.delete(id);
  acting.delete(id);
  quiet.add(id); // no threads on what it cuts
  muted.add(id); // no kill quips over this
  hushed.set(id, stamp + LENGTH);
  closeSky(player);
  closeTears(player);
  releaseWisps(player, tip, 60);
  // the frozen cuts are drawn up into the blade
  const stored = (slashes.get(id) ?? []).slice(0, 24);
  (slashes.get(id) ?? []).slice(24).forEach((s) => remove(s.entity));
  slashes.delete(id);
  made.push(...stored.map((s) => s.entity));

  takeControl(player);
  hud("c");
  run(player, "fog @s push reality:grey_fog reality_grey");
  try { player.addEffect("resistance", LENGTH + 40, { amplifier: 4, showParticles: false }); } catch {}

  const held = [];
  try {
    for (const e of dim.getEntities({ location: home, maxDistance: 64, excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb"], excludeFamilies: ["reality_fx", "inanimate"] })) {
      try {
        if (!fair(e, player)) continue;
        e.addEffect("slowness", CLICK + 10, { amplifier: 10, showParticles: false });
        e.addEffect("weakness", CLICK + 10, { amplifier: 10, showParticles: false });
        held.push(e);
      } catch {}
    }
  } catch {}

  // one wave of damage over one or more shapes. spare: leave other players out of it
  const strike = (shapes, damage, spare = false) => {
    const done = new Set(spare ? world.getAllPlayers().map((p) => p.id) : []);
    const struck = shapes.flatMap((shape) => hitbox(player, dim, shape, damage, done));
    struck.slice(0, 16).forEach(({ at }, i) => system.runTimeout(() => {
      fx("rend_flare", at, { size: 4 });
      fx("rend_glass", at, { spread: 0.4, power: 2, count: 8 });
    }, i % 4));
    return struck;
  };
  const knock = (e, x, z, up) => { try { if (e.isValid && !UNMOVED.has(e.typeId)) { e.applyKnockback({ x, z }, up); } } catch {} };

  // ---- the set pieces ----
  // where the worlds hang: [ahead, right, up, which world, size]
  const WORLDS = [[24, -20, 30, 0, 8], [18, 24, 44, 2, 12], [-6, -30, 32, 1, 5.5], [20, 7, 52, 1, 3.5], [34, -8, 20, 2, 5]];
  const openSky = () => {
    for (const [f, r, h, variant, size] of WORLDS) k.planet(rel(f, r, h), variant, size, 0, (SPLIT - age) / 20);
  };
  const cutWorlds = () => {
    for (const [f, r, h, variant, size] of WORLDS) {
      for (const state of [1, 2]) {
        const s = state === 1 ? -1 : 1;
        k.planet(rel(f, r + s * size * 0.06, h), variant, size, state, (QUIET - age) / 20, s * size * 0.1);
      }
      k.fx("rend_rift", rel(f, r, h), { dx: 0, dy: 1, dz: 0, len: size * 1.5, width: size * 0.09, life: 1.4 });
      k.star(rel(f, r, h), size * 1.5, 0.7);
    }
  };
  const fallingStar = () => {
    const at = rel(8 + rand(34), rand(40), 40 + Math.random() * 16);
    k.meteor(at, DOWN(0.25 + Math.random() * 0.3, rand(0.5)), 30 + Math.random() * 16, 3 + Math.random() * 4, 1.5);
  };

  // the blade stands up
  const ignite = () => {
    flash(1, 0.9, 0.94, 0.1, 0.6);
    hud("y1", 6);
    blade = keep(spawnFx("reality:greatblade", dim, rel(0.1, 0, 2.6), { yaw, fall: 0, out: 0 }));
    strike([cylinder(home, 10, 3, 8)], ERUPT_DAMAGE, true);
    for (const e of held) {
      const dx = e.location.x - home.x, dz = e.location.z - home.z, l = Math.hypot(dx, dz) || 1;
      if (l < 10) knock(e, dx / l * 1.2, dz / l * 1.2, 0.5);
    }
    k.nova(tip, 14, 1);
    k.star(tip, 18, 0.9);
    for (const [size, life] of [[12, 0.6], [26, 1], [42, 1.5]]) k.shock(rel(0, 0, 0.2 + size / 300), size, life);
    k.fissure(rel(0, 0, 0.12), 30, 8);
    k.sigil(rel(0, 0, 0.16), 14, 7.5, -20);
    k.rocks(rel(0, 0, 0.3), 90, 14);
    k.fire(rel(0, 0, 1), 20, 3, 2.4);
    for (let i = 0; i < 9; i++) k.bolt(rel(rand(6), rand(6), 20 + Math.random() * 50), floorAt(rel(rand(24), rand(24), 0)), 1.6);
    quakeAll(2.4, 1.6);
  };

  // the edge passes: one giant crescent from behind his head to the ground ahead
  const sweep = () => {
    try { blade?.setProperty("reality:fall", 1); } catch {}
    keep(spawnFx("reality:worldcut", dim, rel(0, 0, 0), { yaw, part: 0 }));
  };
  // it lands a beat later: the universe parts along the swing
  const impact = () => {
    flash(1, 0.92, 0.95, 0.02, 0.35);
    sky("split", 1);
    sky("ground", 1);
    keep(spawnFx("reality:worldcut", dim, rel(0, 0, 0.1), { yaw, part: 1 }));
    ray = keep(spawnFx("reality:godbeam", dim, rel(3.5, 0, 2), { yaw, lay: 1, out: 0, size: 0.36 }));
    const struck = strike([lane(rel(-2, 0, 6), rel(REACH, 0, 6), 7, 14)], SWING_DAMAGE);
    splitFall(player, rel(3, 0, 0), dir, struck.map((h) => h.at));
    for (const e of held) {
      const s = (e.location.x - home.x) * side.x + (e.location.z - home.z) * side.z >= 0 ? 1 : -1;
      knock(e, side.x * s * 0.6, side.z * s * 0.6, 0.4);
    }
    k.blast(rel(12, 0, 4), 18, 0.6);
    for (const size of [14, 30, 46]) k.shock(rel(4, 0, 0.3 + size / 200), size, 0.9);
    // the wound runs away from him, throwing the ground out to both sides
    for (let i = 0; i < 12; i++) system.runTimeout(() => {
      const f = 5 + i * 5;
      for (const s of [-1, 1]) {
        const at = floorAt(rel(f + rand(2), s * (2.5 + Math.random() * 3), 0));
        k.spike(at, 0.7 + Math.random(), 6 + Math.random() * 9, 0.5);
        k.rocks(at, 6, 2);
      }
      k.star(rel(f, 0, 1.6), 3, 0.35);
      if (i % 3 === 0) k.fissure(floorAt(rel(f, 0, 0.14)), 7, 7);
    }, i);
    finisher(dim, rel(4, 0, 2), 0.6);
    quakeAll(3, 1.4);
  };
  // the cuts that follow: thin lines opening all over the sky, one after another
  const echoCut = (i) => {
    const at = rel(14 + Math.random() * 34, rand(28), 10 + Math.random() * 36);
    const tilt = (i % 2 ? 1 : -1) * (0.35 + Math.random() * 0.9), lean = rand(0.5);
    const way = { dx: side.x * Math.cos(tilt) + dir.x * lean, dy: Math.sin(tilt), dz: side.z * Math.cos(tilt) + dir.z * lean };
    const len = 14 + Math.random() * 16;
    fx("final_cut", at, { ...way, len, width: 1.1 + Math.random(), life: 1.5 - i * 0.04 });
    k.star(at, 3 + Math.random() * 3, 0.4);
    try { player.playSound("reality.slash", { pitch: 0.7 + i * 0.07, volume: 0.6 }); } catch {}
    shake(player, 0.25, 0.15);
  };

  // one burst along the path of the cut
  const burst = (i) => {
    const at = floorAt(rel(7 + i * 4.6, rand(4), 0));
    k.fire(UP(at, 4), 7, 3, 3 + (i % 3) * 0.7);
    if (i % 3 === 0) k.nova(UP(at, 6), 10, 0.5);
    k.rocks(at, 14, 9);
    k.shock(UP(at, 0.3 + (i % 4) * 0.08), 14, 0.7);
    k.fissure(UP(at, 0.14), 9, 8);
    k.spike(at, 2.6, 18 + Math.random() * 16, 0.7);
    if (i % 2) k.bolt(UP(at, 46), at, 2);
    quakeAll(0.8, 0.3);
  };

  // ---- the great beam ----
  const erupt = () => {
    flash(1, 0.25, 0.3, 0.08, 0.5);
    hud("y1", 5);
    pillarBeam = keep(spawnFx("reality:godbeam", dim, mark, { yaw, lay: 0, out: 0, size: 1 }));
    k.nova(far(0, 0, 3), 30, 1.2);
    k.blast(far(0, 0, 4), 40, 0.9);
    for (const [size, life] of [[24, 0.7], [44, 1.2], [70, 1.8]]) k.shock(far(0, 0, 0.3 + size / 400), size, life);
    k.fissure(far(0, 0, 0.12), 36, 9);
    k.rocks(far(0, 0, 0.3), 90, 20);
    k.fire(far(0, 0, 3), 30, 8, 6);
    strike([cylinder(mark, BLAST_RADIUS, 8, 30)], BLAST_DAMAGE, true);
    quakeAll(3.2, 2.2);
  };
  // the sky answers: everything round the beam keeps breaking
  const blaze = () => {
    if (age % 3 === 0) {
      k.bolt(far(rand(9), rand(9), 24 + Math.random() * 56), floorAt(k.around(mark, 30)), 1.4 + Math.random() * 1.6);
      k.rocks(floorAt(k.around(mark, 20)), 8, 3);
    }
    if (age % 4 === 0) k.shaft(floorAt(k.around(mark, 24)), 0.8 + Math.random() * 1.8, 16 + Math.random() * 26, 1);
    if (age % 5 === 0) k.shards(far(rand(26), rand(26), 52 + Math.random() * 30), 6, 10, 1.8);
    if (age % 9 === 0) { k.shock(far(0, 0, 0.3 + (age % 4) * 0.02), 40, 0.9); k.nova(far(0, 0, 2), 16, 0.5); quakeAll(0.9, 0.5); }
    if (age % 2 === 0) k.embers(far(0, 0, 1 + Math.random() * 20), 8, 15, 120);
  };

  const click = () => {
    flash(1, 1, 1, 0.15, 0.9);
    hud("z7", 4);
    sky("broken", true); // the sky breaks, and the real one is behind it
    try { pillarBeam?.setProperty("reality:out", 1); } catch {}
    k.nova(far(0, 0, 8), 46, 1.4);
    k.fx("final_dome", far(0, 0, 11), { size: 22, life: 2.6 });
    for (const size of [20, 40, 64, 80]) k.shock(rel(0, 0, 0.3 + size / 400), size, 1.6);
    for (let i = 0; i < 16; i++) k.shards(rel(rand(34) + 8, rand(34), 22 + Math.random() * 26), 10, 9, 2.2);
    strike([cylinder(mark, BLAST_RADIUS, 8, 30), lane(rel(-2, 0, 6), rel(REACH, 0, 6), 9, 14)], PILLAR_DAMAGE);
    for (let i = 1; i <= 9; i++) system.runTimeout(() => {
      const at = floorAt(rel(i * 7, 0, 0));
      fracture(dim, UP(at, 3), 5, rand(90), 14);
      if (i % 2 === 0) comboBurst(dim, UP(at, 1));
    }, i);
    finisher(dim, far(0, 0, 3), 0.6);
    quakeAll(3.5, 2);
    owe(player); // the universe is cut; now it is his turn
  };

  // ---- the shots ----
  const BEATS = {
    // 1: the blade goes up, and the dark gathers round it
    1() {
      cut(rel(5.5, 2, 2.6), rel(0, 0, 1.3), 62);
      try { player.playAnimation("animation.reality.final_raise"); } catch {}
      play("reality.final_charge");
      k.sigil(rel(0, 0, 0.12), 4, 5, 18);
    },
    2() { glide(rel(3.4, 0.9, 1.7), rel(0, 0, 1.65), 2.6, 48); voice(player, "ultimate"); },
    40() { k.sigil(rel(0, 0, 0.14), 9, 3, -12); },
    56() { cut(rel(1.75, 0.45, 1.45), rel(0, 0, 1.7), 42); },
    57() { glide(rel(1.2, 0.18, 1.5), rel(0, 0, 1.72), 2.1, 32); },
    [VOID]() {
      cosmos = keep(spawnFx("reality:cosmos", dim, rel(14, 6, 0), { yaw, stage: 0, crack: 0, split: 0 }));
      k.shock(rel(0, 0, 0.2), 9, 1.4);
    },
    // 2: the red column, and the first stars come out
    [FLASH]() {
      flash(1, 0.6, 0.75, 0.05, 0.35);
      hud("y1", 3);
      run(player, "fog @s remove reality_grey");
      run(player, "fog @s push reality:blood_fog reality_ult");
      cut(rel(-3, 15, 3), rel(0, 0, 5), 74);
      sky("stage", 1);
      k.sigil(rel(0, 0, 0.18), 22, 4.4, 10);
      k.shock(rel(0, 0, 0.25), 24, 1.2);
      k.star(tip, 8, 0.6);
    },
    [FLASH + 2]() { glide(rel(-4, 13, 8), rel(0, 0, 8), 1.8); },
    // 3: the universe answers
    [COSMOS]() {
      flash(1, 1, 1, 0.1, 0.8);
      sky("stage", 2);
      run(player, "fog @s remove reality_ult");
      run(player, "fog @s push reality:cosmos_fog reality_ult");
      cut(rel(-22, 14, 3), rel(6, 0, 14), 80);
      openSky();
      for (let i = 0; i < 6; i++) fallingStar();
      play("reality.final_cosmos");
    },
    [COSMOS + 1]() { glide(rel(-30, 6, 5), rel(14, -4, 28), 2.3, 90); },
    // 4: ignition. The blade outgrows the world
    [IGNITE]() { cut(rel(-7, 1.6, 1), rel(0, 0, 24), 100); ignite(); },
    [IGNITE + 6]() { title("§4§lGreater Split", "§cUniverse's Final Severance"); },
    [IGNITE + 9]() { glide(rel(-17, 4, 2), rel(0, 0, 40), 2.4, 98); },
    // 5: beneath him, looking up the length of it
    [CLOSE]() { cut(rel(2.3, -0.9, 0.55), rel(0, 0, 2.3), 55); },
    [CLOSE + 5]() { glide(rel(2.6, -1, 0.5), rel(0, 0, 34), 0.8, 86); },
    // 6: from far off, so it can be seen whole
    [TALL]() { cut(rel(8, 46, 4), rel(0, 0, 40), 86); },
    [TALL + 2]() { glide(rel(-8, 50, 14), rel(0, 0, 46), 1.05); },
    // 7: the tip finds the sky, and the sky cracks
    [PIERCE]() {
      cut(rel(-9, -6, 3), rel(2, 0, 60), 92);
      sky("crack", 1);
      flash(1, 0.7, 0.8, 0.05, 0.5);
      k.nova(rel(0, 0, 78), 22, 1.2);
      k.blast(rel(0, 0, 70), 28, 1);
      k.shards(rel(0, 0, 80), 40, 14, 2.4);
      quakeAll(1.6, 0.8);
    },
    [PIERCE + 2]() { glide(rel(-13, -8, 3), rel(2, 0, 66), 1.3); },
    [BEHIND]() { cut(rel(-12, 1.2, 3.5), rel(16, 0, 18), 92); hud("z4", 9); k.sigil(rel(0, 0, 0.2), 18, 3.5, 40); },
    // 8: his eyes. One breath
    [EYES]() { cut(rel(1.2, 0.15, 1.6), rel(0, 0, 1.72), 30); },
    [SWING - 4]() {
      setSword(player, slot, `${BASE}_heaven`);
      try { player.playAnimation("animation.reality.final_fall"); } catch {}
    },
    // 9: the cut. Seen from the side, so the whole swing reads
    [SWING]() {
      cut(rel(6, 61, 16), rel(28, 0, 34), 92);
      play("reality.final_swing");
    },
    [SWING + 3]() { sweep(); },
    // hit-stop: three drawn frames between the edge landing and the world noticing
    [IMPACT]() { hud("w0", 3); play("reality.final_crack", 1.3); shake(player, 0.6, 0.2); },
    [IMPACT + 3]() { hud("w1", 2); },
    [IMPACT + 5]() { hud("w2", 3); },
    [IMPACT + 8]() { impact(); },
    [IMPACT + 9]() { glide(rel(-9, 49, 25), rel(34, 0, 22), 1.1, 94); },
    [IMPACT + 12]() { sky("split", 2); try { blade?.setProperty("reality:out", 1); } catch {} },
    [FRAMES + 11]() { remove(blade); },
    // 10: look up. It did not stop at the ground
    [SPLIT]() {
      setSword(player, slot, BASE);
      cut(rel(-17, 2, 15), rel(18, 0, 36), 100);
      cutWorlds();
      sky("split", 3);
      flash(1, 0.85, 0.9, 0.05, 0.5);
      
      quakeAll(1.4, 1.2);
    },
    [SPLIT + 4]() { glide(rel(-19, 2, 13), rel(4, 0, 72), 1.5); },
    // 11: the land goes up
    [BOOM]() { cut(rel(-8, 40, 22), rel(30, 0, 8), 82); },
    [BOOM + 2]() { glide(rel(6, 44, 28), rel(36, 0, 10), 1.9); },
    [BOOM + 12]() { flash(1, 0.55, 0.2, 0.05, 0.4); strike([lane(rel(-2, 0, 6), rel(REACH, 0, 6), 9, 14)], BLAST_DAMAGE, true); },
    [BOOM + 28]() { try { ray?.setProperty("reality:out", 1); } catch {} },
    // 12: everything stops
    [HUSH]() { hud("y5", RISE - HUSH); remove(ray); },
    // 13: over his shoulder. Something is coming up
    [RISE]() {
      cut(rel(-4.5, -2.6, 1.9), rel(40, 0, 6), 80);
      play("reality.final_rise");
      k.sigil(far(0, 0, 0.14), 24, 6, 26);
      k.shock(far(0, 0, 0.2), 30, 0.8);
      k.suck(far(0, 0, 2), 70, 30, 0.8);
    },
    [RISE + 8]() { k.spike(mark, 1.2, 60, 0.45); k.star(far(0, 0, 3), 12, 0.5); },
    // 14: THE BEAM
    [BEAM]() { erupt(); },
    [BEAM + 4]() { glide(rel(-7, -3, 1.6), rel(40, 0, 46), 1.4, 98); },
    [BEAM + 10]() { sky("crack", 2); k.shards(far(0, 0, 86), 50, 16, 2.6); },
    [BEAM + 24]() { },
    // 15: what it looks like from a distance
    [SIDE]() { cut(rel(-8, 46, 5), far(0, 0, 30), 76); },
    [SIDE + 2]() { glide(rel(-20, 38, 12), far(0, 0, 38), 1.8, 72); },
    [SIDE + 14]() { sky("crack", 3); sky("split", 2); flash(1, 0.6, 0.7, 0.05, 0.4); },
    // 16: from its foot
    [FOOT]() { cut(far(-37, 12, 1.2), far(0, 0, 32), 96); },
    [FOOT + 2]() { glide(far(-40, -14, 1.4), far(0, 0, 56), 1.4); },
    // 17: from above
    [TOP]() { cut(far(-46, 3, 64), far(0, 0, 6), 80); },
    [TOP + 2]() { glide(far(-38, 14, 76), far(0, 0, 4), 1.3); },
    // 18: the universe falls into the wound
    [COLLAPSE]() {
      flash(1, 0.3, 0.35, 0.1, 0.7);
      base = "z5";
      hud("z5");
      sky("stage", 3);
      sky("crack", 0);
      sky("split", 0);
      cut(rel(-18, -12, 3), rel(22, 0, 44), 100);
      k.fx("final_hole", far(-6, 0, 78), { size: 27, life: (QUIET - COLLAPSE) / 20 });
      play("reality.final_collapse");
    },
    [COLLAPSE + 2]() { glide(rel(-22, -8, 2), rel(34, 0, 76), 4.6, 104); },
    [COLLAPSE + 22]() { title("§4§l万象断絶", "§cEverything ends here."); },
    [COLLAPSE + 34]() { hud("z1", 9); quakeAll(1.2, 0.4); },
    [COLLAPSE + 54]() { hud("z2", 10); quakeAll(1.8, 0.4); },
    [COLLAPSE + 72]() { hud("z3", 12); quakeAll(2.4, 0.6); },
    [COLLAPSE + 84]() { hud("z4", WHITE - COLLAPSE - 84); },
    [WHITE]() { flash(1, 1, 1, 0.5, 0.3); hud("z6", QUIET - WHITE); },
    // 19: silence
    [QUIET]() {
      base = "c";
      hud("y5", NOTO - QUIET);
    },
    // 20: the blade goes home, slowly
    [NOTO]() {
      cut(rel(2.3, -1.3, 1.25), rel(0, 0, 1.15), 50);
      sheathedAt.set(id, system.currentTick);
      setSword(player, slot, SHEATHED);
      try { player.playAnimation("animation.reality.noto"); } catch {}
      play("reality.final_end");
    },
    [NOTO + 1]() { glide(rel(1.3, -0.75, 1.15), rel(0, 0, 1.15), 1.7, 34); },
    [NOTO + 20]() { k.ring(rel(0, 0, 0.1), 5, 1.2); play("mob.warden.heartbeat", 0.5); },
    // 21: click
    [CLICK]() { cut(rel(-18, 12, 9), rel(20, 0, 10), 100); click(); },
    [CLICK + 4]() { title("§4§l終断", "§cThe universe is severed."); },
    [CLICK + 8]() { glide(rel(-27, 14, 17), rel(22, 0, 9), 2.5, 90); },
    [DARK]() { flash(0, 0, 0, 0.3, 0.8); hud("y5", PRICE_START - DARK); },
    [DARK + 4]() {
      remove(pillarBeam);
      remove(cosmos);
      run(player, "fog @s remove reality_ult");
      cut(rel(-3.4, 1.3, 2.3), rel(6, 0, 1.4), 70);
    },
  };
  for (let i = 0; i < 9; i++) {
    const t = IMPACT + 14 + i * 3, before = BEATS[t];
    BEATS[t] = () => { before?.(); echoCut(i); };
  }
  // the screen itself goes to pieces on the click
  for (let i = 0; i < 10; i++) BEATS[CLICK + 5 + i * 2] ??= () => hud(`s${i}`, 2);

  let loop;
  const stop = () => {
    system.clearRun(loop);
    dying.delete(id);
    quiet.delete(id);
    system.runTimeout(() => muted.delete(id), 20); // after the last of them have fallen
    made.forEach(remove);
    for (const e of held) try { e.removeEffect("slowness"); e.removeEffect("weakness"); } catch {}
    if (rending.get(id) !== stamp) return; // died or left: rend.js has already let go
    rending.delete(id);
    hushed.delete(id);
    if (executing.has(id)) return;
    busy.delete(id);
    if (!player.isValid) return;
    closeSky(player);
    if (age < DARK) hush("final_charge", "final_cosmos", "final_swing", "final_rise", "final_collapse", "final_end");
    setSword(player, slot, SHEATHED);
    // what it killed costs nothing: you come out no worse than you went in
    setSanity(player, Math.max(getSanity(player), sanityAtCast));
    giveControl(player);
    if (owes(player)) collect(player);
  };

  // the price, after the cut
  const playAt = (name, pos, pitch = 1, volume = 4) => { try { dim.playSound(name, pos, { pitch, volume }); } catch {} };
  Object.assign(BEATS, priceBeats({ player, dim, home, slot, rel, cut, glide, play: playAt, run, flash, end: () => stop(), start: PRICE_START }));

  // everything that keeps happening between the beats
  const ambient = () => {
    if (age < FLASH) { // embers, black tendrils and violet ribbons, thicker as it fills
      const t = age / FLASH, close = age >= 56;
      if (age % 2 === 0) k.embers(rel(0, 0, 0.2), 3 + Math.floor(t * 7), close ? 2.6 : 2.1, 90 + t * 150);
      if (age % 3 === 0) k.tendrils(rel(0, 0, 0.2), 1 + Math.floor(t * 3), close ? 2.5 : 1.7);
      if (age % Math.max(2, 6 - Math.floor(t * 4)) === 0) k.ribbon(rel(rand(0.5), rand(0.5), 0.5 + Math.random() * 2.6), 1.6 + t + Math.random(), 320 + t * 380);
      if (age > 24 && age % 3 === 0) k.wisps(rel(0, 0, 0.1), 1 + Math.floor(t * 3), close ? 2.2 : 1.4, 2 + t * 4);
      if (age % 8 === 0) { k.star(tip, 0.5 + t * 1.8, 0.45); shake(player, 0.02 + t * 0.12, 0.4); }
      if (age > 62 && age % 8 === 0) k.bolt(add(tip, { x: rand(5), y: 5 + Math.random() * 5, z: rand(5) }), tip, 0.5);
    } else if (age < COSMOS) { // the column of red and black
      k.smoke(rel(rand(0.4), rand(0.4), 0.3), 3, 0.7, 0.9, 8);
      if (age % 2 === 0) k.wisps(rel(0, 0, 0.2), 8, 4, 9);
      if (age % 4 === 0) { k.spike(home, 1.4, 9, 0.4); k.tendrils(rel(0, 0, 1 + Math.random() * 3), 3, 1.4); k.rocks(floorAt(rel(rand(9), rand(9), 0)), 5, 2); }
      if (age % 5 === 0) k.bolt(rel(rand(12), rand(12), 24), tip, 0.9);
    } else if (age < IGNITE) { // under an open universe
      if (age % 2 === 0) { fallingStar(); k.wisps(rel(0, 0, 0.2), 7, 6, 8); }
      if (age % 5 === 0) k.bolt(rel(rand(30), rand(30), 46), floorAt(rel(rand(26), rand(26), 0)), 1);
      if (age % 3 === 0) k.embers(rel(0, 0, 0.6), 10, 5, 200);
      if (age % 14 === 0) { k.shock(rel(0, 0, 0.3), 20, 1.1); quakeAll(0.4, 0.6); }
    } else if (age < SWING) { // the standing blade: broken ground floats, the air burns
      if (age % 3 === 0) {
        k.rocks(floorAt(rel(rand(20), rand(20), 0)), 8, 3);
        k.smoke(rel(rand(4), rand(4), 0.3), 2, 3, 2.4, 7);
        k.embers(rel(0, 0, 0.5 + Math.random() * 30), 10, 9, 220);
        k.wisps(rel(0, 0, 0.3), 5, 7, 11);
      }
      if (age % 4 === 0) k.bolt(rel(rand(2), rand(2), 10 + Math.random() * 64), floorAt(rel(rand(28), rand(28), 0)), 1 + Math.random() * 1.4);
      if (age % 5 === 0) { k.ribbon(rel(0, 0, 6 + Math.random() * 60), 5 + Math.random() * 6, 520); fallingStar(); }
      if (age % 16 === 0) { k.shock(rel(0, 0, 0.3), 28, 1.2); quakeAll(0.5, 0.9); }
      if (age % 9 === 0) k.fissure(floorAt(rel(rand(30), rand(30), 0.13)), 6 + Math.random() * 7, 9);
      if (age > PIERCE && age % 6 === 0) k.shards(rel(rand(14), rand(14), 58 + Math.random() * 24), 5, 6, 1.6);
    } else if (age > IMPACT && age < HUSH) { // the wound is open above
      if (age % 3 === 0) k.shards(rel(8 + Math.random() * 40, rand(5), 44 + Math.random() * 20), 5, 4, 1.7);
      if (age % 4 === 0) { fallingStar(); k.bolt(rel(rand(3) + 14, rand(3), 50), floorAt(rel(8 + Math.random() * 46, rand(4), 0)), 1.3); }
      if (age % 2 === 0) k.embers(rel(6 + Math.random() * 50, 0, 1.5), 8, 5, 60);
    }
    const i = (age - BOOM) / 2;
    if (Number.isInteger(i) && i >= 0 && i < 13) burst(i);
    if (age > RISE && age < BEAM) {
      if (age % 2 === 0) { k.suck(far(0, 0, 2), 14, 26, 0.6); k.rocks(floorAt(k.around(mark, 14)), 6, 2); }
      if (age % 4 === 0) { k.shaft(floorAt(k.around(mark, 8)), 0.4, 14, 0.6); shake(player, (age - RISE) * 0.03, 0.3); }
    }
    if (age > BEAM && age < COLLAPSE) blaze();
    if (age > COLLAPSE && age < WHITE) { // everything goes up into the mouth
      const t = (age - COLLAPSE) / (WHITE - COLLAPSE);
      if (age % 2 === 0) {
        k.suck(far(-6, 0, 76), 10 + Math.floor(t * 14), 80, 1.3);
        k.suck(far(rand(8), rand(8), 24 + t * 40), 5 + Math.floor(t * 8), 30, 0.9);
      }
      if (age % 3 === 0) {
        k.rocks(floorAt(k.around(mark, 26)), 9, 4);
        k.bolt(far(rand(10), rand(10), 70 + Math.random() * 30), floorAt(k.around(mark, 34)), 1.5 + t * 2);
      }
      if (age % 4 === 0) k.shards(floorAt(k.around(mark, 20)), 4, 3, 1.4);
      if (age % Math.max(3, 12 - Math.floor(t * 10)) === 0) { k.shock(far(0, 0, 0.3), 46 - t * 26, 0.6); quakeAll(0.3 + t * 1.6, 0.3); }
    }
    if (age > CLICK && age < DARK) { // what is left of the sky comes down
      if (age % 2 === 0) k.shards(rel(rand(30) + 10, rand(30), 26 + Math.random() * 20), 6, 8, 1.8);
      if (age % 4 === 0) { k.embers(rel(rand(30) + 14, rand(20), 1), 10, 8, 40); k.fire(floorAt(rel(8 + Math.random() * 48, rand(10), 0.5)), 5, 1, 1.6); }
    }
  };

  loop = system.runInterval(() => {
    age++;
    if (rending.get(id) !== stamp || !player.isValid || executing.has(id) || player.dimension.id !== dim.id || age >= LENGTH) return stop();
    try {
      if (player.selectedSlotIndex !== slot) player.selectedSlotIndex = slot;
      sceneLine(player, "final", age);
      if (age >= PRICE_START) {} // the price draws its own screen
      else if (age >= overlayUntil) hud(base);
      else if (age % 40 === 0) setCutsceneHud(player, `§0§0REND:${overlay}`); // the action bar fades if left alone
      const s = SEAL_AT.indexOf(age);
      if (s >= 0) { // the three seals give way during the charge
        k.shock(rel(0, 0, 0.2 + s * 0.02), 5 + s * 3, 0.8);
        k.star(rel(0.2, (s - 1) * 1.1, 2.4), 1.1, 0.5);
        try { player.onScreenDisplay.setTitle(" ", { subtitle: `§c${["壱", "弐", "参"][s]}  §f${Object.values(SEALS)[s]}`, fadeInDuration: 2, stayDuration: 12, fadeOutDuration: 4 }); } catch {}
      }
      if (age > 30 && age <= 70) for (const s2 of stored) {
        const t = (age - 30) / 40;
        try {
          moveFx(s2.entity, { x: s2.center.x + (tip.x - s2.center.x) * t * t, y: s2.center.y + (tip.y - s2.center.y) * t * t, z: s2.center.z + (tip.z - s2.center.z) * t * t });
          if (t === 1) remove(s2.entity);
        } catch {}
      }
      ambient();
      BEATS[age]?.();
      if (age >= VOID && age < DARK && (age - VOID) % 40 === 0) coverGround();
      if (age === SWING - 42) voice(player, "heaven"); // the shout lands on the swing
    } catch (e) { console.warn(e); }
  }, 1);
}
