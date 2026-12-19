import * as THREE from 'three';
import { Climate } from './Climate';
import { AtmosphereSystem } from './AtmosphereSystem';

const WATER_VERT = /* glsl */ `
  attribute float aShoreDist;
  attribute float aWaterType;
  varying vec3 vWorldPos;
  varying float vShoreDist;
  varying float vWaterType;
  varying float vFogDepth;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vShoreDist = aShoreDist;
    vWaterType = aWaterType;
    vec4 mvPos = viewMatrix * wp;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime, uRain, uSnow, uStyleFactor, uIndustrialFactor, uCyberpunkFactor;
  uniform vec4 uSeason;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyTop;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uNightFactor;
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorLevel;

  varying vec3 vWorldPos;
  varying float vShoreDist;
  varying float vWaterType;
  varying float vFogDepth;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  vec3 sampleWaveNormal(vec2 xz, float t, float flowSign) {
    vec2 p1 = xz * 0.045 + vec2(t * 0.35 * flowSign, -t * 0.45 * flowSign);
    vec2 p2 = xz * 0.115 + vec2(-t * 0.52, t * 0.32);
    vec2 p3 = xz * 0.26 + vec2(t * 0.78, t * 0.61);

    float h0 = noise(p1) * 0.52 + noise(p2) * 0.32 + noise(p3) * 0.16;
    float hx = noise(p1 + vec2(0.18, 0.0)) * 0.52 + noise(p2 + vec2(0.18, 0.0)) * 0.32 + noise(p3 + vec2(0.18, 0.0)) * 0.16;
    float hz = noise(p1 + vec2(0.0, 0.18)) * 0.52 + noise(p2 + vec2(0.0, 0.18)) * 0.32 + noise(p3 + vec2(0.0, 0.18)) * 0.16;

    float effRainW = max(uRain, uCyberpunkFactor * 0.72 * (1.0 - uSnow * 0.8));
    float amp = mix(0.24, 0.15, clamp(vFogDepth / 3500.0, 0.0, 1.0));
    amp *= (1.0 + 0.32 * uStyleFactor) * (1.0 + 1.25 * effRainW - 0.45 * uSnow - 0.18 * uSeason.w);
    return normalize(vec3((h0 - hx) * amp, 1.0, (h0 - hz) * amp));
  }

  // Each cell gets a different impact position and start time. Fade below
  // pixel scale so the rings do not shimmer when viewed from high altitude.
  float rainRing(vec2 uv) {
    vec2 cell = floor(uv);
    float seed = hash(cell);
    float age = fract(uTime * 1.6 + seed);
    vec2 offset = 0.24 + 0.52 * vec2(hash(cell + 7.4), hash(cell - 2.3));
    float radius = length(fract(uv) - offset);
    float delta = abs(radius - age * 0.25);
    float width = max(0.012, fwidth(radius));
    return (1.0 - smoothstep(0.0, width, delta)) * (1.0 - age) *
           (1.0 - smoothstep(0.045, 0.18, width));
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float isRiver = step(vWaterType, 2.5); // 1=Yangtze, 2=Hanjiang, >=3=Lakes
    float flowSign = mix(mix(0.35, 0.19, uStyleFactor), mix(1.0, 0.72, uStyleFactor), isRiver);

    vec3 N = sampleWaveNormal(vWorldPos.xz, uTime, flowSign);

    // Rich jewel-like sapphire-cerulean in realistic; deep emerald-slate reflective canal/river in Solarpunk!
    vec3 deepRiver = mix(vec3(0.032, 0.175, 0.305), vec3(0.032, 0.122, 0.145), uStyleFactor);
    vec3 shallowRiver = mix(vec3(0.072, 0.275, 0.385), vec3(0.062, 0.198, 0.195), uStyleFactor);
    vec3 deepLake = mix(vec3(0.038, 0.205, 0.355), vec3(0.028, 0.136, 0.152), uStyleFactor);
    vec3 shallowLake = mix(vec3(0.088, 0.335, 0.435), vec3(0.070, 0.238, 0.212), uStyleFactor);

    // Subtle Yangtze vs Hanjiang confluence color contrast (Hanjiang clearer teal-green!)
    float isHanjiang = step(1.5, vWaterType) * step(vWaterType, 2.5);
    deepRiver = mix(deepRiver, vec3(0.042, 0.235, 0.340), isHanjiang);

    float depthFactor = smoothstep(0.0, 52.0, vShoreDist);
    vec3 waterCol = mix(
      mix(shallowLake, deepLake, depthFactor),
      mix(shallowRiver, deepRiver, depthFactor),
      isRiver
    );
    // Seasonal water tint: luminous jade-cerulean spring vs vivid deep turquoise-sapphire summer vs autumn & winter
    vec3 seasonTint = uSeason.x * vec3(1.06, 1.18, 1.00) + uSeason.y * vec3(0.56, 0.96, 1.14)
                    + uSeason.z * vec3(1.45, 0.90, 0.72) + uSeason.w * vec3(1.63, 0.79, 0.78);
    waterCol *= mix(seasonTint, vec3(1.0), max(uIndustrialFactor * 0.85, uCyberpunkFactor * 0.94));
    // Industrial frigid iron-slate glacial water
    if (uIndustrialFactor > 0.001) {
      vec3 indDeep = vec3(0.022, 0.046, 0.068);
      vec3 indShallow = vec3(0.048, 0.082, 0.108);
      waterCol = mix(waterCol, mix(indShallow, indDeep, depthFactor), uIndustrialFactor * 0.94);
    }
    // Cyberpunk dark glossy ink-teal oil-sheen urban river
    if (uCyberpunkFactor > 0.001) {
      vec3 cpDeep = vec3(0.008, 0.022, 0.032);
      vec3 cpShallow = vec3(0.016, 0.038, 0.052);
      waterCol = mix(waterCol, mix(cpShallow, cpDeep, depthFactor), uCyberpunkFactor * 0.96);
    }
    waterCol = mix(waterCol, vec3(0.038, 0.083, 0.112), 0.81 * uRain);
    waterCol = mix(waterCol, vec3(0.113, 0.189, 0.234), 0.82 * uSnow);
    // Darken water base gracefully at night
    waterCol *= mix(1.0, 0.24, uNightFactor);

    // Schlick Fresnel reflection: deeper sky & warm-horizon reflections in Solarpunk for photographic water
    float NdotV = max(dot(N, V), 0.0);
    float fresnel = 0.03 + 0.78 * pow(1.0 - NdotV, 4.0);
    vec3 R = reflect(-V, N);
    vec3 skyRefl = mix(uSkyHorizon, uSkyTop, clamp(R.y * 1.4, 0.0, 1.0));
    float dayRefl = mix(0.46, 0.68, uStyleFactor);
    vec3 col = mix(waterCol, skyRefl, fresnel * mix(dayRefl, 0.82, uNightFactor));

    float mirrorWeight = max(uIndustrialFactor, uCyberpunkFactor);
    if (mirrorWeight > 0.001) {
      float levelMatch = 1.0 - smoothstep(0.45,1.5,abs(vWorldPos.y-uMirrorLevel));
      if(levelMatch>0.0) {
        vec4 mirror = uMirrorMatrix * vec4(vWorldPos,1.0);
        vec2 uv = mirror.xy / max(0.01,mirror.w) * 0.5 + 0.5;
        vec2 edge = min(uv,1.0-uv);
        float mask = smoothstep(0.0,0.035,min(edge.x,edge.y));
        float ripple = noise(vWorldPos.xz * vec2(0.37,1.15) + vec2(uTime*0.3,-uTime*0.62)) - 0.5;
        float rainDistort = max(uRain, uCyberpunkFactor * 0.55);
        uv += vec2(N.x*0.24,N.z*0.62+ripple*0.012)*(1.0+rainDistort);
        vec2 blur = vec2(0.0006,0.0028)*(1.0+rainDistort);
        vec3 reflected = texture2D(uMirror,uv).rgb*0.5 +
          (texture2D(uMirror,uv+blur).rgb + texture2D(uMirror,uv-blur).rgb)*0.25;
        float reflectivity = mix(0.31,0.79,pow(1.0-NdotV,1.45));
        vec3 indTint = reflected * vec3(0.65, 0.76, 0.85);
        // Preserve vivid HDR neon reflection sheen in Cyberpunk mode
        vec3 cpTint = reflected * vec3(0.92, 0.96, 1.05) + max(reflected - 0.55, vec3(0.0)) * 0.45;
        vec3 reflCol = mix(indTint, cpTint, clamp(uCyberpunkFactor / max(mirrorWeight, 0.001), 0.0, 1.0));
        col = mix(col, reflCol, mask * levelMatch * reflectivity * mirrorWeight);
      }
    }
    // Crisp sun/moon specular sparkle ribbon across the waves
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float specTight = pow(max(dot(N, H), 0.0), 220.0) * mix(1.85, 2.35, uStyleFactor);
    float specBroad = pow(max(dot(N, H), 0.0), 28.0) * mix(0.24, 0.32, uStyleFactor);
    col += uSunColor * (specTight + specBroad) * mix(1.0, 0.45, uNightFactor);

    // Solarpunk clear eco-canal shore caustics & subtle blue optical dispersion
    if (uStyleFactor > 0.001) {
      float clearDay = uStyleFactor * (1.0 - uNightFactor) * (1.0 - max(uRain, uSnow) * 0.85);
      float shoreMask = 1.0 - smoothstep(1.5, 20.0, vShoreDist);
      vec2 cUv1 = vWorldPos.xz * 0.28 + vec2(uTime * 0.26, -uTime * 0.18);
      vec2 cUv2 = vWorldPos.xz * 0.41 + vec2(-uTime * 0.21, uTime * 0.29);
      float cWeb1 = 1.0 - abs(noise(cUv1) * 2.0 - 1.0);
      float cWeb2 = 1.0 - abs(noise(cUv2) * 2.0 - 1.0);
      float caustics = pow(cWeb1 * cWeb2, 2.3) * shoreMask * clearDay;
      col += uSunColor * vec3(0.76, 1.02, 1.06) * caustics * mix(0.85, 0.55, isRiver);

      // Subtle cool-blue optical dispersion along wave edges
      float disp = clamp((N.x - N.z) * 1.4, -1.0, 1.0) * fresnel * clearDay;
      col += vec3(-0.018, 0.022, 0.058) * abs(disp) * 0.85;
    }

    // Delicate pale shoreline water-foam / shallow ripple accent
    float shoreFoam = (1.0 - smoothstep(0.0, 9.0, vShoreDist)) * 0.14 * (1.0 - uNightFactor * 0.7);
    col += vec3(0.58, 0.72, 0.78) * shoreFoam;

    float effRainImpact = max(uRain, uCyberpunkFactor * 0.72 * (1.0 - uSnow * 0.8));
    if (effRainImpact > 0.0) {
      float impacts = rainRing(vWorldPos.xz * 0.49) + rainRing(vWorldPos.zx * 0.31 + 5.9);
      float chop = noise(vWorldPos.xz * 1.9 + vec2(uTime * 3.2, -uTime * 2.7));
      float nightVis = 1.0 - (0.78 - 0.42 * uCyberpunkFactor) * uNightFactor;
      vec3 ringCol = mix(vec3(1.0), vec3(0.45, 0.85, 1.0), uCyberpunkFactor);
      col += ringCol * (0.18 * impacts + 0.044 * chop) * effRainImpact * nightVis;
    }
    if (uSnow > 0.0 || uIndustrialFactor > 0.001) {
      float margin = 2.0 + 10.0 * noise(vWorldPos.xz * 0.16);
      float iceCrust = max(uSnow, uIndustrialFactor * 0.55);
      float bank = (1.0 - smoothstep(0.0, margin, vShoreDist)) * (1.0 - 0.50 * isRiver);
      vec3 iceCol = mix(vec3(0.51, 0.63, 0.70), vec3(0.32, 0.41, 0.49), uIndustrialFactor * (1.0 - uSnow));
      col = mix(col, iceCol * (1.0 - uNightFactor * 0.82), bank * iceCrust);
    }

    // Night riverbank neon shimmer reflections along Wuhan's two rivers & urban lakes
    float neonActive = max(uNightFactor, uCyberpunkFactor * 0.92);
    if (neonActive > 0.15) {
      float nearShore = exp(-vShoreDist * mix(0.016, 0.018, uCyberpunkFactor));
      float shimmer = noise(vec2(vWorldPos.x * 0.06, vWorldPos.z * 0.06 + uTime * 1.4));
      float band = pow(shimmer, 2.2) * nearShore;
      vec3 neonA = mix(vec3(1.0, 0.68, 0.28), vec3(0.85, 0.93, 1.0), uIndustrialFactor);
      vec3 neonB = mix(vec3(0.28, 0.68, 1.0), vec3(0.95, 0.36, 0.12), uIndustrialFactor);
      neonA = mix(neonA, vec3(0.06, 0.72, 0.95), uCyberpunkFactor);
      neonB = mix(neonB, vec3(0.92, 0.14, 0.46), uCyberpunkFactor);
      float hueMix = noise(vWorldPos.xz * 0.004);
      vec3 shoreNeon = mix(neonA, neonB, smoothstep(0.32, 0.68, hueMix));
      float amberSpot = smoothstep(0.68, 0.90, noise(vWorldPos.xz * 0.008 + 13.7)) * uCyberpunkFactor;
      shoreNeon = mix(shoreNeon, vec3(1.05, 0.56, 0.14), amberSpot * 0.65);
      col += shoreNeon * band * neonActive * mix(0.68, 0.42, uCyberpunkFactor);
    }

    // Match scene exponential atmospheric perspective fog (including Cyberpunk Y-axis height mist)
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    if (uCyberpunkFactor > 0.001) {
      float lowAlt = exp(-max(0.0, vWorldPos.y - 16.0) / 72.0);
      float densScale = mix(0.56, 1.82, lowAlt);
      float hFog = 1.0 - exp(-pow(uFogDensity * densScale * vFogDepth, 2.0));
      fogFactor = mix(fogFactor, hFog, uCyberpunkFactor);
    }
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.96);
  }
`;

export class WaterMaterialController {
  public readonly material: THREE.ShaderMaterial;

  constructor(climate: Climate) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      depthWrite: true,
      uniforms: {
        ...climate.uniforms,
        uTime: { value: 0 },
        uMirror: { value: null },
        uMirrorMatrix: { value: new THREE.Matrix4() },
        uMirrorLevel: { value: -100 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5) },
        uSunColor: { value: new THREE.Color('#fff6e6') },
        uSkyHorizon: { value: new THREE.Color('#b6d4ec') },
        uSkyTop: { value: new THREE.Color('#3b73b8') },
        uFogColor: { value: new THREE.Color('#a8c8e2') },
        uFogDensity: { value: 0.000105 },
        uNightFactor: { value: 0 },
      },
    });
  }

  public update(elapsed: number, atmo: AtmosphereSystem): void {
    const u = this.material.uniforms;
    const s = atmo.currentState;
    u.uTime.value = elapsed;
    u.uSunDir.value.copy(s.sunDir);
    u.uSunColor.value.copy(s.sunColor);
    u.uSkyHorizon.value.copy(s.skyHorizon);
    u.uSkyTop.value.copy(s.skyTop);
    u.uFogColor.value.copy(atmo.fog.color);
    u.uFogDensity.value = atmo.fog.density;
    u.uNightFactor.value = s.nightFactor;
  }
}
