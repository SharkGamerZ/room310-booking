/**
 * Pixel-art post pass.
 *
 * The scene is rendered at twice the art resolution: a colour pass, plus a
 * normal/depth pass whose alpha carries a per-pixel flag (hair or painted
 * detail). A resolve shader turns each 2 x 2 block into one art pixel, letting
 * a detail pixel (eyes, brows, mouth, jacket print) win over the skin around
 * it even when the detail is smaller than an art pixel. The same shader
 * applies the mockup's toon light (skin is flat at room size, so a box head
 * has no light/dark seam) and draws 1 art-pixel outlines from the depth
 * block: one line around a person's silhouette and around the parts of
 * different material families, none between two hair clumps, two cloth
 * panels or two skin surfaces. Then a pixel-perfect pass drops orphan single
 * pixels, fills one-pixel holes in hands and hair, simplifies thin clothes
 * and hair speckle at room size, removes stray outline dots and trims 2 x 2
 * outline corners, and the clean art image is blitted to the canvas with
 * nearest filtering.
 *
 * Supersampling is what keeps a 1 px eye alive at room scale; at DPR 2 the
 * intermediate target is the device size, so it costs no more than the normal
 * render the browser would do anyway. The resolve and cleanup passes are two
 * extra full-screen reads at art resolution.
 */

import {
  Color,
  DataTexture,
  DepthTexture,
  DoubleSide,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type WebGLRenderer
} from 'three';

export interface PixelPass {
  render(scene: Scene, camera: Camera): void;
  resize(width: number, height: number, artPx: number): void;
  dispose(): void;
}

export interface PixelPassOptions {
  /**
   * Snap every pixel to the palette. Habbo turns this off so the glb material
   * colours stay exact; the toon light and the outline still give the pixel
   * look.
   */
  snapPalette?: boolean;
  /**
   * Draw the people on an art grid this many times finer than the room's
   * (integer, default 1 = one grid). Furniture and walls keep the chunky
   * room pixels; a face at room size gets four times the pixels to carry
   * eyes, glasses, beard and hair shape.
   */
  avatarScale?: number;
}

/** Samples per art pixel edge. Two is enough for a 2 px eye to survive. */
export const PIXEL_PASS_SUPERSAMPLE = 2;

/**
 * Depth window (render-target units) in which a painted detail wins over the
 * nearest sample: about 1.2 cm in the app's 0.1..100 m orthographic range.
 * Wide enough that a painted eye beats the modelled glasses rim that sits
 * about 1 cm in front of it when both land in one art pixel (at room size an
 * art pixel is 2-3 cm, so otherwise the rim ate the eye and the face read
 * blank); a hand or a mug in front of the face is several centimetres away
 * and still wins.
 */
export const DETAIL_DEPTH_TOLERANCE = 0.00012;

/**
 * Highlight strength on hair, by the hair's sRGB lightness. Light hair keeps
 * the gentle tones (the strong shifts wash blond and brown hair out), but dark
 * hair needs the full highlight: at 0.45 its lit facets sat within a few
 * percent of the base, so every dark-haired person rendered as the same flat
 * blob at room size and curls, waves and straight hair looked alike. Only the
 * light tone is boosted; the shadow tone stays gentle on all hair, or the
 * shaded side of a smooth dark cap turns into a black slab.
 */
export const HAIR_TONE_LIGHT = 0.45;
export const HAIR_TONE_DARK = 1.0;
export const HAIR_TONE_EDGE: readonly [number, number] = [0.22, 0.42];

export function hairToneScale(lightness: number): number {
  const [lo, hi] = HAIR_TONE_EDGE;
  const t = Math.min(1, Math.max(0, (lightness - lo) / (hi - lo)));
  const s = t * t * (3 - 2 * t);
  return HAIR_TONE_DARK * (1 - s) + HAIR_TONE_LIGHT * s;
}

/**
 * Glasses frames at room size. A modelled rim is 0.4-1 cm thick, so once an
 * art pixel is wider than about a centimetre it covers only part of the pixel
 * and two things go wrong: it loses its pixel to the painted face skin (both
 * are detail; the sample order decided), so the frame broke into dots, and
 * the pale metals (gold, champagne, silver) sat within a few lightness steps
 * of the skin. In that range the pass gives frames their own rank and a
 * darker tone, the way a sprite artist draws glasses as one dark line. The
 * close-ups (about 0.5 cm per art pixel) are untouched. The people's finer
 * avatar grid puts a desktop room at about 0.9 cm and a hi-dpi phone at about
 * 0.6 cm, so the range starts just above the close-ups.
 */
export const FRAME_SMALL_PIXEL_M: readonly [number, number] = [0.0055, 0.0075];
/** sRGB lightness cap for a frame pixel at room size (skin is 0.55-0.75). */
export const FRAME_SMALL_MAX_LIGHTNESS = 0.34;
/**
 * A painted face pixel this dark (iris, brow) or this light (eye white) is a
 * feature: it beats a glasses rim at room size, so the eyes stay inside the
 * frames instead of under them. Skin, nose and lips sit in between.
 */
export const FEATURE_DARK_LIGHTNESS = 0.4;
export const FEATURE_LIGHT_LIGHTNESS = 0.85;

/**
 * Where the flat-colour speckle cleanup (stripes, curl facets) switches on:
 * the same room-size range as before the avatar grid existed, so the finer
 * phone pixels keep their curls and prints.
 */
export const PATTERN_SMALL_PIXEL_M: readonly [number, number] = [0.007, 0.011];

export function patternSmallness(artPixelMetres: number): number {
  const [lo, hi] = PATTERN_SMALL_PIXEL_M;
  const t = Math.min(1, Math.max(0, (artPixelMetres - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** 0 at close-up art pixels, 1 at room-size ones; smoothstep in between. */
export function frameSmallness(artPixelMetres: number): number {
  const [lo, hi] = FRAME_SMALL_PIXEL_M;
  const t = Math.min(1, Math.max(0, (artPixelMetres - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/**
 * Painted shirt patterns (De Sensi's plaid) turn into checkerboard once an
 * art pixel is about 3 cm wide. Simplify them only at that coarsest scale;
 * the 44 px/m desktop pixel is 2.3 cm and keeps Matteo's jacket print.
 */
export const FEATURE_CLEAN_PIXEL_M: readonly [number, number] = [0.024, 0.03];

export function featureCleanup(artPixelMetres: number): number {
  const [lo, hi] = FEATURE_CLEAN_PIXEL_M;
  const t = Math.min(1, Math.max(0, (artPixelMetres - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** True for a painted face colour that counts as a feature (sRGB 0..1 lightness). */
export function isFeatureLightness(lightness: number): boolean {
  return lightness < FEATURE_DARK_LIGHTNESS || lightness > FEATURE_LIGHT_LIGHTNESS;
}

/**
 * Skin is painted flat at room size. The head is a box seen at 45 degrees, so
 * the old three-tone rule put one visible plane in the light tone and the
 * other in the dark tone: the face read as two halves with a hard vertical
 * seam. A sprite lights the whole face as one skin tone. Only an upward face
 * (nose bridge, bald crown) takes the lighter tone, at most one step away.
 * Returns a tone index: 0 light, 1 base.
 */
export function skinToneFor(normal: readonly [number, number, number]): 0 | 1 {
  return normal[1] > 0.45 ? 0 : 1;
}

/** Muted brown sel-out for skin, in sRGB HSL. */
export const SKIN_OUTLINE_HUE = 0.04;
export const SKIN_OUTLINE_SATURATION = 0.45;
export const SKIN_OUTLINE_LIGHTNESS = 0.55;
export const SKIN_OUTLINE_MIN_LIGHTNESS = 0.18;
export const SKIN_OUTLINE_MAX_LIGHTNESS = 0.42;

/**
 * Skin outline tone. The old shape dropped lightness and kept saturation,
 * which turned the sel-out of tan skin into orange rims around hands, ears
 * and chins. A sprite draws those lines as a dark desaturated brown instead:
 * the base tone scaled down, so light and dark skin both get a line that is
 * darker than the skin without turning into black.
 */
export function skinOutlineHsl(
  hue: number,
  saturation: number,
  lightness: number
): [number, number, number] {
  let delta = SKIN_OUTLINE_HUE - hue;
  if (delta > 0.5) delta -= 1;
  if (delta < -0.5) delta += 1;
  const nextHue = (hue + delta * 0.5 + 1) % 1;
  const nextSaturation = saturation * SKIN_OUTLINE_SATURATION;
  const nextLightness = Math.min(
    SKIN_OUTLINE_MAX_LIGHTNESS,
    Math.max(SKIN_OUTLINE_MIN_LIGHTNESS, lightness * SKIN_OUTLINE_LIGHTNESS)
  );
  return [nextHue, nextSaturation, nextLightness];
}

export interface ArtSample {
  depth: number;
  detail: boolean;
  /** A modelled glasses frame (a detail material). */
  frame?: boolean;
  /** A painted feature pixel (iris, brow, eye white) of the face decal. */
  feature?: boolean;
}

/**
 * Pick the sub-pixel whose colour represents one art pixel. Detail pixels win
 * over ordinary surface pixels at the same depth (so a 1 px iris cannot be
 * swallowed by skin), but never over something actually in front of them.
 * At room size (`small`), in a block that holds a glasses frame, the details
 * are ranked: a painted feature, then the frame, then the rest of the painted
 * face. Ties go to the lower sample index.
 */
export function prioritySampleIndex(
  samples: readonly ArtSample[],
  tolerance = DETAIL_DEPTH_TOLERANCE,
  small = false
): number {
  let nearest = Infinity;
  for (const sample of samples) {
    if (sample.depth < 0.9999 && sample.depth < nearest) {
      nearest = sample.depth;
    }
  }
  if (!Number.isFinite(nearest)) {
    return 0;
  }
  // Only a block that holds a frame is ranked; the rest keeps the plain rule.
  const ranked = small && samples.some((sample) => sample.frame && sample.depth < 0.9999);
  // There the painted face measures its window from the nearest surface that
  // is not a glasses frame (the rims stand off the face).
  let solid = Infinity;
  for (const sample of samples) {
    if (sample.depth < 0.9999 && !sample.frame && sample.depth < solid) {
      solid = sample.depth;
    }
  }
  if (!Number.isFinite(solid)) {
    solid = nearest;
  }
  let best = -1;
  let bestRank = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    if (!sample.detail || sample.depth >= 0.9999) {
      continue;
    }
    const from = ranked && !sample.frame ? solid : nearest;
    if (sample.depth > from + tolerance) {
      continue;
    }
    let rank = 1;
    if (ranked) {
      if (sample.frame) rank = 2;
      else if (sample.feature) rank = 3;
    }
    if (rank > bestRank) {
      best = i;
      bestRank = rank;
    }
  }
  if (best >= 0) {
    return best;
  }
  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i].depth === nearest) {
      return i;
    }
  }
  return 0;
}

/** Squared RGB distance, first palette entry wins a tie. */
export function nearestPaletteIndex(
  rgb: [number, number, number],
  palette: number[]
): number {
  if (palette.length === 0) {
    throw new Error('pixel pass: palette is empty');
  }

  let bestIndex = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < palette.length; i += 1) {
    const colour = palette[i];
    const dr = rgb[0] - ((colour >> 16) & 0xff);
    const dg = rgb[1] - ((colour >> 8) & 0xff);
    const db = rgb[2] - (colour & 0xff);
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
      if (distance === 0) {
        break;
      }
    }
  }
  return bestIndex;
}

const compositeVertex = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const resolveFragment = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform sampler2D tPalette;
uniform int uPaletteSize;
uniform bool uSnapPalette;
uniform vec3 uViewDirection;
uniform vec2 uTexel;
uniform float uDepthThreshold;
uniform float uDetailDepth;
uniform float uLight;
uniform float uDark;
uniform float uHairLight;
uniform float uOutlineDrop;
uniform float uFrameSmall;
uniform float uFrameMaxLight;
uniform bool uPersonOnly;

varying vec2 vUv;

vec3 decodeNormal(vec4 packed) {
  return normalize(packed.xyz * 2.0 - 1.0);
}

vec3 nearestPalette(vec3 colour) {
  vec3 best = colour;
  float bestDistance = 1e9;
  for (int i = 0; i < 192; i++) {
    if (i >= uPaletteSize) {
      break;
    }
    vec2 uv = vec2((float(i) + 0.5) / float(uPaletteSize), 0.5);
    vec3 candidate = texture2D(tPalette, uv).rgb;
    vec3 delta = colour - candidate;
    float distance = dot(delta, delta);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

vec3 linearToSrgb(vec3 c) {
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(c, vec3(0.0031308)));
}

vec3 srgbToLinear(vec3 c) {
  vec3 low = c / 12.92;
  vec3 high = pow(max((c + 0.055) / 1.055, vec3(0.0)), vec3(2.4));
  return mix(high, low, step(c, vec3(0.04045)));
}

vec3 rgbToHsl(vec3 c) {
  float maxc = max(max(c.r, c.g), c.b);
  float minc = min(min(c.r, c.g), c.b);
  float l = (maxc + minc) * 0.5;
  float h = 0.0;
  float s = 0.0;
  if (maxc - minc > 0.00001) {
    float d = maxc - minc;
    s = l > 0.5 ? d / (2.0 - maxc - minc) : d / (maxc + minc);
    if (maxc == c.r) {
      h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    } else if (maxc == c.g) {
      h = (c.b - c.r) / d + 2.0;
    } else {
      h = (c.r - c.g) / d + 4.0;
    }
    h /= 6.0;
  }
  return vec3(h, s, l);
}

float hueChannel(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  if (hsl.y < 0.00001) {
    return vec3(hsl.z);
  }
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(
    hueChannel(p, q, hsl.x + 1.0 / 3.0),
    hueChannel(p, q, hsl.x),
    hueChannel(p, q, hsl.x - 1.0 / 3.0)
  );
}

/** Move a hue towards a target along the shortest way round the wheel. */
float hueToward(float h, float target, float amount) {
  float delta = target - h;
  if (delta > 0.5) delta -= 1.0;
  if (delta < -0.5) delta += 1.0;
  return fract(h + delta * amount);
}

/** Shift the lightness of a linear colour, keeping its hue and saturation. */
vec3 shiftLightness(vec3 colour, float delta) {
  vec3 hsl = rgbToHsl(linearToSrgb(colour));
  hsl.z = clamp(hsl.z + delta, 0.0, 1.0);
  return srgbToLinear(hslToRgb(hsl));
}

/**
 * 2-3 flat tones per material with a hue shift: the dark tone leans cooler
 * and more saturated, the light tone warmer, instead of plain darkening.
 */
vec3 toneColour(vec3 colour, float tone, float scale) {
  vec3 hsl = rgbToHsl(linearToSrgb(colour));
  if (tone < 0.5) {
    hsl.x = hueToward(hsl.x, 0.12, 0.02);
    hsl.z = clamp(hsl.z + uLight * scale, 0.0, 1.0);
    // Warm highlight: a touch more red, less blue.
    return srgbToLinear(hslToRgb(hsl)) * vec3(1.02, 1.0, 0.97);
  }
  if (tone > 1.5) {
    hsl.x = hueToward(hsl.x, 0.66, 0.01);
    hsl.y = clamp(hsl.y * 0.9, 0.0, 1.0);
    hsl.z = clamp(hsl.z - uDark * scale, 0.0, 1.0);
    // Cool shadow: a touch more blue, less red. On skin this reads as a
    // brown shade instead of a sunburn.
    return srgbToLinear(hslToRgb(hsl)) * vec3(0.98, 1.0, 1.04);
  }
  return colour;
}

/** The darkest tone of the part's own colour, used for its silhouette. */
vec3 outlineColour(vec3 colour) {
  vec3 hsl = rgbToHsl(linearToSrgb(colour));
  hsl.x = hueToward(hsl.x, 0.66, 0.01);
  hsl.y = clamp(hsl.y * 0.9, 0.0, 1.0);
  hsl.z = max(0.0, hsl.z - uOutlineDrop);
  return srgbToLinear(hslToRgb(hsl)) * vec3(0.98, 1.0, 1.02);
}

/** Skin sel-out: a dark, desaturated brown instead of an orange rim. */
vec3 skinOutlineColour(vec3 colour) {
  vec3 hsl = rgbToHsl(linearToSrgb(colour));
  hsl.x = hueToward(hsl.x, ${SKIN_OUTLINE_HUE.toFixed(3)}, 0.5);
  hsl.y = hsl.y * ${SKIN_OUTLINE_SATURATION.toFixed(3)};
  hsl.z = clamp(hsl.z * ${SKIN_OUTLINE_LIGHTNESS.toFixed(3)},
    ${SKIN_OUTLINE_MIN_LIGHTNESS.toFixed(3)}, ${SKIN_OUTLINE_MAX_LIGHTNESS.toFixed(3)});
  return srgbToLinear(hslToRgb(hsl));
}

/**
 * Skin is one flat tone on every plane that faces the camera. Both the face
 * plane and the cheek side of the box head take the base tone, so no seam
 * splits the face at 45 degrees; only an upward plane (nose, bald crown) is
 * one step lighter. Mirrors skinToneFor() in TypeScript.
 */
float skinToneFor(vec3 normal) {
  return normal.y > 0.45 ? 0.0 : 1.0;
}

bool isDetail(float flag) {
  return flag > 0.4;
}

/** The painted face decal: a detail that must not be simplified at small size. */
bool isFace(float flag) {
  return flag > 0.53 && flag < 0.6;
}

bool isHair(float flag) {
  return flag > 0.15 && flag < 0.4;
}

bool isFrame(float flag) {
  return flag > 0.6;
}

/** Person parts, then their material families. Detail and frames come later. */
bool isSkin(float flag) {
  return flag > 0.09 && flag < 0.2;
}

/** Skin on the head (face box, ears, nose): keeps the two-tone face rule. */
bool isHeadSkin(float flag) {
  return flag > 0.105 && flag < 0.118;
}

bool isPerson(float flag) {
  return flag > 0.03;
}

/** Material family of a plain person part: 0 cloth, 1 skin, 2 hair. */
float personFamily(float flag) {
  if (isHair(flag)) return 2.0;
  if (isSkin(flag)) return 1.0;
  return 0.0;
}

/**
 * Where a depth edge earns a dark line. The room keeps its old furniture
 * outlines. A person is outlined as one figure: against the background, the
 * furniture, or a different part of another person. Two plain parts of the
 * same person only get a line when their families differ (skin against
 * clothes, hair against skin), so shirt stripes, plaid lines, hair clumps,
 * fingers and other seams inside one material stay clean. Painted detail and
 * glasses frames never ask for a line of their own.
 */
bool edgeLine(float flag, float neighbourFlag) {
  bool person = isPerson(flag);
  bool otherPerson = isPerson(neighbourFlag);
  if (!person && !otherPerson) return true;
  if (person != otherPerson) return true;
  if (isDetail(flag) || isDetail(neighbourFlag)) return false;
  return personFamily(flag) != personFamily(neighbourFlag);
}

float toneFor(vec3 normal) {
  vec3 right = normalize(cross(uViewDirection, vec3(0.0, 1.0, 0.0)));
  vec3 toCamera = -uViewDirection;
  if (normal.y > 0.45) {
    return 0.0;
  }
  if (normal.y < -0.45) {
    return 2.0;
  }
  float side = dot(normal, right);
  if (side < -0.3) {
    return 1.0;
  }
  if (side > 0.3) {
    return 2.0;
  }
  vec3 normalH = normalize(vec3(normal.x, 0.0, normal.z) + vec3(0.0001));
  vec3 cameraH = normalize(vec3(toCamera.x, 0.0, toCamera.z) + vec3(0.0001));
  return dot(normalH, cameraH) > 0.0 ? 0.0 : 1.0;
}

/** Mirrors hairToneScale() in TypeScript. */
float hairToneScale(vec3 colour) {
  float l = rgbToHsl(linearToSrgb(colour)).z;
  return mix(${HAIR_TONE_DARK.toFixed(3)}, ${HAIR_TONE_LIGHT.toFixed(3)},
    smoothstep(${HAIR_TONE_EDGE[0].toFixed(3)}, ${HAIR_TONE_EDGE[1].toFixed(3)}, l));
}

/**
 * Detail rank of one sample inside the tolerance window, 0 when it does not
 * compete. In a room-size block that holds a glasses frame (ranked):
 * painted feature 3, frame 2, painted skin 1. Every other block keeps the
 * plain rule, so clothes prints and the room never change.
 * Mirrors prioritySampleIndex() in TypeScript.
 */
float detailRank(vec4 colour, float flag, float depth, float minDepth, float minSolid,
                 bool ranked) {
  if (!isDetail(flag) || depth >= 0.9999) {
    return 0.0;
  }
  if (!ranked) {
    return depth <= minDepth + uDetailDepth ? 1.0 : 0.0;
  }
  if (isFrame(flag)) {
    return depth <= minDepth + uDetailDepth ? 2.0 : 0.0;
  }
  // The painted face measures its window from the nearest surface that is
  // not a frame: the rims stand 1.5-3 cm off the face, past the window, and
  // would otherwise always eat the eyes behind them.
  if (depth > minSolid + uDetailDepth) {
    return 0.0;
  }
  float l = rgbToHsl(linearToSrgb(colour.rgb)).z;
  return (l < ${FEATURE_DARK_LIGHTNESS.toFixed(3)} || l > ${FEATURE_LIGHT_LIGHTNESS.toFixed(3)}) ? 3.0 : 1.0;
}

void main() {
  vec2 sub = uTexel * 0.25;
  vec2 uvA = vUv + vec2(-sub.x, -sub.y);
  vec2 uvB = vUv + vec2(sub.x, -sub.y);
  vec2 uvC = vUv + vec2(-sub.x, sub.y);
  vec2 uvD = vUv + vec2(sub.x, sub.y);

  vec4 colourA = texture2D(tColor, uvA);
  vec4 colourB = texture2D(tColor, uvB);
  vec4 colourC = texture2D(tColor, uvC);
  vec4 colourD = texture2D(tColor, uvD);
  vec4 normalA = texture2D(tNormal, uvA);
  vec4 normalB = texture2D(tNormal, uvB);
  vec4 normalC = texture2D(tNormal, uvC);
  vec4 normalD = texture2D(tNormal, uvD);
  float depthA = texture2D(tDepth, uvA).x;
  float depthB = texture2D(tDepth, uvB).x;
  float depthC = texture2D(tDepth, uvC).x;
  float depthD = texture2D(tDepth, uvD).x;

  float minDepth = 1e9;
  if (depthA < 0.9999) minDepth = min(minDepth, depthA);
  if (depthB < 0.9999) minDepth = min(minDepth, depthB);
  if (depthC < 0.9999) minDepth = min(minDepth, depthC);
  if (depthD < 0.9999) minDepth = min(minDepth, depthD);

  vec4 colour = colourA;
  vec4 normalSample = normalA;
  float depth = depthA;
  float flag = normalA.a;

  if (minDepth < 1e8) {
    // A painted detail wins over the nearer ordinary pixel inside the
    // tolerance window; it never wins over a hand or desk in front of it.
    // The highest detail rank wins; a tie goes to D, C, B, A in that order.
    float minSolid = 1e9;
    if (depthA < 0.9999 && !isFrame(normalA.a)) minSolid = min(minSolid, depthA);
    if (depthB < 0.9999 && !isFrame(normalB.a)) minSolid = min(minSolid, depthB);
    if (depthC < 0.9999 && !isFrame(normalC.a)) minSolid = min(minSolid, depthC);
    if (depthD < 0.9999 && !isFrame(normalD.a)) minSolid = min(minSolid, depthD);
    if (minSolid > 1e8) minSolid = minDepth;
    bool hasFrame = (depthA < 0.9999 && isFrame(normalA.a)) || (depthB < 0.9999 && isFrame(normalB.a))
      || (depthC < 0.9999 && isFrame(normalC.a)) || (depthD < 0.9999 && isFrame(normalD.a));
    bool ranked = uFrameSmall >= 0.5 && hasFrame;
    float rankA = detailRank(colourA, normalA.a, depthA, minDepth, minSolid, ranked);
    float rankB = detailRank(colourB, normalB.a, depthB, minDepth, minSolid, ranked);
    float rankC = detailRank(colourC, normalC.a, depthC, minDepth, minSolid, ranked);
    float rankD = detailRank(colourD, normalD.a, depthD, minDepth, minSolid, ranked);
    float bestRank = max(max(rankA, rankB), max(rankC, rankD));
    if (bestRank > 0.5 && rankD >= bestRank) {
      colour = colourD; normalSample = normalD; depth = depthD; flag = normalD.a;
    } else if (bestRank > 0.5 && rankC >= bestRank) {
      colour = colourC; normalSample = normalC; depth = depthC; flag = normalC.a;
    } else if (bestRank > 0.5 && rankB >= bestRank) {
      colour = colourB; normalSample = normalB; depth = depthB; flag = normalB.a;
    } else if (bestRank > 0.5) {
      colour = colourA; normalSample = normalA; depth = depthA; flag = normalA.a;
    } else if (depthA <= minDepth) {
      colour = colourA; normalSample = normalA; depth = depthA; flag = normalA.a;
    } else if (depthB <= minDepth) {
      colour = colourB; normalSample = normalB; depth = depthB; flag = normalB.a;
    } else if (depthC <= minDepth) {
      colour = colourC; normalSample = normalC; depth = depthC; flag = normalC.a;
    } else {
      colour = colourD; normalSample = normalD; depth = depthD; flag = normalD.a;
    }
  }

  // The avatar layer keeps people only; the room layer draws everything else.
  if (uPersonOnly && !(depth < 0.9999 && isPerson(flag))) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 normal = decodeNormal(normalSample);

  // A frame at room size takes a darker tone of its own colour, so the pale
  // metals keep a line round the eyes; dark frames are already under the cap.
  if (isFrame(flag) && uFrameSmall > 0.0) {
    vec3 frameHsl = rgbToHsl(linearToSrgb(colour.rgb));
    float cap = mix(1.0, uFrameMaxLight, uFrameSmall);
    if (frameHsl.z > cap) {
      frameHsl.z = cap;
      colour.rgb = srgbToLinear(hslToRgb(frameHsl));
    }
  }

  // Silhouette test against the four neighbouring art pixels. A depth edge
  // between two hair pixels is not drawn, so the separate curls read as one
  // hair mass; painted detail vs hair still keeps its edge.
  float edge = 0.0;
  float neighbour;
  float neighbourFlag;
  neighbour = texture2D(tDepth, vUv + vec2(-uTexel.x, 0.0)).x;
  neighbourFlag = texture2D(tNormal, vUv + vec2(-uTexel.x, 0.0)).a;
  if (edgeLine(flag, neighbourFlag) && depth < neighbour - uDepthThreshold) edge = 1.0;
  neighbour = texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).x;
  neighbourFlag = texture2D(tNormal, vUv + vec2(uTexel.x, 0.0)).a;
  if (edgeLine(flag, neighbourFlag) && depth < neighbour - uDepthThreshold) edge = 1.0;
  neighbour = texture2D(tDepth, vUv + vec2(0.0, -uTexel.y)).x;
  neighbourFlag = texture2D(tNormal, vUv + vec2(0.0, -uTexel.y)).a;
  if (edgeLine(flag, neighbourFlag) && depth < neighbour - uDepthThreshold) edge = 1.0;
  neighbour = texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).x;
  neighbourFlag = texture2D(tNormal, vUv + vec2(0.0, uTexel.y)).a;
  if (edgeLine(flag, neighbourFlag) && depth < neighbour - uDepthThreshold) edge = 1.0;

  float artFlag = isDetail(flag) ? (isFrame(flag) ? 0.6 : (isFace(flag) ? 0.55 : 0.5))
    : (isHair(flag) ? 0.3 : (isSkin(flag) ? 0.2 : (isPerson(flag) ? 0.1 : 0.0)));
  vec3 result = colour.rgb;
  if (edge > 0.5) {
    // Outlines are the part's own darkest tone, never one global black.
    // Skin gets a muted brown sel-out instead of its saturated orange shade.
    result = isSkin(flag) ? skinOutlineColour(colour.rgb) : outlineColour(colour.rgb);
    artFlag = 0.8;
  } else if (depth < 0.9999) {
    // Hair takes gentler tones; the strong light/dark shifts are tuned for
    // the mid-light skin and clothes. Dark hair keeps the full highlight, or
    // its curls vanish into one flat blob at room size.
    // The painted face decal sits on the head's front plane, so it takes the
    // head-skin tone rule too. With toneFor() it was one step lighter than the
    // skin around it when the face looks at the camera and one step darker in
    // the view that sees it from the shadow side: a visible rectangle.
    float tone = (isHeadSkin(flag) || isFace(flag)) ? skinToneFor(normal)
      : (isSkin(flag) ? 1.0 : toneFor(normal));
    float scale = isDetail(flag) ? 0.55 : 1.0;
    if (isHair(flag)) {
      scale = tone < 0.5 ? hairToneScale(result) : ${HAIR_TONE_LIGHT.toFixed(3)};
    }
    result = toneColour(result, tone, scale);
    if (isHair(flag)) {
      float top = normal.y > 0.45 ? 1.0 : 0.0;
      result = shiftLightness(result, uHairLight * top);
    }
    if (uSnapPalette) {
      result = nearestPalette(result);
    }
  }

  gl_FragColor = vec4(result, artFlag);
  #include <colorspace_fragment>
}
`;

const cleanupFragment = /* glsl */ `
uniform sampler2D tArt;
uniform vec2 uTexel;
uniform float uSmall;
uniform float uCoarse;
uniform bool uKeepAlpha;

varying vec2 vUv;

vec4 art(vec2 uv) {
  return texture2D(tArt, uv);
}

bool same(vec4 a, vec4 b) {
  return all(lessThan(abs(a.rgb - b.rgb), vec3(0.015)));
}

/** Same flat tone up to the 8-bit render target's rounding. */
bool nearTone(vec4 a, vec4 b) {
  return all(lessThan(abs(a.rgb - b.rgb), vec3(0.024)));
}

// Art alpha carries the part kind set by the resolve pass: 0.1 person cloth,
// 0.2 skin, 0.3 hair, 0.5 detail, 0.6 frame, 0.8 outline.
bool personFlat(vec4 c) {
  return c.a > 0.05 && c.a < 0.36;
}

bool artCloth(vec4 c) {
  return c.a > 0.05 && c.a < 0.15;
}

bool artSkin(vec4 c) {
  return c.a > 0.15 && c.a < 0.25;
}

bool artHair(vec4 c) {
  return c.a > 0.25 && c.a < 0.36;
}

/** Painted clothes and sleeve prints, but not the face decal. */
bool artFeature(vec4 c) {
  return c.a > 0.45 && c.a < 0.53;
}

bool artOutline(vec4 c) {
  return c.a > 0.7;
}

/** Flat tones that may vote in the pattern cleanup (face and rims excluded). */
bool flatForPattern(vec4 c) {
  return personFlat(c) || artFeature(c);
}

/** How many of the eight neighbours share this flat colour. */
float support(vec4 candidate, vec4 a, vec4 b, vec4 d, vec4 e,
              vec4 f, vec4 g, vec4 h, vec4 i) {
  float count = 0.0;
  if (flatForPattern(a) && nearTone(candidate, a)) count += 1.0;
  if (flatForPattern(b) && nearTone(candidate, b)) count += 1.0;
  if (flatForPattern(d) && nearTone(candidate, d)) count += 1.0;
  if (flatForPattern(e) && nearTone(candidate, e)) count += 1.0;
  if (flatForPattern(f) && nearTone(candidate, f)) count += 1.0;
  if (flatForPattern(g) && nearTone(candidate, g)) count += 1.0;
  if (flatForPattern(h) && nearTone(candidate, h)) count += 1.0;
  if (flatForPattern(i) && nearTone(candidate, i)) count += 1.0;
  return count;
}

void main() {
  vec4 c = art(vUv);
  vec4 l = art(vUv + vec2(-uTexel.x, 0.0));
  vec4 r = art(vUv + vec2(uTexel.x, 0.0));
  vec4 d = art(vUv + vec2(0.0, -uTexel.y));
  vec4 u = art(vUv + vec2(0.0, uTexel.y));
  vec4 ul = art(vUv + vec2(-uTexel.x, uTexel.y));
  vec4 ur = art(vUv + vec2(uTexel.x, uTexel.y));
  vec4 dl = art(vUv + vec2(-uTexel.x, -uTexel.y));
  vec4 dr = art(vUv + vec2(uTexel.x, -uTexel.y));

  // Orphan single pixel: it differs from all four neighbours and three of
  // them agree. Painted detail (alpha 0.5) is never cleaned away.
  if (c.a < 0.4 && !same(c, l) && !same(c, r) && !same(c, d) && !same(c, u)) {
    int countL = 1 + (same(l, r) ? 1 : 0) + (same(l, d) ? 1 : 0) + (same(l, u) ? 1 : 0);
    int countR = 1 + (same(r, d) ? 1 : 0) + (same(r, u) ? 1 : 0);
    int countD = 1 + (same(d, u) ? 1 : 0);
    if (countL >= 3) {
      c = l;
    } else if (countR >= 3) {
      c = r;
    } else if (countD >= 3) {
      c = d;
    }
  }

  // A one-pixel hole in a hand or a neck (shirt or sel-out showing through
  // fingers) becomes skin, so the hand reads as one block. Only a hole fully
  // enclosed on all four sides is filled; a background gap stays.
  if ((artCloth(c) || artOutline(c) || c.a < 0.05)
      && artSkin(l) && artSkin(r) && artSkin(d) && artSkin(u)) {
    c = l;
  }
  // The same for a skin pixel fully enclosed by hair: a one-pixel scalp gap
  // inside the hair mass becomes hair instead of an orange dot.
  if (artSkin(c) && artHair(l) && artHair(r) && artHair(d) && artHair(u)) {
    c = l;
  }

  // Flat clothes and hair at room size: a pixel whose tone has no follower
  // and whose neighbourhood is dominated by another flat tone is a speckle
  // from a thin stripe, plaid line, curl facet or finger. Replace it with the
  // dominant tone. Cloth allows a one-pixel-wide line (two followers) to be
  // removed too; hair keeps pairs. Painted detail, glasses and outlines are
  // never candidates, so eyes, prints and the silhouette survive.
  if (uSmall > 0.5 && (artCloth(c) || artHair(c) || (artFeature(c) && uCoarse > 0.5))) {
    float own = support(c, l, r, d, u, ul, ur, dl, dr);
    vec4 best = c;
    float bestSupport = own;
    if (flatForPattern(l)) {
      float s = support(l, l, r, d, u, ul, ur, dl, dr);
      if (s > bestSupport) { best = l; bestSupport = s; }
    }
    if (flatForPattern(r)) {
      float s = support(r, l, r, d, u, ul, ur, dl, dr);
      if (s > bestSupport) { best = r; bestSupport = s; }
    }
    if (flatForPattern(d)) {
      float s = support(d, l, r, d, u, ul, ur, dl, dr);
      if (s > bestSupport) { best = d; bestSupport = s; }
    }
    if (flatForPattern(u)) {
      float s = support(u, l, r, d, u, ul, ur, dl, dr);
      if (s > bestSupport) { best = u; bestSupport = s; }
    }
    bool lonely = (artHair(c) && own <= 1.0)
      || (artCloth(c) && own <= 3.0)
      || (artFeature(c) && own <= 2.0);
    if (lonely && bestSupport >= 4.0 && !nearTone(best, c)) {
      c = best;
    }
  }

  // A stray outline pixel that no other outline touches is a nub or a dot,
  // not a line. Give its pixel back to the surrounding flat colour.
  float outlineNeighbours = 0.0;
  if (artOutline(l)) outlineNeighbours += 1.0;
  if (artOutline(r)) outlineNeighbours += 1.0;
  if (artOutline(d)) outlineNeighbours += 1.0;
  if (artOutline(u)) outlineNeighbours += 1.0;
  if (artOutline(ul)) outlineNeighbours += 1.0;
  if (artOutline(ur)) outlineNeighbours += 1.0;
  if (artOutline(dl)) outlineNeighbours += 1.0;
  if (artOutline(dr)) outlineNeighbours += 1.0;
  if (artOutline(c) && outlineNeighbours < 0.5) {
    if (same(l, r)) {
      c = l;
    } else if (same(r, d)) {
      c = r;
    } else if (same(d, u)) {
      c = d;
    } else if (same(u, l)) {
      c = u;
    }
  }

  // Pixel-perfect outline corners: the outer pixel of a 2 x 2 outline block
  // has both orthogonal neighbours and the diagonal filled, with the other
  // two sides free. Replace it with the inside colour so the line stays one
  // pixel thick. Four orientations, evaluated without branching.
  float o = step(0.75, c.a);
  float ou = step(0.75, u.a);
  float od = step(0.75, d.a);
  float ol = step(0.75, l.a);
  float orr = step(0.75, r.a);
  float oul = step(0.75, ul.a);
  float our = step(0.75, ur.a);
  float odl = step(0.75, dl.a);
  float odr = step(0.75, dr.a);
  float freeU = 1.0 - ou;
  float freeD = 1.0 - od;
  float freeL = 1.0 - ol;
  float freeR = 1.0 - orr;
  float trimNE = o * ou * ol * oul * freeR * freeD;
  float trimNW = o * ou * orr * our * freeL * freeD;
  float trimSW = o * od * ol * odl * freeR * freeU;
  float trimSE = o * od * orr * odr * freeL * freeU;
  vec4 fillNE = r.a < 0.4 ? r : d;
  vec4 fillNW = l.a < 0.4 ? l : d;
  vec4 fillSW = r.a < 0.4 ? r : u;
  vec4 fillSE = l.a < 0.4 ? l : u;
  vec4 fillE = mix(fillNE, fillSE, trimSE);
  vec4 fillW = mix(fillNW, fillSW, trimSW);
  vec4 fill = mix(fillW, fillE, max(trimNW, trimSE));
  float trim = clamp(trimNE + trimNW + trimSW + trimSE, 0.0, 1.0);
  c = mix(c, fill, trim);

  // The avatar layer keeps a mask: art alpha above 0.05 is a person pixel.
  gl_FragColor = vec4(c.rgb, uKeepAlpha ? step(0.05, c.a) : 1.0);
  #include <colorspace_fragment>
}
`;

const blitFragment = /* glsl */ `
uniform sampler2D tArt;
uniform sampler2D tAvatar;
uniform bool uOverlay;

varying vec2 vUv;

void main() {
  vec3 rgb = texture2D(tArt, vUv).rgb;
  if (uOverlay) {
    vec4 avatar = texture2D(tAvatar, vUv);
    if (avatar.a > 0.5) {
      rgb = avatar.rgb;
    }
  }
  gl_FragColor = vec4(rgb, 1.0);
  #include <colorspace_fragment>
}
`;

const normalVertex = /* glsl */ `
attribute float aHair;
attribute float aSkin;
attribute float aPerson;
attribute float aHead;
attribute float aFace;
attribute float aFeature;
attribute float aFrame;
varying vec3 vNormal;
varying float vFlag;

void main() {
  vNormal = normalize(mat3(modelMatrix) * normal);
  // Alpha is decoded by the resolve pass: 0.0625 person, 0.11 head skin,
  // 0.125 body skin, 0.25 hair, 0.5 painted detail, 0.55 painted face,
  // 0.75 glasses frame.
  vFlag = aFrame > 0.5 ? 0.75
    : (aFace > 0.5 ? 0.55
    : (aFeature > 0.5 ? 0.5
    : (aHair > 0.5 ? 0.25
    : (aSkin > 0.5 ? (aHead > 0.5 ? 0.11 : 0.125)
    : (aPerson > 0.5 ? 0.0625 : 0.0)))));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const normalFragment = /* glsl */ `
varying vec3 vNormal;
varying float vFlag;

void main() {
  gl_FragColor = vec4(normalize(vNormal) * 0.5 + 0.5, vFlag);
}
`;

function makeQuadScene(material: ShaderMaterial): {
  scene: Scene;
  camera: OrthographicCamera;
  mesh: Mesh;
  geometry: PlaneGeometry;
} {
  const geometry = new PlaneGeometry(2, 2);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { scene, camera, mesh, geometry };
}

/**
 * The finer avatar grid is skipped (supersample 1) once its art target would
 * hold more pixels than this: a 2 x 2 supersampled colour and normal target
 * pair of that size is about 24 MB, still cheap, and a hi-dpi phone stays
 * under it by dropping to one sample per art pixel (its art pixels are tiny
 * enough that a 1 px eye cannot get lost).
 */
export const AVATAR_SUPERSAMPLE_MAX_ART_PIXELS = 1_500_000;

export function avatarSupersample(artPixels: number): number {
  return artPixels <= AVATAR_SUPERSAMPLE_MAX_ART_PIXELS ? PIXEL_PASS_SUPERSAMPLE : 1;
}

/** One resolved art image: the room, or (personOnly) the people on a finer grid. */
interface Layer {
  clean: WebGLRenderTarget;
  resize(canvasWidth: number, canvasHeight: number, artPx: number): void;
  /** Render colour + normal passes, resolve and clean into `clean`. */
  render(scene: Scene, camera: Camera, hide: readonly Object3D[]): void;
  dispose(): void;
}

export function createPixelPass(
  renderer: WebGLRenderer,
  palette: number[],
  options: PixelPassOptions = {}
): PixelPass {
  if (palette.length === 0) {
    throw new Error('pixel pass: palette is empty');
  }

  const avatarScale = Math.max(1, Math.floor(options.avatarScale ?? 1));

  const paletteData = new Uint8Array(palette.length * 4);
  palette.forEach((colour, index) => {
    paletteData[index * 4] = (colour >> 16) & 0xff;
    paletteData[index * 4 + 1] = (colour >> 8) & 0xff;
    paletteData[index * 4 + 2] = colour & 0xff;
    paletteData[index * 4 + 3] = 0xff;
  });
  const paletteTexture = new DataTexture(
    paletteData,
    palette.length,
    1,
    RGBAFormat,
    UnsignedByteType
  );
  paletteTexture.colorSpace = SRGBColorSpace;
  paletteTexture.minFilter = NearestFilter;
  paletteTexture.magFilter = NearestFilter;
  paletteTexture.generateMipmaps = false;
  paletteTexture.needsUpdate = true;

  const viewDirection = new Vector3(0, 0, -1);

  const normalMaterial = new ShaderMaterial({
    vertexShader: normalVertex,
    fragmentShader: normalFragment,
    side: DoubleSide
  });
  // App-owned meshes (seat rings, hover ring) have no flags; the generic
  // attribute value must read as "not hair, not detail" instead of stale data.
  Object.assign(normalMaterial.defaultAttributeValues, {
    aHair: [0],
    aSkin: [0],
    aPerson: [0],
    aHead: [0],
    aFace: [0],
    aFeature: [0],
    aFrame: [0]
  });

  const quadMaterial = new ShaderMaterial({ vertexShader: compositeVertex, fragmentShader: blitFragment });
  const quad = makeQuadScene(quadMaterial);

  function draw(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    quad.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad.scene, quad.camera);
  }

  /**
   * `personOnly` layers keep only the people (everything else transparent)
   * and render the whole scene for depth, so furniture still hides them;
   * `grid` is how many times finer than the room's art grid they are.
   */
  function createLayer(personOnly: boolean, grid: number): Layer {
    const colorTarget = new WebGLRenderTarget(1, 1, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      format: RGBAFormat,
      type: UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: new DepthTexture(1, 1)
    });
    colorTarget.texture.colorSpace = SRGBColorSpace;
    colorTarget.texture.generateMipmaps = false;

    const normalTarget = new WebGLRenderTarget(1, 1, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      format: RGBAFormat,
      type: UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false
    });
    normalTarget.texture.colorSpace = NoColorSpace;
    normalTarget.texture.generateMipmaps = false;

    const makeArtTarget = (): WebGLRenderTarget =>
      new WebGLRenderTarget(1, 1, {
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        format: RGBAFormat,
        type: UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false
      });
    const artTarget = makeArtTarget();
    const cleanTarget = makeArtTarget();
    for (const target of [artTarget, cleanTarget]) {
      target.texture.colorSpace = SRGBColorSpace;
      target.texture.generateMipmaps = false;
    }

    const texel = new Vector2(1, 1);

    const resolveMaterial: ShaderMaterial & { name?: string } = new ShaderMaterial({
      name: 'resolve-debug',
      uniforms: {
        tColor: { value: colorTarget.texture },
        tDepth: { value: colorTarget.depthTexture },
        tNormal: { value: normalTarget.texture },
        tPalette: { value: paletteTexture },
        uPaletteSize: { value: palette.length },
        uSnapPalette: { value: options.snapPalette ?? true },
        uViewDirection: { value: viewDirection },
        uTexel: { value: texel },
        // ~8 cm at the renderer's 0.1..100 m orthographic range: part
        // silhouettes (mugs, heads, chair arms), not every box edge.
        uDepthThreshold: { value: 0.0008 },
        // A painted detail 1.2 cm behind a nearer surface still wins; a hand in
        // front of the face is centimetres away, so it stays in front.
        uDetailDepth: { value: DETAIL_DEPTH_TOLERANCE },
        uLight: { value: 0.08 },
        uDark: { value: 0.10 },
        uHairLight: { value: 0.025 },
        uOutlineDrop: { value: 0.30 },
        // Set per frame from the camera: 0 for close-ups, 1 at room size.
        uFrameSmall: { value: 0 },
        uFrameMaxLight: { value: FRAME_SMALL_MAX_LIGHTNESS },
        uPersonOnly: { value: personOnly }
      },
      vertexShader: compositeVertex,
      fragmentShader: resolveFragment,
      depthTest: false,
      depthWrite: false
    });

    const cleanupMaterial = new ShaderMaterial({
      uniforms: {
        tArt: { value: artTarget.texture },
        uTexel: { value: texel },
        // 0 at close-up art pixels, 1 at room size: pattern cleanup only at
        // sizes where a stripe or a curl facet is thinner than an art pixel.
        uSmall: { value: 0 },
        // 1 only at the coarsest room pixels, where painted shirt patterns
        // (plaid) break into checkerboard.
        uCoarse: { value: 0 },
        uKeepAlpha: { value: personOnly }
      },
      vertexShader: compositeVertex,
      fragmentShader: cleanupFragment,
      depthTest: false,
      depthWrite: false
    });

    let artWidth = 1;
    let artHeight = 1;
    let supersample = PIXEL_PASS_SUPERSAMPLE;

    function resize(canvasWidth: number, canvasHeight: number, artPx: number): void {
      const pixel = Math.max(0.5, artPx / grid);
      artWidth = Math.max(1, Math.round(canvasWidth / pixel));
      artHeight = Math.max(1, Math.round(canvasHeight / pixel));
      supersample = personOnly
        ? avatarSupersample(artWidth * artHeight)
        : PIXEL_PASS_SUPERSAMPLE;
      const width = artWidth * supersample;
      const height = artHeight * supersample;

      colorTarget.depthTexture?.dispose();
      colorTarget.depthTexture = new DepthTexture(width, height);
      colorTarget.setSize(width, height);
      normalTarget.setSize(width, height);
      artTarget.setSize(artWidth, artHeight);
      cleanTarget.setSize(artWidth, artHeight);

      texel.set(1 / artWidth, 1 / artHeight);
      resolveMaterial.uniforms.tDepth.value = colorTarget.depthTexture;
      cleanupMaterial.uniforms.uTexel.value = texel;
    }

    function render(scene: Scene, camera: Camera, hide: readonly Object3D[]): void {
      const ortho = camera as OrthographicCamera;
      const artPixelMetres = ortho.isOrthographicCamera
        ? (ortho.top - ortho.bottom) / Math.max(1e-6, ortho.zoom) / artHeight
        : 0;
      const small = ortho.isOrthographicCamera ? frameSmallness(artPixelMetres) : 0;
      resolveMaterial.uniforms.uFrameSmall.value = small;
      cleanupMaterial.uniforms.uSmall.value = ortho.isOrthographicCamera
        ? patternSmallness(artPixelMetres)
        : 0;
      cleanupMaterial.uniforms.uCoarse.value = ortho.isOrthographicCamera
        ? featureCleanup(artPixelMetres)
        : 0;

      const hidden: Object3D[] = [];
      for (const object of hide) {
        if (object.visible) {
          object.visible = false;
          hidden.push(object);
        }
      }

      renderer.setRenderTarget(colorTarget);
      renderer.render(scene, camera);

      const background = scene.background;
      const override = scene.overrideMaterial;
      const previousClear = renderer.getClearColor(new Color());
      const previousClearAlpha = renderer.getClearAlpha();

      scene.background = null;
      scene.overrideMaterial = normalMaterial;
      // Alpha 0 in the empty background, 1 on every surface, hair/detail flags
      // in between: the normal pass writes vFlag to alpha.
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(normalTarget);
      renderer.render(scene, camera);

      scene.background = background;
      scene.overrideMaterial = override;
      renderer.setClearColor(previousClear, previousClearAlpha);
      for (const object of hidden) {
        object.visible = true;
      }

      // Resolve the supersampled blocks to art pixels and clean the
      // pixel-perfect edges.
      draw(resolveMaterial, artTarget);
      draw(cleanupMaterial, cleanTarget);
    }

    function dispose(): void {
      colorTarget.depthTexture?.dispose();
      colorTarget.dispose();
      normalTarget.dispose();
      artTarget.dispose();
      cleanTarget.dispose();
      resolveMaterial.dispose();
      cleanupMaterial.dispose();
    }

    return { clean: cleanTarget, resize, render, dispose };
  }

  const roomLayer = createLayer(false, 1);
  const avatarLayer = avatarScale > 1 ? createLayer(true, avatarScale) : null;

  const blitMaterial = new ShaderMaterial({
    uniforms: {
      tArt: { value: roomLayer.clean.texture },
      tAvatar: { value: avatarLayer ? avatarLayer.clean.texture : roomLayer.clean.texture },
      uOverlay: { value: avatarLayer !== null }
    },
    vertexShader: compositeVertex,
    fragmentShader: blitFragment,
    depthTest: false,
    depthWrite: false
  });

  const people: Object3D[] = [];

  /** Meshes of person rigs (the glb loader flags them with aPerson). */
  function collectPeople(scene: Scene): Object3D[] {
    people.length = 0;
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.isMesh && mesh.geometry?.getAttribute('aPerson')) {
        people.push(mesh);
      }
    });
    return people;
  }

  function resize(canvasWidth: number, canvasHeight: number, artPx: number): void {
    roomLayer.resize(canvasWidth, canvasHeight, Math.max(1, artPx));
    avatarLayer?.resize(canvasWidth, canvasHeight, Math.max(1, artPx));
  }

  function render(scene: Scene, camera: Camera): void {
    camera.getWorldDirection(viewDirection);
    if (avatarLayer) {
      // The room layer never sees the people: they are redrawn on a finer
      // grid, with furniture still in front of them through the full-scene
      // depth the avatar layer renders.
      roomLayer.render(scene, camera, collectPeople(scene));
      avatarLayer.render(scene, camera, []);
    } else {
      roomLayer.render(scene, camera, []);
    }
    draw(blitMaterial, null);
  }

  function dispose(): void {
    renderer.setRenderTarget(null);
    roomLayer.dispose();
    avatarLayer?.dispose();
    paletteTexture.dispose();
    quad.geometry.dispose();
    quadMaterial.dispose();
    blitMaterial.dispose();
    normalMaterial.dispose();
  }

  return { render, resize, dispose };
}
