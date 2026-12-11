/**
 * Soft toon materials for the diorama people and props.
 *
 * The diorama room is lit offline (baked vertex colours, see
 * scripts/room3d/diorama/toy_room.py) and drawn unlit. People move between
 * seats and idle, so they are lit at runtime: an eleven-step gentle ramp instead
 * of hard cel bands, a warm key from the same side as the bake, a cool fill, a
 * hemisphere term and a rim light that lifts the silhouette off the room. The
 * baked per-corner ambient occlusion rides in COLOR_0 and multiplies the base
 * colour.
 */

import {
  Color,
  DataTexture,
  DirectionalLight,
  HemisphereLight,
  LinearFilter,
  Material,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
  type Object3D,
  type Texture
} from 'three';
import { registerToonHooks } from './toon-registry';

/** Brightness of the ramp steps: eleven small ones, soft and never black. */
export const TOON_RAMP = [0.46, 0.53, 0.6, 0.67, 0.74, 0.81, 0.87, 0.92, 0.96, 0.985, 1.0] as const;

let ramp: DataTexture | null = null;

/** Shared gradient map for every toon material. */
export function toonRamp(): DataTexture {
  if (ramp) {
    return ramp;
  }
  const data = new Uint8Array(TOON_RAMP.map((value) => Math.round(value * 255)));
  const texture = new DataTexture(data, data.length, 1, RedFormat, UnsignedByteType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  ramp = texture;
  return texture;
}

/** Face parts are drawn unlit so the eyes stay dark and glossy at any angle. */
export function isFaceMaterial(name: string | null | undefined): boolean {
  return (
    typeof name === 'string' &&
    (name.startsWith('toy-eye') ||
      name === 'toy-mouth' ||
      name === 'toy-blush' ||
      name === 'toy-brow')
  );
}

/**
 * Parts of a lit person or prop that must not take light: face parts, screens
 * (the animated koi pond included) and LEDs.
 */
export function isUnlitToyMaterial(name: string | null | undefined): boolean {
  if (typeof name !== 'string') {
    return false;
  }
  return (
    isFaceMaterial(name) ||
    name.startsWith('detail-koi') ||
    name.endsWith('-screen') ||
    name.includes('-rgb-') ||
    name.includes('-led')
  );
}

/** Rim strength per material: hair and skin catch it, eyes never. */
export const RIM_STRENGTH = 0.34;

const RIM_KEY = 'toonRim';

/**
 * Add the rim term to a toon material. onBeforeCompile is not copied by
 * Material.clone, so the avatar layer calls this again after cloning.
 */
export function installToonRim(material: Material): void {
  if (!(material instanceof MeshToonMaterial)) {
    return;
  }
  material.userData[RIM_KEY] = true;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      {
        float rimFacing = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
        float rimBand = smoothstep(0.52, 0.98, rimFacing);
        // Strongest on the upper-left of the figure, like a sky/window rim.
        float rimSide = clamp(0.62 + normal.y * 0.55 - normal.x * 0.3, 0.0, 1.0);
        outgoingLight += vec3(1.0, 0.94, 0.84) * rimBand * rimSide * ${RIM_STRENGTH.toFixed(2)};
      }
      #include <opaque_fragment>`
    );
  };
  material.customProgramCacheKey = () => 'toon-rim-v1';
}

/** Re-apply per-instance hooks after a material was cloned. */
export function restoreMaterialHooks(material: Material): void {
  if (material.userData?.[RIM_KEY]) {
    installToonRim(material);
  }
}

type Source = Material & {
  color?: Color;
  map?: Texture | null;
  vertexColors?: boolean;
  side?: number;
};

/** Convert a glTF person material to toon (or unlit for face parts). */
export function toToonMaterial(source: Material): Material {
  const input = source as Source;
  const colour = input.color ? input.color.clone() : new Color(0xffffff);
  const map = input.map ?? null;
  if (map) {
    map.minFilter = LinearFilter;
    map.magFilter = LinearFilter;
    map.generateMipmaps = false;
    map.colorSpace = SRGBColorSpace;
    map.needsUpdate = true;
  }
  if (isUnlitToyMaterial(source.name)) {
    const basic = new MeshBasicMaterial({
      color: map ? new Color(0xffffff) : colour,
      map,
      side: input.side
    });
    basic.name = source.name;
    return basic;
  }
  const toon = new MeshToonMaterial({
    color: map ? new Color(0xffffff) : colour,
    map,
    gradientMap: toonRamp(),
    side: input.side,
    vertexColors: input.vertexColors === true,
    transparent: source.transparent,
    opacity: source.opacity
  });
  toon.name = source.name;
  installToonRim(toon);
  return toon;
}

/**
 * Light rig for the toon people, matching the bake in toy_room.py: key from
 * above and the south-west, a cool fill from the opposite side and a sky/
 * ground hemisphere. three.js lights are irradiance, so the values carry the
 * 1/pi of the Lambert term.
 */
export interface DioramaLights {
  group: Object3D;
  key: DirectionalLight;
  fill: DirectionalLight;
  hemi: HemisphereLight;
}

/** Direction towards the key light in three.js axes (x east, y up, z south). */
export const KEY_DIRECTION = new Vector3(-0.3, 0.93, 0.22).normalize();
export const FILL_DIRECTION = new Vector3(0.55, 0.35, -0.45).normalize();

export function createDioramaLights(group: Object3D): DioramaLights {
  const hemi = new HemisphereLight(0xfff3e0, 0xc4a070, 1.75);
  hemi.name = 'diorama-hemi';
  const key = new DirectionalLight(0xffe6c0, 1.5);
  key.name = 'diorama-key';
  key.position.copy(KEY_DIRECTION).multiplyScalar(10);
  const fill = new DirectionalLight(0xb8d0ff, 0.45);
  fill.name = 'diorama-fill';
  fill.position.copy(FILL_DIRECTION).multiplyScalar(10);
  group.add(hemi, key, fill);
  return { group, key, fill, hemi };
}

registerToonHooks({ toToonMaterial, restoreMaterialHooks });
