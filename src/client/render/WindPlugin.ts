/**
 * Wind sway for grass, bushes and trees, injected into Babylon's StandardMaterial so lighting,
 * shadows and fog keep working. Works on both WebGPU (WGSL) and WebGL (GLSL).
 */
import { MaterialPluginBase, type Material, type SubMesh, type UniformBuffer, type Scene, type AbstractEngine } from '@babylonjs/core';

/** Per-material wind settings. Grass bends a lot near the tip; tree trunks barely move. */
export interface WindSettings {
  /** Peak sideways movement in metres at `heightRef`. */
  strength: number;
  /** Base sway frequency. */
  frequency: number;
  /** Local-space height (before instance scale) where bending reaches full strength. */
  heightRef: number;
  /** Bend curve exponent: 1 = linear, 2 = stiff base / loose tip. */
  stiffness: number;
  /** Extra fast jitter for leaves, in metres. */
  flutter: number;
}

/** Global wind shared by every wind material (direction and travelling gusts). */
export interface GlobalWind {
  directionX: number;
  directionZ: number;
  gustScale: number;
  gustSpeed: number;
  /** Multiplier applied to every material's strength (weather will raise this). */
  intensity: number;
}

const GLSL_DEFS = `
uniform vec4 windA;
uniform vec4 windB;
uniform vec4 windC;
`;
const GLSL_UPDATE = `
{
  float wH = clamp(positionUpdated.y / windA.w, 0.0, 1.6);
  float wBend = pow(wH, windC.y);
  vec2 wDir = windB.xy;
  vec3 wOrigin = vec3(finalWorld[3][0], finalWorld[3][1], finalWorld[3][2]);
  float wPhase = dot(wOrigin.xz, vec2(0.37, 0.71));
  float wGust = sin(dot(worldPos.xz, wDir) * windB.z - windA.x * windB.w) * 0.5 + 0.5;
  float wSway = sin(windA.x * windA.z + wPhase) * 0.35 + wGust * 0.9 - 0.3;
  float wFl = sin(windA.x * 6.3 + dot(worldPos.xyz, vec3(1.7, 2.3, 1.1))) * windC.x;
  worldPos.xz += (wDir * wSway + vec2(wFl, wFl * 0.6)) * windA.y * wBend;
}
`;
const WGSL_DEFS = `
uniform windA: vec4f;
uniform windB: vec4f;
uniform windC: vec4f;
`;
const WGSL_UPDATE = `
{
  let wH = clamp(positionUpdated.y / uniforms.windA.w, 0.0, 1.6);
  let wBend = pow(max(wH, 0.0001), uniforms.windC.y);
  let wDir = uniforms.windB.xy;
  let wOrigin = finalWorld[3].xyz;
  let wPhase = dot(wOrigin.xz, vec2f(0.37, 0.71));
  let wGust = sin(dot(worldPos.xz, wDir) * uniforms.windB.z - uniforms.windA.x * uniforms.windB.w) * 0.5 + 0.5;
  let wSway = sin(uniforms.windA.x * uniforms.windA.z + wPhase) * 0.35 + wGust * 0.9 - 0.3;
  let wFl = sin(uniforms.windA.x * 6.3 + dot(worldPos.xyz, vec3f(1.7, 2.3, 1.1))) * uniforms.windC.x;
  let wOff = (wDir * wSway + vec2f(wFl, wFl * 0.6)) * uniforms.windA.y * wBend;
  worldPos = vec4f(worldPos.x + wOff.x, worldPos.y, worldPos.z + wOff.y, worldPos.w);
}
`;

/** Material plugin that sways vertices by height. Attach one per material. */
export class WindPlugin extends MaterialPluginBase {
  /** Seconds since start, advanced by {@link WindClock}. */
  static time = 0;
  /** Shared wind direction and gusts. */
  static global: GlobalWind = { directionX: 0.8, directionZ: 0.6, gustScale: 0.045, gustSpeed: 2.4, intensity: 1 };

  /**
   * @param material StandardMaterial to extend.
   * @param settings How this material bends.
   */
  constructor(material: Material, public settings: WindSettings) {
    super(material, 'Wind', 200, {}, true, false);
    // Required for hardBindForSubMesh to run every draw; must be set before enabling.
    this.registerForExtraEvents = true;
    this._enable(true);
  }

  /** Supports GLSL (WebGL) and WGSL (WebGPU). */
  isCompatible(): boolean {
    return true;
  }

  /** Declares the plugin's uniforms. */
  getUniforms() {
    return { externalUniforms: ['windA', 'windB', 'windC'] };
  }

  /** Uploads wind values every draw. */
  hardBindForSubMesh(_ubo: UniformBuffer, _scene: Scene, _engine: AbstractEngine, subMesh: SubMesh): void {
    const effect = subMesh.effect;
    if (!effect) return;
    const s = this.settings;
    const g = WindPlugin.global;
    const len = Math.hypot(g.directionX, g.directionZ) || 1;
    effect.setFloat4('windA', WindPlugin.time, s.strength * g.intensity, s.frequency, s.heightRef);
    effect.setFloat4('windB', g.directionX / len, g.directionZ / len, g.gustScale, g.gustSpeed);
    effect.setFloat4('windC', s.flutter * g.intensity, s.stiffness, 0, 0);
  }

  /** Injects the sway code after the world position is computed. */
  getCustomCode(shaderType: string, shaderLanguage?: number): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    const wgsl = shaderLanguage === 1;
    return {
      CUSTOM_VERTEX_DEFINITIONS: wgsl ? WGSL_DEFS : GLSL_DEFS,
      CUSTOM_VERTEX_UPDATE_WORLDPOS: wgsl ? WGSL_UPDATE : GLSL_UPDATE,
    };
  }

  /** @returns The class name. */
  getClassName(): string {
    return 'WindPlugin';
  }
}
