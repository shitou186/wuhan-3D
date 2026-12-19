import * as THREE from 'three';
import { Climate } from './Climate';

// A repeating world-space volume around the camera. Depth testing keeps nearby
// roofs and trees in front of more distant drops, even at street level.
function particleLayer(kind: 'rain' | 'snow', count: number, climate: Climate) {
  const rain = kind === 'rain';
  const seeds = new Float32Array(count * (rain ? 2 : 1) * 3);
  const random = THREE.MathUtils.seededRandom;
  let x = random(5821);
  for (let i = 0; i < count; i++) {
    const y = random(), z = random();
    // A negative x marks the fading tail of a line segment.
    if (rain) seeds.set([x, y, z, -x, y, z], i * 6);
    else seeds.set([x, y, z], i * 3);
    x = random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...climate.uniforms, uPixelRatio: { value: 1 }, uLight: { value: 1 } },
    defines: rain ? { RAIN: 1 } : {},
    vertexShader: /* glsl */ `
      uniform float uClimateTime, uPixelRatio, uRain, uSnow, uIndustrialFactor, uCyberpunkFactor;
      varying float vAlpha;
      varying float vTint;
      void main() {
        vec3 seed = abs(position);
        vTint = seed.y;
        float t = uClimateTime;
        float phase = seed.z * 63.0;
        #ifdef RAIN
          vec3 velocity = vec3(
            4.2 + uIndustrialFactor * 2.8 + uCyberpunkFactor * 5.2,
            -21.0 - seed.x * 6.0 - uCyberpunkFactor * 8.0,
            -0.8 - uIndustrialFactor * 1.1 + uCyberpunkFactor * 1.2
          );
          vec3 drift = velocity * t;
        #else
          float windX = mix(0.78, 5.8 + seed.y * 2.2, uIndustrialFactor);
          float fallY = mix(1.35 + seed.x * 1.4, 2.35 + seed.x * 1.8, uIndustrialFactor);
          float windZ = mix(0.28, -2.1, uIndustrialFactor);
          vec3 drift = vec3(windX * t + sin(t * 1.65 + phase) * mix(0.56, 0.95, uIndustrialFactor),
                           -fallY * t,
                           cos(t + phase) * 0.68 + t * windZ);
        #endif
        vec3 p = mod(seed * 92.0 + drift - cameraPosition, 92.0) - 46.0;
        float d = length(p);
        float fade = smoothstep(2.5, 7.0, d) * (1.0 - smoothstep(32.0, 46.0, d));
        #ifdef RAIN
          float tail = step(position.x, 0.0);
          p -= tail * velocity * (0.023 + 0.019 * seed.y + uCyberpunkFactor * 0.008);
          float effRain = max(uRain, uCyberpunkFactor * 0.72 * (1.0 - uSnow * 0.78));
          // Fine, subtle rain in high aerial panoramas; crisper visible streaks at street canyon level
          float aerialCalm = mix(1.0, mix(0.88, 0.42, smoothstep(65.0, 190.0, cameraPosition.y)), uCyberpunkFactor * (1.0 - uRain * 0.65));
          vAlpha = fade * effRain * aerialCalm * mix(0.42, 0.03, tail) * (0.55 + seed.z * 0.45);
        #else
          float effSnow = max(uSnow, uIndustrialFactor * 0.68 * (1.0 - uRain * 0.75));
          float szScale = mix(1.0, 0.76, uIndustrialFactor * (1.0 - uSnow * 0.4));
          gl_PointSize = uPixelRatio * clamp((48.0 + seed.y * 65.0) * szScale / max(d, 1.0), 1.3, 8.5);
          vAlpha = fade * effSnow * (0.48 + seed.y * 0.52);
        #endif
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLight, uCyberpunkFactor;
      varying float vAlpha;
      varying float vTint;
      void main() {
        #ifdef RAIN
          vec3 baseRain = vec3(0.52, 0.68, 0.84);
          vec3 cyberRain = mix(vec3(0.54, 0.76, 0.90), vec3(0.76, 0.62, 0.82), smoothstep(0.76, 0.98, vTint));
          vec3 col = mix(baseRain, cyberRain, uCyberpunkFactor * 0.65) * uLight;
          gl_FragColor = vec4(col, vAlpha);
        #else
          float softness = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vec3(1.2, 1.35, 1.5) * uLight, vAlpha * softness);
        #endif
      }
    `,
  });
  const layer = rain ? new THREE.LineSegments(geo, mat) : new THREE.Points(geo, mat);
  layer.name = kind;
  layer.frustumCulled = false;
  layer.visible = false;
  layer.renderOrder = 10;
  return layer;
}

export class Precipitation {
  public readonly root = new THREE.Group();

  private readonly layers: ReturnType<typeof particleLayer>[];

  constructor(private readonly climate: Climate) {
    this.layers = [particleLayer('rain', 18000, climate), particleLayer('snow', 12500, climate)];
    this.root.add(...this.layers);
  }

  public update(nightFactor: number, pixelRatio: number): void {
    const { uRain, uSnow, uIndustrialFactor, uCyberpunkFactor } = this.climate.uniforms;
    for (const layer of this.layers) {
      if (layer.name === 'rain') {
        layer.visible = Math.max(uRain.value, uCyberpunkFactor.value * 0.78 * (1 - uSnow.value * 0.78)) > 0.001;
      } else {
        layer.visible = Math.max(uSnow.value, uIndustrialFactor.value * 0.68) > 0.001;
      }
      const mat = layer.material;
      const nightDim = 0.74 - uIndustrialFactor.value * 0.16 - uCyberpunkFactor.value * 0.52;
      mat.uniforms.uLight.value = 1 - nightFactor * Math.max(0.15, nightDim);
      mat.uniforms.uPixelRatio.value = pixelRatio;
    }
  }

  public dispose(): void {
    for (const layer of this.layers) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
