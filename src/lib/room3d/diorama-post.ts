/**
 * Diorama post chain and quality tiers.
 *
 * The room is baked and cheap; the polish is in the last pass:
 *
 *   scene -> MSAA half-float target
 *         -> bright pass + two blurs at quarter resolution (bloom: monitors,
 *            LEDs, the window, the tree lights)
 *         -> composite: tilt-shift blur by screen height (a shallow depth of
 *            field that makes the room read as a miniature), bloom, a soft
 *            vignette, a gentle contrast/saturation grade, dither
 *
 * Three tiers keep it smooth on a mid-range phone:
 *
 *   high    DPR up to 2, 4x MSAA, bloom + tilt-shift (desktop)
 *   medium  DPR up to 1.5, 2x MSAA, tilt-shift only
 *   low     DPR 1, straight to the canvas with the context's own AA
 *
 * `pickInitialTier` chooses from the device; `QualityGovernor` drops a tier
 * when frames stay slow during the turn animation (the only full-rate loop).
 */

import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Scene,
  type WebGLRenderer
} from 'three';
import { TIER_SETTINGS, type QualityTier, type TierSettings } from './quality';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float peak = max(c.r, max(c.g, c.b));
    float knee = clamp((peak - uThreshold) / 0.35, 0.0, 1.0);
    gl_FragColor = vec4(c * knee * knee * (3.0 - 2.0 * knee), 1.0);
  }
`;

const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 uDirection;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tMap, vUv).rgb * 0.227027;
    sum += texture2D(tMap, vUv + uDirection * 1.3846).rgb * 0.316216;
    sum += texture2D(tMap, vUv - uDirection * 1.3846).rgb * 0.316216;
    sum += texture2D(tMap, vUv + uDirection * 3.2308).rgb * 0.070270;
    sum += texture2D(tMap, vUv - uDirection * 3.2308).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform vec2 uTexel;
  uniform float uBloom;
  uniform float uTilt;
  uniform float uFocus;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453);
  }

  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;
    vec3 colour = base;
    if (uTilt > 0.0) {
      float away = abs(vUv.y - uFocus);
      float amount = smoothstep(0.16, 0.62, away) * uTilt;
      if (amount > 0.01) {
        vec3 sum = base;
        float total = 1.0;
        for (int i = 0; i < 12; i++) {
          float fi = float(i) + 0.5;
          float angle = fi * 2.39996;
          float radius = sqrt(fi / 12.0);
          vec2 offset = vec2(cos(angle), sin(angle)) * radius * amount * uTexel;
          sum += texture2D(tScene, vUv + offset).rgb;
          total += 1.0;
        }
        colour = sum / total;
      }
    }
    colour += texture2D(tBloom, vUv).rgb * uBloom;
    // soft vignette
    vec2 d = vUv - 0.5;
    colour *= 1.0 - dot(d, d) * 0.32;
    // gentle grade: a little contrast and saturation
    float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
    colour = mix(vec3(luma), colour, 1.08);
    colour = (colour - 0.18) * 1.04 + 0.18;
    gl_FragColor = vec4(max(colour, 0.0), 1.0);
    #include <colorspace_fragment>
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  }
`;

export interface DioramaPostOptions {
  quality: QualityTier;
}

export interface DioramaPost {
  /** Resize to the CSS size and device pixel ratio (before the tier cap). */
  resize(width: number, height: number, dpr: number): void;
  render(scene: Scene, camera: Camera): void;
  setQuality(tier: QualityTier): void;
  readonly quality: QualityTier;
  /** The pixel ratio actually used after the tier cap. */
  readonly pixelRatio: number;
  dispose(): void;
}

/** Bloom brightness above which a pixel glows. */
export const BLOOM_THRESHOLD = 0.95;
export const BLOOM_STRENGTH = 0.7;
/** Largest tilt-shift blur radius in CSS pixels. */
export const TILT_MAX_CSS_PX = 2.6;
/** Screen height (0 bottom, 1 top) where the picture is sharpest. */
export const TILT_FOCUS = 0.5;

export function createDioramaPost(
  renderer: WebGLRenderer,
  options: DioramaPostOptions
): DioramaPost {
  let tier = options.quality;
  let cssWidth = 1;
  let cssHeight = 1;
  let requestedDpr = 1;
  let ratio = 1;

  const hdr =
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float'));
  const type = hdr ? HalfFloatType : UnsignedByteType;

  let sceneTarget: WebGLRenderTarget | null = null;
  let brightTarget: WebGLRenderTarget | null = null;
  let blurTarget: WebGLRenderTarget | null = null;

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;

  const brightMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: BRIGHT_FRAGMENT,
    uniforms: { tScene: { value: null }, uThreshold: { value: BLOOM_THRESHOLD } },
    depthTest: false,
    depthWrite: false
  });
  const blurMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: BLUR_FRAGMENT,
    uniforms: { tMap: { value: null }, uDirection: { value: new Vector2() } },
    depthTest: false,
    depthWrite: false
  });
  const compositeMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uTexel: { value: new Vector2(1, 1) },
      uBloom: { value: BLOOM_STRENGTH },
      uTilt: { value: 0 },
      uFocus: { value: TILT_FOCUS },
      uSeed: { value: 0 }
    },
    depthTest: false,
    depthWrite: false
  });

  function disposeTargets(): void {
    sceneTarget?.dispose();
    brightTarget?.dispose();
    blurTarget?.dispose();
    sceneTarget = brightTarget = blurTarget = null;
  }

  function settings(): TierSettings {
    return TIER_SETTINGS[tier];
  }

  function allocate(): void {
    disposeTargets();
    const config = settings();
    ratio = Math.min(config.dprCap, Math.max(1, requestedDpr));
    renderer.setPixelRatio(ratio);
    renderer.setSize(cssWidth, cssHeight, false);
    if (config.samples === 0) {
      return;
    }
    const width = Math.max(1, Math.floor(cssWidth * ratio));
    const height = Math.max(1, Math.floor(cssHeight * ratio));
    sceneTarget = new WebGLRenderTarget(width, height, {
      type,
      samples: config.samples,
      depthBuffer: true,
      minFilter: LinearFilter,
      magFilter: LinearFilter
    });
    if (config.bloom) {
      const small = {
        type,
        depthBuffer: false,
        minFilter: LinearFilter,
        magFilter: LinearFilter
      };
      const w = Math.max(1, Math.floor(width / 4));
      const h = Math.max(1, Math.floor(height / 4));
      brightTarget = new WebGLRenderTarget(w, h, small);
      blurTarget = new WebGLRenderTarget(w, h, small);
    }
  }

  function pass(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, camera);
  }

  function render(scene: Scene, sceneCamera: Camera): void {
    const config = settings();
    if (!sceneTarget || config.samples === 0) {
      renderer.setRenderTarget(null);
      renderer.render(scene, sceneCamera);
      return;
    }
    const previousToneMapping = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    renderer.setRenderTarget(sceneTarget);
    renderer.clear();
    renderer.render(scene, sceneCamera);

    let bloomTexture = null;
    if (config.bloom && brightTarget && blurTarget) {
      brightMaterial.uniforms.tScene.value = sceneTarget.texture;
      pass(brightMaterial, brightTarget);
      const texelX = 1 / brightTarget.width;
      const texelY = 1 / brightTarget.height;
      for (let i = 0; i < 2; i += 1) {
        blurMaterial.uniforms.tMap.value = brightTarget.texture;
        blurMaterial.uniforms.uDirection.value.set(texelX * (1 + i), 0);
        pass(blurMaterial, blurTarget);
        blurMaterial.uniforms.tMap.value = blurTarget.texture;
        blurMaterial.uniforms.uDirection.value.set(0, texelY * (1 + i));
        pass(blurMaterial, brightTarget);
      }
      bloomTexture = brightTarget.texture;
    }

    const uniforms = compositeMaterial.uniforms;
    uniforms.tScene.value = sceneTarget.texture;
    uniforms.tBloom.value = bloomTexture ?? sceneTarget.texture;
    uniforms.uBloom.value = bloomTexture ? BLOOM_STRENGTH : 0;
    uniforms.uTilt.value = config.tiltShift ? TILT_MAX_CSS_PX * ratio : 0;
    uniforms.uTexel.value.set(1 / sceneTarget.width, 1 / sceneTarget.height);
    uniforms.uSeed.value = (uniforms.uSeed.value + 1.37) % 1000;
    pass(compositeMaterial, null);
    renderer.toneMapping = previousToneMapping;
  }

  return {
    resize(width: number, height: number, dpr: number): void {
      cssWidth = Math.max(1, Math.floor(width));
      cssHeight = Math.max(1, Math.floor(height));
      requestedDpr = dpr;
      allocate();
    },
    render,
    setQuality(next: QualityTier): void {
      if (next === tier) {
        return;
      }
      tier = next;
      allocate();
    },
    get quality(): QualityTier {
      return tier;
    },
    get pixelRatio(): number {
      return ratio;
    },
    dispose(): void {
      disposeTargets();
      brightMaterial.dispose();
      blurMaterial.dispose();
      compositeMaterial.dispose();
      quad.geometry.dispose();
    }
  };
}
