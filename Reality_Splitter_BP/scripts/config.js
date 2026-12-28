import { GameMode, system } from "@minecraft/server";

// ---------- shared constants ----------
export const BASE = "reality:splitter";
// how long each action keeps its own sword variant (each variant has its own first-person animation)
export const ACTION_TICKS = { flurry: 62, heaven: 26, rift: 12, ultimate: 100, heavy: 24 };
export const SWORDS = new Set([
  BASE,
  ...["ready", "sheathed", "hidden", "cut1", "cut2", "cut3", "cut4", ...Object.keys(ACTION_TICKS)].map((n) => `${BASE}_${n}`),
]);
export const SHEATHED = `${BASE}_sheathed`;
export const HIDDEN = `${BASE}_hidden`; // no model: used during the death cutscene
export const SAYA_FULL = "reality:saya_full";
export const SAYA_EMPTY = "reality:saya_empty";
// while drawn, the empty scabbard's id tells the resource pack how red the blade should be
export const SAYA_SOUR = [SAYA_EMPTY, ...[1, 2, 3].map((n) => `${SAYA_EMPTY}_s${n}`)];
export const SAYAS = new Set([SAYA_FULL, ...SAYA_SOUR]);
export const hushed = new Map(); // player id -> tick until which insanity titles leave the screen alone

// M1 cooldowns in ticks (20 = 1 second)
export const M1_COOLDOWN = 12;
export const FINISHER_COOLDOWN = 24;
// skill cooldowns in ticks. The HUD drain in ui/hud_screen.json is timed to these
export const SKILL_COOLDOWN = { flurry: 240, heaven: 300, blink: 80, rift: 300, ultimate: 1200 };

// ---------- shared mutable state ----------
export const charges = new Map();     // player id -> charge state
export const slashes = new Map();     // player id -> frozen slashes
export const acting = new Map();      // player id -> tick the current action started
export const drawn = new Set();
export const busy = new Set();
export const stance = new Map();   // player id -> parries left
export const STANCE_MAX = 5;
export const rifts = [];
export const debug = new Set();       // players with /scriptevent reality:debug on: no limits on skills
export const readyAt = new Map();     // keyed by player id
export const hitAt = new Map();       // keyed by player id
export const cutAt = new Map();       // keyed by player id
export const severed = new Map();     // entity id -> tick the blade last damaged it
export const taps = new Map();        // player id -> use start, to tell a tap from a hold
export const sheathedAt = new Map();  // player id -> tick sheathed

export let skillDamage = false;
export function setSkillDamage(value) {
  skillDamage = value;
}

export const lensHeld = new Set();  // players whose lens the drawn charge has pulled in
export function releaseLens(p) {
  if (lensHeld.delete(p.id)) try { p.runCommand("camera @s fov_clear 0.2 out_cubic"); } catch {}
}

// ---------- small helpers ----------
export const add = (a, b, s = 1) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const rand = (n) => (Math.random() - 0.5) * 2 * n;
export const flat = (v) => { const l = Math.hypot(v.x, v.z) || 1; return { x: v.x / l, y: 0, z: v.z / l }; };
export const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
export const UP = (p, h) => ({ x: p.x, y: p.y + h, z: p.z });
export const yawOf = (d) => Math.atan2(-d.x, d.z) * 180 / Math.PI;

export const particle = (dim, id, pos) => { try { dim.spawnParticle(id, pos); } catch {} };
export const sound = (dim, id, pos) => { try { dim.playSound(id, pos); } catch {} };
export const sfx = (dim, pos, pitch) => { try { dim.playSound("reality.slash", pos, { pitch: Math.min(pitch, 1) }); } catch {} };
export const finisher = (dim, pos, pitch = 1) => { try { dim.playSound("reality.finisher", pos, { pitch }); dim.playSound("reality.finisher_high", pos); } catch {} };
export const glass = (dim, pos, pitch, volume) => { try { dim.playSound("random.glass", pos, { pitch, volume }); } catch {} };
export const shake = (p, power, time) => { try { p.runCommand(`camerashake add @s ${power} ${time} positional`); } catch {} };

export const inventory = (p) => p.getComponent("minecraft:inventory")?.container;
export const holding = (p) => SWORDS.has(inventory(p)?.getItem(p.selectedSlotIndex)?.typeId);
export const isSheathed = (p) => inventory(p)?.getItem(p.selectedSlotIndex)?.typeId === SHEATHED;
export const survival = (p) => p.getGameMode() === GameMode.Survival;

export const dying = new Set();       // player id -> a death scene has him: no blade, no wings, no aura
export const bladePreview = new Map(); // player id -> an aura stage forced for testing

export const STUN_TICKS = 100;    // a broken stance lasts 5 s
export const STUN_DAMAGE = 2;     // and every blow taken meanwhile counts double
export const stunned = new Map(); // player id -> tick the stance break ends
export const isStunned = (p) => (stunned.get(p?.id) ?? 0) > system.currentTick;
