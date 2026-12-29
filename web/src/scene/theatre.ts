import { type ClassId, type Look, type MonsterId } from '@arena/shared';
import { Ambience } from './ambience.ts';
import { Effects } from './effects.ts';
import { GearShop } from './gear.ts';
import { Hero, HeroPaint } from './hero.ts';
import { loadModels, type Models } from './models.ts';
import { MonsterPaint, MonsterRig } from './monster.ts';
import { Stage, type Quality } from './stage.ts';
import { TreasureShop } from './treasure.ts';
import { FIRE, World } from './world.ts';

/** Where the chosen hero stands while the player is in the lobby, and where the camera looks then. */
const PODIUM = { x: FIRE.x + 1.9, z: FIRE.z + 1.5 };
const LOBBY = { x: PODIUM.x - 2.3, z: PODIUM.z - 0.4, zoom: 11.5 };
const LOBBY_NARROW = { x: PODIUM.x, z: PODIUM.z + 2.6, zoom: 15 };

/** The whole visible world, kept for as long as the page is open: lobby and matches play in it. */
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
  private readonly gear: GearShop;
  private readonly heroPaint: HeroPaint;
  private readonly monsterPaint: MonsterPaint;
  private guest: Hero | null = null;
  private zoomBefore = 0;

  static async open(canvas: HTMLCanvasElement, quality: Quality, forceWebgl: boolean) {
    const stage = await Stage.open(canvas, quality, forceWebgl);
    return new Theatre(stage, await loadModels(stage.device));
  }

  private constructor(stage: Stage, models: Models) {
    this.stage = stage;
    this.models = models;
    this.world = new World(stage.app);
    this.fx = new Effects(stage);
    this.ambience = new Ambience(stage, this.fx);
    this.gear = new GearShop(stage.device, models.guns);
    this.treasure = new TreasureShop(stage.device, this.gear, models.heroes.male.sword);
    this.heroPaint = new HeroPaint(stage.device);
    this.monsterPaint = new MonsterPaint(stage.device);
    this.enterLobby();
    this.fx.warmUp();
    this.warmUp();
    stage.app.on('update', (raw: number) => this.frame(raw));
  }

  /** Puts one of everybody under the camera for a moment, so nobody's first appearance stutters. */
  private warmUp() {
    const all = [
      ...(['zombie', 'elite', 'bloater', 'hound', 'boss'] as const).map((kind) => this.monster(kind, false, false)),
      this.hero('archer', 'female', false), this.hero('mage', 'male', true),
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
    const hero = new Hero(this.models.heroes[look], this.heroPaint, this.gear, this.fx.white, cls, { own, light });
    this.stage.app.root.addChild(hero.root);
    return hero;
  }

  monster(kind: MonsterId, small: boolean, ally: boolean): MonsterRig {
    const rig = new MonsterRig(this.models, this.monsterPaint, this.fx.white, kind, { small, ally });
    this.stage.app.root.addChild(rig.root);
    return rig;
  }

  // ---- lobby

  /** Shows the hero one is about to play next to the camp fire. */
  present(cls: ClassId, look: Look) {
    this.guest?.destroy();
    this.guest = this.hero(cls, look, true);
    this.guest.root.setPosition(PODIUM.x, 0, PODIUM.z);
    this.guest.facing = -22;
    this.guest.root.setLocalEulerAngles(0, -22, 0);
  }

  enterLobby() {
    const spot = this.lobbySpot;
    this.zoomBefore ||= this.stage.zoomTo(spot.zoom, true);
    this.lookAt(spot.x, spot.z);
  }
  private get lobbySpot() {
    return innerWidth < 900 ? LOBBY_NARROW : LOBBY;
  }

  leaveLobby() {
    this.guest?.destroy();
    this.guest = null;
    if (this.zoomBefore) this.stage.zoomTo(this.zoomBefore, true);
    this.zoomBefore = 0;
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

  toggleQuality(): Quality {
    this.stage.setQuality(this.stage.quality === 'high' ? 'low' : 'high');
    this.onQuality(this.stage.quality);
    return this.stage.quality;
  }

  private frame(raw: number) {
    const dt = Math.min(raw, 0.05);
    const { stage, world, fx } = this;
    stage.tick(raw);
    if (this.onFrame) this.onFrame(dt);
    if (this.zoomBefore) stage.follow(this.lobbySpot.x + Math.sin(stage.time * 0.15) * 0.25, this.lobbySpot.z, dt);
    this.guest?.tick(dt);
    world.growAround(stage.center.x, stage.center.z);
    world.tick(dt, stage.time);
    this.ambience.tick(dt);
    fx.tick(dt);
  }
}
