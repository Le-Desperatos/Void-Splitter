import { world, system, ItemStack } from "@minecraft/server";
import { voiceText } from "./vo.js";
import {
  HIDDEN,
  dying,
  SAYA_FULL,
  SAYA_EMPTY,
  hushed,
  SWORDS,
  inventory,
  busy,
  charges,
  acting,
  slashes,
  survival,
  add,
  rand,
  flat,
  UP,
  yawOf,
  particle,
  sound,
  sfx,
  finisher,
  glass,
  shake,
} from "./config.js";
import { SANITY_MAX, getSanity, setSanity, clearHudNow, setCutsceneHud } from "./sanity.js";
import {
  addSlash,
  crescent,
  fracture,
  emit,
  flashScreen,
  shatter,
  voidfall,
  facing,
  lift,
} from "./effects.js";
import { shakyTitle, whisper, stageOf } from "./textfx.js";
import { comboBurst, setSword } from "./sword.js";
import { echo, echoCut, severPlayer } from "./combat_fx.js";
import { hitbox, sphere, cylinder } from "./hitbox.js";

// ---------- descent into insanity: drifting voices & muffled murmurs ----------
const UNEASY_LINES = [
  "who was that",
  "it moved",
  "it is smiling",
  "count them again",
  "you are not awake",
  "dont answer it",
  "it knows your name",
  "who let it in",
  "stop.",
  "it sees you",
  "dont blink",
  "put it down",
  "behind you",
  "why does it breathe",
  "one more cut",
  "you hear it too",
  "not alone",
  "close your eyes",
];

const BREAKING_LINES = [
  "OPEN THE DOOR",
  "THEY SEE YOU",
  "NOWHERE TO HIDE",
  "STILL HERE",
  "FEED IT",
  "YOUR FAULT",
  "LOOK BEHIND",
  "NO ONE COMES",
  "CUT DEEPER",
  "NOT YOUR HANDS",
  "GIVE IT TO ME",
  "NO RETURN",
  "IT IS AWAKE",
  "EMPTY",
  "SEVER",
  "BLEED",
  "LOOK AT IT",
  "TOO LATE",
];

const GLITCH_WORDS = ["MINE", "WAKE", "FALL", "VOID", "CUT", "RUN", "END"];

const nextVoiceAt = new Map(); // player id -> tick
const executing = new Set();   // player ids currently trapped in the -50% cutscene

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randRange = (min, max) => min + Math.random() * (max - min);

/** Corrupt individual letters into shaking §k glyphs more intensely as sanity drops. */
function corruptLetters(text, chance, palette) {
  let out = "";
  for (const ch of text) {
    if (ch === " ") {
      out += " ";
      continue;
    }
    const color = pick(palette);
    if (Math.random() < chance) {
      out += `${color}§k${ch}§r`;
    } else {
      out += `${color}${Math.random() < 0.45 ? "§o" : ""}${ch}`;
    }
  }
  return out;
}

/** Stagger words diagonally across lines to give a tilted, unstable feel (JSON UI labels cannot rotate). */
function tiltStagger(styledText, direction, stepSpaces = 3) {
  const words = styledText.split(" ");
  if (words.length <= 1) return styledText;
  return words.map((w, idx) => {
    const shift = direction > 0 ? idx * stepSpaces : (words.length - 1 - idx) * stepSpaces;
    return " ".repeat(shift) + w;
  }).join("\n");
}

/** Pad text with random spaces/newlines so titles float at shifting screen spots. */
function drift(text, maxLines = 3, maxSpaces = 26) {
  const topLines = Math.floor(Math.random() * (maxLines + 1));
  const botLines = Math.floor(Math.random() * (maxLines + 1));
  const pad = " ".repeat(Math.floor(Math.random() * maxSpaces));
  const sideRight = Math.random() < 0.5;
  const lines = text.split("\n").map((l) => (sideRight ? pad + l : l + pad));
  return "\n".repeat(topLines) + lines.join("\n") + "\n".repeat(botLines);
}

function playMurmur(player, volume, pitch) {
  try {
    player.playSound("reality.murmur", { volume, pitch });
  } catch {
    try {
      player.dimension.playSound("reality.murmur", player.location, { volume, pitch });
    } catch {}
  }
}

function lockPlayer(player, locked) {
  const state = locked ? "disabled" : "enabled";
  try { player.runCommand(`inputpermission set @s movement ${state}`); } catch {}
  try { player.runCommand(`inputpermission set @s camera ${state}`); } catch {}
}

function clearCamera(player) {
  try { player.runCommand("camera @s clear"); } catch {}
  try { player.runCommand("camera @s fov_clear"); } catch {}
}

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// orbit shot that pulls in front of any wall instead of sinking into it
function setCutsceneCamera(player, center, angle, dist, height, ease = 0.12) {
  const look = UP(center, 1.25);
  let spot = { x: center.x + Math.cos(angle) * dist, y: center.y + height, z: center.z + Math.sin(angle) * dist };
  try {
    const far = gap(spot, look);
    const dir = { x: (spot.x - look.x) / far, y: (spot.y - look.y) / far, z: (spot.z - look.z) / far };
    const hit = player.dimension.getBlockFromRay(look, dir, { maxDistance: far });
    if (hit) spot = add(look, dir, Math.max(0.8, gap(add(hit.block.location, hit.faceLocation), look) - 0.4));
  } catch {}
  const n = (v) => v.toFixed(2);
  try {
    player.runCommand(`camera @s set minecraft:free ease ${ease} linear pos ${n(spot.x)} ${n(spot.y)} ${n(spot.z)} facing ${n(look.x)} ${n(look.y)} ${n(look.z)}`);
  } catch {}
}

// Re-applied every tick: a skill that was mid-swing when sanity broke may still try to swap the item.
function hideSwords(player) {
  try {
    for (let i = 0; i < inventory(player).size; i++) setSword(player, i, HIDDEN);
    const gear = player.getComponent("minecraft:equippable");
    if (gear.getEquipment("Offhand")?.typeId === SAYA_FULL) { // the hip scabbard shows the hilt
      const empty = new ItemStack(SAYA_EMPTY, 1);
      empty.keepOnDeath = true;
      gear.setEquipment("Offhand", empty);
    }
  } catch {}
}
function showSwords(player) {
  try {
    const items = inventory(player);
    for (let i = 0; i < items.size; i++)
      if (items.getItem(i)?.typeId === HIDDEN) setSword(player, i, [...SWORDS][0]);
  } catch {}
}

// any other death scene: the blade stays gone for its length, whatever tries to swap it back
system.runInterval(() => {
  for (const player of world.getAllPlayers()) if (dying.has(player.id)) hideSwords(player);
}, 1);

// Restores input, camera and HUD. Never plays a pose: kneel is a hold-on-last-frame
// animation, so it is only played by the execution cutscene itself (see rampageDeath).
function releaseControl(player) {
  executing.delete(player.id);
  busy.delete(player.id);
  showSwords(player);
  clearHudNow(player);
  clearCamera(player);
  lockPlayer(player, false);
  lift(player);
}

// Execution cutscene at -50 sanity: kneel, frenzy closing in, silence, six strikes, severance.
const FRENZY = 60, SILENCE = 240, STRIKE = 280, FINAL = 336, KILL = 380;
// what the rampage does to everyone else: [reach, damage]; players take half (see hitbox.js)
const PULSE = 10;               // ticks between hits, matching a mob's hurt cooldown
const OPENING = [5, 2], FRENZIED = [9, 2], VERDICT = [4, 3], SEVERANCE = [10, 14];

// lines shown while the frenzy builds: [tick, title, subtitle]
const RAVINGS = [
  [62, "§4§lThey are lying to you.", "§8§onone of them are real"],
  [80, "§4§lCan you hear us?", "§8§owe can hear you"],
  [98, "§4§lLouder.", "§8§othe blade is singing"],
  [116, "§4§lDo not turn around.", "§8§otoo late"],
  [134, "§4§lWho is holding the sword?", "§8§oit is not you"],
  [150, "§4§lYou asked for this.", "§8§oyou drew it first"],
  [166, "§4§lCUT THEM ALL.", "§8§oCUT  CUT  CUT  CUT"],
  [182, "§4§lWhere did your name go?", "§8§owe are keeping it"],
  [198, "§4§lThere is no one left.", "§8§oexcept you"],
  [212, "§4§lLET US OUT.", "§8§oLET US OUT LET US OUT"],
  [226, "§4§lWAKE UP.", "§8§oyou will not"],
];
// whispers that crowd the chat while it happens
const HISSES = ["give it to us", "it was always yours", "look closer", "he is still breathing", "the sheath is empty",
  "one of us one of us", "you are the crack", "do not stop now", "we remember you", "it opens", "behind your eyes", "sleep"];
// borrowed throats under the murmurs
const THROATS = ["ambient.cave", "mob.vex.ambient", "mob.evocation_illager.ambient", "mob.ghast.moan", "mob.wither.ambient", "mob.endermen.scream"];
// the six who strike, one word each
const VERDICTS = ["§4§lYOU", "§4§lLET", "§4§lUS", "§4§lIN", "§4§lSO", "§4§lBLEED"];

// several voices at once, slightly out of step with each other
function chorus(player, volume, pitches, gapTicks = 3) {
  pitches.forEach((pitch, i) => system.runTimeout(() => {
    if (player.isValid && executing.has(player.id)) playMurmur(player, volume, pitch);
  }, i * gapTicks));
}

// cutscene lines: everyone close by sees them, in the worst of the lettering
function say(player, title, subtitle) {
  const aloud = { loud: true, overlap: true }; // the voices pile up on each other
  for (const p of player.dimension.getPlayers({ location: player.location, maxDistance: 32 })) {
    shakyTitle(p, title, subtitle, 3, { stay: 28, fadeOut: 10 });
    voiceText(p, title, aloud) || voiceText(p, subtitle, aloud);
  }
}

function rampageDeath(player) {
  if (!player?.isValid || executing.has(player.id)) return;
  const id = player.id;
  executing.add(id);
  busy.add(id);
  charges.delete(id);
  acting.delete(id); // whatever was mid-swing is over
  player.setDynamicProperty("reality:scene", true); // leaving does not escape it
  try { player.addEffect("resistance", 600, { amplifier: 4, showParticles: false }); } catch {}

  const dim = player.dimension;
  const origin = { ...player.location };
  const chest = UP(origin, 1.2);
  const view = flat(player.getViewDirection());
  const front = Math.atan2(view.z, view.x);
  const wounds = [];
  const play = (name, pitch, volume = 4) => { try { dim.playSound(name, origin, { pitch, volume }); } catch {} };
  const around = (a, r) => {
    const o = { x: Math.cos(a), y: 0, z: Math.sin(a) };
    return { pos: add(origin, o, r), yaw: yawOf({ x: -o.x, y: 0, z: -o.z }) };
  };

  setCutsceneHud(player, "§0§0RVIG3:");
  lockPlayer(player, true);
  voidfall(player, KILL - 10);
  play("reality.break", 1);
  play("reality.death_scream", 1);
  say(player, "§4§l...", "§8§oSomething inside you just broke.");
  chorus(player, 1, [0.5, 0.75, 1.1], 7);

  // hits through open air only, and each one is shown landing
  const lash = (shape, damage) => {
    const struck = hitbox(player, dim, shape, damage, new Set(), { sight: chest });
    struck.slice(0, 6).forEach(({ at }) => {
      crescent(dim, at, { ...facing(chest, at), roll: rand(180), size: 2.2, variant: 3 }, 8);
      particle(dim, "reality:flash", at);
      sfx(dim, at, 0.8 + Math.random() * 0.2);
    });
  };
  const reachOf = ([r, damage]) => lash(cylinder(origin, r, 2, 5), damage);

  let age = 0, cuts = 0;
  const run = system.runInterval(() => {
    if (!player.isValid) {
      executing.delete(id);
      busy.delete(id);
      return system.clearRun(run);
    }
    if (!executing.has(id)) return system.clearRun(run);
    age++;
    hideSwords(player);
    try {
      if (gap(player.location, origin) > 0.15) player.teleport(origin, { facingLocation: add(origin, view, 4) });
    } catch {}
    if (age === 2) try { player.playAnimation("animation.reality.kneel", { blendOutTime: 0.25 }); } catch {}

    if (age < SILENCE && age % PULSE === 4) reachOf(age < FRENZY ? OPENING : FRENZIED);

    if (age < FRENZY) { // 1: slow close-up
      if (age % 2 === 0) setCutsceneCamera(player, origin, front + 0.9 - age * 0.012, 3.4 - age * 0.012, 1.0 + age * 0.008, 0.15);
      if (age % 16 === 1) { play("mob.warden.heartbeat", 1.1 - age * 0.008); playMurmur(player, 1, 0.9 - age * 0.006); }
      if (age === 30) { say(player, "§5§lCut.", "§8§oCut it. Cut it all out.");
        chorus(player, 0.9, [1.3, 0.6], 5); play("mob.endermen.stare", 0.5); }
      if (age === 46) play("mob.warden.sonic_charge", 0.6);
      return;
    }

    if (age < SILENCE) { // 2: the frenzy closes in, faster and higher
      const p = (age - FRENZY) / (SILENCE - FRENZY);
      if (age % 2 === 0) {
        const jump = Math.floor((age - FRENZY) / 40); // hard cut to a new angle every 2 s
        setCutsceneCamera(player, origin, front + jump * 2.3 + age * (0.02 + p * 0.03), 6 + p * 5 - (jump % 2) * 2, 2 + p * 3);
      }
      if (age === 110) setCutsceneHud(player, "§0§0RVIG2:");
      else if (age === 150) setCutsceneHud(player, "§0§0RVIG1:");
      else if (age === 190) setCutsceneHud(player, "§0§0RCLEAR");
      if (age % (p < 0.25 ? 5 : p < 0.5 ? 3 : p < 0.75 ? 2 : 1) === 0) {
        cuts++;
        const a = Math.random() * Math.PI * 2, rise = Math.random() * 1.2 - 0.25;
        const level = Math.sqrt(Math.max(0.05, 1 - rise * rise));
        const out = { x: Math.cos(a) * level, y: rise, z: Math.sin(a) * level };
        const at = add(chest, out, 9 - p * 7);
        addSlash(player, at, { yaw: Math.atan2(-out.x, out.z) * 180 / Math.PI, pitch: -Math.asin(rise) * 180 / Math.PI,
          roll: rand(180), size: 2 + p * 2.5, variant: Math.random() < 0.5 ? 1 : 5 }, { x: -out.x, y: -out.y, z: -out.z }, true);
        echoCut(player, at, cuts);
        sfx(dim, at, 0.75 + (cuts % 8) * 0.03 + p * 0.04); // rising scale, kept below finisher pitch
        if (cuts % 3 === 0) sfx(dim, origin, 0.85 + Math.random() * 0.15);
        if (cuts % 7 === 0) {
          wounds.push(at);
          fracture(dim, at, 0.8 + p, rand(180), 5);
          glass(dim, at, 0.5 + Math.random() * 1.2, 2);
        } else particle(dim, "reality:flash", at);
      }
      if (age % Math.max(6, Math.round(20 - p * 14)) === 0) {
        play("mob.warden.heartbeat", 0.8 + p * 0.7);
        shake(player, 0.08 + p * 0.35, 0.25);
      }
      for (const [when, title, subtitle] of RAVINGS)
        if (age === when) say(player, title, subtitle);
      if (age % Math.max(4, Math.round(16 - p * 12)) === 0) {
        const hiss = HISSES[Math.floor(Math.random() * HISSES.length)];
        try { player.sendMessage(whisper(hiss, p >= 0.5)); } catch {}
      }
      if (age % Math.max(10, Math.round(30 - p * 20)) === 5)
        play(THROATS[Math.floor(Math.random() * THROATS.length)], randRange(0.5, 1.3), 1 + p);
      // more voices pile on as it goes
      if (age % Math.max(8, Math.round(26 - p * 18)) === 0)
        chorus(player, 0.7 + p * 0.3, [0.8 - p * 0.35, randRange(1.0, 1.5), randRange(0.5, 0.7)].slice(0, 1 + Math.floor(p * 2.99)));
      if (age % 50 === 0) play("ambient.weather.thunder", 0.5 + p * 0.4, 2);
      return;
    }

    if (age < STRIKE) { // 3: silence, surrounded
      if (age === SILENCE) {
        for (let i = 0; i < 6; i++) {
          const s = around((i * Math.PI) / 3 + 0.5, 3.6);
          echo(dim, s.pos, s.yaw, 4, STRIKE - SILENCE + 4 + i * 8);
        }
        play("beacon.deactivate", 0.5);
        say(player, " ", "§8§oEvery one of them wears your face.");
        chorus(player, 0.5, [0.55, 0.5], 14);
      }
      if (age % 2 === 0) setCutsceneCamera(player, origin, front + (age - SILENCE) * 0.015, 4, 8);
      if (age === SILENCE + 20) play("mob.warden.heartbeat", 0.5);
      if (age === STRIKE - 12) play("mob.warden.sonic_charge", 1.4);
      return;
    }

    if (age < FINAL) { // 4: they cut through you one by one
      const i = (age - STRIKE) / 8;
      if (Number.isInteger(i) && i < 6) {
        const a = (i * Math.PI) / 3 + 0.5, s = around(a, 1.4);
        echo(dim, s.pos, s.yaw, i % 4, 14);
        crescent(dim, chest, { yaw: s.yaw, roll: i * 55 - 135, size: 4, variant: 3 }, 12);
        lash(sphere(chest, VERDICT[0]), VERDICT[1]);
        setCutsceneCamera(player, origin, a + 1.9, 4.2 - i * 0.2, 1.4 + (i % 3) * 0.9, 0.05);
        sfx(dim, chest, 0.75 + i * 0.05);
        say(player, VERDICTS[i], " ");
        playMurmur(player, 1, 0.6 + i * 0.12);
        glass(dim, chest, 1.6 - i * 0.18, 1.5);
        fracture(dim, add(chest, { x: rand(1), y: rand(0.6), z: rand(1) }), 0.7, rand(180), 4);
        shake(player, 0.3 + i * 0.08, 0.2);
      }
      return;
    }

    if (age === FINAL) { // 5: everything lands at once
      setCutsceneCamera(player, origin, front + 0.6, 6.8, 2.2, 0.05);
      shatter(player, true);
      reachOf(SEVERANCE);
      comboBurst(dim, UP(origin, 0.2));
      for (const w of wounds) emit(dim, "reality:void_shard", w, { size: 1.5, count: 8 });
      severPlayer(player, origin, facing(add(origin, view, -1.75), origin).yaw);
      flashScreen(player);
      shake(player, 0.9, 0.5);
      play("random.anvil_land", 0.5);
      play("mob.warden.sonic_boom", 0.7);
      finisher(dim, chest, 0.8);
      glass(dim, origin, 0.45, 3);
      system.runTimeout(() => play("reality.break", 0.6), 8);
      say(player, "§4§l斬", "§4§oSevered from reality.");
      chorus(player, 1, [0.45, 0.9, 1.4], 2);
      return;
    }
    if (age === FINAL + 20) { play("beacon.deactivate", 0.7); playMurmur(player, 0.8, 0.5); }
    if (age === FINAL + 30) say(player, " ", "§8§o...it is quiet now.");

    if (age >= KILL) {
      system.clearRun(run);
      const name = player.name;
      releaseControl(player);
      setSanity(player, SANITY_MAX);
      try { player.runCommand("effect @s invisibility 0"); } catch {}
      try { player.removeEffect("resistance"); } catch {}
      // swap the vanilla death message for ours, then put the world's setting back
      const rules = world.gameRules, showed = rules.showDeathMessages;
      try { rules.showDeathMessages = false; } catch {}
      try { player.kill(); } catch {}
      if (showed) world.sendMessage(`§4§o${name} was severed from reality.`);
      system.runTimeout(() => { try { rules.showDeathMessages = showed; } catch {} }, 4);
    }
  }, 1);
}

function triggerInsanity(player, s, tick) {
  if (executing.has(player.id)) return;
  if (s <= -25) {
    // Severe descent (-26% to -50%): frantic murmurs, double glitched floating words, subtle tremor
    playMurmur(player, randRange(0.85, 1.0), randRange(0.52, 0.80));
    if (Math.random() < 0.45) {
      system.runTimeout(() => {
        if (player.isValid && survival(player) && !executing.has(player.id) && getSanity(player) <= 0) {
          playMurmur(player, randRange(0.55, 0.8), randRange(0.45, 0.68));
        }
      }, 7);
    }
    if (Math.random() < 0.6) shake(player, 0.08, 0.2);

    const dir = Math.random() < 0.5 ? 1 : -1;
    const rawMain = Math.random() < 0.35 ? pick(GLITCH_WORDS) : pick(BREAKING_LINES);
    const main = corruptLetters(rawMain, 0.38, ["§4", "§c", "§5"]);
    const mainTilted = Math.random() < 0.7 ? tiltStagger(main, dir, 4) : main;
    const subRaw = pick(Math.random() < 0.55 ? BREAKING_LINES : UNEASY_LINES);
    const sub = corruptLetters(subRaw, 0.28, ["§5", "§d", "§4"]);
    try {
      shakyTitle(player, drift(mainTilted, 3, 30), drift(tiltStagger(sub, -dir, 3), 2, 26), stageOf(s), { fadeIn: 2, stay: 12, fadeOut: 6 });
    } catch {}
    nextVoiceAt.set(player.id, tick + Math.floor(randRange(24, 48)));
  } else if (s <= 0) {
    // Fracturing (0% to -25%): deeper murmurs & two drifting voices
    playMurmur(player, randRange(0.68, 0.88), randRange(0.68, 0.92));
    const dir = Math.random() < 0.5 ? 1 : -1;
    const main = corruptLetters(pick(BREAKING_LINES), 0.18, ["§5", "§c", "§d"]);
    const mainTilted = Math.random() < 0.6 ? tiltStagger(main, dir, 3) : main;
    const sub = corruptLetters(pick(UNEASY_LINES), 0.10, ["§7", "§5", "§8"]);
    try {
      shakyTitle(player, drift(mainTilted, 3, 28), drift(sub, 1, 24), stageOf(s), { fadeIn: 4, stay: 15, fadeOut: 9 });
    } catch {}
    nextVoiceAt.set(player.id, tick + Math.floor(randRange(44, 80)));
  } else {
    // Uneasy (25% to 1%): soft muffled murmur & a single drifting whisper
    playMurmur(player, randRange(0.40, 0.58), randRange(0.84, 1.04));
    const dir = Math.random() < 0.5 ? 1 : -1;
    const main = corruptLetters(pick(UNEASY_LINES), 0.05, ["§7", "§8", "§5"]);
    const mainTilted = Math.random() < 0.45 ? tiltStagger(main, dir, 2) : main;
    try {
      shakyTitle(player, drift(mainTilted, 3, 24), "", stageOf(s), { fadeIn: 6, stay: 18, fadeOut: 12 });
    } catch {}
    nextVoiceAt.set(player.id, tick + Math.floor(randRange(90, 150)));
  }
}

system.runInterval(() => {
  const tick = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      if (!survival(player) || executing.has(player.id) || tick < (hushed.get(player.id) ?? 0)) continue;
      const s = getSanity(player);
      if (s > 25) {
        nextVoiceAt.delete(player.id);
        continue;
      }
      const due = nextVoiceAt.get(player.id) ?? 0;
      if (tick >= due) triggerInsanity(player, s, tick);
    } catch {}
  }
}, 5);

// Ensure control/camera are always restored on respawn/leave
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  try { releaseControl(player); } catch {}
  if (initialSpawn && player.getDynamicProperty("reality:scene")) // left mid-scene: it starts again
    system.runTimeout(() => { if (player.isValid) rampageDeath(player); }, 60);
});
world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  try { if (deadEntity.typeId !== "minecraft:player") return; deadEntity.setDynamicProperty("reality:scene", undefined); releaseControl(deadEntity); } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  nextVoiceAt.delete(playerId);
  executing.delete(playerId);
  busy.delete(playerId);
});

export { triggerInsanity, rampageDeath, releaseControl, executing, hideSwords, showSwords };
