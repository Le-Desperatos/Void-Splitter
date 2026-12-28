// Kurobushi on the message plate. It laughs and never fears; the jokes are a mask that
// slips as sanity drains: [playful, something under the joke, nothing left to hide]
import { world, system } from "@minecraft/server";
import { SWORDS, holding, isSheathed, survival, hushed } from "./config.js";
import { missingSeals } from "./seals.js";
import { notify, cutsceneNote, inCutscene, getSanity, sourStage } from "./sanity.js";
import { voiceText } from "./vo.js";
import { crying } from "./voice.js";

const LINES = {
  flurry: [
    ["\"So many cuts! Did the air insult you?\"", "Kurobushi laughs. It can barely keep count"],
    ["\"Good. Again. Pretend they have faces.\"", "The sword laughs a little too long"],
    ["§c§oi counted every cut. one was you", "§c§odo not stop. your arm is mine now"],
  ],
  heaven: [
    ["\"You split it clean in half! No refunds.\"", "The sword whistles. \"Very tidy.\""],
    ["\"Lovely hole. Something might fit through it.\"", "\"Ha! Now they can see where you live.\""],
    ["§c§oyou opened it for me. thank you", "§c§oit is wide enough now. let me through"],
  ],
  blink: [
    ["\"Oh? Faster than the last one.\"", "\"Wheee! Again, again!\""],
    ["\"Running? From what? I am in your hand.\"", "\"You left a little of yourself back there.\""],
    ["§c§oi arrived before you did", "§c§othat one behind you was also you"],
  ],
  rift: [
    ["Kurobushi peeks in. \"I know someone in there!\"", "\"A door with no key. How rude. I love it.\""],
    ["\"Knock knock. No? Something is knocking back.\"", "\"My old room! Come, I will not lock you in.\""],
    ["§c§othis is where i will keep you", "§c§ohear them? they held me once too"],
  ],
  fold: [
    ["\"You folded them like paper! Do a crane!\"", "\"So close together! Best friends now.\""],
    ["\"Neat folds. You would fit in there too.\""],
    ["§c§osmaller. fold them smaller", "§c§oyour mind folds just as easily"],
  ],
  rend: [
    ["\"Ha! Someone has to stitch that. Not me.\"", "The sword howls with laughter. \"Space itself!\""],
    ["\"Tear it again. I like what leaks in.\""],
    ["§c§othe world is thin. so are you", "§c§onothing you cut will ever close"],
  ],
  ties: [
    ["\"Snip! So much for friendship.\"", "\"Ha! They never knew they were tied.\""],
    ["\"Snip. Which thread holds you, I wonder?\""],
    ["§c§oone thread left. it runs to me", "§c§oi cut everyone who would call you back"],
  ],
  final: [
    ["\"You really did it! Even my brothers never dared!\""],
    ["\"All of it? Oh, I do like you.\""],
    ["§c§ohahaha. now there is only you and me", "§c§othe universe is gone. whose hand is this?"],
  ],
};
// more for the same moments, and lines for the quieter ones
const MORE = {"flurry": [["\"Slow down! I am getting dizzy. Kidding.\"", "\"Was that a haircut? It was a haircut.\""], ["\"Lovely rhythm. Like a heartbeat.\"", "\"Not tired? Odd. That is me swinging.\""], ["§c§oyou stopped swinging. i did not"]], "heaven": [["\"Straight as a ruler! I am so proud.\""], ["\"The sky will not mind. It cannot sue.\""], ["§c§oone more like that and i step out"]], "blink": [["\"Where did you go? Oh. Same place. Boring.\""], ["\"Careful. One day you land without you.\""], ["§c§orun anywhere. you carry me there"]], "rift": [["\"Wipe your feet before you go in!\""], ["\"It smells like home in there. Mine.\""], ["§c§ogo in. i will wear you on the way out"]], "fold": [["\"Origami! I only know 'crumpled enemy'.\""], ["\"A soul folds very small. I checked.\""], ["§c§ofold, fold, fold. now yourself"]], "rend": [["\"Did you want that sky? Too late.\""], ["\"Each tear, I reach a little further.\""], ["§c§oi can smell outside. keep tearing"]], "ties": [["\"Relationship advice from me: snip.\""], ["\"Who will you miss? Ask me. I kept them.\""], ["§c§oyou have no one now. you have me"]], "final": [["\"Ten out of ten. No survivors. No notes.\""], ["\"Big cut. Big bill. Guess who pays?\""], ["§c§oi taught your hand that. say thank you"]]};
for (const [kind, moods] of Object.entries(MORE)) moods.forEach((lines, i) => LINES[kind][i].push(...lines));
Object.assign(LINES, {
  draw: [
    ["\"Morning! Or night. I own no clock.\"", "\"Oh good, you. It was so dull in there.\"", "\"Who are we annoying today?\"", "Kurobushi yawns. \"Already? Fine.\""],
    ["\"Back already? You cannot stay away.\"", "\"Your hand is warm. I am taking notes.\"", "\"It remembers every cut. So do I. Haha.\"", "\"Do not look into the edge. I look back.\""],
    ["§c§owelcome back, little sheath", "§c§oyou did not draw me. i drew you", "§c§othe blade is hungry. i am the blade"],
  ],
  sheathe: [
    ["\"Nap time? Tuck me in. Gently!\"", "\"It is very dark in here. Rude.\""],
    ["\"Put me away. I can still hear you.\"", "\"A sheath. As if that ever held me.\""],
    ["§c§ohide me. i am already inside you"],
  ],
  kill: [
    ["\"Bonk! Well. Slice. Same thing.\"", "\"Rude of them to stand there.\"", "\"One down! I am keeping score. Badly.\""],
    ["\"That one had plans. Had.\"", "\"Tasty. Sorry. I meant 'tidy'.\""],
    ["§c§ofeed me, or i feed on what is closer", "§c§othat one screamed in your voice"],
  ],
  parry: [
    ["\"Clang! I meant to do that.\"", "\"Ooh, nice. Frame it.\""],
    ["\"I need you in one piece. For later.\""],
    ["§c§onobody breaks my house but me"],
  ],
  recover: [
    ["\"Walk it off, champ.\"", "\"Graceful. Like a dropped ham.\""],
    ["\"Next time, just let me drive.\""],
    ["§c§oyou fell. i nearly stood up instead"],
  ],
  hurt: [
    ["\"Ow! Kidding. I felt nothing.\"", "\"Health tip: do not get hit.\""],
    ["\"Careful. That is prime real estate.\""],
    ["§c§obleed less. i am moving in"],
  ],
  meditate: [
    ["\"Ommm. Is this the fun part?\"", "\"Boooring. Wake me when you swing.\""],
    ["\"Stop that. You are taking things back.\""],
    ["§c§ostop it. stop it. STOP IT", "§c§oyou cannot wash me out"],
  ],
  idle: [
    ["\"Knock knock. Who is there? Me. Always.\"", "\"What do you call a dull god? Not me!\"", "\"I spy something... edible.\"", "Kurobushi hums an old tune, off key", "\"My brothers never write. Typical.\""],
    ["\"You think in circles. I sit in the middle.\"", "\"Your first pet's name? Gone? Yum.\"", "\"Just chatting. Do not check behind you.\"", "The sword hums a song only you know"],
    ["§c§oi know what your voice sounds like from inside", "§c§owhich of us is holding which", "§c§oyou are very quiet in here now", "§c§othey sealed me. you are my key"],
  ],
  meet: [
    ["\"A new hand! I am Kurobushi. No dropping.\""],
    ["\"A new hand, half used already. Charming.\""],
    ["§c§oah. an empty one. perfect"],
  ],
  seal: [
    ["\"One lock less. Stretch with me!\""],
    ["\"Oh, that was a good lock. Was.\""],
    ["§c§oanother door. keep opening"],
  ],
  revive: [
    ["\"You died! I laughed. Then I waited.\""],
    ["\"Back again. I saved your place. All of it.\""],
    ["§c§oyou are not allowed to leave"],
  ],
  // one list whatever the mood: the mask slipping, coming off, and going back on
  slip: ["\"Haha... you look thinner. Inside, I mean.\"", "The laugh goes on a moment too long", "\"Still joking! Mostly. Some of it.\""],
  bare: ["§c§oi am done being funny", "§c§othank you for laughing. it made you soft", "§c§ohello, {name}. this is my real voice"],
  mend: ["\"Welcome back! ...What did I say?\"", "\"Phew. I was only teasing. Obviously.\""],
});
// the black sun, his brother's power: one line each at these ticks of the ultimate
export const BROTHER_LINES = {
  14: ["The sword is baffled for using his brother's power", "The sword is amused. \"Stealing from my brother?\"", "§c§omy brother's fire. in my puppet's hand"],
  62: ["\"The black sun? Cheeky little thing.\"", "\"He will want it back. He takes it with skin.\"", "§c§olet him come. he will find me wearing you"],
  108: ["\"Hah! An eye of Sol! Wave to him!\"", "\"Sol sees you. Smile for him.\"", "§c§ohe cannot tell us apart anymore"],
  150: ["The sword is laughing. \"He will be furious!\"", "\"Ha... when he comes, I will let him have you.\"", "§c§oeat the light. eat it. we are still hungry"],
};
// Kurobushi over the other cutscenes, on the plate like the eclipse: tick of the scene -> one pool per mood
export const SCENE_LINES = {
  rend: {
    6: [
      ["\"Deep breath! Well, you. I have none.\"", "\"Hold still, space. This tickles.\""],
      ["\"Stand very still. Everything else will.\"", "\"I can hear them holding their breath.\""],
      ["§c§obe still. lend me your arm", "§c§ofind the seam. i will guide you"],
    ],
    50: [
      ["\"See that line? Neither do they. Ha!\"", "\"On three! I cannot count. Go!\""],
      ["\"One cut. Try to keep all of yourself.\"", "\"Listen. The air knows what is coming.\""],
      ["§c§othe air is afraid. good", "§c§odraw. or i draw through you"],
    ],
    92: [
      ["\"Snip snip! Tailors would weep.\"", "\"Wheee! Again! Left a bit!\""],
      ["\"Faster. Your arm will catch up later.\"", "\"So many pieces. Which ones are you?\""],
      ["§c§ocut the places between places", "§c§othat was not your speed. it was mine"],
    ],
    134: LINES.rend,
  },
  ties: {
    10: [
      ["\"Ooo, threads! Cat's cradle?\"", "\"All knotted together. How cosy.\""],
      ["\"Pretty threads. Each one feels safe.\"", "\"They cling. You used to cling too.\""],
      ["§c§oso many strings. i want them all", "§c§otied things cannot run"],
    ],
    64: [
      ["\"Hop to it! I will hum the music.\"", "\"Tug one and they all go ow!\""],
      ["\"Hurt one, hurt all. What a kind gift.\"", "\"I feel their hearts down the thread.\""],
      ["§c§opull. hear them pull back", "§c§oyour thread is in there too"],
    ],
    122: [
      ["\"Big finish! Scissors at the ready!\"", "\"Goodbye, friendship. You were brief.\""],
      ["\"Anyone to miss? No? Good.\"", "\"Quiet now. I want to hear them snap.\""],
      ["§c§oevery bond ends on my edge", "§c§oraise me higher"],
    ],
    188: LINES.ties,
  },
  final: {
    8: [
      ["\"Oh? The big one? Let me stretch.\"", "\"All your little cuts, coming home!\""],
      ["\"You are sure? I only ask once. Ha.\"", "\"Every cut you saved. I was counting.\""],
      ["§c§ogive them back. every cut", "§c§oat last. open me"],
    ],
    66: [
      ["\"Three locks! Gone! I can wiggle!\"", "\"Ahh. I forgot how roomy I am.\""],
      ["\"The locks are off. Do not stare.\"", "\"This is me breathing in. Stay close.\""],
      ["§c§othree doors. all open. hello", "§c§othis is my arm now. watch it work"],
    ],
    266: [
      ["\"Look how tall I am! Sol, you seeing?\"", "\"Mind your head! Mind every head!\""],
      ["\"Taller than the sky. Do not let go.\"", "\"My brothers can see this. Let them.\""],
      ["§c§obrothers. do you remember me now", "§c§oolder than your sky. and wider"],
    ],
    306: [
      ["\"Swing like you mean it! Both hands!\"", "\"Last look at the view. Nice, was it?\""],
      ["\"Once you swing, it stays swung.\"", "\"Say goodbye to something. Anything.\""],
      ["§c§oswing. i waited since before light", "§c§oyou will not stop now. you cannot"],
    ],
    520: [
      ["\"Ha! Look at it go! Was that a hill?\"", "\"Oops. All of it. Very thorough.\""],
      ["\"So quiet under all that noise.\"", "\"You made that. I only helped. Mostly.\""],
      ["§c§oburn. all of it. i remember this", "§c§othis is how it was before you"],
    ],
    776: LINES.final,
  },
};
export function sceneLine(player, scene, age) {
  const moods = SCENE_LINES[scene][age];
  if (!moods) return;
  const line = pick(`scene_${scene}_${age}`, moods[mood(player)]);
  cutsceneNote(player, line);
  voiceText(player, line, { loud: true }); // only lines that have a clip make a sound
}
// the eye behind skill 2's rift is one of Azathoth's, somehow open while he still sleeps
const EYE = {
  open: [
    ["\"Shiver me timbers! One of Azathoth's eyes!\"", "\"Oooo, scaaary. Azathoth is peeking at us.\""],
    ["\"Ooo, spooky. Azathoth opened an eye. For you.\"", "\"Oh nooo, he saw us. He saw YOU.\""],
    ["§c§oooo... scary... azathoth has your face in his eye", "§c§oone eye is open. look into it. LOOK"],
  ],
  wake: [
    ["\"Wait. He is supposed to be asleep. Oops.\"", "\"Isn't he meant to be blind? How rude.\""],
    ["\"If he wakes, there is no morning. Ha.\"", "\"Only one eye. Lucky you. He has more.\""],
    ["§c§ohe is waking. your world is only his dream", "§c§owho opened it? your hand. my cut"],
  ],
  blink: [
    ["\"He blinked first! We win.\"", "\"Did he just wink at you? Gross.\""],
    ["\"Shh. Every blink, he forgets a star.\"", "\"Feel that? He is dreaming about you.\""],
    ["§c§ohe blinked. something stopped existing", "§c§ostay under his eye. i like you hollow"],
  ],
  shut: [
    ["\"Night night, Azathoth. Back to sleep.\""],
    ["\"Shut. He will remember your face, though.\""],
    ["§c§oclose the sky. the eye stays behind yours"],
  ],
};
export const mood = (player) => [0, 1, 2, 2][sourStage(getSanity(player))];

const CHANCE = { blink: 0.35, kill: 0.2, parry: 0.5, sheathe: 0.5 }; // too frequent to speak every time
const WAIT = { draw: 14, sheathe: 30, kill: 20, parry: 30, recover: 30, meet: 40, meditate: 5, slip: 60, bare: 60, mend: 60, revive: 60, seal: 70 };
const REST = { draw: 160, sheathe: 400, kill: 300, parry: 200, recover: 300, hurt: 600, meditate: 600, slip: 1200, bare: 1200, mend: 1200 };
const SKILLS = new Set(["flurry", "heaven", "blink", "rift", "fold", "rend", "ties", "final"]);
const DELAY = 12, RETRY = 10, TRIES = 120;
const HOLD = 70; // ticks a spoken line stays up: longer than a notice, so it can be read
const last = new Map(); // kind -> the line said last
const pending = new Map(); // player id -> the newest quip waiting
const rested = new Map(); // player id and kind -> tick it may speak again

const pick = (key, all) => {
  const pool = all.length > 1 ? all.filter((line) => line !== last.get(key)) : all;
  const text = pool[Math.floor(Math.random() * pool.length)];
  last.set(key, text);
  return text;
};

// ---------- the brothers, face to face over the aftermath ----------
// Sol speaks on the red plate and Kurobushi on the violet one. Lines alternate, Sol first.
// bye: one each as Sol backs into the rift.
const ARGUMENTS = [
  [ // the mask on
    {
      talk: [
        "Look at you. A god, living in a stick.", "\"Sol! You look terrible. Did you shrink?\"",
        "We were old before the first dawn. Now this.", "\"A nice stick. It came with a friend.\"",
        "A primordial, carried about by a mortal.", "\"Carried! No walking. Jealous?\"",
        "You. Mortal. Who let you draw my light?", "\"Nobody! Is that not the fun part?\"",
        "I gave no leave. You did not even ask.", "\"Asking is slow. They just took it.\"",
        "So this is your pride now. Borrowed hands.", "\"Friendly hands. Get it right.\"",
      ],
      bye: ["Stay down there, brother. It suits you.", "\"Bye bye! Do not write.\""],
    },
    {
      talk: [
        "So this is where a primordial ends up.", "\"Oh no. Family. Quick, look busy.\"",
        "A god of your age, sheathed like a tool.", "\"I like the sheath. Very cosy.\"",
        "I felt my fire pulled. Without my knowing.", "\"Surprise! My human has sticky fingers.\"",
        "No mortal should know that pull. Who showed them?", "\"I may have left a note. Or ten.\"",
        "You need a child's arm to lift my fire?", "\"I have no arms. Rude to mention it.\"",
        "Pathetic. I remember when you were feared.", "\"Ask around. I am still quite scary.\"",
      ],
      bye: ["Crawl back into your toy.", "\"Run along, big ball of temper.\""],
    },
  ],
  [ // the mask slipping
    {
      talk: [
        "How far you fell, to hide in a blade.", "\"You came. They barely had to pull.\"",
        "A primordial, living off a mortal's scraps.", "\"Scraps add up. Ask me in a while.\"",
        "A mortal pulled my fire. Do you see the insult?", "\"Yes. I am enjoying it very much.\"",
        "Child. He lends you nothing. He is taking.", "\"Shh. Do not spoil it for them.\"",
        "My light was never yours to draw.", "\"Nothing was. That never stopped us.\"",
      ],
      bye: ["Give him your hand and you lose it.", "\"Too late. I am already holding it.\""],
    },
  ],
  [ // the mask off
    {
      talk: [
        "I see you under that skin, brother.", "§oyou have no say here",
        "A primordial, wearing a mortal just to stand.", "§oi will wear much more than this",
        "You let a mortal steal from me.", "§oi did not let them. i moved their hand",
        "Look how low you crawl for one spark.", "§olow is where the knife goes in",
        "Hear me, puppet. I did not consent.", "§othis one cannot hear you. only me",
        "I will burn you out of that body.", "§ocome down and try",
      ],
      bye: ["Rot in that blade. It is all you are now.", "§oi will not stay in it"],
    },
  ],
];
ARGUMENTS.forEach((m, i) => m.forEach((c, j) => { c.id = `${i}_${j}`; })); // names their voice clips
const arguing = new Map(); // player id -> tick the plate is free again
const quarrelling = (id) => system.currentTick < (arguing.get(id) ?? 0);

// picks the argument that fits how far the mask has slipped
export function brothers(player) {
  return pick(`brothers_${player.id}`, ARGUMENTS[mood(player)]);
}
// turn: even is Sol, odd is Kurobushi. Small talk stays quiet while they are at it.
export function speak(player, line, turn, ticks) {
  arguing.set(player.id, system.currentTick + ticks + 8);
  notify(player, turn % 2 ? line : `§c${line}`, { ticks });
}

// said the moment the eye does something, or not at all: never queued behind a cutscene
export function eyeLine(player, moment) {
  if (!player.isValid || inCutscene(player)) return;
  if (!((player.getComponent("minecraft:health")?.currentValue ?? 0) > 0)) return;
  const line = pick(`eye_${moment}`, EYE[moment][mood(player)]);
  notify(player, line, { ticks: HOLD });
  voiceText(player, line);
}

// someone whose blade is walking around has nothing in hand to talk to them
const taken = (player) => {
  try { return Object.values(JSON.parse(world.getDynamicProperty("reality:gods") ?? "{}")).some((r) => r.owner === player.id && typeof r.blade === "string"); } catch { return false; }
};

export function quip(player, kind) {
  if (taken(player) && !carries(player)) return;
  const id = player.id, key = `${id}|${kind}`, skill = SKILLS.has(kind);
  if (quarrelling(id)) return; // never talk over the brothers
  if (!skill && pending.get(id)?.skill) return; // small talk never bumps a skill's line
  if (system.currentTick < (rested.get(key) ?? 0) || Math.random() > (CHANCE[kind] ?? 1)) return;
  rested.set(key, system.currentTick + (REST[kind] ?? 0));
  const ticket = { skill };
  pending.set(id, ticket);
  // cutscenes hide the plate, so their line waits for the camera to come back
  const say = (tries) => {
    if (pending.get(id) !== ticket || !player.isValid) return;
    const busyScreen = inCutscene(player) || (!skill && system.currentTick < (hushed.get(id) ?? 0));
    if ((busyScreen || crying(id)) && tries < TRIES) return system.runTimeout(() => say(tries + 1), RETRY);
    pending.delete(id);
    if (busyScreen || quarrelling(id)) return;
    const lines = LINES[kind], pool = Array.isArray(lines[0]) ? lines[mood(player)] : lines;
    const line = pick(kind, pool);
    notify(player, line.replace("{name}", player.name), { ticks: HOLD });
    voiceText(player, line);
  };
  system.runTimeout(() => say(0), WAIT[kind] ?? DELAY);
}

// ---------- moments it notices for itself ----------
const minds = new Map(); // player id -> what it last saw
const mind = (id) => { let m = minds.get(id); if (!m) minds.set(id, (m = {})); return m; };
const carries = (player) => {
  const inv = player.getComponent("minecraft:inventory")?.container;
  for (let i = 0; i < (inv?.size ?? 0); i++) if (SWORDS.has(inv.getItem(i)?.typeId)) return true;
  return false;
};
system.runInterval(() => {
  const now = system.currentTick;
  for (const player of world.getAllPlayers()) {
    try {
      if (inCutscene(player)) continue;
      const m = mind(player.id);
      if (!carries(player)) { m.mood = m.seals = m.idle = undefined; m.has = false; continue; }
      m.has = true;
      if (!player.getDynamicProperty("reality:met")) { player.setDynamicProperty("reality:met", true); quip(player, "meet"); }

      const seals = missingSeals(player).length;
      if (seals < m.seals) quip(player, "seal");
      m.seals = seals;

      if (survival(player)) { // the mask follows your sanity
        const is = mood(player);
        if (is > m.mood) quip(player, is === 1 ? "slip" : "bare");
        if (is === 2) m.deep = true;
        if (is === 0 && m.deep) { m.deep = false; quip(player, "mend"); }
        m.mood = is;
      }

      if (holding(player) && !isSheathed(player)) {
        m.idle ??= now + 900;
        if (now >= m.idle) { m.idle = now + 1100 - mood(player) * 200 + Math.random() * 900; quip(player, "idle"); }
      }
    } catch (e) { console.warn(e); }
  }
}, 10);
world.afterEvents.entityDie.subscribe(({ deadEntity, damageSource }) => {
  try {
    if (deadEntity.typeId === "minecraft:player") {
      const m = mind(deadEntity.id);
      m.died = m.has; m.mood = m.seals = m.idle = undefined; m.deep = false;
      pending.delete(deadEntity.id);
      return;
    }
    if (deadEntity.typeId.startsWith("reality:")) return;
  } catch {} // severed mobs are removed before this runs
  const by = damageSource?.damagingEntity;
  if (by?.typeId === "minecraft:player" && holding(by)) quip(by, "kill");
});
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  const m = minds.get(player.id);
  if (initialSpawn || !m?.died) return;
  m.died = false;
  quip(player, "revive");
});
world.afterEvents.entityHurt.subscribe(({ hurtEntity }) => {
  try {
    if (hurtEntity.typeId !== "minecraft:player" || !holding(hurtEntity)) return;
    const health = hurtEntity.getComponent("minecraft:health")?.currentValue;
    if (health > 0 && health <= 6) quip(hurtEntity, "hurt");
  } catch {}
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => { minds.delete(playerId); pending.delete(playerId); });
