import { startCooldown, isReady } from "./cooldowns.js";
import { SKILL_COOLDOWN } from "./config.js";
import { voice } from "./voice.js";
import { world, system, MolangVariableMap } from "@minecraft/server";
import {
  slashes,
  busy,
  add,
  rand,
  UP,
  particle,
  sound,
  sfx,
  finisher,
  glass,
  shake,
  holding,
  isSheathed,
  mix,
  flat,
  hushed,
  acting,
} from "./config.js";
import { notify, spend, setCutsceneHud, cutsceneNote } from "./sanity.js";
import { BROTHER_LINES, mood } from "./quips.js";
import { voiceText } from "./vo.js";
import { rending, takeControl, giveControl, view, lens, clearSpot } from "./rend.js";
import { executing } from "./insanity.js";
import { breakSeal } from "./seals.js";
import {
  spawnFx,
  remove,
  dissolve,
  crescent,
  hurt,
  ground,
  flashScreen,
  omen,
  light,
  emit,
  fracture,
  facing,
  lightning,
  voidfall,
  moveFx,
} from "./effects.js";
import { animate } from "./sword.js";
import { releaseWisps } from "./combat_fx.js";
import { raise } from "./aftermath.js";

// ---------- ultimate: gather, swell, singularity, rupture, tears ----------
const tears = new Map(); // player id -> open tears
const TEAR_PATTERNS = 12; // tear shapes: textures tear0_* to tear11_*
function voidFx(dim, pos, kind, size) {
  const e = spawnFx("reality:void", dim, pos, { kind, size });
  try { e?.setRotation({ x: 0, y: Math.random() * 360 }); } catch {}
  return e;
}
const drawTear = (tear) => spawnFx("reality:tear", tear.dim, tear.pos, { pattern: tear.pattern, size: tear.size, tilt: tear.tilt });
function closeTears(player) {
  const list = tears.get(player.id);
  if (!list) return;
  tears.delete(player.id);
  list.monument?.close(); // the beam and the tear under it seal with the rest
  list.forEach((tear, i) => system.runTimeout(() => {
    const { dim, pos } = tear;
    for (let k = 1; k <= 4; k++) system.runTimeout(() => {
      try { tear.e.setProperty("reality:size", tear.size * (1 - k / 4.5)); } catch {}
      if (k === 4) remove(tear.e);
    }, k);
    red(dim, "scar_close", tear.floor, { size: 4, rot: tear.turn });
    red(dim, "flare", pos, { size: 7 });
    red(dim, "glass", pos, { spread: 1.5, power: 3, count: 18 });
    sfx(dim, pos, 1.3);
    if (player.isValid) hurt(player, dim, pos, 2.5, 3);
  }, i));
}
system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers())
    for (const tear of tears.get(player.id) ?? []) {
      if (now < tear.next) continue;
      tear.next = now + 10; // they bite twice a second
      const { dim, pos } = tear;
      if (Math.random() < 0.35) { // small cracks splitting off the big one
        const chip = drawTear({ dim, pos: add(pos, { x: rand(1.6), y: rand(1.6), z: rand(1.6) }), pattern: Math.floor(Math.random() * TEAR_PATTERNS), size: 0.55, tilt: rand(180) });
        system.runTimeout(() => remove(chip), 8);
      }
      hurt(player, dim, pos, 2, 2);
      light(dim, pos, 14);
      red(dim, "ember", pos, { spread: 1.5, count: 4 });
            red(dim, "scar_hold", tear.floor, { size: 4, rot: tear.turn }); // stays open as long as the tear does
      if (Math.random() < 0.08) sound(dim, "mob.warden.heartbeat", pos);
    }
}, 1);
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId === "minecraft:player") closeTears(deadEntity); } catch {}
});
// ---------- ultimate, part two: the ball of slashes ----------
const BALL_TICKS = 40, BALL_RADIUS = 17;
const anyWay = () => {
  const a = Math.random() * Math.PI * 2, y = Math.random() * 2 - 1, level = Math.sqrt(1 - y * y);
  return { x: Math.cos(a) * level, y, z: Math.sin(a) * level };
};
// one tick of the ball: cuts wrapped round a sphere that swells out from the blast
function slashBall(dim, center, age) {
  const grow = Math.min(1, age / 18), radius = 3 + (BALL_RADIUS - 3) * (1 - (1 - grow) ** 2);
  for (let i = 0; i < 4; i++) { // lower this if it lags
    const out = anyWay();
    crescent(dim, add(center, out, radius * 0.6), {
      yaw: Math.atan2(-out.x, out.z) * 180 / Math.PI, pitch: -Math.asin(out.y) * 180 / Math.PI,
      roll: rand(180), size: radius * (0.45 + Math.random() * 0.25), variant: [0, 1, 4, 5][Math.floor(Math.random() * 4)] }, 6);
  }
  if (age % 3 === 0) // long cuts straight through the middle
    crescent(dim, center, { yaw: rand(180), pitch: rand(80), roll: rand(90), size: radius, variant: 3 }, 6);
  if (age % 2 === 0) {
    fracture(dim, add(center, anyWay(), radius), 1.4, rand(90), 6);
    sfx(dim, add(center, anyWay(), radius * 0.6), 0.6 + Math.random() * 0.8);
  }
  if (age % 10 === 0) {
    particle(dim, "reality:shock", center);
    particle(dim, "reality:debris", center);
    try { dim.playSound("reality.unsheath", center, { pitch: 0.7, volume: 3 }); } catch {}
  }
  if (age % 6 === 0) light(dim, center, 12);
  return radius;
}
// ---------- ultimate, part one: the gathering and the black hole ----------
const HOLE_START = 57, BURST = 124; // ticks after the cast
// a soul torn loose, spiralling into the flurry; a cut bites where it lands
function soulStream(dim, center, floorY) {
  const dur = 0.55 + Math.random() * 0.25, low = floorY - center.y;
  emit(dim, "reality:soul_stream", center, { a: Math.random() * 360, r: 9 + Math.random() * 6,
    h: low + Math.random() * (5 - low), dur, turn: 170 + Math.random() * 100 });
  system.runTimeout(() => {
    const at = add(center, anyWay(), 1.3);
    particle(dim, "reality:flash", at);
    crescent(dim, at, { yaw: rand(180), pitch: rand(70), roll: rand(180), size: 1.3 + Math.random(), variant: 3 }, 5);
  }, Math.round(dur * 20));
}
// a jagged arc of violet lightning
// born with an overshoot, breathing, then crushed to a point just before it bursts
function holeSize(age, left) {
  if (left <= 10) return 0.15 + 1.45 * (left / 10) ** 2;
  if (age >= 14) return 1.5 + 0.1 * Math.sin(age * 0.45);
  const x = age / 14 - 1;
  return 0.2 + 1.3 * (1 + 2.7 * x ** 3 + 1.7 * x ** 2);
}

// ---------- the eclipse: what the ultimate looks like from outside and from behind the lens ----------
const END = BURST + 76; // ticks from the cast until control comes back
const red = (dim, name, pos, values = {}) => emit(dim, "reality:ult_" + name, pos, values);
const play = (dim, id, pos, pitch = 1, volume = 4) => { try { dim.playSound(id, pos, { pitch, volume }); } catch {} };
const way = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return { dx: x / l, dy: y / l, dz: z / l }; };
const run = (p, command) => { try { p.runCommand(command); } catch {} };

// the camera script, built round where he stands and where the sun will be born
function shots(player, home, center, dir, side) {
  const rel = (f, r, h) => ({ x: home.x + dir.x * f + side.x * r, y: home.y + h, z: home.z + dir.z * f + side.z * r });
  const off = (f, r, h) => ({ x: center.x + dir.x * f + side.x * r, y: center.y + h, z: center.z + dir.z * f + side.z * r });
  const cut = (spot, look, fov) => { view(player, spot, look); lens(player, fov); };
  const move = (spot, look, seconds, fov) => { view(player, spot, look, seconds); if (fov) lens(player, fov, seconds); };
  return {
    1: () => cut(rel(2.8, 1.3, 0.5), rel(0, 0, 1.5), 65),
    2: () => move(rel(1.9, 0.8, 0.9), rel(0, 0, 1.6), 1, 48), // his eyes, as it starts
    22: () => cut(rel(-3.2, 1.8, 0.5), center, 80),
    23: () => move(rel(-6, 2.8, 1), add(center, { x: 0, y: 4, z: 0 }), 1.7), // looking up at what he called
    57: () => cut(off(-20, 10, -3), center, 80),
    58: () => move(off(-21, -7, -2), center, 2.1), // the long slow circle
    100: () => cut(off(-13, -3, -1), center, 60),
    101: () => move(off(-7.5, -1, 0), center, 1.15, 40), // into the mouth of it
    [BURST]: () => cut(off(-26, 11, 6), center, 100),
    [BURST + 1]: () => move(off(-33, 13, 10), center, 1.05, 80),
    146: () => cut(off(-14, 24, 3), center, 80),
    147: () => move(off(-24, -16, 7), center, 1.1),
    168: () => cut(rel(-5, 2.2, 2.4), center, 75),
    169: () => move(rel(-3.4, 1.6, 2.2), center, 1.25),
    [END - 6]: () => move(rel(-1, 0.4, 1.9), center, 0.3),
  };
}

// the ground splits outward in widening rings while the sun is fed
function crawl(dim, floor, age) {
  for (let i = 0; i < 2; i++) {
    const a = Math.random() * Math.PI * 2, r = 2 + Math.min(1, age / 100) * 13 * Math.random();
    const spot = UP({ x: floor.x + Math.cos(a) * r, y: floor.y, z: floor.z + Math.sin(a) * r }, 2);
    const at = ground(dim, spot);
    if (at !== spot) red(dim, "scar", UP(at, -0.04), { size: 1.6 + Math.random() * 1.8, rot: a * 180 / Math.PI });
  }
}

// the moment it gives way: an X across the world, a wound across the sky, a ring of standing tears
// the ring stays torn open until the blade goes back in the saya (closeTears)
function sunder(player, dim, center, floor, dir, side) {
  for (const s of [1, -1]) red(dim, "rift", center, { ...way(side.x * s, 1, side.z * s), len: 21, width: 3.6, life: 2.8 });
  red(dim, "rift", add(center, { x: dir.x * 4, y: 11, z: dir.z * 4 }, 1), { ...way(side.x, 0.08, side.z), len: 34, width: 3, life: 3.2 });
  red(dim, "flare", center, { size: 34 });
  red(dim, "glass", center, { spread: 4, power: 6, count: 90 });
  for (const [wait, size] of [[0, 14], [3, 23], [7, 32]])
    system.runTimeout(() => red(dim, "wave", UP(floor, 0.25 + size / 100), { size }), wait);
  const alive = player.isValid && (player.getComponent("minecraft:health")?.currentValue ?? 0) > 0;
  const list = [];
  if (alive && holding(player) && !isSheathed(player) && player.dimension.id === dim.id) tears.set(player.id, list);
  // shuffled, so all twelve are different shapes and change places every cast
  const looks = Array.from({ length: TEAR_PATTERNS }, (_, i) => i);
  for (let i = looks.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [looks[i], looks[j]] = [looks[j], looks[i]];
  }
  for (let i = 0; i < 12; i++) system.runTimeout(() => {
    const a = i / 12 * Math.PI * 2, spot = UP({ x: floor.x + Math.cos(a) * 13, y: floor.y, z: floor.z + Math.sin(a) * 13 }, 4);
    const base = ground(dim, spot), at = base === spot ? floor : base;
    const post = { x: spot.x, y: at.y, z: spot.z };
    if (tears.get(player.id) === list) {
      const size = 3.6 + Math.random() * 0.8; // about 8 blocks tall, standing on the ground
      const tear = { dim, pos: UP(post, size), floor: UP(post, -0.04), turn: a * 180 / Math.PI,
        pattern: looks[i], size, tilt: rand(8), next: system.currentTick + 10 };
      tear.e = drawTear(tear);
      list.push(tear);
    }
    red(dim, "pillar", UP(post, 11), { width: 1.4, height: 11, life: 1.2 });
    red(dim, tears.get(player.id) === list ? "scar_open" : "scar", UP(post, -0.04), { size: 4, rot: a * 180 / Math.PI });
    red(dim, "ember", post, { spread: 3, count: 18 });
    lightning(dim, UP(post, 12), post);
  }, i);
}

function ultimate(player) {
  const say = (text) => notify(player, text);
  if (!isReady(player.id, "ultimate")) return; // its icon shows the wait
  if (tears.has(player.id)) return say("§cSheathe to close the tears first");
  const list = slashes.get(player.id) ?? [];
  if (list.length < 5) return say("§cUltimate needs at least 5 frozen slashes");
  startCooldown(player.id, "ultimate", SKILL_COOLDOWN.ultimate);
  if (spend(player, "ultimate")) return; // the frozen cuts stay, for the execution to shatter
  breakSeal(player, "ultimate");
  slashes.delete(player.id);
  const id = player.id, dim = player.dimension, power = 9 + Math.min(5, Math.floor(list.length / 4));
  const stamp = system.currentTick, slot = player.selectedSlotIndex;
  busy.add(id);
  acting.delete(id);
  rending.set(id, stamp); // counts as a cutscene everywhere Rend Space does
  animate(player, "ultimate");
  voice(player, "ultimate");
  omen(player, "§4§l終焉", "§8Reality will not survive this.");

  const home = { ...player.location }, dir = flat(player.getViewDirection()), side = { x: -dir.z, y: 0, z: dir.x };
  // the sun is born well above head height, pulled in if a wall or roof is in the way
  const aim = add(player.getHeadLocation(), dir, 14);
  aim.y = home.y + 9;
  const center = clearSpot(dim, player.getHeadLocation(), aim);
  center.y = Math.max(center.y, home.y + 2.5);
  const sky = add(center, { x: dir.x * 18, y: 13, z: dir.z * 18 }, 1); // where the black sun hangs
  const yaw = Math.atan2(-dir.x, dir.z) * 180 / Math.PI;

  takeControl(player);
  setCutsceneHud(player, "§0§0RVIG1:");
  hushed.set(id, stamp + END);
  try { player.addEffect("resistance", END + 30, { amplifier: 4, showParticles: false }); } catch {}
  play(dim, "reality.eclipse_call", home);
  play(dim, "block.bell.hit", home, 0.5);
  releaseWisps(player, center, 20);
  list.splice(24).forEach((s) => remove(s.entity));
  const ball = list.map((s, i) => { // spread the blades over a sphere
    const y = 1 - 2 * (i + 0.5) / list.length;
    return { ...s, y, r: Math.sqrt(1 - y * y), a: i * 2.4 };
  });
  let t = 0, core, halo, nextBeat = 0, done = false;
  const floor = ground(dim, center), height = Math.max(1.5, center.y - floor.y);
  run(player, "fog @s push reality:ult_fog reality_ult"); // the sky turns to old blood
  red(dim, "circle", UP(home, 0.1), { size: 6, life: BURST / 20 });
  red(dim, "circle", UP(floor, 0.12), { size: 13, life: BURST / 20 });
  red(dim, "gather", UP(home, 1.1), { radius: 4, count: 45 });

  const beats = shots(player, home, center, dir, side);
  const filming = () => rending.get(id) === stamp;
  // hand camera, controls and sky back (death hands them back through rend.js)
  const wrap = () => {
    if (!filming()) return;
    rending.delete(id);
    hushed.delete(id);
    if (!player.isValid) return;
    run(player, "fog @s remove reality_ult");
    if (!executing.has(id)) giveControl(player);
    else { run(player, "hud @s reset all"); player.setDynamicProperty("reality:rend_scene", undefined); }
  };
  const finish = (loop) => {
    system.clearRun(loop);
    wrap();
    remove(core);
    remove(halo);
    if (!executing.has(id) && !rending.has(id)) busy.delete(id); // not if a newer scene holds it
  };

  const loop = system.runInterval(() => {
    t++;
    if (!player.isValid) return finish(loop);
    if (executing.has(id)) wrap(); // the execution owns the screen now
    if (filming()) {
      if (player.dimension.id !== dim.id) wrap();
      else {
        if (player.selectedSlotIndex !== slot) player.selectedSlotIndex = slot; // can't be scrolled away
        beats[t]?.();
        if (BROTHER_LINES[t]) {
      const line = BROTHER_LINES[t][mood(player)];
      cutsceneNote(player, line);
      voiceText(player, line, { loud: true });
    }
      }
    }
    const cuts = (size, n) => { // wild sweeping cuts in every direction
      for (let i = 0; i < n; i++)
        crescent(dim, center, { yaw: rand(180), pitch: rand(80), roll: rand(180), size: size * (0.7 + Math.random() * 0.6), variant: Math.random() < 0.6 ? 0 : 1 }, 6);
    };
    if (t === 10) { // the black sun rises
      red(dim, "corona", sky, { size: 15, life: (END - 22) / 20 });
      play(dim, "reality.eclipse_rise", center);
    }
    if (t === BURST - 9) play(dim, "reality.rupture", center); // its hit lands on the rupture
    if (t === 30 || t === 80) { play(dim, "block.bell.hit", center, 0.45); shake(player, 0.3, 0.6); }
    if (t < BURST && t % 3 === 0) crawl(dim, floor, t);
    if (t < BURST && t % 4 === 0) red(dim, "ember", floor, { spread: 12, count: 12 });
    if (halo && t < BURST) try { // the halo swells open and then tightens like a throat
      const grow = Math.min(1, (t - 20) / 45), last = BURST - t;
      halo.setProperty("reality:size", last < 12 ? 0.5 + 1.4 * last / 12 : 0.2 + 1.7 * (1 - (1 - grow) ** 3));
    } catch {}
    if (t < HOLE_START) {
      const swell = Math.min(1, Math.max(0, (t - 20) / 30));
      // souls and broken ground pour in from all around
      if (t <= 38 && t % 2 === 0) { soulStream(dim, center, floor.y); soulStream(dim, center, floor.y); }
      if (t < 50 && t % 8 === 1) particle(dim, "reality:lens", center);
      if (t < 40 && t % 10 === 4) emit(dim, "reality:rubble", center, { h: height, r: 12 });
      if (t > 8 && t < 50 && t % 5 === 0) { // a cage of red columns closes round the field
        const a = t / 5 * Math.PI / 4, post = { x: floor.x + Math.cos(a) * 11, y: floor.y, z: floor.z + Math.sin(a) * 11 };
        red(dim, "pillar", UP(post, 8), { width: 0.9, height: 8, life: 2.6 });
        sfx(dim, post, 0.5);
      }
      if (t <= 20) for (const b of ball) { // 1: the frozen blades spiral in
        const a = b.a + t * 0.25, radius = 4;
        const move = { x: center.x + Math.cos(a) * b.r * radius - b.center.x, y: center.y + b.y * radius - b.center.y, z: center.z + Math.sin(a) * b.r * radius - b.center.z };
        try { moveFx(b.entity, add(b.center, move, t / 20)); } catch {}
      }
      if (t === 20) {
        ball.forEach((b) => remove(b.entity));
        core = spawnFx("reality:orb", dim, center, { size: 1.2 });
        halo = spawnFx("reality:doom", dim, center, { size: 0.2, yaw });
        particle(dim, "reality:nova", center);
        red(dim, "flare", center, { size: 16 });
      }
      if (t > 20 && t < 52) { // 2: a ball of trails, slashing everywhere, fed by the souls
        try { core.setProperty("reality:size", 1.2 + 6 * swell + (t % 4 < 2 ? 0.35 : 0)); } catch {}
        if (t % 2 === 0) cuts(3 + 6 * swell, 1 + Math.floor(swell * 2));
        if (t % (7 - Math.floor(swell * 5)) === 0) sfx(dim, center, 0.7 + swell);
        if (t % 6 === 0) {
          light(dim, center, 40);
          const hit = add(floor, { x: rand(11), y: 0, z: rand(11) }, 1);
          lightning(dim, center, hit);
          red(dim, "flare", hit, { size: 4 });
          play(dim, "ambient.weather.thunder", hit, 0.6, 2);
        }
      }
      if (t === 52) { particle(dim, "reality:lens", center); sound(dim, "beacon.deactivate", center); }
      if (t >= 52) try { core.setProperty("reality:size", Math.max(0.3, 7.2 - (t - 51) * 1.4)); } catch {}
      return;
    }
    if (t === HOLE_START) {
      remove(core);
      core = spawnFx("reality:singularity", dim, center, { size: 0.2 });
      particle(dim, "reality:flash", center);
      emit(dim, "reality:grav_wave", UP(floor, 0.15), { size: 20 });
      red(dim, "wave", UP(floor, 0.2), { size: 18 });
      red(dim, "flare", center, { size: 22 });
      sound(dim, "reality.windup", center);
      play(dim, "reality.eclipse_hole", center);
      if (filming()) setCutsceneHud(player, "§0§0RVIG2:");
    }
    if (t < BURST) { // 3: the black hole
      const age = t - HOLE_START, left = BURST - t, pull = age / (BURST - HOLE_START);
      try { core.setProperty("reality:size", holeSize(age, left) * 2.1); } catch {}
      if (age >= nextBeat) { // a heartbeat that keeps getting faster
        sound(dim, "mob.warden.heartbeat", center);
        nextBeat = age + Math.max(4, Math.round(14 - 11 * pull));
      }
      if (t === 108) { // something on the far side opens its eye
        red(dim, "eye", add(sky, dir, -0.8), { size: 9, life: (BURST - 108) / 20 + 1.6 });
        play(dim, "reality.eclipse_eye", center);
      }
      if (left > 8) {
        if (t % 2 === 0) { emit(dim, "reality:spiral_in", center, { r: 14 }); particle(dim, "reality:arc", center); }
        if (t % 4 === 0) particle(dim, "reality:infall", center);
        if (t % 5 === 0) red(dim, "gather", center, { radius: 11, count: 30 });
        if (t % 6 === 0) emit(dim, "reality:rubble", center, { h: height, r: 14 });
        if (t % 8 === 0) particle(dim, "reality:lens", center);
        if (t % 12 === 0) emit(dim, "reality:grav_wave", UP(floor, 0.15), { size: 18 });
        if (t % 3 === 0) { // lightning lashes out at the ground and the air
          const to = Math.random() < 0.6 ? add(floor, { x: rand(14), y: 0, z: rand(14) }, 1) : add(center, anyWay(), 12);
          lightning(dim, add(center, anyWay(), 2.4), to);
        }
        if (t % 5 === 0) { // cuts caught in orbit, kept wide so the hole stays in view
          const a = t * 0.31, at = add(center, { x: Math.cos(a) * 10, y: rand(3.5), z: Math.sin(a) * 10 }, 1);
          crescent(dim, at, { yaw: (a * 180 / Math.PI) % 360, pitch: rand(25), roll: rand(180), size: 3.8, variant: Math.random() < 0.5 ? 0 : 1 }, 7);
          sfx(dim, at, 0.5);
        }
      }
      if (age % 8 === 0) { shake(player, 0.08 + 0.45 * pull, 0.4); light(dim, center, 16); }
      if (left === 9) { particle(dim, "reality:lens", center); sound(dim, "beacon.deactivate", center); }
      if (left === 4 && filming()) try { // one blink of silence before it gives way
        player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.1, holdTime: 0.1, fadeOutTime: 0.1 } });
      } catch {}
      for (const e of dim.getEntities({ location: center, maxDistance: 22, excludeTypes: ["minecraft:player"], excludeFamilies: ["reality_fx"] })) {
        const v = { x: center.x - e.location.x, y: center.y - e.location.y, z: center.z - e.location.z };
        const d = Math.hypot(v.x, v.y, v.z) || 1;
        const k = Math.min(d * 0.5, 0.2 + 0.7 * (1 - d / 22)) / d;
        if (e.typeId === "reality:primordial") continue; // nothing drags it
        try { e.clearVelocity(); e.applyImpulse({ x: v.x * k, y: v.y * k + 0.05, z: v.z * k }); } catch {}
      }
      return;
    }
    if (t === BURST) { // 4: rupture, 5: tears
      remove(core);
      sunder(player, dim, center, floor, dir, side);
      emit(dim, "reality:grav_wave", UP(floor, 0.2), { size: 30 });
      for (let i = 0; i < 10; i++) lightning(dim, center, add(center, anyWay(), 19));
      for (let i = 0; i < 10; i++)
        crescent(dim, center, { yaw: i * 36 - 180, pitch: rand(60), roll: rand(90), size: 14 + Math.random() * 5, variant: i % 2 }, 14 + i);
      particle(dim, "reality:glow", center);
      particle(dim, "reality:ring", center);
      play(dim, "reality.break", center, 0.55, 4);
      play(dim, "ambient.weather.thunder", center, 0.5);
      finisher(dim, center, 0.75);
      for (const [wait, h] of [[0, 0], [3, -3], [6, 3]])
        system.runTimeout(() => { particle(dim, "reality:nova", UP(center, h)); particle(dim, "reality:shock", UP(center, h)); particle(dim, "reality:debris", UP(center, h)); }, wait);
      light(dim, center, 30);
      if (filming()) { setCutsceneHud(player, "§0§0RVIG3:"); flashScreen(player); }
      system.runTimeout(() => { if (player.isValid) run(player, "camerashake add @s 1.8 0.9 rotational"); }, 4);
      hurt(player, dim, center, 22, power);
      run(player, "camerashake add @s 1.2 1 positional");
      return;
    }
    const age = t - BURST;
    if (halo) { // the halo is blown outward and comes apart
      try { halo.setProperty("reality:size", Math.min(4, 0.6 + age * 0.45)); } catch {}
      if (age >= 9) {
        red(dim, "glass", center, { spread: 8, power: 4, count: 70 });
        remove(halo);
        halo = undefined;
      }
    }
    if (age <= BALL_TICKS) { // 5: the ball of slashes
      const radius = slashBall(dim, center, age);
      if (age % 4 === 0) red(dim, "ember", floor, { spread: radius, count: 20 });
      if (age % 8 === 3) red(dim, "flare", add(center, anyWay(), radius * 0.7), { size: 8 });
      if (age % 10 === 5) {
        hurt(player, dim, center, radius + 1, 3);
        shake(player, 0.7, 0.4);
      }
    }
    if (age === 20 && filming()) setCutsceneHud(player, "§0§0RVIG2:");
    if (age === BALL_TICKS + 4) { // 6: the last word
      const open = tears.get(id); // only while the tears are still his to close
      if (open) open.monument = raise(player, dim, floor);
      omen(player, "§4§l斬", "§8§oSevered.");
      if (filming()) setCutsceneHud(player, "§0§0RVIG1:");
    }
    if (t === END - 8 && filming()) setCutsceneHud(player, "§0§0RCLEAR");
    if (t >= END) finish(loop);
  }, 1);
}

export {
  tears,
  voidFx,
  drawTear,
  closeTears,
  ultimate,
};
