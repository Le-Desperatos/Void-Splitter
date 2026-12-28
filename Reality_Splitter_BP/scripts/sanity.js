import { comboActive, comboKey, comboCodes, style, hookCombo } from "./combo.js";
import { world, system } from "@minecraft/server";
import { debug } from "./config.js";
import { survival, stance, STANCE_MAX } from "./config.js";
import { hasSwordInHotbar } from "./offhand.js";
import { isCooling, cooldownKey, cooldownCodes } from "./cooldowns.js";

// ---------- sanity: survival only. The sword's attacks spend it, time gives it back ----------
const SANITY_MAX = 100, SANITY_MIN = -50, SANITY_REGEN = 1; // REGEN = points returned every 2 s
const SANITY_COST = { slash: 1, flurry: 11, heaven: 9, blink: 5, rift: 6, ultimate: 25, heavy: 5, rend: 16, ties: 14, fold: 12 };
const sanity = new Map(); // player id -> current value
const notes = new Map();  // player id -> { text, until }
const getSanity = (p) => sanity.get(p.id) ?? p.getDynamicProperty("reality:sanity") ?? SANITY_MAX;
function setSanity(p, value) {
  const v = Math.max(SANITY_MIN, Math.min(SANITY_MAX, value));
  sanity.set(p.id, v);
  p.setDynamicProperty("reality:sanity", v);
}
// textures/ui/sanity: wisp_00..20 is the sanity left, void_01..10 how far below zero (execution at -50).
// ui/hud_screen.json picks one by these invisible colour codes
function sanityBar(value) {
  const below = value < 0;
  const level = below ? Math.min(10, Math.ceil(-value / 5)) : Math.min(20, Math.ceil(value / SANITY_MAX * 20));
  return `§f§${below ? 1 : 0}§${Math.floor(level / 10)}§${level % 10}§r`;
}
const barShown = (p) => survival(p) && hasSwordInHotbar(p);
const hudShown = new Set();
let isCutsceneActive = () => false;
export function inCutscene(p) { return isCutsceneActive(p); }
function setCutsceneCheck(fn) {
  isCutsceneActive = fn;
}
function insanityTier(value) {
  if (value <= -25) return 3;
  if (value <= 0) return 2;
  if (value <= 25) return 1;
  return 0;
}
const HUD_CLEAR = "§0§0RCLEAR";
// screen effects put on this player by others (entangle.js supplies the codes)
let afflictCodes = () => "";
export function setAfflictProvider(fn) { afflictCodes = fn; }
// Every action-bar message rebuilds the HUD and restarts its animations, so only send what changed.
// The slow keep-alive brings it back if something else took the action bar.
const HUD_KEEPALIVE = 100; // ticks
const sent = new Map(); // player id -> { text, tick }
// cool is the cooldownKey: the bars drain on the client, so a draining bar alone never resends
function sendHud(p, head, tail = "", cool = "") {
  const combo = head === HUD_CLEAR ? "" : comboKey(p.id);
  const tie = head === HUD_CLEAR ? "" : afflictCodes(p.id);
  const key = head + cool + combo + tail + tie, last = sent.get(p.id), now = system.currentTick;
  if (last?.key === key && now - last.tick < HUD_KEEPALIVE) return;
  const note = activeNote(p), fresh = note && now - note.born < IN_TICKS && head !== HUD_CLEAR;
  p.onScreenDisplay.setActionBar(head + (cool && cooldownCodes(p.id)) + tail + (fresh ? FRESH : "") + (head === HUD_CLEAR ? "" : comboCodes(p.id)) + tie);
  sent.set(p.id, { key, tick: now });
}
// cooldown icons show in every game mode, as long as the sword is on the hotbar
const coolingShown = (p) => isCooling(p.id) && hasSwordInHotbar(p);
const coolKey = (p) => (coolingShown(p) ? cooldownKey(p.id) : "");
const coolDrawn = new Map(); // player id -> the cooldowns currently on screen
// ---------- crack frames: 12 cumulative images, one more every 6.25 sanity below 25 ----------
const CRACK_FRAMES = 12;
const cracks = new Map(); // player id -> frame currently on screen
const crackFrame = (value) => value > 25 ? 0 : Math.min(CRACK_FRAMES, Math.floor((25 - value) / 6.25) + 1);
// invisible colour codes that hud_screen.json matches on, so they never show in the bar
const crackMark = (frame) => frame ? `§8§${frame.toString(16)}§9` : "";
function clearHudNow(p) {
  reels.delete(p.id);
  notes.delete(p.id);
  hudShown.delete(p.id);
  cracks.delete(p.id);
  sent.delete(p.id);
  coolDrawn.delete(p.id);
  try { p.onScreenDisplay.setActionBar(HUD_CLEAR); } catch {}
}
const reels = new Map(); // player id -> { token, note } while a cutscene owns the HUD
const BLANK_REEL = "§0§0REND:"; // draws nothing itself, only carries the line
function paintCutscene(p) {
  const reel = reels.get(p.id);
  if (!reel || !p.isValid) return;
  // the cutscene's three vignette stages map to full, two thirds and one third of the cracks
  const stage = Number(/RVIG(\d)/.exec(reel.token)?.[1] ?? 0);
  let line = "";
  const note = reel.note, now = system.currentTick;
  if (note && now < note.until) {
    const mark = note.until - now <= OUT_TICKS ? LEAVE : now - note.born < IN_TICKS ? FRESH : "";
    line = (/^§[c4]/.test(note.text) ? PLATE_WARN : PLATE) + wrap(note.text) + mark;
  }
  try { p.onScreenDisplay.setActionBar(reel.token + crackMark(stage * 4) + line); } catch {}
}
function setCutsceneHud(p, token) {
  sent.delete(p.id);
  coolDrawn.delete(p.id);
  if (!token || token === HUD_CLEAR) {
    // a scene dropping its overlay must not cut off the line being said
    const note = reels.get(p.id)?.note;
    if (note && system.currentTick < note.until) {
      reels.set(p.id, { token: BLANK_REEL, note });
      return paintCutscene(p);
    }
    reels.delete(p.id);
    hudShown.delete(p.id);
    try { p.onScreenDisplay.setActionBar(HUD_CLEAR); } catch {}
    return;
  }
  hudShown.add(p.id);
  reels.set(p.id, { token, note: reels.get(p.id)?.note });
  paintCutscene(p);
}
// a line on the message plate during a cutscene, where notify() stays silent
function cutsceneNote(p, text) {
  let reel = reels.get(p.id);
  if (!reel) { reels.set(p.id, reel = { token: BLANK_REEL }); hudShown.add(p.id); }
  const born = system.currentTick, note = { text, born, until: born + NOTE_TICKS };
  reel.note = note;
  paintCutscene(p);
  // once more to start the glitch-out, and once to take it away
  for (const wait of [NOTE_TICKS - OUT_TICKS, NOTE_TICKS]) system.runTimeout(() => {
    if (reels.get(p.id)?.note === note) paintCutscene(p);
  }, wait);
}
// ---------- the sword's messages: a slash plate under the skill titles (ui/hud_screen.json) ----------
// invisible codes that pick the violet or red plate, and glitch it in (FRESH) or out (LEAVE)
const PLATE = "§b§b§5", PLATE_WARN = "§b§b§c", FRESH = "§b§b§b", LEAVE = "§b§b§a";
const NOTE_TICKS = 40;  // how long a message stays
const IN_TICKS = 5;     // a redraw this soon replays the glitch-in instead of cutting it off
const OUT_TICKS = 8;    // the last ticks glitch out: same length as note_out_* in hud_screen.json
const WRAP = 30; // letters per line
// a message can also set its own line breaks
const wrap = (text) => text.split("\n").map(wrapLine).join("\n");
function wrapLine(text) {
  let out = "", length = 0, style = "";
  for (const word of text.split(" ")) {
    const n = word.replace(/§./g, "").length;
    if (length && length + 1 + n > WRAP) { out += `\n${style}${word}`; length = n; }
    else { out += (out ? " " : "") + word; length += (length ? 1 : 0) + n; }
    style += (word.match(/§./g) ?? []).join("");
  }
  return out;
}
const activeNote = (p) => {
  const note = notes.get(p.id);
  return note && system.currentTick < note.until ? note : undefined;
};
const noteLine = (p) => {
  const note = activeNote(p);
  if (!note) return "";
  const leaving = note.until - system.currentTick <= OUT_TICKS;
  return (/^§[c4]/.test(note.text) ? PLATE_WARN : PLATE) + wrap(note.text) + (leaving ? LEAVE : "");
};
// ---------- the eye's victims: their own sanity bar, with phases at 50, 35 and 20 ----------
const victims = new Map(); // player id -> the eye's sanity (100 to 0)
const victimTier = (v) => (v <= 20 ? 3 : v <= 35 ? 2 : v <= 50 ? 1 : 0);
const victimFrame = (v) => v > 50 ? 0 : Math.min(CRACK_FRAMES, Math.floor((50 - v) / (50 / CRACK_FRAMES)) + 1);
const frameOf = (p, offset = 0) => victims.has(p.id) ? victimFrame(victims.get(p.id) - offset) : crackFrame(getSanity(p) - offset);
const getVictim = (p) => victims.get(p.id);
function setVictim(p, value) {
  if (value === victims.get(p.id)) return;
  if (value === undefined) { victims.delete(p.id); cracks.delete(p.id); }
  else victims.set(p.id, value);
  sent.delete(p.id);
  drawHud(p);
  if (value === undefined && !hudShown.has(p.id)) try { p.onScreenDisplay.setActionBar(HUD_CLEAR); } catch {}
}
function drawHud(p) {
  if (isCutsceneActive(p)) return;
  const v = victims.get(p.id);
  const cool = coolKey(p);
  coolDrawn.set(p.id, cool);
  if (v !== undefined) {
    sendHud(p, `§0§0RSAN${victimTier(v)}:` + crackMark(cracks.get(p.id) ?? 0), sanityBar(v) + noteLine(p), cool);
    hudShown.add(p.id);
    return;
  }
  const s = getSanity(p);
  const tier = survival(p) ? insanityTier(s) : 0;
  if (barShown(p)) {
    // Clean sanity bar HUD above hunger + purple vignette + animated cracks (no giant action-bar box).
    sendHud(p, `§0§0RSAN${tier}:` + crackMark(cracks.get(p.id) ?? 0), `§7§${stance.get(p.id) ?? STANCE_MAX}§7` + sanityBar(s) + noteLine(p), cool);
    hudShown.add(p.id);
  } else if (cool) {
    // no sanity bars (creative): just the icons and the current message
    sendHud(p, "§0§0RSAN0:", "§r" + noteLine(p), cool);
    hudShown.add(p.id);
  } else if (tier > 0) {
    // Sword is sheathed/away: keep purple vignette + animated cracks active.
    sendHud(p, `§0§0RVIG${tier}:` + crackMark(cracks.get(p.id) ?? 0), noteLine(p));
    hudShown.add(p.id);
  } else if (activeNote(p) || comboActive(p.id) || afflictCodes(p.id)) {
    sendHud(p, "§0§0RSAN0:", "§r" + noteLine(p));
    hudShown.add(p.id);
  } else if (hudShown.delete(p.id)) {
    // Non-empty reset token forces hud_actionbar_text_factory to clear immediately.
    sendHud(p, HUD_CLEAR);
  }
}
// numbers and charge pips ticking over don't count as a new message
const shape = (text) => text.replace(/§./g, "").replace(/[0-9:◆◇]/g, "");
// ticks: how long it stays. soft: a passing number or status that must not wipe a spoken line
function notify(p, text, { ticks = NOTE_TICKS, soft = false } = {}) {
  if (!p?.isValid || isCutsceneActive(p)) return;
  const now = system.currentTick, last = notes.get(p.id);
  // a box already glitching out counts as gone, so a repeat glitches back in
  const showing = last && now < last.until - OUT_TICKS;
  if (soft && showing && last.spoken) return;
  const born = showing && shape(last.text) === shape(text) ? last.born : now;
  const until = now + ticks;
  notes.set(p.id, { text, until, born, spoken: ticks > NOTE_TICKS });
  // redraw only when the message changes: every redraw restarts the vignette's pulse
  if (!showing || last.text !== text) drawHud(p);
  // and on the exact ticks it starts to glitch out and goes, unless it was renewed meanwhile
  for (const wait of [ticks - OUT_TICKS, ticks]) system.runTimeout(() => {
    if (p.isValid && notes.get(p.id)?.until === until) drawHud(p);
  }, wait);
}
let onSanityBreak = null;
function setSanityBreakHandler(fn) {
  onSanityBreak = fn;
}
// true = this cost broke the mind: the execution owns the player now, so the skill must stop
function spend(p, action, cost = SANITY_COST[action]) {
  style(p, action);
  // every skill passes through here once as it starts; the basic M1 slash is not a skill
  if (action !== "slash" && action !== "kill") try { p.dimension.playSound("reality.click", p.location); } catch {}
  if (!survival(p) || debug.has(p.id)) return false;
  const next = getSanity(p) - cost;
  setSanity(p, next);
  if (next <= SANITY_MIN) {
    if (onSanityBreak) onSanityBreak(p);
    else { try { p.kill(); } catch {} }
    return true;
  }
  drawHud(p);
  return false;
}
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      const want = !isCutsceneActive(p) && (afflictCodes(p.id) !== "" || victims.has(p.id) || activeNote(p) !== undefined || comboActive(p.id) || barShown(p) || coolingShown(p) || (survival(p) && insanityTier(getSanity(p)) > 0));
      const had = hudShown.has(p.id);
      if (want !== had) drawHud(p);
    } catch {}
  }
}, 2);
// icons appear and vanish on the tick a cooldown starts or ends
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      if (!isCutsceneActive(p) && coolKey(p) !== (coolDrawn.get(p.id) ?? "")) drawHud(p);
    } catch {}
  }
}, 1);
// Walk the cracks one frame at a time, so a big sanity loss visibly spreads instead of jumping.
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      if (isCutsceneActive(p)) continue;
      const shown = cracks.get(p.id) ?? 0, alive = victims.has(p.id) || survival(p);
      let next = shown;
      if (alive && frameOf(p) > shown) next = shown + 1;
      // healing closes them only once sanity is 3 past the step, so they don't flicker on a boundary
      else if (!alive || frameOf(p, 3) < shown) next = shown - 1;
      if (next === shown || next < 0) continue;
      cracks.set(p.id, next);
      drawHud(p);
      if (next > shown) p.playSound("random.glass", { volume: 0.2, pitch: 1.3 + Math.random() * 0.5 });
    } catch {}
  }
}, 3);
// Heal 1% (1 of 100) every 2 seconds (40 ticks), independent of start tick.
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      if (getSanity(p) < SANITY_MAX) setSanity(p, getSanity(p) + SANITY_REGEN);
    } catch {}
  }
}, 40);
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    try {
      if (!isCutsceneActive(p) && (afflictCodes(p.id) !== "" || victims.has(p.id) || comboActive(p.id) || barShown(p) || coolingShown(p) || hudShown.has(p.id) || (survival(p) && insanityTier(getSanity(p)) > 0))) drawHud(p);
    } catch {}
  }
}, 10);
world.afterEvents.entityDie.subscribe(({ deadEntity: p }) => {
  try { if (p.typeId === "minecraft:player") { setSanity(p, SANITY_MAX); cracks.delete(p.id); sent.delete(p.id); } } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => { sanity.delete(playerId); victims.delete(playerId); notes.delete(playerId); hudShown.delete(playerId); cracks.delete(playerId); sent.delete(playerId); coolDrawn.delete(playerId); });
world.afterEvents.playerDimensionChange.subscribe(({ player }) => { sent.delete(player.id); });

hookCombo(drawHud, (p) => isCutsceneActive(p), (p, amount) => {
  if (!survival(p)) return;
  setSanity(p, getSanity(p) + amount);
  drawHud(p);
});

export {
  SANITY_MAX,
  SANITY_MIN,
  SANITY_REGEN,
  SANITY_COST,
  getSanity,
  setSanity,
  sanityBar,
  barShown,
  drawHud,
  notify,
  spend,
  setSanityBreakHandler,
  setCutsceneCheck,
  setCutsceneHud,
  cutsceneNote,
  clearHudNow,
  setVictim,
  getVictim,
};

// how far the blade and its cuts have soured: 0 violet, 3 red
export const sourStage = (s) => (s > 25 ? 0 : s > 0 ? 1 : s > -25 ? 2 : 3);
