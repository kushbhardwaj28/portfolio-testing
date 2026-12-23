import * as THREE from 'three';
import type { CascadeOutput } from './OceanSimulation';

export interface CausticsUniforms {
  [name: string]: THREE.IUniform;
}

/**
 * Uniforms shared by every material that receives caustics. The textures are the wave and ripple
 * cascades' derivative maps, whose alpha holds the surface curvature computed by the simulation.
 */
export function causticsUniforms(outputs: CascadeOutput[], sizes: [number, number, number], resolution: number, sun: THREE.Vector3): CausticsUniforms {
  return {
    uCausticA: outputs[1].derivatives,
    uCausticB: outputs[2].derivatives,
    uCausticSizes: { value: new THREE.Vector2(sizes[1], sizes[2]) },
    uCausticN: { value: resolution },
    uCausticSun: { value: sun },
    uCausticStrength: { value: 1.8 },
    uCausticColor: { value: new THREE.Color(1.0, 0.96, 0.84) },
  };
}

/**
 * Projects caustics from the simulated surface onto a standard material. Light refracted through a
 * curved surface converges (troughs) or spreads (crests); to first order the intensity at depth d is
 * 1 / (1 − d·(1 − 1/η)·∇²h). The pattern is shifted along the sun direction with depth, blurred by
 * sampling a coarser mip deeper down, and fades out as the light is absorbed.
 */
export function applyCaustics(material: THREE.MeshStandardMaterial, uniforms: CausticsUniforms): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCWorld;\nvarying vec3 vCNormal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
varying vec3 vCWorld;
varying vec3 vCNormal;
uniform sampler2D uCausticA;
uniform sampler2D uCausticB;
uniform vec2 uCausticSizes;
uniform float uCausticN;
uniform vec3 uCausticSun;
uniform float uCausticStrength;
uniform vec3 uCausticColor;
float causticLight() {
  float depth = max(0.0, -vCWorld.y);
  vec2 xz = vCWorld.xz + uCausticSun.xz / max(uCausticSun.y, 0.2) * depth * 0.25;
  float blur = min(2.0, log2(1.0 + depth * 0.25));
  float lap = textureLod(uCausticA, xz / uCausticSizes.x + 0.5 / uCausticN, blur).a
            + textureLod(uCausticB, xz / uCausticSizes.y + 0.5 / uCausticN, blur + 1.0).a * 0.6;
  float d = min(depth, 8.0) + 1.5;
  float focus = 1.0 / max(0.3, 1.0 - d * 0.25 * lap) - 1.0;
  float facing = clamp(vCNormal.y * 0.7 + 0.3, 0.0, 1.0);
  // sunlight only reaches so far: caustics fade with depth and are gone by the projects level (~36 m),
  // leaving the sea floor dark
  return clamp(focus, 0.0, 2.5) * (0.3 + 0.7 * exp(-depth / 14.0)) * (1.0 - smoothstep(18.0, 36.0, depth)) * facing;
}`)
      .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * uCausticColor * causticLight() * uCausticStrength;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'caustics';
}
