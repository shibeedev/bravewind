import * as pc from 'playcanvas';
import { clamp, lerp } from '@arena/shared';
import type { Vec } from './mesh.ts';
import { Pace } from './pace.ts';

export type Quality = 'high' | 'low';

/** One way to draw. `pixels` is the share of the points that is worked out. */
interface Step {
  quality: Quality;
  pixels: number;
  /** Without shadows, for computers that draw without a graphics card. */
  bare?: boolean;
}
/** Never more points than a 1080p screen has. The browser stretches the picture over sharper ones. */
const MOST_PIXELS = 1920 * 1080;
const HIGH: Step[] = [{ quality: 'high', pixels: 1 }, { quality: 'high', pixels: 0.55 }, { quality: 'high', pixels: 0.3 }];
const LOW: Step[] = [{ quality: 'low', pixels: 1 }, { quality: 'low', pixels: 0.55 }, { quality: 'low', pixels: 0.3, bare: true }];

/** A camera that stands still: what it looks at, how steep, from which side and from how far. */
export interface Shot {
  at: Vec;
  pitch: number;
  yaw: number;
  far: number;
  /** Share of the distance around the target that stays sharp. */
  sharp: number;
  blur?: number;
}

const PITCH = 52;
const FOV = 26;
/** Nothing in a match comes closer to the camera. Some shots do. */
const NEAR_CLIP = 4;
const BLUR = 3.4;
/** On a narrow window the pages lie below the picture: it shows this much more, and the target moves up by this share of it. */
const WIDER = 1.8;
const LIFT = 0.195;
const NEAR = 24;
const FAR = 36;
/** Shadows fall on everything up to this height and up to this far from the camera. */
const TALL = 8;
const SHADED = 55;
/** Afternoon sun: low enough for long shadows. */
const SUN = { height: 38, turn: -56, color: new pc.Color(1, 0.93, 0.74), strength: 2.25, ambient: new pc.Color(0.4, 0.56, 0.66) };

/** The graphics device, the fixed top-down camera, the sun and the finishing effects. */
export class Stage {
  readonly app: pc.AppBase;
  readonly device: pc.GraphicsDevice;
  readonly camera: pc.Entity;
  readonly api: 'WebGPU' | 'WebGL2';
  time = 0;
  /** Strength of the camera shake, fades on its own. */
  shake = 0;
  readonly center = { x: 0, z: 0 };
  private readonly frame: pc.CameraFrame;
  private readonly sun: pc.Entity;
  private readonly wind: pc.ScopeId;
  private readonly focusAt: pc.ScopeId;
  private readonly eye: pc.ScopeId;
  private readonly back: pc.Vec3;
  private readonly shaded = new pc.BoundingBox();
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private zoom = 31;
  private wantedZoom = 31;
  private frames: number[] = [];
  /** What the game may choose from while it looks for a way to draw that is fast enough here. */
  private steps: Step[] = HIGH;
  private step: Step = HIGH[0];
  private pace = new Pace(0);

  /** WebGPU where the browser has it, WebGL2 everywhere else. */
  static async open(canvas: HTMLCanvasElement, quality: Quality | null, forceWebgl: boolean): Promise<Stage> {
    const device = await pc.createGraphicsDevice(canvas, {
      deviceTypes: forceWebgl ? ['webgl2'] : ['webgpu', 'webgl2'],
      antialias: false,
      powerPreference: quality === 'low' ? 'low-power' : 'high-performance',
    });
    return new Stage(canvas, device, quality);
  }

  private constructor(canvas: HTMLCanvasElement, device: pc.GraphicsDevice, quality: Quality | null) {
    this.device = device;
    this.api = device.isWebGPU ? 'WebGPU' : 'WebGL2';
    const options = new pc.AppOptions();
    options.graphicsDevice = device;
    options.componentSystems = [pc.RenderComponentSystem, pc.CameraComponentSystem, pc.LightComponentSystem];
    this.app = new pc.AppBase(canvas);
    this.app.init(options);
    this.app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    this.app.setCanvasResolution(pc.RESOLUTION_AUTO);
    addEventListener('resize', () => this.fit());
    this.app.start();
    this.wind = device.scope.resolve('uWind');
    this.wind.setValue([0, 0, 0, 0]);
    this.focusAt = device.scope.resolve('uFocus');
    this.eye = device.scope.resolve('uEye');
    this.focus(null);
    this.eye.setValue([0, 1, 0]);

    this.sun = new pc.Entity('sun');
    this.sun.addComponent('light', {
      type: 'directional', castShadows: true, shadowBias: 0.12, normalOffsetBias: 0.06, numCascades: 1, color: SUN.color, intensity: SUN.strength,
    });
    const [h, t] = [(SUN.height * Math.PI) / 180, (SUN.turn * Math.PI) / 180];
    this.sun.setPosition(Math.sin(t) * Math.cos(h) * 40, Math.sin(h) * 40, Math.cos(t) * Math.cos(h) * 40);
    this.sun.lookAt(0, 0, 0);
    this.sun.rotateLocal(90, 0, 0);
    this.app.root.addChild(this.sun);
    this.app.scene.ambientLight = SUN.ambient;
    this.app.scene.clusteredLightingEnabled = true;
    this.app.scene.lighting.maxLightsPerCell = 12;
    this.app.scene.lighting.shadowsEnabled = false;

    this.camera = new pc.Entity('camera');
    this.camera.addComponent('camera', { fov: FOV, nearClip: NEAR_CLIP, farClip: 140, clearColor: new pc.Color(0.05, 0.07, 0.05) });
    this.camera.setLocalEulerAngles(-PITCH, 0, 0);
    this.app.root.addChild(this.camera);
    this.back = new pc.Vec3(0, Math.sin((PITCH * Math.PI) / 180), Math.cos((PITCH * Math.PI) / 180));
    this.frame = new pc.CameraFrame(this.app, this.camera.camera!);
    this.setQuality(quality);
  }

  /** Whether the processor does all the drawing, because the browser may not or cannot use a graphics card. */
  get unaided() {
    return this.api === 'WebGL2' && !document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  }

  get quality() {
    return this.step.quality;
  }

  /** The quality the player wants. Null leaves it to the game, which starts high and goes low if that is too slow. */
  setQuality(quality: Quality | null) {
    this.steps = quality === 'high' ? HIGH : quality === 'low' ? LOW : [HIGH[0], HIGH[1], ...LOW];
    this.pace = new Pace(this.steps.length);
    this.draw(this.steps[0]);
  }

  /** Tries one better step again. What was slow may have been something else on this computer. */
  retry() {
    const step = Math.max(0, this.steps.indexOf(this.step) - 1);
    this.pace = new Pace(this.steps.length, step);
    this.draw(this.steps[step]);
  }

  /** Low drops the costly effects for laptops with integrated graphics. */
  private draw(step: Step) {
    this.step = step;
    const high = step.quality === 'high';
    const f = this.frame;
    f.rendering.toneMapping = pc.TONEMAP_NEUTRAL;
    f.rendering.samples = high ? 4 : 1;
    f.rendering.renderTargetScale = high ? 1 : 0.8;
    f.rendering.sharpness = high ? 0.25 : 0.6;
    f.bloom.intensity = step.bare ? 0 : high ? 0.028 : 0.02;
    f.bloom.blurLevel = high ? 16 : 6;
    f.ssao.type = high ? pc.SSAOTYPE_LIGHTING : pc.SSAOTYPE_NONE;
    f.ssao.radius = 1.1;
    f.ssao.intensity = 0.45;
    f.ssao.power = 2.5;
    f.ssao.samples = 10;
    f.ssao.scale = 0.5;
    f.ssao.minAngle = 12;
    f.dof.enabled = high;
    f.dof.nearBlur = true;
    f.dof.highQuality = false;
    f.dof.blurRadius = BLUR;
    f.dof.blurRings = 3;
    f.dof.blurRingPoints = 5;
    f.vignette.intensity = 0.5;
    f.vignette.inner = 0.5;
    f.vignette.outer = 1.4;
    f.vignette.curvature = 0.6;
    f.grading.enabled = true;
    f.grading.saturation = 0.86;
    f.update();
    const light = this.sun.light!;
    light.castShadows = !step.bare;
    light.shadowResolution = high ? 2048 : 1024;
    light.shadowType = high ? pc.SHADOW_PCF3_32F : pc.SHADOW_PCF1_32F;
    this.fit();
  }

  /** Gives the picture as many points as the window needs and the step allows. */
  private fit() {
    const { quality, pixels } = this.step;
    const most = Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight));
    this.device.maxPixelRatio = Math.min(devicePixelRatio, quality === 'high' ? 2 : 1, most) * Math.sqrt(pixels);
    this.app.resizeCanvas();
  }

  /** Keeps this spot in view: whatever stands before it opens up. */
  focus(at: { x: number; z: number } | null) {
    this.focusAt.setValue(at ? [at.x, 0.9, at.z, 2.3] : [0, 0, 0, 0]);
  }

  zoomBy(steps: number) {
    this.wantedZoom = Math.min(FAR, Math.max(NEAR, this.wantedZoom * (1 + steps * 0.08)));
  }

  /** Follows a spot smoothly, or jumps there. */
  follow(x: number, z: number, dt: number, jump = false) {
    const k = jump ? 1 : 1 - Math.exp(-dt * 7);
    this.center.x = lerp(this.center.x, x, k);
    this.center.z = lerp(this.center.z, z, k);
    this.zoom = lerp(this.zoom, this.wantedZoom, jump ? 1 : 1 - Math.exp(-dt * 8));
    this.shake *= Math.exp(-dt * 5.5);
    const s = this.still ? 0 : this.shake;
    const q = this.time * 46;
    this.camera.setPosition(
      this.center.x + Math.sin(q) * s * 0.5,
      1 + this.back.y * this.zoom + Math.sin(q * 1.3 + 1) * s * 0.4,
      this.center.z + this.back.z * this.zoom + Math.cos(q * 0.9) * s * 0.4,
    );
    const eye = this.camera.getPosition();
    this.eye.setValue([eye.x, eye.y, eye.z]);
    this.frame.dof.focusDistance = this.zoom;
    this.frame.dof.focusRange = this.zoom * 0.2;
    this.frame.update();
    this.shade();
  }

  /** Holds a shot, swaying a little. Called every frame instead of `follow`. */
  film({ at: [x, y, z], pitch, yaw, far, sharp, blur = BLUR }: Shot, narrow: boolean) {
    const rad = Math.PI / 180;
    const slope = Math.tan((FOV / 2) * rad) * (narrow ? WIDER : 1);
    const sway = this.still ? 0 : Math.sin(this.time * 0.15);
    const [p, t] = [pitch * rad, (yaw + sway) * rad];
    const low = narrow ? LIFT * 2 * far * slope : 0;
    this.center.x = x;
    this.center.z = z;
    this.camera.setPosition(x + Math.sin(t) * Math.cos(p) * far, y - low + Math.sin(p) * far, z + Math.cos(t) * Math.cos(p) * far);
    this.camera.setLocalEulerAngles(-pitch, yaw + sway, 0);
    this.camera.camera!.nearClip = Math.min(NEAR_CLIP, far * 0.1);
    this.camera.camera!.fov = (2 * Math.atan(slope)) / rad;
    const eye = this.camera.getPosition();
    this.eye.setValue([eye.x, eye.y, eye.z]);
    this.frame.dof.blurRadius = blur;
    this.frame.dof.focusDistance = far;
    this.frame.dof.focusRange = far * sharp;
    this.frame.update();
    this.shade();
  }

  /** Fits the shadows to the part of the village in the picture. Without this the whole forest is drawn once more for them. */
  private shade() {
    const eye = this.camera.getPosition();
    const { width, height } = this.device.clientRect;
    const [low, high] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (const sx of [0, width]) {
      for (const sy of [0, height]) {
        const to = this.camera.camera!.screenToWorld(sx, sy, 10).sub(eye).normalize();
        // Where this corner of the picture enters and leaves the space between the ground and the tree tops.
        for (const y of [0, TALL]) {
          const t = clamp((y - eye.y) / to.y, 0, SHADED);
          [eye.x + to.x * t, eye.z + to.z * t].forEach((v, i) => {
            low[i] = Math.min(low[i], v);
            high[i] = Math.max(high[i], v);
          });
        }
      }
    }
    // Whole metres: the shadows would flicker if their size changed a little with every step.
    this.shaded.center.set((low[0] + high[0]) / 2, TALL / 2, (low[1] + high[1]) / 2);
    this.shaded.halfExtents.set(Math.ceil((high[0] - low[0]) / 2), TALL / 2, Math.ceil((high[1] - low[1]) / 2));
    this.sun.light!.shadowBounds = this.shaded;
  }
  /** A square picture of what stands at one spot and nothing behind it, taken by a second camera. */
  async picture({ at: [x, y, z], pitch, yaw, far }: Omit<Shot, 'sharp'>, fov: number, size: number): Promise<HTMLCanvasElement> {
    const { app, device } = this;
    const rad = Math.PI / 180;
    const colorBuffer = new pc.Texture(device, { width: size, height: size, format: pc.PIXELFORMAT_RGBA8, mipmaps: false });
    const renderTarget = new pc.RenderTarget({ colorBuffer, depth: true });
    const eye = new pc.Entity('picture');
    eye.addComponent('camera', {
      fov, nearClip: 0.2, farClip: far + 0.6, clearColor: new pc.Color(0.2, 0.14, 0.09), priority: -1, renderTarget,
      toneMapping: pc.TONEMAP_NEUTRAL, gammaCorrection: pc.GAMMA_SRGB,
    });
    eye.setPosition(x + Math.sin(yaw * rad) * Math.cos(pitch * rad) * far, y + Math.sin(pitch * rad) * far, z + Math.cos(yaw * rad) * Math.cos(pitch * rad) * far);
    eye.setLocalEulerAngles(-pitch, yaw, 0);
    app.root.addChild(eye);
    await new Promise((done) => app.once('frameend', done));
    eye.enabled = false;
    const pixels = await colorBuffer.read(0, 0, size, size, { renderTarget, immediate: true });
    eye.destroy();
    renderTarget.destroy();
    colorBuffer.destroy();
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const image = new ImageData(size, size);
    // WebGL hands the lowest row over first.
    for (let row = 0; row < size; row++) image.data.set(pixels.subarray(row * size * 4, (row + 1) * size * 4), (this.api === 'WebGPU' ? row : size - 1 - row) * size * 4);
    canvas.getContext('2d')!.putImageData(image, 0, 0);
    return canvas;
  }

  /** Back to the view from above. */
  rise() {
    this.camera.setLocalEulerAngles(-PITCH, 0, 0);
    this.camera.camera!.nearClip = NEAR_CLIP;
    this.camera.camera!.fov = FOV;
    this.frame.dof.blurRadius = BLUR;
  }

  tick(dt: number) {
    const step = this.pace.frame(performance.now());
    if (step !== null) this.draw(this.steps[step]);
    this.time += dt;
    this.wind.setValue([this.time, 0, 0, 0]);
    this.frames.push(dt);
    if (this.frames.length > 90) this.frames.shift();
  }

  get fps() {
    return this.frames.length / this.frames.reduce((a, b) => a + b, 0);
  }

  /** The spot on the ground, a little above it, under a point of the screen. */
  groundAt(sx: number, sy: number) {
    const from = this.camera.getPosition();
    const to = this.camera.camera!.screenToWorld(sx, sy, 10).sub(from).normalize();
    const t = (0.9 - from.y) / to.y;
    return { x: from.x + to.x * t, z: from.z + to.z * t };
  }

  toScreen(x: number, y: number, z: number) {
    return this.camera.camera!.worldToScreen(new pc.Vec3(x, y, z));
  }
}
