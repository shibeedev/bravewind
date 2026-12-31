import * as pc from 'playcanvas';

/** Edge of one painted square on characters: 1/32 of their height. */
const CELL = 1.8 / 32;
/** Engine version the shader changes below were written for. */
const CHUNKS = '2.25';

const replace = (text: string, from: string, to: string) => {
  if (!text.includes(from)) throw new Error(`The engine's shader changed, "${from}" is gone.`);
  return text.replace(from, to);
};
const beforeEnd = (text: string, extra: string) => {
  const end = text.lastIndexOf('}');
  return text.slice(0, end) + extra + text.slice(end);
};

/** Matte, lit, coloured by its vertices. */
export function matte() {
  const m = new pc.StandardMaterial();
  m.diffuse = new pc.Color(1, 1, 1);
  m.diffuseVertexColor = true;
  m.vertexColorGamma = true;
  m.specular = new pc.Color(0, 0, 0);
  m.gloss = 0;
  return m;
}

/**
 * Trees and roofs between the camera and the own character open a round hole around it. The shadow
 * stays whole. The globals are `uFocus`, a spot with a radius, and `uEye`, the camera.
 */
export function opening(m: pc.StandardMaterial) {
  m.shaderChunksVersion = CHUNKS;
  const g = m.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
  g.set('litUserDeclarationPS', 'uniform vec4 uFocus;\nuniform vec3 uEye;');
  g.set('litUserMainStartPS', `
    #ifndef SHADOW_PASS
    if (uFocus.w > 0.0) {
      vec3 look = normalize(uEye - uFocus.xyz);
      vec3 off = vPositionW - uFocus.xyz;
      float ahead = dot(off, look);
      vec2 cell = floor(mod(gl_FragCoord.xy / 2.0, 2.0));
      float grain = (cell.x * 2.0 + abs(cell.x - cell.y) * 1.0) / 4.0;
      if (ahead > 0.9 && length(off - look * ahead) < uFocus.w * (0.78 + 0.22 * grain)) discard;
    }
    #endif
  `);
  const w = m.getShaderChunks(pc.SHADERLANGUAGE_WGSL);
  w.set('litUserDeclarationPS', 'uniform uFocus: vec4f;\nuniform uEye: vec3f;');
  w.set('litUserMainStartPS', `
    #ifndef SHADOW_PASS
    if (uniform.uFocus.w > 0.0) {
      let look: vec3f = normalize(uniform.uEye - uniform.uFocus.xyz);
      let off: vec3f = input.vPositionW - uniform.uFocus.xyz;
      let ahead: f32 = dot(off, look);
      let cell: vec2f = floor((input.position.xy / 2.0) % vec2f(2.0));
      let grain: f32 = (cell.x * 2.0 + abs(cell.x - cell.y)) / 4.0;
      if (ahead > 0.9 && length(off - look * ahead) < uniform.uFocus.w * (0.78 + 0.22 * grain)) { discard; }
    }
    #endif
  `);
  return m;
}

/** Bright on its own, not touched by light. */
export function glowing(color: string, strength: number) {
  const m = new pc.StandardMaterial();
  m.useLighting = false;
  m.useFog = false;
  m.diffuse = new pc.Color(0, 0, 0);
  m.emissive = new pc.Color().fromString(color);
  m.emissiveIntensity = strength;
  m.update();
  return m;
}

/** Grass, bushes and tree tops lean in the wind. The wind's time is the global uniform `uWind`. */
export function swaying(device: pc.GraphicsDevice, opens = true) {
  const m = matte();
  m.shaderChunksVersion = CHUNKS;
  if (opens) opening(m);
  const glsl = pc.ShaderChunks.get(device, pc.SHADERLANGUAGE_GLSL).get('transformVS')!;
  const wgsl = pc.ShaderChunks.get(device, pc.SHADERLANGUAGE_WGSL).get('transformVS')!;
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('transformVS', `uniform vec4 uWind;\n${replace(glsl, 'dPositionW = posW.xyz;', `{
    float k = min(max(vertex_position.y, 0.0), 3.0);
    k = min(k, .55) * .22 + max(k - .8, 0.0) * .018;
    float a = uWind.x * 1.9 + posW.x * .55 + posW.z * .35;
    posW.x += (sin(a) + .45 * sin(a * 2.3 + posW.z * 3.1)) * k;
    posW.z += sin(a * .8 + 1.3) * k * .4;
  } dPositionW = posW.xyz;`)}`);
  m.getShaderChunks(pc.SHADERLANGUAGE_WGSL).set('transformVS', `uniform uWind: vec4f;\n${replace(
    replace(wgsl, 'let posW: vec4f = evalWorldPosition(', 'var posW: vec4f = evalWorldPosition('),
    'dPositionW = posW.xyz;',
    `{
    var k: f32 = min(max(vertex_position.y, 0.0), 3.0);
    k = min(k, .55) * .22 + max(k - .8, 0.0) * .018;
    let a: f32 = uniform.uWind.x * 1.9 + posW.x * .55 + posW.z * .35;
    posW.x = posW.x + (sin(a) + .45 * sin(a * 2.3 + posW.z * 3.1)) * k;
    posW.z = posW.z + sin(a * .8 + 1.3) * k * .4;
  } dPositionW = posW.xyz;`,
  )}`);
  m.update();
  return m;
}

/**
 * Paints smooth characters in small squares of slightly different brightness, so they fit the cubes
 * around them. The squares belong to the resting pose and do not swim when the character moves.
 */
export function squared(
  device: pc.GraphicsDevice, m: pc.StandardMaterial,
  { dark = 0.72, bright = 1.34, keepSkin = true }: { dark?: number; bright?: number; keepSkin?: boolean } = {},
) {
  const glsl = pc.ShaderChunks.get(device, pc.SHADERLANGUAGE_GLSL).get('diffusePS')!;
  const wgsl = pc.ShaderChunks.get(device, pc.SHADERLANGUAGE_WGSL).get('diffusePS')!;
  m.shaderChunksVersion = CHUNKS;
  const range = `${dark.toFixed(2)}, ${bright.toFixed(2)}`;
  const skin = keepSkin ? '1.' : '0.';
  const g = m.getShaderChunks(pc.SHADERLANGUAGE_GLSL);
  g.set('litUserDeclarationVS', 'varying vec3 vRest;');
  g.set('litUserMainEndVS', 'vRest = vertex_position.xyz;');
  g.set('litUserDeclarationPS', 'varying vec3 vRest;');
  g.set('diffusePS', `const vec3 WARM = vec3(1.06, .98, .92);\nfloat cellHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }\n${beforeEnd(glsl, `{
    vec3 q = vRest / ${CELL.toFixed(5)} + vec3(.5, .0, .5);
    float v = .5 * cellHash(floor(q / vec3(2.2, 2., 2.2)) + 7.) + .5 * cellHash(floor(q));
    float k = mix(${range}, floor(v * 5.) / 4.);
    float skin = ${skin} * smoothstep(.42, .6, dAlbedo.r) * step(dAlbedo.b + .12, dAlbedo.r);
    dAlbedo *= mix(vec3(k), WARM * mix(.98, 1.02, floor(v * 3.) / 2.), skin);
  }`)}`);
  const w = m.getShaderChunks(pc.SHADERLANGUAGE_WGSL);
  w.set('litUserDeclarationVS', 'varying vRest: vec3f;');
  w.set('litUserMainEndVS', 'output.vRest = vertex_position.xyz;');
  w.set('litUserDeclarationPS', 'varying vRest: vec3f;');
  w.set('diffusePS', `const WARM: vec3f = vec3f(1.06, .98, .92);\nfn cellHash(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }\n${beforeEnd(wgsl, `{
    let q: vec3f = vRest / ${CELL.toFixed(5)} + vec3f(.5, .0, .5);
    let v: f32 = .5 * cellHash(floor(q / vec3f(2.2, 2., 2.2)) + vec3f(7.)) + .5 * cellHash(floor(q));
    let k: f32 = mix(${range}, floor(v * 5.) / 4.);
    let skin: f32 = ${skin} * smoothstep(.42, .6, dAlbedo.r) * step(dAlbedo.b + .12, dAlbedo.r);
    dAlbedo = dAlbedo * mix(vec3f(k), WARM * mix(.98, 1.02, floor(v * 3.) / 2.), skin);
  }`)}`);
  m.update();
  return m;
}

/** Turns every colour to bright, bluish steel. How light or dark it was stays, so the shape can still be read. */
export function steeled(device: pc.GraphicsDevice, m: pc.StandardMaterial) {
  m.shaderChunksVersion = CHUNKS;
  const own = (language: string) => pc.ShaderChunks.get(device, language).get('diffusePS')!;
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('diffusePS', beforeEnd(own(pc.SHADERLANGUAGE_GLSL), 'dAlbedo = vec3(.52, .74, 1.) * (.12 + .96 * sqrt(dot(dAlbedo, vec3(.3, .59, .11))));'));
  m.getShaderChunks(pc.SHADERLANGUAGE_WGSL).set('diffusePS', beforeEnd(own(pc.SHADERLANGUAGE_WGSL), 'dAlbedo = vec3f(.52, .74, 1.) * (.12 + .96 * sqrt(dot(dAlbedo, vec3f(.3, .59, .11))));'));
  m.update();
  return m;
}

/** Light and shadow meet at a line, like in a drawing, instead of fading into each other. */
export function drawn(m: pc.StandardMaterial) {
  // The shade of the village is cold. On skin and cloth it would look ill.
  m.ambient = new pc.Color(1.32, 1.02, 0.9);
  m.shaderChunksVersion = CHUNKS;
  m.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('lightDiffuseLambertPS', `float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
    float d = dot(worldNormal, -lightDirNorm);
    return smoothstep(0.06, 0.17, d) * mix(0.66, 0.92, clamp(d, 0.0, 1.0));
  }`);
  m.getShaderChunks(pc.SHADERLANGUAGE_WGSL).set('lightDiffuseLambertPS', `fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
    let d: f32 = dot(worldNormal, -lightDirNorm);
    return smoothstep(0.06, 0.17, d) * mix(0.66, 0.92, clamp(d, 0.0, 1.0));
  }`);
  m.update();
  return m;
}

/** The light rim around one's own character: a slightly bigger copy, seen from the inside. */
export function rim() {
  const m = glowing('#ffedb8', 2);
  m.cull = pc.CULLFACE_FRONT;
  m.depthWrite = false;
  m.update();
  return m;
}
