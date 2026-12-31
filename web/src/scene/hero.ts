import * as pc from 'playcanvas';
import { GUNS, HEAVY, clamp, gunOf, heavyOf, lerp, type ClassId, type GunId, type HeavyId, type Look, type SkillId } from '@arena/shared';
import { Gear, type GearShop } from './gear.ts';
import { drawn, matte, rim, squared } from './materials.ts';
import type { ArmModel, HeroModel } from './models.ts';
import { Rig, bend, turnTo, type Step } from './rig.ts';
import { Wardrobe } from './wardrobe.ts';

const BOUNDS = new pc.BoundingBox(new pc.Vec3(0, 1, 0), new pc.Vec3(2.2, 2.2, 2.2));

const IDLE: Record<ClassId, string> = { warrior: 'idle', archer: 'bow_idle', mage: 'spear_idle', assassin: 'fist_idle' };
const RUN: Record<ClassId, string> = { warrior: 'run', archer: 'bow_run', mage: 'spear_run', assassin: 'run' };
const HEAVY_SWINGS: Record<HeavyId, Step[]> = {
  greatsword: [{ clip: 'scythe1' }, { clip: 'scythe2' }],
  warhammer: [{ clip: 'axe3' }],
};
/** When the blow lands in those movements. */
const HEAVY_HIT: Record<HeavyId, number[]> = { greatsword: [0.25, 0.24], warhammer: [0.34] };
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
const ONE: [number, number, number] = [1, 1, 1];
const turnY = new pc.Quat();
const SWINGS: Record<ClassId, Step[]> = {
  warrior: [{ clip: 'attack1' }, { clip: 'attack2' }, { clip: 'attack3' }],
  archer: [{ clip: 'bow_shoot', rate: 0.7 }],
  mage: [{ clip: 'spear1', rate: 1.15 }],
  assassin: [{ clip: 'dagger1' }, { clip: 'dagger2' }, { clip: 'dagger4' }],
};
const POINT: Step = { clip: 'skill_dash', from: 0.2, to: 0.62, rate: 1.9 };
const SLAM: Step = { clip: 'skill_sky', from: 0.72, to: 1.8, rate: 1.3 };
const WAVE: Step = { clip: 'skill_wave', from: 0.6, to: 1.4, rate: 1.25 };
const THROW: Step = { clip: 'skill_soul_throw', from: 0.04, rate: 1.15 };
const CASTS: Partial<Record<SkillId, Step>> = {
  bullRush: { clip: 'skill_dash', from: 0.1, to: 0.7, rate: 1.6 },
  falconDive: THROW,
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
  warCry: { clip: 'fist4', rate: 1.4 },
  lifeDrain: POINT,
  witheringCurse: WAVE,
  rollingBoulder: THROW,
  bearTrap: SLAM,
  earthsplitter: SLAM,
  meteorShower: WAVE,
  gravityWell: POINT,
  skyfall: { clip: 'skill_leap', from: 0.35, to: 1.3, rate: 1.3 },
};
/** Skills whose last pose is held until they end. */
const HELD: Partial<Record<SkillId, number>> = { frostBeam: 1.4 };

/** A weapon of Forged Steel is bigger too, so it is known from afar. */
const STEEL_SIZE = 1.22;
/** Where the weapon begins and ends, along its own axis. */
const LENGTH: Record<ClassId, [number, number]> = { warrior: [0.2, 1], archer: [-0.7, 0.7], mage: [-0.3, 1], assassin: [0.1, 0.55] };

/** Where the cutting part of a heavy weapon begins and ends. */
const HEAVY_TIP: Record<HeavyId, [number, number]> = { greatsword: [0.5, 1.95], warhammer: [0.95, 1.5] };
/** The left hand holds the second dagger like the right one its own. */
const OTHER_AT: [number, number, number] = [0, -0.06, 0];
const OTHER_TURN: [number, number, number] = [90, 0, 0];

/** The movements hold the bow in the right hand and draw with the left. One turn stands it upright to shoot, the other carries it clear of the body. */
const DRAWN = new pc.Quat().setFromEulerAngles(115, 0, 0);
const CARRIED = DRAWN.clone().mul(new pc.Quat().setFromEulerAngles(40, 50, 0));
/** Seconds after a shot until the bow is carried again. */
const LOWERS = 0.5;

/** Where along a weapon for two hands the left one takes hold. */
const LEFT_HOLD: Record<HeavyId | 'staff', [number, number]> = { greatsword: [-0.24, -0.16], warhammer: [-0.3, -0.18], staff: [0.24, 0.4] };
/** The left hand takes hold if it is this close to the shaft, and lets go this far from it. */
const REACH = { near: 0.1, far: 0.24 };
/** Between two blows the arms hold a heavy weapon this many degrees further from the belly. */
const AWAY = 30;

/** Materials shared by all heroes. */
export class HeroPaint {
  readonly body: pc.StandardMaterial;
  readonly rim = rim();
  readonly wardrobe: Wardrobe;
  private readonly ghosts = new Map<pc.Material, pc.Material>();

  constructor(device: pc.GraphicsDevice) {
    this.body = squared(device, drawn(matte()), { dark: 0.9, bright: 1.12 });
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
  /** The second dagger. */
  private readonly other = new pc.Entity('other');
  private readonly holster = new pc.Entity('found');
  /** The weapon that was found and takes the place of the own one. */
  private found: GunId | HeavyId | null = null;
  private foundPart: Painted | null = null;
  private firing = 0;
  private twist = 0;
  private away = 0;
  private drawn = 0;
  private fainted = false;
  private readonly own: boolean;
  private yaw = 0;
  private time = Math.random() * 9;
  private acting = -1;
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
  private readonly weapon: Painted[] = [];
  private readonly paint: HeroPaint;

  constructor(model: HeroModel, paint: HeroPaint, shop: GearShop, white: pc.Material, cls: ClassId, look: Look, options: { own: boolean; light: boolean }) {
    super(model, model.gender === 'male' ? 1.05 : 0.995);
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
    this.face = this.skinned(model.face, wardrobe.face(look), 91, BOUNDS);
    this.face.castShadows = false;
    for (const part of [this.outfit, this.hair]) this.solid.push({ part, material: paint.body });
    if (options.own) this.edges = wardrobe.rims(model, look).map((mesh) => this.skinned(mesh, paint.rim, 100, BOUNDS));
    for (const edge of this.edges) edge.castShadows = false;
    const shell = new pc.Entity();
    this.body.addChild(shell);
    shell.addComponent('render', { meshInstances: [this.outfit, this.hair, this.face, ...this.edges], castShadows: true, receiveShadows: true, customAabb: BOUNDS });
    this.holdWeapon(model);
    this.bones.weapon.addChild(this.holster);
    this.holster.setLocalRotation(model.grip);
    this.gear = new Gear(shop, {
      armor: model.armor, cover: (mesh, material, more) => this.cover(mesh, material, more), back: this.bones.upperChest,
      backAt: model.joints.find((j) => j.name === 'upperChest')!.position, root: this.root, hand: this.hand, other: this.other,
    }, cls);
    this.go(IDLE[cls], 0);
  }

  /** Something worn over the clothes. */
  private cover(mesh: pc.Mesh, material: pc.Material, more: pc.Entity[]) {
    const part = bend(mesh, material, [...this.joints, ...more]);
    const skin = part.skinInstance!;
    part.drawBucket = 90;
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: [part], castShadows: true, receiveShadows: true, customAabb: BOUNDS });
    e.on('destroy', () => skin.destroy());
    this.body.addChild(e);
    return e;
  }

  /** Puts a weapon in a hand, with the light rim if it is the own character's. */
  private hold(hand: pc.Entity, { mesh, rim }: ArmModel): Painted {
    const { body, rim: light } = this.paint;
    const entry = { part: new pc.MeshInstance(mesh, body), material: body };
    const parts = [entry.part];
    if (this.own) {
      const edge = new pc.MeshInstance(rim, light);
      edge.drawBucket = 100;
      edge.castShadows = false;
      parts.push(edge);
    }
    hand.addComponent('render', { meshInstances: parts, castShadows: true, receiveShadows: true });
    this.solid.push(entry);
    return entry;
  }

  private holdWeapon(model: HeroModel) {
    const { hand, other } = this;
    const { arms, crystal } = this.shop;
    this.bones.weapon.addChild(hand);
    hand.setLocalRotation(this.cls === 'archer' ? CARRIED : model.grip);
    this.weapon.push(this.hold(hand, { warrior: model.sword, archer: arms.bow, mage: arms.staff, assassin: arms.dagger }[this.cls]));
    if (this.cls === 'assassin') {
      // The grip of the right hand, seen in a mirror.
      this.bones.hand_L.addChild(other);
      other.setLocalPosition(...OTHER_AT);
      other.setLocalEulerAngles(...OTHER_TURN);
      this.weapon.push(this.hold(other, arms.dagger));
    }
    if (this.cls === 'mage') {
      const gem = new pc.Entity();
      gem.addComponent('render', { meshInstances: [new pc.MeshInstance(arms.crystal.mesh, crystal)], castShadows: false });
      gem.setLocalPosition(0, 1, 0);
      hand.addChild(gem);
    }
  }

  /** Which gun is in the hand, if any. */
  get armed(): GunId | null {
    return this.found === 'ak' || this.found === 'pistol' ? this.found : null;
  }
  /** Which weapon for two hands, if any. */
  get heavy(): HeavyId | null {
    return this.found === 'greatsword' || this.found === 'warhammer' ? this.found : null;
  }

  private take(found: GunId | HeavyId | null) {
    if (found === this.found) return;
    this.found = found;
    if (this.foundPart) this.solid.splice(this.solid.indexOf(this.foundPart), 1);
    this.foundPart = null;
    if (this.holster.render) this.holster.removeComponent('render');
    const { armed: gun, heavy } = this;
    if (heavy) this.foundPart = this.hold(this.holster, this.shop.arms[heavy]);
    if (gun) this.foundPart = this.hold(this.holster, this.shop.guns[gun]);
    this.holster.setLocalScale(...(gun ? GUN_SIZE[gun] : ONE));
    this.hand.enabled = this.other.enabled = !found;
  }

  /** The end of the weapon, where magic, arrows and bullets leave from. */
  tip(out = new pc.Vec3()) {
    if (this.armed) return this.holster.getWorldTransform().transformPoint(new pc.Vec3(...this.shop.guns[this.armed].muzzle, 0), out);
    if (this.heavy) return this.holster.getWorldTransform().transformPoint(new pc.Vec3(0, HEAVY_TIP[this.heavy][1], 0), out);
    const y = this.cls === 'warrior' ? 0.9 : this.cls === 'assassin' ? 0.5 : this.cls === 'mage' ? 1 : 0;
    return this.hand.getWorldTransform().transformPoint(new pc.Vec3(0, y, this.cls === 'archer' ? 0.2 : 0), out);
  }
  /** Two points along the blade, for the trail of a cut. */
  blade(left = false): [pc.Vec3, pc.Vec3] {
    const { heavy } = this;
    const m = (heavy ? this.holster : left ? this.other : this.hand).getWorldTransform();
    const [from, to] = heavy ? HEAVY_TIP[heavy] : this.cls === 'assassin' ? [0.12, 0.56] : [0.42, 0.96];
    return [m.transformPoint(new pc.Vec3(0, from, 0)), m.transformPoint(new pc.Vec3(0, to, 0))];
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

  /** Closes the left hand around a weapon for two hands. The movements only bring it close. */
  private grasp(k: number) {
    const { heavy } = this;
    this.away = lerp(this.away, heavy && this.acting <= 0 ? 1 : 0, k);
    if (this.dead || !(heavy || (this.cls === 'mage' && !this.armed))) return;
    const { upperarm_L: upper, forearm_L: fore, hand_L: left, upperarm_R: right } = this.bones;
    right.setRotation(new pc.Quat().setFromAxisAngle(this.root.right, -AWAY * this.away).mul(right.getRotation()));
    const weapon = heavy ? this.holster : this.hand;
    const scale = weapon.getWorldTransform().getScale().y;
    const along = weapon.up.clone();
    const turn = left.getRotation().clone();
    const palm = turn.transformVector(new pc.Vec3(...OTHER_AT)).mulScalar(left.getWorldTransform().getScale().y);
    const fist = left.getPosition().clone().add(palm);
    const [low, high] = LEFT_HOLD[heavy ?? 'staff'];
    const y = clamp(fist.clone().sub(weapon.getPosition()).dot(along) / scale, low, high);
    const off = weapon.getPosition().clone().add(along.clone().mulScalar(y * scale)).sub(fist);
    const close = Math.max(this.away, clamp((REACH.far - off.length()) / (REACH.far - REACH.near)));
    if (close <= 0.01) return;
    // The fist turns until the shaft lies in it.
    const held = turn.transformVector(pc.Vec3.BACK);
    if (held.dot(along) < 0) along.mulScalar(-1);
    const closed = new pc.Quat().slerp(pc.Quat.IDENTITY, new pc.Quat().setFromDirections(held, along), close);
    const goal = fist.add(off.mulScalar(close)).sub(closed.transformVector(palm));
    // The elbow opens or closes until the hand is as far away as the goal, then the arm points there.
    const [shoulder, elbow, wrist] = [upper, fore, left].map((e) => e.getPosition().clone());
    const [a, b] = [shoulder.clone().sub(elbow), wrist.clone().sub(elbow)];
    const far = Math.min(goal.distance(shoulder), (a.length() + b.length()) * 0.998);
    const cos = (v: number) => Math.acos(clamp(v, -1, 1));
    const open = cos((a.lengthSq() + b.lengthSq() - far * far) / (2 * a.length() * b.length())) - cos(a.dot(b) / (a.length() * b.length()));
    fore.setRotation(new pc.Quat().setFromAxisAngle(new pc.Vec3().cross(a, b).normalize(), open * pc.math.RAD_TO_DEG).mul(fore.getRotation()));
    const now = left.getPosition().clone().sub(shoulder).normalize();
    upper.setRotation(new pc.Quat().setFromDirections(now, goal.sub(shoulder).normalize()).mul(upper.getRotation()));
    left.setRotation(closed.mul(turn));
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

  /** `haste`: how much faster than usual it attacks. */
  swing(n: number, degrees: number, haste = 1) {
    this.facing = degrees;
    const { armed, heavy } = this;
    if (armed) {
      this.firing = Math.max(0.2, GUNS[armed].pace * 0.8);
      if (armed === 'pistol') this.act({ clip: ARMED.pistol.fire, rate: 1.25 });
      return;
    }
    const steps = heavy ? HEAVY_SWINGS[heavy] : SWINGS[this.cls];
    const step = steps[n % steps.length];
    // A heavy blow is slowed down until it lands when the server says.
    const rate = heavy ? HEAVY_HIT[heavy][n % steps.length] / HEAVY[heavy].lands : (step.rate ?? 1);
    this.act({ ...step, rate: rate * haste });
  }

  castSkill(skill: SkillId, degrees: number) {
    this.facing = degrees;
    const step = CASTS[skill];
    if (step) this.act(step, HELD[skill]);
    if (skill === 'skyfall') this.lifted = 0.7;
  }

  hit() {
    this.flash = 1;
    this.flinching = 0.14;
  }

  wear(worn: Parameters<Gear['wear']>[0]) {
    if (!this.gear.wear(worn)) return;
    for (const w of this.weapon) w.material = this.gear.steel ? this.shop.steel : this.paint.body;
    const size = this.gear.steel ? STEEL_SIZE : 1;
    this.hand.setLocalScale(size, size, size);
    this.other.setLocalScale(size, size, size);
    this.take(gunOf(worn) ?? heavyOf(worn));
    this.change(this.look);
    this.dress();
  }

  /** Puts another look on, of the same gender. */
  change(look: Look) {
    this.look = look;
    const { wardrobe } = this.paint;
    this.outfit.mesh = wardrobe.outfit(this.model, look, this.gear.leather, this.light);
    this.hair.mesh = wardrobe.hair(this.model, look, this.light);
    this.face.material = wardrobe.face(look);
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
    const { armed, heavy } = this;
    const pace = clamp(this.speed / 3.4, 0.4, 2) * 1.05;
    if (heavy) return running ? ['scythe_run', pace] : ['scythe_idle', 1];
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
    this.grasp(1 - Math.exp(-dt * 12));
    if (this.cls === 'archer') {
      const shoots = this.acting > -LOWERS && !this.dead;
      this.drawn = lerp(this.drawn, shoots ? 1 : 0, 1 - Math.exp(-dt * (shoots ? 35 : 9)));
      this.hand.setLocalRotation(new pc.Quat().slerp(CARRIED, DRAWN, this.drawn));
    }
    this.gear.tick(this.time, this.speed);
    this.shine(dt);
  }
}
