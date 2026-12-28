import { world, system } from "@minecraft/server";
import {
  SWORDS,
  SHEATHED,
  HIDDEN,
  dying,
  BASE,
  inventory,
  charges,
  slashes,
  acting,
  drawn,
  releaseLens,
  busy,
  taps,
  sheathedAt,
  add,
  rand,
  particle,
  sound,
  holding,
  isSheathed,
} from "./config.js";
import { hipScabbard, stow } from "./offhand.js";
import { isReady } from "./cooldowns.js";
import "./debug.js";
import "./god.js";
import { notify, setSanityBreakHandler, setCutsceneCheck } from "./sanity.js";
import { remove, lights, light, sweepLights, lift, shatter, emit } from "./effects.js";
import { rampageDeath, releaseControl, executing } from "./insanity.js";

import { setSword, sheathe, unsheathe, noto, draw, swing } from "./sword.js";
import { wisps, releaseWisps, tickWisps } from "./combat_fx.js";
import { flurry, heavenly, blink, showAim, tickRifts, menu, armed, tryHeavy, HEAVY_CHARGE, HEAVY_GRACE } from "./skills.js";
import { tears, closeTears, ultimate } from "./ultimate.js";

import { closeSky, dropSky, tickSky } from "./sky.js";
import "./hallucinations.js";
import "./paranoia.js";
import "./features.js";
import { startHold, stopHold, tickHold, dropHold, isRending, holds } from "./rend.js";
import { isStunned } from "./config.js";
import { parriedSince } from "./parry.js";
import "./entangle.js";
import "./ties.js";
import "./fold.js";
import "./blade_fx.js";
import "./charge_fx.js";
import "./gaze.js";
import { finalSever } from "./final.js";
import { finalReady } from "./seals.js";

// wire sanity to the execution cutscene and the cutscene check (must run after the imports)
setSanityBreakHandler(rampageDeath);
setCutsceneCheck((p) => executing.has(p.id) || isRending(p));

// ---------- controls: hold use to charge, then switch to hotbar slot 1, 2 or 3 ----------
world.afterEvents.itemStartUse.subscribe(({ source, itemStack }) => {
  if (executing.has(source.id) || isStunned(source) || !SWORDS.has(itemStack.typeId)) return;
  if (itemStack.typeId === SHEATHED) return startHold(source); // tap draws, hold readies the sheathed skills
  taps.set(source.id, { at: system.currentTick, slot: source.selectedSlotIndex });
  armed.delete(source.id);
  charges.set(source.id, { start: system.currentTick, slot: source.selectedSlotIndex });
});
world.afterEvents.itemStopUse.subscribe(({ source }) => {
  if (executing.has(source.id) || isStunned(source) || stopHold(source)) return;
  const c = charges.get(source.id);
  if (c) {
    c.stopped = system.currentTick;
    if (c.stopped - c.start >= HEAVY_CHARGE && source.selectedSlotIndex === c.slot)
      armed.set(source.id, { slot: c.slot, until: c.stopped + HEAVY_GRACE });
  }
  const tap = taps.get(source.id);
  taps.delete(source.id);
  // a quick tap sheathes; holding guards or charges, and a tap that caught a blow stays drawn
  if (tap && system.currentTick - tap.at < 8 && source.selectedSlotIndex === tap.slot && !parriedSince(source.id, tap.at)) noto(source, closeTears);
});
world.afterEvents.playerSwingStart.subscribe(({ player, swingSource }) => {
  if (executing.has(player.id) || isStunned(player) || isRending(player) || !holding(player)) return;
  const drew = isSheathed(player);
  if (!drew && (!swingSource || swingSource === "Attack" || swingSource === "Mine") && tryHeavy(player)) return;
  if (drew) {
    if (system.currentTick - (sheathedAt.get(player.id) ?? -99) < 10) return;
    draw(player); // iai: the draw is the first cut
  }
  swing(player, drew, !swingSource || swingSource === "Attack");
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  for (const s of slashes.get(playerId) ?? []) remove(s.entity);
  tears.get(playerId)?.forEach((x) => remove(x.e)); tears.get(playerId)?.monument?.drop(); tears.delete(playerId);
  slashes.delete(playerId); charges.delete(playerId); armed.delete(playerId); acting.delete(playerId); drawn.delete(playerId); busy.delete(playerId); dying.delete(playerId); taps.delete(playerId); sheathedAt.delete(playerId); wisps.delete(playerId); dropSky(playerId); dropHold(playerId);
});
// clear effects left over from the last session
system.run(() => {
  for (const p of world.getAllPlayers()) { lift(p); releaseControl(p); }
  try { for (const key of JSON.parse(world.getDynamicProperty("reality:lights") ?? "[]")) lights.set(key, 0); } catch {}
  for (const id of ["overworld", "nether", "the_end"])
    try { world.getDimension(id).getEntities({ families: ["reality_fx"] }).forEach(remove); } catch {}
});

system.runInterval(() => {
  const tick = system.currentTick;
  for (const player of world.getAllPlayers()) {
    if (executing.has(player.id) || dying.has(player.id)) continue; // a death scene owns the blade
    if (isStunned(player)) { // broken stance: whatever was being charged or held is lost
      charges.delete(player.id); armed.delete(player.id); taps.delete(player.id); holds.delete(player.id);
      releaseLens(player);
      continue;
    }
    tickHold(player, tick);
    const c = charges.get(player.id);
    if (c) {
      const held = tick - c.start;
      const slot = player.selectedSlotIndex;
      if (slot !== c.slot) {
        charges.delete(player.id);
        releaseLens(player); // before any skill takes the camera
        if (slot < 3 && c.slot >= 3 && held >= 10 && (c.stopped === undefined || tick - c.stopped <= 3)) {
          const crouching = player.isSneaking;
          player.selectedSlotIndex = c.slot;
          // the slot is restored either way; a skill never starts over a running ultimate or cutscene
          if (!busy.has(player.id)) {
            if (slot === 0) crouching ? ultimate(player) : flurry(player);
            else if (slot === 1) crouching ? finalSever(player) : heavenly(player);
            else if (crouching) menu(player).catch((e) => console.warn(e));
            else blink(player);
          }
        }
      } else if (c.stopped !== undefined) {
        if (tick - c.stopped > 3) charges.delete(player.id);
      } else if (tick % 3 === 0) {
        notify(player, held < 10 ? "§7Charging..." : c.slot >= 3 && player.isSneaking && finalReady(player) ? "§4§lPress 2: Universe's Final Severance" : c.slot < 3 ? "§bCharged! Attack for a heavy cut" : "§bCharged! Attack = heavy, or press 1, 2, 3");
        // where skill 3 would land; only when the skills are usable and crouch isn't asking for the menu
        if (held >= 10 && c.slot >= 3 && !player.isSneaking && !busy.has(player.id) && isReady(player.id, "blink")) showAim(player);
      }
    }
    // safety net: a hidden sword picked up after an interrupted cutscene becomes visible again
    if (inventory(player)?.getItem(player.selectedSlotIndex)?.typeId === HIDDEN) setSword(player, player.selectedSlotIndex, BASE);
    if (holding(player)) {
      const open = !isSheathed(player); // no glow or mist while the blade is in the saya
      if (open && tick % 4 === 0) light(player.dimension, player.getHeadLocation(), 8, 10);
      if (!drawn.has(player.id)) { drawn.add(player.id); unsheathe(player); }
    } else {
      if (drawn.delete(player.id)) { stow(player); sheathe(player); }
      releaseWisps(player); // the sword was put away
      closeSky(player);
      closeTears(player);
      if (slashes.has(player.id) && !busy.has(player.id)) shatter(player);
    }
  }
  for (const player of world.getAllPlayers()) { tickWisps(player, tick); tickSky(player, tick); }
  if (tick % 2 === 0) for (const player of world.getAllPlayers()) if (!executing.has(player.id) && !dying.has(player.id)) hipScabbard(player);
  tickRifts(tick);
  if (tick % 10 === 0) for (const list of slashes.values()) for (const s of list) light(s.dim, s.center, 16);
  sweepLights();
}, 1);
