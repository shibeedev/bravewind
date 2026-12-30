import * as pc from 'playcanvas';
import { CLASSES, GUNS, clamp, gunOf, lerp, type ClassId, type GunId, type Look, type SkillId } from '@arena/shared';
import { Gear, type GearShop } from './gear.ts';
import { matte, rim, squared } from './materials.ts';
import type { HeroModel } from './models.ts';
import { Rig, turnTo, type Step } from './rig.ts';
import { Wardrobe } from './wardrobe.ts';

const BOUNDS = new pc.BoundingBox(new pc.Vec3(0, 1, 0), new pc.Vec3(2.2, 2.2, 2.2));

const IDLE: Record<ClassId, string> = { warrior: 'idle', archer: 'bow_idle', mage: 'spear_idle' };
const RUN: Record<ClassId, string> = { warrior: 'run', archer: 'bow_run', mage: 'spear_run' };
const ARMED: Record<GunId, { idle: string; run: string; fire: string; reload: string; reloadRun: string }> = {
  ak: { idle: 'rifle_idle', run: 'rifle_run', fire: 'rifle_fire', reload: 'rifle_reload', reloadRun: 'rifle_reload_run' },
  pistol: { idle: 'deagle_idle', run: 'rifle_run', fire: 'deagle_shoot', reload: 'rifle_reload', reloadRun: 'rifle_reload_run' },
};
/** Along the barrel, along the grip and across. Bigger than in life and thick, so they are known from above. */
const GUN_SIZE: Record<GunId, [number, number, number]> = { ak: [1.65, 1.8, 2.8], pistol: [1.75, 1.75, 2.3] };
/** The movements hold a gun this many degrees to the left of where the body looks, standing and running. */
const ACROSS = { still: 54, run: 78 };
/** The hips take this share of the turn that brings the barrel to the front, the chest does the rest. */
const HIPS = 0.35;
const turnY = new pc.Quat();
const SWINGS: Record<ClassId, Step[]> = {
  warrior: [{ clip: 'attack1' }, { clip: 'attack2' }, { clip: 'attack3' }],
  archer: [{ clip: 'bow_shoot', rate: 0.7 }],
  mage: [{ clip: 'spear1', rate: 1.15 }],
};
const POINT: Step = { clip: 'skill_dash', from: 0.2, to: 0.62, rate: 1.9 };
const SLAM: Step = { clip: 'skill_sky', from: 0.72, to: 1.8, rate: 1.3 };
const WAVE: Step = { clip: 'skill_wave', from: 0.6, to: 1.4, rate: 1.25 };
const THROW: Step = { clip: 'skill_soul_throw', from: 0.04, rate: 1.15 };
const CASTS: Partial<Record<SkillId, Step>> = {
  dashSlash: { clip: 'attack3', rate: 1.2 },
  piercingArrow: { clip: 'bow_shoot', rate: 0.55 },
  fireball: WAVE,
  fireBomb: THROW,
  walkingBomb: THROW,
  callHound: WAVE,
  lightning: POINT,
  frostBeam: { ...POINT },
  grapplingHook: THROW,
  poisonRing: SLAM,
  groundSlam: SLAM,
  thunderstorm: SLAM,
  berserk: { clip: 'fist4', rate: 1.2 },
  skyfall: { clip: 'skill_leap', from: 0.35, to: 1.3, rate: 1.3 },
};
/** Skills whose last pose is held until they end. */
const HELD: Partial<Record<SkillId, number>> = { frostBeam: 1.4 };

/** A weapon of Forged Steel is bigger too, so it is known from afar. */
const STEEL_SIZE = 1.22;
/** Where the weapon begins and ends, along its own axis. */
const LENGTH: Record<ClassId, [number, number]> = { warrior: [0.2, 1], archer: [-0.7, 0.7], mage: [-0.3, 1] };

/** Materials shared by all heroes. */
export class HeroPaint {
  readonly body: pc.StandardMaterial;
  readonly rim = rim();
  readonly wardrobe: Wardrobe;
  private readonly ghosts = new Map<pc.Material, pc.Material>();

  constructor(device: pc.GraphicsDevice) {
    this.body = squared(device, matte());
    this.wardrobe = new Wardrobe(device);
  }

  /** The same material, half gone: only every other point of the picture is drawn. */
  ghost(material: pc.Material) {
    let m = this.ghosts.get(material);
    if (!m) {
      const faint = (material as pc.StandardMaterial).clone();
      faint.opacity = 0.42;
      faint.opacityDither = pc.DITHER_BAYER4;
      faint.update();
      this.ghosts.set(material, (m = faint));
    }
    return m;
  }
}

/** A part and what it looks like when it is not flashing white. */
interface Painted {
  part: pc.MeshInstance;
  material: pc.Material;
}

/** One player on screen: the body in its look, the weapon of the class and the gear on top. */
export class Hero extends Rig {
  /** Degrees. */
  facing = 0;
  speed = 0;
  dead = false;
  /** Loading the gun. */
  loading = false;
  /** Drawn half gone: the own character while nobody outside sees it. */
  faint = false;
  readonly gear: Gear;
  readonly hand = new pc.Entity('hand');
  private readonly holster = new pc.Entity('gun');
  private gun: GunId | null = null;
  private barrel: Painted | null = null;
  private firing = 0;
  private twist = 0;
  private fainted = false;
  private readonly own: boolean;
  private yaw = 0;
  private time = Math.random() * 9;
  private acting = 0;
  private flash = 0;
  private flashing = false;
  private lean = 0;
  private bank = 0;
  private lifted = 0;
  private flinching = 0;
  readonly cls: ClassId;
  private readonly solid: Painted[] = [];
  private readonly model: HeroModel;
  private readonly light: boolean;
  private look: Look;
  private readonly outfit: pc.MeshInstance;
  private readonly hair: pc.MeshInstance;
  private readonly face: pc.MeshInstance;
  /** The light rims of outfit and hair, only around the own character. */
  private readonly edges: pc.MeshInstance[] = [];
  private readonly white: pc.Material;
  private readonly shop: GearShop;
  private readonly weapon: { entry: Painted; plain: pc.Material }[] = [];
  private readonly paint: HeroPaint;

  constructor(model: HeroModel, paint: HeroPaint, shop: GearShop, white: pc.Material, cls: ClassId, look: Look, options: { own: boolean; light: boolean }) {
    super(model, model.gender === 'male' ? 1 : 1.07);
    this.cls = cls;
    this.white = white;
    this.shop = shop;
    this.paint = paint;
    this.own = options.own;
    this.model = model;
    this.light = options.light;
    this.look = look;
    const { wardrobe } = paint;
    this.outfit = this.skinned(wardrobe.outfit(model, look, false, this.light), paint.body, 90, BOUNDS);
    this.hair = this.skinned(wardrobe.hair(model, look, this.light), paint.body, 90, BOUNDS);
    this.face = this.skinned(model.face, wardrobe.face(model, look), 91, BOUNDS);
    this.face.castShadows = false;
    for (const part of [this.outfit, this.hair]) this.solid.push({ part, material: paint.body });
    if (options.own) this.edges = wardrobe.rims(model, look).map((mesh) => this.skinned(mesh, paint.rim, 100, BOUNDS));
    for (const edge of this.edges) edge.castShadows = false;
    const shell = new pc.Entity();
    this.body.addChild(shell);
    shell.addComponent('render', { meshInstances: [this.outfit, this.hair, this.face, ...this.edges], castShadows: true, receiveShadows: true, customAabb: BOUNDS });
    this.holdWeapon(model, paint, options.own);
    this.bones.weapon.addChild(this.holster);
    this.holster.setLocalRotation(model.grip);
    this.gear = new Gear(shop, { bones: this.bones, root: this.root, hand: this.hand }, cls);
    this.go(IDLE[cls], 0);
  }

  private holdWeapon(model: HeroModel, paint: HeroPaint, own: boolean) {
    const { hand } = this;
    const add = (mesh: pc.Mesh, material: pc.Material) => {
      const p = new pc.MeshInstance(mesh, material);
      const entry = { part: p, material };
      this.weapon.push({ entry, plain: material });
      this.solid.push(entry);
      return p;
    };
    if (this.cls === 'warrior') {
      this.bones.weapon.addChild(hand);
      hand.setLocalRotation(model.grip);
      const parts = [add(model.sword, paint.body)];
      if (own) {
        const edge = new pc.MeshInstance(model.swordRim, paint.rim);
        edge.drawBucket = 100;
        edge.castShadows = false;
        parts.push(edge);
      }
      hand.addComponent('render', { meshInstances: parts, castShadows: true, receiveShadows: true });
      return;
    }
    if (this.cls === 'archer') {
      // The movements hold the bow in the right hand and draw with the left. This turn keeps it upright.
      this.bones.weapon.addChild(hand);
      hand.setLocalEulerAngles(115, 0, 0);
      hand.addComponent('render', { meshInstances: [add(this.shop.meshes.bow, this.shop.plain)], castShadows: true, receiveShadows: true });
      return;
    }
    this.bones.weapon.addChild(hand);
    hand.setLocalRotation(model.grip);
    hand.addComponent('render', { meshInstances: [add(this.shop.meshes.staff, this.shop.plain)], castShadows: true, receiveShadows: true });
    const gem = new pc.Entity();
    gem.addComponent('render', { meshInstances: [new pc.MeshInstance(this.shop.meshes.crystal, this.shop.crystal)], castShadows: false });
    gem.setLocalPosition(0, 1, 0);
    hand.addChild(gem);
  }

  /** Which gun is in the hand, if any. Skills of the class are done with its own weapon. */
  get armed() {
    return this.holster.enabled ? this.gun : null;
  }

  private takeGun(gun: GunId | null) {
    if (gun === this.gun) return;
    this.gun = gun;
    if (this.barrel) this.solid.splice(this.solid.indexOf(this.barrel), 1);
    this.barrel = null;
    if (this.holster.render) this.holster.removeComponent('render');
    if (gun) {
      const model = this.shop.guns[gun];
      const part = new pc.MeshInstance(model.mesh, this.paint.body);
      this.barrel = { part, material: this.paint.body };
      this.solid.push(this.barrel);
      const parts = [part];
      if (this.own) {
        const edge = new pc.MeshInstance(model.rim, this.paint.rim);
        edge.drawBucket = 100;
        edge.castShadows = false;
        parts.push(edge);
      }
      this.holster.addComponent('render', { meshInstances: parts, castShadows: true, receiveShadows: true });
      this.holster.setLocalScale(...GUN_SIZE[gun]);
    }
    this.draw(gun !== null);
  }
  private draw(gun: boolean) {
    this.holster.enabled = gun;
    this.hand.enabled = !gun;
  }

  /** The end of the weapon, where magic, arrows and bullets leave from. */
  tip(out = new pc.Vec3()) {
    if (this.armed) return this.holster.getWorldTransform().transformPoint(new pc.Vec3(...this.shop.guns[this.armed].muzzle, 0), out);
    const y = this.cls === 'warrior' ? 0.9 : this.cls === 'mage' ? 1 : 0;
    return this.hand.getWorldTransform().transformPoint(new pc.Vec3(0, y, this.cls === 'archer' ? 0.2 : 0), out);
  }
  /** Two points along the blade, for the trail of a cut. */
  blade(): [pc.Vec3, pc.Vec3] {
    const m = this.hand.getWorldTransform();
    return [m.transformPoint(new pc.Vec3(0, 0.42, 0)), m.transformPoint(new pc.Vec3(0, 0.96, 0))];
  }

  /** A random spot on the weapon. */
  spot(): pc.Vec3 {
    const [a, b] = LENGTH[this.cls];
    return this.hand.getWorldTransform().transformPoint(new pc.Vec3(0, a + Math.random() * (b - a), 0));
  }

  /** Turns the upper body until the barrel points where the character looks. The head stays. */
  private level(running: boolean, k: number) {
    const aims = this.armed && !this.dead && (!running || this.firing > 0);
    this.twist = lerp(this.twist, aims ? -ACROSS[running ? 'run' : 'still'] : 0, k);
    if (Math.abs(this.twist) < 0.5) return;
    const { chest, neck } = this.bones;
    const face = neck.getRotation().clone();
    chest.setRotation(turnY.setFromAxisAngle(pc.Vec3.UP, this.twist * (1 - HIPS)).mul(chest.getRotation()));
    neck.setRotation(turnY.setFromAxisAngle(pc.Vec3.UP, -this.twist * HIPS).mul(face));
  }

  private act(step: Step, seconds?: number) {
    const clip = this.clipOf(step.clip);
    if (!clip) return;
    const from = step.from ?? 0;
    const to = Math.min(step.to ?? clip.seconds, clip.seconds);
    const rate = step.rate ?? 1;
    this.acting = seconds ?? (to - from) / rate - 0.05;
    this.go(step.clip, 0.06, rate, from, to);
  }

  swing(n: number, degrees: number) {
    this.facing = degrees;
    const { armed } = this;
    if (armed) {
      this.firing = Math.max(0.2, GUNS[armed].pace * 0.8);
      if (armed === 'pistol') this.act({ clip: ARMED.pistol.fire, rate: 1.25 });
      return;
    }
    const steps = SWINGS[this.cls];
    this.act(steps[n % steps.length]);
  }

  castSkill(skill: SkillId, degrees: number) {
    this.facing = degrees;
    const step = CASTS[skill];
    if (this.gun && skill === CLASSES[this.cls].active) this.draw(false);
    if (step) this.act(step, HELD[skill]);
    if (skill === 'skyfall') this.lifted = 0.7;
  }

  hit() {
    this.flash = 1;
    this.flinching = 0.14;
  }

  wear(worn: Parameters<Gear['wear']>[0]) {
    if (!this.gear.wear(worn)) return;
    for (const w of this.weapon) w.entry.material = this.gear.steel ? this.shop.steel : w.plain;
    const size = this.gear.steel ? STEEL_SIZE : 1;
    this.hand.setLocalScale(size, size, size);
    this.takeGun(gunOf(worn));
    this.change(this.look);
    this.dress();
  }

  /** Puts another look on, of the same gender. */
  change(look: Look) {
    this.look = look;
    const { wardrobe } = this.paint;
    this.outfit.mesh = wardrobe.outfit(this.model, look, this.gear.leather, this.light);
    this.hair.mesh = wardrobe.hair(this.model, look, this.light);
    this.face.material = wardrobe.face(this.model, look);
    if (this.own) wardrobe.rims(this.model, look).forEach((mesh, i) => (this.edges[i].mesh = mesh));
  }

  /** Stands this way at once, without turning there. */
  stand(degrees: number) {
    this.facing = this.yaw = degrees;
  }

  private dress() {
    for (const { part, material } of this.solid) part.material = this.flashing ? this.white : this.fainted ? this.paint.ghost(material) : material;
    this.face.visible = !this.flashing;
    this.gear.repaint(this.fainted ? (own) => this.paint.ghost(own) : null);
  }

  /** White for a moment after a hit. */
  private shine(dt: number) {
    this.flash = Math.max(0, this.flash - dt * 9);
    const on = this.flash > 0.25;
    if (on === this.flashing && this.faint === this.fainted) return;
    this.flashing = on;
    this.fainted = this.faint;
    this.dress();
  }

  /** What the body does when nothing special goes on. */
  private stance(running: boolean): [string, number] {
    const { armed } = this;
    const pace = clamp(this.speed / 3.4, 0.4, 2) * 1.05;
    if (!armed) return running ? [RUN[this.cls], pace] : [IDLE[this.cls], 1];
    const set = ARMED[armed];
    if (this.loading) return [running ? set.reloadRun : set.reload, 3 / GUNS[armed].reload];
    if (running) return [set.run, pace];
    return armed === 'ak' && this.firing > 0 ? [set.fire, 1] : [set.idle, 1];
  }

  tick(dt: number) {
    this.time += dt;
    this.acting -= dt;
    this.flinching -= dt;
    this.lifted -= dt;
    this.firing -= dt;
    const running = this.speed > 0.4;
    if (this.dead) {
      if (this.clip !== 'die') this.go('die', 0.08);
    } else if (this.acting <= 0) {
      if (this.gun && !this.holster.enabled) this.draw(true);
      const flinch = this.flinching > 0 && !running && !this.armed;
      const [want, rate] = flinch ? ['hit', 1] : this.stance(running);
      if (this.clip !== want) this.go(want, flinch ? 0.05 : 0.14);
      this.rate = rate;
    }
    this.pose(dt);
    const before = this.yaw;
    this.yaw = turnTo(this.yaw, this.facing, 1 - Math.exp(-dt * 14));
    const run = this.acting > 0 || this.dead ? 0 : clamp(this.speed / 5);
    const k = 1 - Math.exp(-dt * 9);
    this.bank = lerp(this.bank, clamp((-(this.yaw - before) / Math.max(dt, 0.001)) * 0.03, -14, 14) * run, k);
    this.lean = lerp(this.lean, 4 * run, k);
    this.body.setLocalEulerAngles(this.lean, 0, this.bank);
    const air = this.lifted > 0 ? Math.sin((this.lifted / 0.7) * Math.PI) * 3.2 : 0;
    this.body.setLocalPosition(0, air, 0);
    this.root.setLocalEulerAngles(0, this.yaw + this.twist * HIPS, 0);
    this.level(running, 1 - Math.exp(-dt * 16));
    this.gear.tick(this.time, this.speed);
    this.shine(dt);
  }
}
