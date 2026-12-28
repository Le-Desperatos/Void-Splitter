import { system } from "@minecraft/server";
import { spawnFx, remove, born, emit, light } from "./effects.js";
import { add, rand, mix, UP, particle, shake } from "./config.js";
import { raiseEclipse } from "./eclipse.js";

// ---------- what the ultimate leaves behind: a beam standing out of a torn ground ----------
// It stays until the blade goes back in the saya (closeTears calls close).
const CLOSE_TICKS = 16, WISPS = 10;
const standing = new Set();
const red = (dim, name, pos, values = {}) => emit(dim, "reality:ult_" + name, pos, values);
const play = (dim, id, pos, pitch = 1, volume = 4) => { try { dim.playSound(id, pos, { pitch, volume }); } catch {} };

function raise(player, dim, floor) {
  const e = spawnFx("reality:aftermath", dim, floor, { open: 1 });
  if (!e) return;
  const self = {
    e, id: e.id, dim, floor, player, born: system.currentTick, end: 0,
    close() {
      if (!self.end) { self.end = system.currentTick; try { dim.runCommand("stopsound @a reality.after_drone"); } catch {} }
      self.sky?.close();
    },
    drop() { standing.delete(self); discard(self); self.sky?.drop(); },
  };
  standing.add(self);
  self.sky = raiseEclipse(player, dim);
  play(dim, "reality.after_rise", floor);
  red(dim, "wave", UP(floor, 0.3), { size: 22 });
  red(dim, "flare", UP(floor, 2), { size: 20 });
  red(dim, "glass", UP(floor, 1.5), { spread: 3, power: 7, count: 70 });
  red(dim, "ember", floor, { spread: 9, count: 50 });
  shake(player, 0.7, 0.5);
  return self;
}

function discard(self) {
  born.delete(self.id); // if it sits in an unloaded chunk, it is cleared away when it loads
  remove(self.e);
}

// half the wisps circle low over the tear, half climb the beam
function place(self, i, t) {
  const climbs = i % 2 === 1;
  const a = i * 2.4 + t * (climbs ? 0.11 : -0.038);
  const up = (t * 0.09 + i * 1.9) % 15;
  const r = climbs ? 2.6 + 1.6 * (1 - up / 15) : 6.5 + (i % 3) * 1.4 + 0.6 * Math.sin(t * 0.05 + i);
  const y = climbs ? 0.6 + up : 1.4 + (i % 4) * 0.6 + 0.5 * Math.sin(t * 0.08 + i * 1.7);
  return add(self.floor, { x: Math.cos(a) * r, y, z: Math.sin(a) * r });
}

system.runInterval(() => {
  const now = system.currentTick;
  for (const self of standing) {
    const { dim, floor, player } = self;
    const t = now - self.born;
    const out = self.end ? Math.min(1, (now - self.end) / CLOSE_TICKS) : 0;
    const hip = out && player.isValid && player.dimension.id === dim.id ? UP(player.location, 0.8) : floor;
    for (let i = 0; i < WISPS; i++) {
      // they spill out of the tear, and are drawn back into the saya at the end
      let at = mix(UP(floor, 0.5), place(self, i, t), Math.min(1, t / 20));
      at = mix(at, hip, out * out);
      if ((t + i) % 2 === 0) {
        particle(dim, "reality:ult_wisp_halo", at);
        particle(dim, "reality:ult_wisp_core", at);
      }
      particle(dim, "reality:ult_wisp_trail", at);
    }
    if (self.end) {
      try { self.e.setProperty("reality:open", Math.max(0, 1 - out * out)); } catch {}
      if (out < 1) continue;
      standing.delete(self);
      discard(self);
      red(dim, "flare", UP(floor, 1.5), { size: 12 });
      red(dim, "scar_close", UP(floor, 0.1), { size: 14, rot: 0 });
      red(dim, "glass", UP(floor, 1), { spread: 4, power: 4, count: 40 });
      play(dim, "reality.after_close", floor, 1, 3);
      continue;
    }
    if (t % 48 === 12) play(dim, "reality.after_drone", floor, 1, 0.9); // the beam hums; the takes overlap
    if (t % 3 === 0) {
      red(dim, "updraft", add(floor, { x: rand(6), y: 0.2, z: rand(6) }));
      red(dim, "updraft", add(floor, { x: rand(2.5), y: 0.2, z: rand(2.5) }));
    }
    if (t % 8 === 0) red(dim, "ember", floor, { spread: 9, count: 8 });
    if (t % 10 === 0) light(dim, UP(floor, 2), 14);
    if (t % 45 === 20) { // a slow pulse out across the ground
      red(dim, "wave", UP(floor, 0.25), { size: 14 });
      play(dim, "reality.after_pulse", floor, 1, 2);
    }
  }
}, 1);

export { raise };
