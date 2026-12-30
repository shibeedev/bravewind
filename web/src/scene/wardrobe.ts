import * as pc from 'playcanvas';
import { HAIR_COLORS, SKINS, type Look } from '@arena/shared';
import { drawFace } from './face.ts';
import { matte } from './materials.ts';
import { blend, shade, type Rgb } from './mesh.ts';
import { textureOf, type HeroModel } from './models.ts';

/** What a Leather Coat turns the cloth of every outfit into. */
const LEATHER: Rgb = [125, 89, 56];
const LEATHER_DARK: Rgb = [73, 50, 30];

/**
 * Colours for the parts of a hero that have no fixed one, in the order the models number them:
 * skin and its shade, hair, its strands and shaved sides, cloth and its trim.
 */
function dyes(look: Look, coat: boolean): (Rgb | null)[] {
  const skin: Rgb = [...SKINS[look.skin][1]];
  const hair: Rgb = [...HAIR_COLORS[look.hairColor][1]];
  const strand = hair.map((v) => v * 1.25 + 12) as Rgb;
  return [null, skin, shade(skin, 0.8), hair, strand, blend(skin, hair, 0.6), coat ? LEATHER : null, coat ? LEATHER_DARK : null];
}

/** Dresses heroes. Everything is made the first time somebody wears it, and then shared. */
export class Wardrobe {
  private readonly device: pc.GraphicsDevice;
  private readonly meshes = new Map<string, pc.Mesh>();
  private readonly faces = new Map<string, pc.StandardMaterial>();

  constructor(device: pc.GraphicsDevice) {
    this.device = device;
  }

  private mesh(key: string, make: () => pc.Mesh) {
    let mesh = this.meshes.get(key);
    if (!mesh) this.meshes.set(key, (mesh = make()));
    return mesh;
  }

  /** The body with its clothes. `light`: with fewer triangles, for the low setting and for crowds. */
  outfit(model: HeroModel, look: Look, coat: boolean, light: boolean) {
    const { gender, outfit, skin } = look;
    return this.mesh(`outfit ${[gender, outfit, skin, coat, light]}`, () => model.cut(model.outfits[outfit][light ? 'low' : 'high'], dyes(look, coat)));
  }
  hair(model: HeroModel, look: Look, light: boolean) {
    const { gender, hair, hairColor, skin } = look;
    return this.mesh(`hair ${[gender, hair, hairColor, skin, light]}`, () => model.cut(model.hair[hair][light ? 'low' : 'high'], dyes(look, false)));
  }
  /** Slightly bigger copies of outfit and hair, for the light rim. */
  rims(model: HeroModel, { gender, outfit, hair }: Look) {
    return [
      this.mesh(`outfit rim ${[gender, outfit]}`, () => model.grown(model.outfits[outfit].low)),
      this.mesh(`hair rim ${[gender, hair]}`, () => model.grown(model.hair[hair].low)),
    ];
  }

  face(model: HeroModel, look: Look) {
    const key = [look.gender, look.eyes, look.eyeColor, look.brows].join();
    let m = this.faces.get(key);
    if (!m) {
      const texture = textureOf(this.device, drawFace(model.facePicture, look));
      m = matte();
      m.diffuseVertexColor = false;
      m.diffuseMap = texture;
      m.opacityMap = texture;
      m.opacityMapChannel = 'a';
      m.blendType = pc.BLEND_NORMAL;
      m.depthWrite = false;
      m.depthBias = -2;
      m.slopeDepthBias = -1;
      m.update();
      this.faces.set(key, m);
    }
    return m;
  }
}
