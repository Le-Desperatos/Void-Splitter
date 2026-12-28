// ---------- the price: after the universe is cut, the voices come to collect ----------
// The words are for the swordsman alone. What the voices do to him, everyone can see.
import { world, system } from "@minecraft/server";
import { UP, dying, debug, drawn, sfx, glass, shake, finisher } from "./config.js";
import { emit, crescent, facing } from "./effects.js";
import { shakyTitle } from "./textfx.js";
import { setCutsceneHud } from "./sanity.js";
import { voice } from "./voice.js";
import { echo, severPlayer } from "./combat_fx.js";
import { hideSwords, showSwords } from "./insanity.js";
import { awaken } from "./god.js";

export const PRICE_AT = 44;      // ticks after the click that the voices start
export const PRICE_END = 392;    // ticks after that the price is taken
const RISE_AT = 282;             // what was in the sword stands up where he fell
const SEVER = 224;               // the moment he is cut apart
const DOOM = "reality:doomed";   // set at the click: leaving does not cancel what is owed
const RISEN = "reality:god_risen"; // it has already taken this body

// the god takes his place, and his blade with it
function raise(player, spot, yaw) {
  if (player.getDynamicProperty(RISEN) === true) return;
  drawn.delete(player.id); // the blade leaving his hand is not a sheathe
  // whatever happens to the god, the price below is still taken
  try { if (awaken(player, spot, yaw)) player.setDynamicProperty(RISEN, true); } catch (e) { console.warn(e); }
}

export const owe = (player) => { if (!debug.has(player.id)) player.setDynamicProperty(DOOM, true); };
export const owes = (player) => player.getDynamicProperty(DOOM) === true;

// the death itself, with its own words in place of the game's
export function collect(player) {
  if (!player.isValid) return;
  player.setDynamicProperty(DOOM, undefined);
  dying.delete(player.id);
  showSwords(player);
  drawn.delete(player.id); // the last words are already spoken
  raise(player, { ...player.location }, player.getRotation().y); // if the scene was cut short, it rises now
  player.setDynamicProperty(RISEN, undefined);
  const name = player.name, rules = world.gameRules, showed = rules.showDeathMessages;
  try { player.removeEffect("resistance"); player.removeEffect("invisibility"); } catch {}
  try { rules.showDeathMessages = false; } catch {}
  try { player.kill(); } catch {}
  if (showed) world.sendMessage(`§4§o${name} paid for a severed universe. §c§oSomething else stood up.`);
  system.runTimeout(() => { try { rules.showDeathMessages = showed; } catch {} }, 4);
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  if (initialSpawn && owes(player)) system.runTimeout(() => { if (player.isValid && owes(player)) collect(player); }, 80);
});
world.afterEvents.entityDie.subscribe(({ deadEntity: e }) => {
  try { if (e.typeId === "minecraft:player") { dying.delete(e.id); e.setDynamicProperty(DOOM, undefined); e.setDynamicProperty(RISEN, undefined); } } catch {}
});

// the ending, as { tick of the scene: what happens }. `start` is the tick it begins on
export function priceBeats({ player, dim, home, slot, rel, cut, glide, play, run, flash, end, start }) {
  const chest = UP(home, 1.2);
  const say = (title, subtitle, stay = 30) => shakyTitle(player, title, subtitle, 3, { stay, fadeOut: 8 });
  // murmurs only he can hear, a few ticks out of step with each other
  const whisper = (...pitches) => pitches.forEach((pitch, i) => system.runTimeout(() => {
    try { player.playSound("reality.murmur", { pitch, volume: 1 }); } catch {}
  }, i * 4));
  const pose = (name) => { try { player.playAnimation("animation.reality." + name, { blendOutTime: 0.25 }); } catch {} };

  // where his other selves stand, each facing him
  const SELVES = [[2.6, -2.2], [2.6, 2.2], [-2.4, -2.4], [-2.4, 2.4]].map(([f, r]) => {
    const at = rel(f, r, 0), yaw = Math.atan2(-(home.x - at.x), home.z - at.z) * 180 / Math.PI;
    return { at, yaw };
  });

  const beats = {
    0() {
      setCutsceneHud(player, "§0§0RVIG1:");
      run(player, "fog @s push reality:grey_fog reality_grey");
      cut(rel(3.2, 1.2, 1.7), rel(0, 0, 1.3), 62);
      glide(rel(2.1, 0.5, 1.45), rel(0, 0, 1.35), 5, 55);
      play("beacon.deactivate", home, 0.5);
      play("mob.warden.heartbeat", home, 0.6);
    },
    8() { say("§4§lCan you hear us?", "§8§owe can hear you"); whisper(0.9, 0.6); },
    38() {
      setCutsceneHud(player, "§0§0RVIG2:");
      say("§4§lLet us in.", "§8§oyou already opened the door");
      SELVES.forEach((s, i) => system.runTimeout(() => {
        echo(dim, s.at, s.yaw, i % 4, SEVER - 38 - i * 4, 24); // solid until he is cut
        emit(dim, "reality:rend_flare", UP(s.at, 1.2), { size: 3 });
        play("reality.ready", s.at, 0.5 + i * 0.1, 2);
      }, i * 4));
      whisper(1.2, 0.8, 0.55);
    },
    102() {
      say(" ", "§f§o...yes. come in.", 36);
      voice(player, "broken");
      pose("kneel");
      setCutsceneHud(player, "§0§0RVIG3:");
      cut(rel(2.3, -0.9, 0.75), rel(0, 0, 0.95), 55);
      emit(dim, "reality:rend_gather", UP(home, 1), { radius: 3.5, count: 60 });
      for (const s of SELVES) emit(dim, "reality:rend_streak", UP(home, 1.1),
        { dx: home.x - s.at.x, dy: 0, dz: home.z - s.at.z });
      play("mob.warden.sonic_charge", home, 0.5);
      whisper(0.5, 0.75, 1.1, 1.4);
    },
    142() {
      say("§4§lA universe\nfor a universe.", "§8§oone cut is still owed", 32);
      glide(rel(5.5, 3.5, 2.8), rel(0, 0, 1), 1.8, 70);
      play("mob.warden.heartbeat", home, 0.55);
    },
    180() {
      say("§4§l代償", "§4§oThe price is you.", 34);
      voice(player, "dead");
      play("mob.elderguardian.curse", home, 0.6);
      emit(dim, "reality:rend_sigil", UP(home, 0.1), { size: 4, life: 3 });
    },
    [SEVER]() {
      dying.add(player.id); // from the cut onward there is no blade and no aura
      hideSwords(player);
      flash(1, 0.8, 0.82);
      severPlayer(player, home, facing(rel(-1.75, 0, 0), home).yaw);
      for (const roll of [45, -45]) crescent(dim, chest, { ...facing(rel(4, 1.5, 2), chest), roll, size: 8, variant: 3 }, 16);
      emit(dim, "reality:rend_flare", chest, { size: 12 });
      emit(dim, "reality:rend_wave", UP(home, 0.15), { size: 9 });
      finisher(dim, chest, 0.6);
      play("reality.break", home, 0.6);
      play("mob.warden.sonic_boom", home, 0.7);
      shake(player, 0.9, 0.5);
      cut(rel(4.2, 1.8, 2.2), rel(0, 0, 1), 72);
      say("§4§l斬", "§4§oSevered from reality.", 30);
    },
    [SEVER + 30]() {
      say(" ", "§8§o...it is quiet now.", 26);
      glide(rel(5.6, 2.4, 4.4), rel(0, 0, 0.6), 1.2);
    },
    [RISE_AT]() {
      if (debug.has(player.id)) { // nothing is owed: he gets up again
        end();
        showSwords(player);
        pose("rise"); // the kneel holds its last frame until another pose replaces it
        try { player.removeEffect("invisibility"); player.removeEffect("resistance"); } catch {}
        return;
      }
      raise(player, home, Math.atan2(-(rel(1, 0, 0).x - home.x), rel(1, 0, 0).z - home.z) * 180 / Math.PI);
      try { player.addEffect("invisibility", PRICE_END - RISE_AT + 40, { showParticles: false }); } catch {}
      cut(rel(2.9, 1.5, 0.8), rel(0, 0, 0.7), 58);
    },
    [RISE_AT + 12]() { say(" ", "§8§o...something is still moving.", 30); },
    [RISE_AT + 40]() { glide(rel(2.3, -1.0, 2.2), rel(0, 0, 2), 1.5, 48); },
    [RISE_AT + 62]() {
      say("§4§l原初", "§4§oMy turn.", 34);
      flash(0.45, 0, 0.1, 0.05, 0.5);
      shake(player, 0.6, 0.5);
    },
    [RISE_AT + 68]() { cut(rel(4, 1.7, 0.35), rel(0, 0, 2.1), 80); },
    [PRICE_END - 10]() {
      try { player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.4, holdTime: 0.5, fadeOutTime: 0.8 } }); } catch {}
    },
    [PRICE_END]() { end(); }, // takes the price
  };

  // YOU LET US IN: one word to a heartbeat
  ["YOU", "LET", "US", "IN"].forEach((word, i) => beats[70 + i * 7] = () => {
    say("§4§l" + word, " ", 6);
    play("mob.warden.heartbeat", home, 0.8 + i * 0.15);
    whisper(0.6 + i * 0.2);
    shake(player, 0.15 + i * 0.07, 0.2);
  });
  // his other selves each take a cut
  SELVES.forEach((s, i) => beats[192 + i * 7] = () => {
    crescent(dim, chest, { yaw: s.yaw, roll: i * 70 - 105, size: 3.6, variant: 3 }, 12);
    emit(dim, "reality:rend_flare", chest, { size: 3.5 });
    sfx(dim, chest, 0.75 + i * 0.1);
    glass(dim, chest, 1.5 - i * 0.2, 1.5);
    shake(player, 0.25 + i * 0.1, 0.2);
  });

  return Object.fromEntries(Object.entries(beats).map(([t, fn]) => [start + Number(t), fn]));
}
