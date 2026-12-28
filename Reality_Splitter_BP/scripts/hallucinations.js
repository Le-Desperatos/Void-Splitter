import { born } from "./effects.js";
// ---------- hallucinations: figures that crowd you, seen and heard by you alone ----------
// the sword's own curse starts at 0 sanity (and bites); the eye's victims see them from 50, harmless
import { world, system } from "@minecraft/server";
import { add, rand, flat, yawOf, survival, shake } from "./config.js";
import { SANITY_MAX, SANITY_MIN, getSanity, setSanity, drawHud, getVictim } from "./sanity.js";
import { executing } from "./insanity.js";

const WALK = 1, RUN = 2, FLOAT = 4, UPSIDE = 10, POSES = 11;
const figures = new Map(); // player id -> [{ e, pose, pos, until }]
const nextAt = new Map();  // player id -> tick the next one may appear
const biteAt = new Map();  // player id -> tick one may lunge
const BITE_COST = 1;

// one of them stops watching and comes at you: a white slash, no health lost, a little sanity gone
function bite(player, list, now) {
  const f = list[Math.floor(Math.random() * list.length)];
  if (!f) return;
  f.lunge = now + 6;
  f.until = now + 8;
}
function struck(player) {
  const view = player.getViewDirection(), at = add(player.getHeadLocation(), view, 1.2);
  try { player.spawnParticle("reality:parry_line", at); } catch {}
  try { player.playSound("reality.slash", { location: at, pitch: 0.7 }); } catch {}
  shake(player, 0.35, 0.2);
  const s = getSanity(player);
  setSanity(player, Math.max(Math.min(s, SANITY_MIN + 1), s - BITE_COST));
  drawHud(player);
}

const drop = (f) => { try { if (f.e.isValid) f.e.remove(); } catch {} };
function clear(id) {
  figures.get(id)?.forEach(drop);
  figures.delete(id);
}

// anywhere around you: any side, behind, on the ground or hanging in the air above
function place(player) {
  const a = Math.random() * Math.PI * 2, p = player.location, dim = player.dimension;
  const aloft = Math.random() < 0.45;
  const r = aloft ? 1 + Math.random() * 8 : 4 + Math.random() * 7;
  const spot = { x: p.x + Math.cos(a) * r, y: p.y + 3, z: p.z + Math.sin(a) * r };
  if (!aloft) {
    const hit = dim.getBlockFromRay(spot, { x: 0, y: -1, z: 0 }, { maxDistance: 8 });
    if (hit) return { ...spot, y: hit.block.location.y + hit.faceLocation.y };
  }
  spot.y = p.y + 2.5 + Math.random() * 5;
  return dim.getBlock(spot)?.isAir ? spot : undefined;
}

// turn a figure (and its head) toward you
function watch(f, player) {
  const p = player.location;
  const d = { x: p.x - f.pos.x, y: 0, z: p.z - f.pos.z };
  const pitch = Math.atan2(f.pos.y - p.y, Math.hypot(d.x, d.z)) * 180 / Math.PI;
  f.e.setProperty("reality:yaw", yawOf(flat(d)));
  f.e.setProperty("reality:pitch", Math.max(-80, Math.min(80, pitch)));
}

function summon(player, depth, now, face) {
  const pos = face ?? place(player);
  if (!pos) return;
  const pose = face ? 0 : Math.floor(Math.random() * POSES);
  if (pose === FLOAT) pos.y += 1.2 + Math.random();
  if (pose === UPSIDE) pos.y += 1.5;
  const life = face ? 1.3 : pose === RUN ? 2 : 3 + Math.random() * 3;
  try {
    const e = player.dimension.spawnEntity("reality:hallucination", pos); born.add(e.id);
    const f = { e, pose, pos, until: now + Math.floor(life * 20) };
    e.setProperty("reality:pose", pose);
    e.setProperty("reality:life", life);
    watch(f, player);
    // the figure is hidden on every screen except the sufferer's
    const reveal = () => { try { player.setPropertyOverrideForEntity(e, "reality:seen", true); } catch {} };
    reveal();
    system.runTimeout(reveal, 2);
    const list = figures.get(player.id) ?? [];
    list.push(f);
    figures.set(player.id, list);
    if (Math.random() < 0.3 + depth * 0.4) player.playSound("reality.murmur", { volume: 0.3 + depth * 0.4, pitch: 0.6 + Math.random() * 0.8, location: pos });
  } catch {}
}

// after a blackout: one of them is standing right in front of you
export function confront(player) {
  const view = flat(player.getViewDirection()), pos = add(player.location, view, 2.8);
  try { if (!player.dimension.getBlock({ x: pos.x, y: pos.y + 1, z: pos.z })?.isAir) return; } catch { return; }
  summon(player, 1, system.currentTick, pos);
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      const sanity = getSanity(player);
      const mind = getVictim(player);
      const cursed = sanity <= 0 && survival(player);
      const haunted = !cursed && mind !== undefined && mind <= 50;
      if (executing.has(player.id) || (!cursed && !haunted)) { clear(player.id); biteAt.delete(player.id); continue; }
      const depth = cursed ? Math.min(1, -sanity / (SANITY_MAX / 2)) : Math.min(1, (50 - mind) / 50);
      const list = (figures.get(player.id) ?? []).filter((f) => {
        const p = player.location;
        if (f.lunge && !cursed) { drop(f); return false; }
        if (f.lunge) {
          const k = 1 / Math.max(1, f.lunge - now + 1);
          f.pos = { x: f.pos.x + (p.x - f.pos.x) * k, y: f.pos.y + (p.y - f.pos.y) * k, z: f.pos.z + (p.z - f.pos.z) * k };
          if (now >= f.lunge || !f.e.isValid) { struck(player); drop(f); return false; }
          f.e.teleport(f.pos);
          watch(f, player);
          return true;
        }
        const near = Math.hypot(p.x - f.pos.x, p.y - f.pos.y, p.z - f.pos.z); // gone when you get close
        if (now >= f.until || !f.e.isValid || f.e.dimension.id !== player.dimension.id || near < 2.2 || near > 24) {
          drop(f);
          return false;
        }
        const speed = f.pose === RUN ? 0.14 : f.pose === WALK ? 0.05 : 0; // walkers and runners come for you
        f.pos = add(f.pos, flat({ x: p.x - f.pos.x, y: 0, z: p.z - f.pos.z }), speed);
        f.e.teleport(f.pos);
        watch(f, player);
        return true;
      });
      figures.set(player.id, list);
      if (cursed && sanity <= -25) {
        if (!biteAt.has(player.id)) biteAt.set(player.id, now + 100);
        else if (now >= biteAt.get(player.id)) {
          bite(player, list, now);
          biteAt.set(player.id, now + 160 + Math.floor(Math.random() * 120));
        }
      } else biteAt.delete(player.id);
      if (now >= (nextAt.get(player.id) ?? 0) && list.length < 2 + Math.round(depth * 6)) {
        summon(player, depth, now);
        nextAt.set(player.id, now + Math.round(40 - depth * 32));
      }
    } catch {}
  }
}, 1);

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  clear(playerId);
  nextAt.delete(playerId);
});
