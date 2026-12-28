// ---------- the pieces the Final Severance is built from ----------
import { rand } from "./config.js";
import { emit } from "./effects.js";

const unit = (v) => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { dx: v.x / l, dy: v.y / l, dz: v.z / l }; };

export function kit(dim, dir, side, floor) {
  // a glow that reaches into the floor gets sliced flat, so big ones are held up clear of it
  const lift = (p, size, k) => (p.y - floor < size * k ? { x: p.x, y: floor + size * k, z: p.z } : p);
  const fx = (name, pos, values = {}) => emit(dim, "reality:" + name, pos, values);
  return {
    fx,
    // light
    star: (pos, size, life = 0.6) => fx("final_star", lift(pos, size, 0.6), { size, life }),
    nova: (pos, size, life = 0.6) => fx("final_nova", lift(pos, size, 0.7), { size, life }),
    ring: (pos, size, life = 0.8) => fx("final_ring", pos, { size, life }),
    spike: (pos, width, height, life = 0.6) => fx("final_spike", pos, { width, height, life }),
    shaft: (pos, width, height, life = 1.2) => fx("final_shaft", pos, { width, height, life }),
    // the ground
    sigil: (pos, size, life, spin = 14) => fx("final_sigil", pos, { size, life, spin }),
    fissure: (pos, size, life = 6) => fx("final_fissure", pos, { size, life, rot: Math.random() * 360 }),
    shock: (pos, size, life = 0.8) => fx("final_shock", pos, { size, life }),
    blast: (pos, size, life = 0.6) => fx("final_blast", lift(pos, size, 0.7), { size, life }),
    // matter
    fire: (pos, count, spread, size) => fx("final_fire", lift(pos, size, 0.9), { count, spread, size }),
    rocks: (pos, count, spread) => fx("final_rock", pos, { count, spread }),
    shards: (pos, count, spread, size) => fx("final_skyshard", pos, { count, spread, size }),
    embers: (pos, count, spread, turn) => fx("final_ember", pos, { count, spread, turn }),
    wisps: (pos, count, spread, rise) => fx("final_wisp", pos, { count, spread, rise }),
    suck: (pos, count, radius, life = 1.2) => fx("final_suck", pos, { count, radius, life }),
    // a falling star, travelling along `way`
    meteor(pos, way, speed = 34, len = 5, life = 1.6) {
      fx("final_meteor", pos, { ...unit(way), speed, width: len * 0.11, len, life });
    },
    // a bolt of red lightning from one point to another
    bolt(from, to, width = 1.2) {
      const step = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
      const len = Math.hypot(step.x, step.y, step.z) / 2;
      fx("final_bolt", { x: from.x + step.x / 2, y: from.y + step.y / 2, z: from.z + step.z / 2 },
        { ...unit(step), len, width, life: 0.22 + Math.random() * 0.14, variant: Math.floor(Math.random() * 4) });
    },
    // a world. state 0 is whole, 1 and 2 are its two halves drifting apart
    planet(pos, variant, size, state, life, drift = 0) {
      fx("final_planet", pos, { size, variant, state, life, vx: side.x * drift, vy: drift * (state === 1 ? 0.14 : -0.14), vz: side.z * drift, turn: state ? (state === 1 ? -4 : 4) : 1.5 });
    },
    ribbon: (pos, size, speed = 450) => fx("final_ribbon", pos, { size, spin: Math.random() < 0.5 ? speed : -speed }),
    tendrils: (pos, count, spread) => fx("final_tendril", pos, { count, spread }),
    smoke: (pos, count, spread, size, rise) => fx("final_smoke", pos, { count, spread, size, rise }),
    around: (pos, radius) => ({ x: pos.x + rand(radius), y: pos.y, z: pos.z + rand(radius) }),
  };
}
