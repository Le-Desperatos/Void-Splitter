// ---------- paranoia: the smaller things a failing mind does, heard and seen by its owner alone ----------
// 25 and below: noises behind you.  0 and below: a heartbeat, eyes at the edge of sight, false messages.
// -25 and below: blackouts.  -35: one clear warning before the break.
import { world, system } from "@minecraft/server";
import { add, flat, survival, busy, hushed, shake } from "./config.js";
import { getSanity, notify } from "./sanity.js";
import { executing } from "./insanity.js";
import { isRending } from "./rend.js";
import { shakyTitle } from "./textfx.js";
import { confront } from "./hallucinations.js";

const minds = new Map(); // player id -> timers and whatever is watching
const range = (min, max) => min + Math.floor(Math.random() * (max - min));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const hear = (player, id, location, volume, pitch = 1) => { try { player.playSound(id, { location, volume, pitch }); } catch {} };

// a spot relative to where the player is looking: turn 0 = ahead, PI = behind
function spot(player, turn, distance, height) {
  const f = flat(player.getViewDirection()), a = Math.atan2(f.z, f.x) + turn, p = player.location;
  return { x: p.x + Math.cos(a) * distance, y: p.y + height, z: p.z + Math.sin(a) * distance };
}

// ---------- noises that are not there ----------
const FLOORS = ["step.stone", "step.wood", "step.gravel"];
const NOISES = [ // [sound, pitch, lowest tier that hears it]
  ["random.door_open", 0.8, 1], ["random.chestopen", 0.7, 1], ["ambient.cave", 1, 1],
  ["mob.zombie.say", 0.7, 2], ["random.bow", 0.8, 2], ["random.fuse", 1, 2],
  ["mob.zombie.wood", 0.8, 3], ["mob.endermen.stare", 0.6, 3],
];
// footsteps that walk up behind you and stop
function footsteps(player) {
  const id = pick(FLOORS), side = (Math.random() - 0.5) * 0.7;
  [7, 5.8, 4.6, 3.4, 2.2].forEach((d, i) => system.runTimeout(() => {
    if (player.isValid && !executing.has(player.id)) hear(player, id, spot(player, Math.PI + side, d, 0), 0.5 + i * 0.12);
  }, i * 8));
}
function noise(player, tier) {
  if (Math.random() < 0.4) return footsteps(player);
  const [id, pitch] = pick(NOISES.filter((n) => n[2] <= tier));
  hear(player, id, spot(player, Math.PI + (Math.random() - 0.5) * 2, range(3, 7), 1), 0.8, pitch);
}

// ---------- eyes that watch from the edge of sight, and are gone when you look ----------
function openEyes(player, m, now) {
  const turn = (Math.random() < 0.5 ? 1 : -1) * (0.7 + Math.random() * 0.9);
  const at = spot(player, turn, range(8, 14), 1.4 + Math.random() * 1.8);
  try {
    const head = player.getHeadLocation();
    const d = { x: at.x - head.x, y: at.y - head.y, z: at.z - head.z }, far = Math.hypot(d.x, d.y, d.z);
    if (!player.dimension.getBlock(at)?.isAir) return;
    if (player.dimension.getBlockFromRay(head, { x: d.x / far, y: d.y / far, z: d.z / far }, { maxDistance: far })) return;
  } catch { return; }
  m.eyes.push({ at, born: now, until: now + range(60, 110) });
}
function watch(player, m, now) {
  const head = player.getHeadLocation(), view = player.getViewDirection();
  m.eyes = m.eyes.filter((e) => {
    const d = { x: e.at.x - head.x, y: e.at.y - head.y, z: e.at.z - head.z }, far = Math.hypot(d.x, d.y, d.z) || 1;
    const seen = (d.x * view.x + d.y * view.y + d.z * view.z) / far > 0.975;
    if (now >= e.until || far < 4) return false;
    if (seen && now - e.born > 6) { hear(player, "reality.murmur", e.at, 0.7, 0.6); return false; }
    if ((now - e.born) % 41 >= 4) try { player.spawnParticle("reality:insane_eyes", e.at); } catch {} // they blink
    return true;
  });
}

// ---------- messages nobody sent ----------
const lies = (name) => [
  "§7§oKurobushi whispers to you: do not turn around",
  `§7§o${name} whispers to you: i am still in the sword`,
  "§7§oKurobushi whispers to you: draw it",
  `§7§o${name} whispers to you: that is not me`,
  "§eKurobushi is watching you",
  `§e${name} was never here`,
  "§eKurobushi joined the game",
  `§e${name} joined the game`,
  "§7§oKurobushi whispers to you: behind you",
  `§7§o${name} whispers to you: let me back in`,
  `§e${name} left the game`,
];

// the eyes shut on their own, and something is closer when they open
function blackout(player) {
  try {
    player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.12, holdTime: 0.3, fadeOutTime: 0.2 } });
  } catch {}
  system.runTimeout(() => {
    if (!player.isValid || executing.has(player.id)) return;
    confront(player);
    hear(player, "reality.murmur", player.location, 1, 0.5);
    shake(player, 0.25, 0.3);
  }, 5);
}

function warn(player, now) {
  hushed.set(player.id, now + 70);
  shakyTitle(player, "", "§4§lone more.", 3, { stay: 50, fadeOut: 14 });
  notify(player, "§c§lYour mind is about to break. §7Sheathe and crouch.");
  hear(player, "mob.warden.heartbeat", player.location, 1, 0.6);
  shake(player, 0.3, 0.6);
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const id = player.id;
      if (executing.has(id) || !survival(player)) { minds.delete(id); continue; }
      const s = getSanity(player);
      let m = minds.get(id);
      if (s > 25) {
        if (m?.lost) { // back from the far side
          hear(player, "beacon.activate", player.location, 0.4, 1.5);
          notify(player, "§b§oThe voices fade...");
        }
        minds.delete(id);
        continue;
      }
      if (!m) minds.set(id, (m = { noise: now + 120, beat: now, eye: now + 60, lie: now + 500, blink: now + 300, warned: false, lost: false, eyes: [] }));
      if (s <= 0) m.lost = true;
      if (s > -20) m.warned = false;
      if (isRending(player)) continue;
      const tier = s <= -25 ? 3 : s <= 0 ? 2 : 1;

      if (m.eyes.length && now % 2 === 0) watch(player, m, now);
      if (s <= 0 && now >= m.beat) { // faster and louder the further gone
        const deep = Math.min(1, -s / 50);
        hear(player, "mob.warden.heartbeat", player.location, 0.35 + deep * 0.5, 0.85 + deep * 0.3);
        if (tier === 3) shake(player, 0.03 + deep * 0.04, 0.15);
        m.beat = now + Math.round(46 - deep * 28);
      }
      if (s <= -35 && !m.warned) { m.warned = true; warn(player, now); }
      if (now < (hushed.get(id) ?? 0)) continue; // a skill has the screen
      if (now >= m.noise) {
        noise(player, tier);
        m.noise = now + (tier === 3 ? range(90, 170) : tier === 2 ? range(160, 280) : range(260, 440));
      }
      if (tier >= 2 && now >= m.eye) {
        if (m.eyes.length < (tier === 3 ? 3 : 1)) openEyes(player, m, now);
        m.eye = now + (tier === 3 ? range(40, 100) : range(100, 220));
      }
      if (tier >= 2 && now >= m.lie) {
        player.sendMessage(pick(lies(player.name)));
        m.lie = now + (tier === 3 ? range(500, 900) : range(900, 1500));
      }
      if (tier === 3 && now >= m.blink && !busy.has(id)) {
        blackout(player);
        m.blink = now + range(440, 760);
      }
    } catch {}
  }
}, 1);

world.afterEvents.entityDie.subscribe(({ deadEntity }) => { try { minds.delete(deadEntity.id); } catch {} });
world.afterEvents.playerLeave.subscribe(({ playerId }) => minds.delete(playerId));
