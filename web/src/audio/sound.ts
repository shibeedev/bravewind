import type { Point } from '@arena/shared';
import { fileUrl } from '../app/files.ts';
import { recall, remember } from '../app/store.ts';
import { FIRE } from '../scene/world.ts';

/** Every sound, with the number of its recordings. They take turns, so nothing sounds like a machine. */
const SOUNDS = {
  tap: 2, enter: 1, win: 1, lose: 1,
  swing: 3, swing_heavy: 1, bow: 2, orb: 2, pop: 2, rifle: 3, pistol: 2, reload_rifle: 1, reload_pistol: 1,
  stab: 3, cleave: 2, heave: 1, hammer: 2, rush: 1, falcon: 1, vanish: 1, fireball: 1, fireblast: 1, throw: 1, explode: 1, charge: 1, bolt: 3, zap: 2, frost: 1, poison: 1, gas: 1, slam: 1, blink: 1,
  stones: 1, mend: 1, smoke: 1, hook: 1, hound: 1, corpse: 1, leap: 1, meteor: 1, storm: 1, berserk: 1,
  drain: 1, curse: 1, boulder: 1, trap: 1, snap: 1, blades: 1, cry: 1, quake: 1, meteors: 1, well: 1, wellburst: 1, stoneburst: 1,
  hit: 4, hurt: 3, fall: 3, slain: 1, bossfall: 1, swell: 1, burst: 2, bossburst: 1, call: 1, warn: 1,
  pick: 1, upgrade: 1, coins: 1, chest: 1, drink: 1, level: 1, kill: 1,
  bell: 1, tick: 1, heart: 1, clock: 1, broken: 1, deny: 1,
  bird: 4, wind: 1, fire: 1,
};
export type SoundId = keyof typeof SOUNDS;
const IDS = Object.keys(SOUNDS) as SoundId[];
/** These play notes, so their pitch stays what it is. */
const TUNED = new Set<SoundId>(['enter', 'win', 'lose', 'mend', 'warn', 'pick', 'upgrade', 'coins', 'level', 'kill', 'bell', 'tick', 'clock', 'deny']);
/** Seconds between two of the same sound, if not `GAP`. */
const GAPS: Partial<Record<SoundId, number>> = { heart: 1.1, hurt: 0.12, gas: 0.3, warn: 0.3, bell: 3 };
const GAP = 0.05;

export type Track = 'menu' | 'match';
/** The seconds of one round, from the samples the pieces were cut to. */
const MUSIC: Record<Track, number> = { menu: 2_988_560 / 44_100, match: 4_379_667 / 44_100 };
/**
 * Files that go round begin and end with this many seconds of their other end. Decoders add a
 * little silence in front, and like this the place where the round closes is always inside.
 */
const WRAP = 0.1;
const ROUNDS = { wind: 12, fire: 6 };
/** Seconds one piece of music takes to give way to the other, about. */
const FADE = 0.7;

/** Half of the picture's width, on the ground. What happens there comes from one side. */
const SIDE = 13;
/** Half as loud from here. */
const NEAR = 8;
const REACH = 28;
/** At most this many at once, and more only for what is right next to the player. */
const MOST = 20;
const MOST_NEAR = 30;
const MOST_ALIKE = 4;
const CLOSE = 4;

/** What the ear takes for half is far less than half. */
const loudness = (level: number) => level * level;
const softer = (far: number, half: number) => 1 / (1 + (far / half) ** 2);

export interface Levels {
  sounds: number;
  music: number;
  muted: boolean;
}

/** Everything one hears. Silent until the first key or button, because browsers allow nothing before. */
class Sound {
  readonly levels: Levels = { sounds: 0.8, music: 0.6, muted: false, ...recall<Levels>('sound') };
  /** The spot in the middle of the picture. Whoever moves the camera moves this. */
  middle: Point = { x: 0, z: 0 };
  private context: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private songs!: GainNode;
  private readonly clips = new Map<SoundId, AudioBuffer[]>();
  private readonly turn = new Map<SoundId, { next: number; playing: number; last: number }>(IDS.map((id) => [id, { next: 0, playing: 0, last: -9 }]));
  private playing = 0;
  private loading = false;
  private village: { fire: GainNode; side: StereoPannerNode } | null = null;
  private track: Track | null = null;
  private song: { track: Track; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** On its way from the server. */
  private coming: Track | null = null;
  private sleep: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    for (const kind of ['pointerdown', 'pointerup', 'keydown']) addEventListener(kind, this.wake, true);
    addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('button, a')) this.play('tap');
    }, true);
    document.addEventListener('visibilitychange', () => this.settle());
  }

  // ---- getting ready

  private readonly wake = () => {
    if (this.levels.muted) return;
    try {
      if (!this.context) this.connect();
      this.settle();
    } catch {
      // No way to play anything on this computer. The game goes on without.
      this.sleepWell();
    }
  };
  private sleepWell() {
    for (const kind of ['pointerdown', 'pointerup', 'keydown']) removeEventListener(kind, this.wake, true);
  }

  private connect() {
    const c = new AudioContext({ latencyHint: 'interactive' });
    c.addEventListener('statechange', () => {
      if (c.state === 'running') this.sleepWell();
    });
    // Many blows at once would be louder than a speaker can be.
    const limit = new DynamicsCompressorNode(c, { threshold: -6, knee: 0, ratio: 20, attack: 0.002, release: 0.15 });
    this.master = new GainNode(c, { gain: 0 });
    this.effects = new GainNode(c);
    this.songs = new GainNode(c);
    this.effects.connect(this.master);
    this.songs.connect(this.master);
    this.master.connect(limit).connect(c.destination);
    this.context = c;
    this.apply();
    this.surround();
    void this.changeSong();
  }

  /** Loads all sounds, once. Called when there is something to look at already. */
  load() {
    if (this.loading) return;
    this.loading = true;
    void Promise.all(IDS.map(async (id) => {
      const count = SOUNDS[id];
      const clips = await Promise.all(Array.from({ length: count }, (_, i) => this.fetch(`sounds/${id}${count > 1 ? `_${i + 1}` : ''}.mp3`)));
      const whole = clips.filter((clip) => clip !== null);
      if (whole.length) this.clips.set(id, whole);
    })).then(() => this.surround());
  }
  private async fetch(path: string): Promise<AudioBuffer | null> {
    try {
      const answer = await fetch(fileUrl(path), { priority: 'low' });
      if (!answer.ok) return null;
      // This kind may work before the player has pressed anything.
      return await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await answer.arrayBuffer());
    } catch {
      return null;
    }
  }

  // ---- volume

  set(change: Partial<Levels>) {
    Object.assign(this.levels, change);
    remember('sound', this.levels);
    if (!this.context) this.wake();
    this.apply();
    this.settle();
    void this.changeSong();
  }
  toggle() {
    this.set({ muted: !this.levels.muted });
  }
  private apply() {
    const { context: c, levels } = this;
    if (!c) return;
    this.effects.gain.setTargetAtTime(loudness(levels.sounds), c.currentTime, 0.02);
    this.songs.gain.setTargetAtTime(loudness(levels.music), c.currentTime, 0.02);
  }
  /** Muted or out of sight, nothing is computed at all. */
  private settle() {
    const { context: c } = this;
    if (!c) return;
    const on = !this.levels.muted && !document.hidden;
    clearTimeout(this.sleep);
    this.master.gain.setTargetAtTime(on ? 1 : 0, c.currentTime, 0.015);
    if (on) void c.resume().catch(() => {});
    else this.sleep = setTimeout(() => void c.suspend().catch(() => {}), 90);
  }

  // ---- sounds

  /** `at`: where it happens. Without it, it is for the player alone and comes from the middle. */
  play(id: SoundId, at?: Point, volume = 1, rate = 1) {
    const { context: c, levels, middle } = this;
    if (c?.state !== 'running' || levels.muted || !levels.sounds || document.hidden) return;
    const clips = this.clips.get(id);
    if (!clips) return;
    const [dx, dz] = at ? [at.x - middle.x, at.z - middle.z] : [0, 0];
    const far = Math.hypot(dx, dz);
    const turn = this.turn.get(id)!;
    if (far > REACH || c.currentTime - turn.last < (GAPS[id] ?? GAP) || turn.playing >= MOST_ALIKE) return;
    if (this.playing >= (far < CLOSE ? MOST_NEAR : MOST)) return;
    turn.last = c.currentTime;
    turn.playing++;
    this.playing++;
    const vary = TUNED.has(id) ? 1 : 0.96 + Math.random() * 0.08;
    const source = new AudioBufferSourceNode(c, { buffer: clips[turn.next++ % clips.length], playbackRate: rate * vary });
    const gain = new GainNode(c, { gain: volume * softer(far, NEAR) * (0.9 + Math.random() * 0.1) });
    const side = new StereoPannerNode(c, { pan: Math.max(-1, Math.min(1, dx / SIDE)) * 0.75 });
    source.connect(gain).connect(side).connect(this.effects);
    source.onended = () => {
      side.disconnect();
      turn.playing--;
      this.playing--;
    };
    source.start();
  }

  /** Wind everywhere, the fire on the village square, and now and then a bird. */
  private surround() {
    const { context: c } = this;
    const [wind, fire, birds] = [this.clips.get('wind'), this.clips.get('fire'), this.clips.get('bird')];
    if (!c || !wind || !fire || !birds || this.village) return;
    const village = (this.village = { fire: new GainNode(c, { gain: 0 }), side: new StereoPannerNode(c) });
    this.round(wind[0], ROUNDS.wind).connect(this.effects);
    this.round(fire[0], ROUNDS.fire).connect(village.fire).connect(village.side).connect(this.effects);
    setInterval(() => {
      if (c.state !== 'running') return;
      const [dx, dz] = [FIRE.x - this.middle.x, FIRE.z - this.middle.z];
      const far = Math.hypot(dx, dz);
      village.fire.gain.setTargetAtTime(far > REACH ? 0 : softer(far, NEAR * 0.6), c.currentTime, 0.2);
      village.side.pan.setTargetAtTime(Math.max(-1, Math.min(1, dx / SIDE)) * 0.75, c.currentTime, 0.2);
      if (Math.random() < 0.06) this.play('bird', { x: this.middle.x + (Math.random() - 0.5) * 2 * SIDE, z: this.middle.z - 4 }, 0.6 + Math.random() * 0.6);
    }, 500);
  }
  /** Something that goes round and round without a gap. */
  private round(buffer: AudioBuffer, seconds: number) {
    const source = new AudioBufferSourceNode(this.context!, { buffer, loop: true, loopStart: WRAP, loopEnd: WRAP + seconds });
    source.start(0, WRAP);
    return source;
  }

  // ---- music

  music(track: Track) {
    this.track = track;
    void this.changeSong();
  }
  private async changeSong() {
    const { context: c, track, levels } = this;
    if (!c || !track || levels.muted || this.song?.track === track) return;
    const old = this.song;
    this.song = null;
    old?.gain.gain.setTargetAtTime(0, c.currentTime, FADE);
    old?.source.stop(c.currentTime + FADE * 6);
    if (!levels.music || this.coming === track) return;
    this.coming = track;
    const buffer = await this.fetch(`music/${track}.mp3`);
    if (this.coming === track) this.coming = null;
    // Something else may be wanted by now, or be playing already.
    if (!buffer || this.track !== track || this.song) return;
    const gain = new GainNode(c, { gain: 0 });
    gain.gain.setTargetAtTime(1, c.currentTime, FADE);
    const source = this.round(buffer, MUSIC[track]);
    source.connect(gain).connect(this.songs);
    this.song = { track, source, gain };
  }
}

export const sound = new Sound();
