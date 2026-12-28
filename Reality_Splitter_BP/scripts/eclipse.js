import { world, system } from "@minecraft/server";
import { spawnFx, remove, born, moveFx } from "./effects.js";
import { brothers, speak } from "./quips.js";
import { nextLang, sayLine, stopLine } from "./vo.js";

// ---------- the red eclipse over the aftermath ----------
// Bedrock can't repaint the real sun at run time, so a dark moon is hung exactly in front of it
// (in front of the real moon at night) and follows its caster until the blade is sheathed.
// This is Sol, Kurobushi's brother.
const DIST = 48, CLOSE_TICKS = 60, FOG_AT = 32, FULL_AT = 76;
const TALK_GAP = 66, TALK_HOLD = 62; // ticks between lines, and how long each stays up
const TALK_AT = FULL_AT + 70; // Sol speaks up after the mumble and a beat of quiet
// the way out: the rift tears, Sol backs into it, it seals (ticks into the fade)
const LEAVING = { 1: ["reality.sol_leave", 1] };
const skies = new Set();
const run = (p, command) => { try { p.runCommand(command); } catch {} };
const clearFog = (p) => run(p, "fog @s remove reality_eclipse");

function toSun() {
  const d = (((world.getTimeOfDay() / 24000 - 0.25) % 1) + 1) % 1;
  const a = ((d * 2 + 0.5 - Math.cos(d * Math.PI) / 2) / 3) * Math.PI * 2;
  const x = -Math.sin(a), y = Math.cos(a);
  const side = y < -0.05 ? -1 : 1; // the sun is down: cover the moon
  return { x: x * side, y: y * side };
}

function spot(player, dim) {
  const head = player.getHeadLocation(), to = toSun(), { min, max } = dim.heightRange;
  return { x: head.x + to.x * DIST, y: Math.min(max - 2, Math.max(min + 2, head.y + to.y * DIST)), z: head.z };
}

function raiseEclipse(player, dim) {
  if (dim.id === "minecraft:nether") return; // no sky down there
  const self = {
    player, dim, e: undefined, born: system.currentTick, end: 0,
    close() { if (!self.end) self.end = system.currentTick; },
    drop() { skies.delete(self); discard(self); },
  };
  skies.add(self);
  return self;
}

function discard(self) {
  if (!self.e) return;
  born.delete(self.e.id);
  remove(self.e);
  self.e = undefined;
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const self of skies) {
    const { player, dim } = self;
    const out = self.end ? Math.min(1, (now - self.end) / CLOSE_TICKS) : 0;
    if (!player.isValid || out >= 1) {
      skies.delete(self);
      discard(self);
      if (player.isValid) clearFog(player);
      continue;
    }
    if (player.dimension.id !== dim.id) continue;
    try {
      const at = spot(player, dim);
      if (self.e?.isValid) moveFx(self.e, at);
      else if (!self.end) { discard(self); self.e = spawnFx("reality:eclipse", dim, at, { leave: 0 }); }
      self.e?.setProperty("reality:leave", out);
    } catch {}
    const age = now - self.born;
    if (!self.end && age === FOG_AT) {
      run(player, "fog @s push reality:eclipse_fog reality_eclipse");
      try { player.playSound("reality.eclipse_fall"); } catch {}
    }
    if (!self.end && age === FULL_AT) {
      self.talk = brothers(player);
      self.turn = 0;
      self.next = TALK_AT;
      // Kurobushi, under its breath: for the player's ears only
      sayLine(player, nextLang(player), `hello${self.talk.id[0]}`);
      speak(player, "§o...Hello, brother.", 0, 50); // turn 0 puts it on the red plate
    }
    if (!self.end && self.talk) {
      if (age === TALK_AT) try { player.playSound("reality.sol_toll", { volume: 0.4 }); } catch {}
      const line = self.talk.talk[self.turn];
      if (line && age >= self.next) { // each waits for the other to finish
        const ticks = sayLine(player, nextLang(player), `${self.talk.id}_t${self.turn}`);
        speak(player, line, self.turn, Math.max(TALK_HOLD, ticks + 6));
        self.next = age + Math.max(TALK_GAP, ticks + 12);
        self.turn++;
      }
    }
    if (self.end && self.talk) { // a last word each as the rift takes Sol
      if (now - self.end === 1) {
        stopLine(player); // cut off mid-sentence
        self.bye = sayLine(player, nextLang(player), `${self.talk.id}_b0`);
        speak(player, self.talk.bye[0], 0, 36);
      }
      if (now - self.end === Math.min(56, Math.max(38, self.bye + 2))) {
        sayLine(player, nextLang(player), `${self.talk.id}_b1`);
        speak(player, self.talk.bye[1], 1, 46);
      }
    }
    const cue = self.end && LEAVING[now - self.end];
    if (cue) try { player.playSound(cue[0], { pitch: cue[1], volume: 0.5 }); } catch {}
  }
}, 1);

// a world closed during the aftermath must not reopen under a red sky
system.run(() => world.getAllPlayers().forEach(clearFog));
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => { if (initialSpawn) clearFog(player); });

export { raiseEclipse };
