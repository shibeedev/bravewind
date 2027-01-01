import type * as pc from 'playcanvas';
import { PLAIN_LOOK, type ClassId, type Look, type MonsterId, type Worn } from '@arena/shared';
import { Ambience } from './ambience.ts';
import { Effects } from './effects.ts';
import { drawOpenGate } from './gate.ts';
import { GearShop } from './gear.ts';
import { Hero, HeroPaint } from './hero.ts';
import { loadModels, type Models } from './models.ts';
import { MonsterPaint, MonsterRig } from './monster.ts';
import { sceneOf, type SceneId } from './scenes.ts';
import { Stage, type Quality } from './stage.ts';
import { TreasureShop, drawGlow } from './treasure.ts';
import { World } from './world.ts';

/** The fighter one is about to play, plays or has just played. */
export interface Fighter {
  cls: ClassId;
  look: Look;
  worn?: Worn;
}
const PURSE = { kind: 'money' } as const;
const RUN = 4.4;
/** Dots along one side of a portrait. */
const PORTRAIT = 40;
const FACE_HEIGHT = { male: 1.72, female: 1.635 };
/** Below this width the pages lie under the picture and not beside it. */
const NARROW = 900;

/** The whole visible world, kept for as long as the page is open: menus and matches play in it. */
export class Theatre {
  readonly stage: Stage;
  readonly fx: Effects;
  readonly treasure: TreasureShop;
  /** A running match draws itself through this. */
  onFrame: ((dt: number) => void) | null = null;
  onQuality: (quality: Quality) => void = () => {};
  private readonly world: World;
  private readonly ambience: Ambience;
  private readonly models: Models;
  readonly gear: GearShop;
  private readonly heroPaint: HeroPaint;
  private readonly monsterPaint: MonsterPaint;
  /** The place shown behind the pages. None during a match. */
  private scene: SceneId | null = null;
  private fighter: Fighter | null = null;
  private guest: Hero | null = null;
  private purse: pc.Entity | null = null;

  static async open(canvas: HTMLCanvasElement, quality: Quality | null, forceWebgl: boolean) {
    const stage = await Stage.open(canvas, quality, forceWebgl);
    const models = await loadModels(stage.device);
    window.loading(0.95);
    await new Promise((shown) => setTimeout(shown, 50));
    return new Theatre(stage, models);
  }

  private constructor(stage: Stage, models: Models) {
    this.stage = stage;
    this.models = models;
    this.world = new World(stage.app);
    this.fx = new Effects(stage);
    this.ambience = new Ambience(stage, this.fx);
    this.heroPaint = new HeroPaint(stage.device);
    this.gear = new GearShop(stage.device, models.guns, models.arms, this.heroPaint.body);
    this.treasure = new TreasureShop(stage.device, this.gear, models.heroes.male);
    this.monsterPaint = new MonsterPaint(stage.device);
    this.show('gate');
    this.fx.warmUp();
    this.warmUp();
    stage.app.on('update', (raw: number) => this.frame(raw));
  }

  /** Puts one of everybody under the camera for a moment, so nobody's first appearance stutters. */
  private warmUp() {
    const all = [
      ...(['zombie', 'elite', 'bloater', 'hound', 'boss'] as const).map((kind) => this.monster(kind, false, false)),
      this.hero('archer', { ...PLAIN_LOOK, gender: 'female' }, false), this.hero('mage', PLAIN_LOOK, true), this.hero('assassin', PLAIN_LOOK, false),
    ];
    for (const rig of all) {
      rig.root.setPosition(this.stage.center.x, 0, this.stage.center.z);
      rig.root.setLocalScale(0.001, 0.001, 0.001);
      rig.tick(0.01);
    }
    setTimeout(() => all.forEach((rig) => rig.destroy()), 1200);
  }

  hero(cls: ClassId, look: Look, own: boolean): Hero {
    const light = !own || this.stage.quality === 'low';
    return this.make(cls, look, { own, light });
  }
  private make(cls: ClassId, look: Look, options: { own: boolean; light: boolean }) {
    const hero = new Hero(this.models.heroes[look.gender], this.heroPaint, this.gear, this.fx.white, cls, look, options);
    this.stage.app.root.addChild(hero.root);
    return hero;
  }

  monster(kind: MonsterId, small: boolean, ally: boolean): MonsterRig {
    const rig = new MonsterRig(this.models, this.monsterPaint, this.fx.white, kind, { small, ally });
    this.stage.app.root.addChild(rig.root);
    return rig;
  }

  // ---- places behind the pages

  /** Shows one of the places, with the fighter in it if it has a spot for one. */
  show(id: SceneId, fighter: Fighter | null = null) {
    const { shot, spot, turn = 0, from, bare, dead, purse } = sceneOf(id);
    const { guest } = this;
    const [before, was] = [this.fighter, this.scene];
    // Back from a match: a moment of stutter hurts nobody here.
    if (!was) this.stage.retry();
    this.scene = id;
    this.fighter = fighter;
    if (was !== id) this.world.growAround(shot.at[0], shot.at[2], true);
    // Only the clothes changed: the fighter goes on standing as it did.
    if (guest && was === id && fighter && before?.cls === fighter.cls && before.look.gender === fighter.look.gender && !dead && !from) return guest.change(fighter.look);
    this.clearScene();
    if (purse) {
      this.purse = this.treasure.make(PURSE);
      this.purse.setLocalPosition(purse.x, 0, purse.z);
      this.stage.app.root.addChild(this.purse);
    }
    if (!spot || !fighter) return;
    const hero = (this.guest = this.make(fighter.cls, fighter.look, { own: false, light: this.stage.quality === 'low' }));
    if (fighter.worn) hero.wear(fighter.worn);
    if (bare) hero.hand.enabled = false;
    hero.stand(typeof turn === 'number' ? turn : turn[fighter.cls]);
    hero.dead = dead ?? false;
    const start = from ?? spot;
    hero.root.setPosition(start.x, 0, start.z);
  }

  /** The face of the fighter on show, in big square dots. */
  async portrait(): Promise<HTMLCanvasElement> {
    const { spot, turn } = sceneOf(this.scene!);
    // Until it stands the way it will stand.
    await new Promise((done) => setTimeout(done, 200));
    const picture = await this.stage.picture({ at: [spot!.x, FACE_HEIGHT[this.fighter!.look.gender], spot!.z], pitch: 8, yaw: (turn as number) - 12, far: 3 }, 10, PORTRAIT * 4);
    const dots = Object.assign(document.createElement('canvas'), { width: PORTRAIT, height: PORTRAIT });
    const c = dots.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    c.drawImage(picture, 0, 0, PORTRAIT, PORTRAIT);
    return dots;
  }

  private clearScene() {
    this.guest?.destroy();
    this.guest = null;
    this.purse?.destroy();
    this.purse = null;
  }

  /** Clears the place away for a match. */
  leave() {
    this.clearScene();
    this.scene = null;
    this.stage.rise();
  }

  private drawScene(id: SceneId, dt: number) {
    const { stage, fx, guest } = this;
    const { shot, spot, from, gate, purse } = sceneOf(id);
    stage.film(shot, innerWidth < NARROW);
    if (gate) drawOpenGate(fx, gate, stage.time);
    if (purse) drawGlow(fx, PURSE, purse, stage.time * 3);
    if (!guest || !spot) return;
    if (from) {
      const { z } = guest.root.getPosition();
      guest.speed = z < spot.z ? RUN : 0;
      guest.root.setPosition(spot.x, 0, Math.min(spot.z, z + guest.speed * dt));
    }
    guest.tick(dt);
  }

  // ---- camera

  lookAt(x: number, z: number) {
    this.stage.follow(x, z, 0, true);
    this.world.growAround(x, z, true);
  }
  follow(x: number, z: number, dt: number) {
    this.stage.follow(x, z, dt);
  }
  /** Keeps the own character in view: things in front of it open up, and the roof over it goes. */
  reveal(at: { x: number; z: number } | null) {
    this.stage.focus(at);
    this.world.uncover(at);
  }

  setQuality(quality: Quality) {
    this.stage.setQuality(quality);
    this.onQuality(quality);
  }

  private frame(raw: number) {
    const dt = Math.min(raw, 0.05);
    const { stage, world, fx } = this;
    stage.tick(raw);
    if (this.onFrame) this.onFrame(dt);
    if (this.scene) this.drawScene(this.scene, dt);
    world.growAround(stage.center.x, stage.center.z);
    world.tick(dt, stage.time);
    this.ambience.tick(dt);
    fx.tick(dt);
  }
}
