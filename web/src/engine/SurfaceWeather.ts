import * as THREE from 'three';
import { Climate } from './Climate';

type Surface = 'terrain' | 'road' | 'structure' | 'vegetation' | 'industrial';

const PARS = /* glsl */ `
  uniform float uRain, uSnow, uClimateTime, uStyleFactor, uIndustrialFactor, uCyberpunkFactor;
  uniform vec4 uSeason;
  #ifdef TERRAIN
    uniform sampler2D uRoadMask;
  #endif

  #if defined(INDUSTRIAL) || defined(STRUCTURE)
    float millHash(vec2 p) {
      vec3 p3 = fract(p.xyx * vec3(0.1031,0.1030,0.0973));
      p3 += dot(p3,p3.yzx+33.33);
      return fract((p3.x+p3.y)*p3.z);
    }
    float millNoise(vec2 p) {
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.0-2.0*f);
      return mix(mix(millHash(i),millHash(i+vec2(1.,0.)),f.x),
                 mix(millHash(i+vec2(0.,1.)),millHash(i+1.),f.x),f.y);
    }
  #endif

  // Continuous across tile boundaries. Two scales keep large drifts legible
  // from the air and small patches visible when flying low.
  float weatherNoise(vec2 p) {
    return 0.5 + 0.25 * sin(dot(p, vec2(0.93, 0.37)) + sin(p.y * 1.36))
               + 0.25 * cos(dot(p, vec2(-0.54, 1.24)) + cos(p.x * 1.63));
  }
`;

const CYBER_HEIGHT_FOG = /* glsl */ `
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
      if (uCyberpunkFactor > 0.001) {
        vec3 wpFog = cameraPosition - vViewPosition * mat3(viewMatrix);
        // Thick rain mist at street/viaduct/river level, thinning up megastructure towers so silhouettes cut into storm clouds
        float lowAlt = exp(-max(0.0, wpFog.y - 16.0) / 72.0);
        float densScale = mix(0.56, 1.82, lowAlt);
        float hFog = 1.0 - exp(-pow(fogDensity * densScale * vFogDepth, 2.0));
        // Spire tips (>300m) blend softly into overhanging dark rain clouds
        float spireCloud = smoothstep(295.0, 500.0, wpFog.y) * smoothstep(260.0, 1400.0, vFogDepth) * 0.44;
        float cpFog = clamp(max(hFog, spireCloud), 0.0, 1.0);
        fogFactor = mix(fogFactor, cpFog, uCyberpunkFactor);
      }
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    #endif
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #endif
`;

const SURFACE = /* glsl */ `
  #ifdef TERRAIN
    float green = smoothstep(0.006, 0.044, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
    float gLum = dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11));
    // Spring: luminous tender yellow-jade meadow ("嫩绿") vs Summer: deep saturated forest-viridian turf ("苍翠浓荫")!
    vec3 tSpring = mix(diffuseColor.rgb * vec3(1.18, 1.42, 0.60), vec3(0.18, 0.34, 0.055) * (0.45 + gLum * 4.0), 0.34);
    vec3 tSummer = mix(diffuseColor.rgb * vec3(0.42, 0.86, 0.56), vec3(0.032, 0.165, 0.068) * (0.55 + gLum * 3.6), 0.44);
    vec3 tAutumn = mix(diffuseColor.rgb * vec3(1.55, 0.78, 0.38), vec3(0.34, 0.175, 0.048) * (0.45 + gLum * 4.2), 0.76);
    vec3 tWinter = mix(diffuseColor.rgb * vec3(1.30, 0.72, 0.60), vec3(0.17, 0.135, 0.088), 0.62);
    vec3 seasonalTerrain = tSpring * uSeason.x + tSummer * uSeason.y + tAutumn * uSeason.z + tWinter * uSeason.w;
    diffuseColor.rgb = mix(diffuseColor.rgb, seasonalTerrain, green);
    if (uStyleFactor > 0.001) {
      float dry = 1.0 - max(uRain, uSnow) * 0.65;
      // Photographic deep forest-olive greens & warm limestone plazas (never neon pastel grass!)
      vec3 ecoGreen = diffuseColor.rgb * vec3(0.68, 0.80, 0.56);
      vec3 ecoPave = mix(diffuseColor.rgb * vec3(1.04, 1.00, 0.91), vec3(0.50, 0.47, 0.41), 0.14);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(ecoPave, ecoGreen, green), uStyleFactor * dry * 0.76);
    }
    if (uIndustrialFactor > 0.001) {
      vec3 wpInd = cameraPosition - vViewPosition * mat3(viewMatrix);
      float indLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float frostN = 0.6 * weatherNoise(wpInd.xz * 0.16) + 0.4 * weatherNoise(wpInd.xz * 1.15);
      // Cold industrial frozen concrete, dark asphalt & frosted winter tundra
      vec3 indSoil = vec3(indLum) * vec3(0.66, 0.73, 0.82) + vec3(0.022, 0.030, 0.040) * frostN;
      vec3 indPave = vec3(indLum) * vec3(0.58, 0.65, 0.74) + vec3(0.016, 0.022, 0.030) * frostN;
      vec3 indBase = mix(indPave, indSoil, green);
      float lightFrost = smoothstep(0.62, 0.92, frostN) * 0.16;
      indBase = mix(indBase, vec3(0.24, 0.29, 0.35), lightFrost);
      diffuseColor.rgb = mix(diffuseColor.rgb, indBase, uIndustrialFactor * 0.90);
      roughnessFactor = mix(roughnessFactor, mix(0.66, 0.84, green), uIndustrialFactor * 0.65);
    }
    if (uCyberpunkFactor > 0.001) {
      float cpLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 cpDarkAsphalt = vec3(clamp(cpLum * 0.34, 0.014, 0.12)) * vec3(0.76, 0.88, 1.04);
      vec3 cpWetSoil = vec3(clamp(cpLum * 0.28, 0.012, 0.09)) * vec3(0.56, 0.78, 0.76);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(cpDarkAsphalt, cpWetSoil, green), uCyberpunkFactor * 0.92);
    }
  #endif

  #if defined(STRUCTURE)
    if (uCyberpunkFactor > 0.001) {
      // Full Night City brutalist wet concrete & dark alloy override across all city structures & landmarks (Choice 1:B)
      vec3 wpCp = cameraPosition - vViewPosition * mat3(viewMatrix);
      float upCp = max(0.0, (nonPerturbedNormal * mat3(viewMatrix)).y);
      float cpStLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float grime = millNoise(vec2(dot(wpCp.xz, vec2(0.78, 0.62)) * 0.34, wpCp.y * 0.065));
      float streak = millNoise(vec2(dot(wpCp.xz, vec2(0.78, 0.62)) * 2.3, wpCp.y * 0.22));
      float slabBand = 1.0 - smoothstep(0.02, 0.18, fract(wpCp.y / 6.4));
      float darkVal = clamp(cpStLum * 0.52 + 0.018, 0.022, 0.20) * (1.0 - (1.0 - upCp) * (0.20 * slabBand + 0.22 * streak));
      vec3 nightCityWall = vec3(darkVal) * vec3(0.76, 0.88, 1.06);
      nightCityWall = mix(nightCityWall, vec3(0.025, 0.036, 0.048), smoothstep(0.58, 0.88, grime) * 0.45);
      // Preserve intentional high-emissive surfaces while dark-brutalizing painted roofs/wood/brick
      float emissiveProtect = smoothstep(0.18, 0.65, length(totalEmissiveRadiance));
      float cpMix = uCyberpunkFactor * (1.0 - emissiveProtect * 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, nightCityWall, cpMix * 0.82);
      metalnessFactor = mix(metalnessFactor, clamp(max(metalnessFactor, 0.36), 0.16, 0.85), cpMix * 0.55);
      // Rooftops (up > 0.72) get wet asphalt puddle modulation (0.08..0.48)
      float roofPuddle = smoothstep(0.72, 0.95, upCp) * smoothstep(0.42, 0.76, weatherNoise(wpCp.xz * 0.28));
      roughnessFactor = mix(roughnessFactor, mix(0.46, 0.09, roofPuddle), cpMix * 0.68);
    }
    if (uIndustrialFactor > 0.001) {
      vec3 wpSt = cameraPosition - vViewPosition * mat3(viewMatrix);
      float upSt = max(0.0, (nonPerturbedNormal * mat3(viewMatrix)).y);
      // Protect strictly pure safety hazard yellow (#dca914, linear b < 0.015) while industrializing warm wood/gold trim
      float isHazardY = smoothstep(0.42, 0.58, diffuseColor.r)
                      * smoothstep(0.24, 0.38, diffuseColor.g)
                      * (1.0 - smoothstep(0.014, 0.026, diffuseColor.b));
      float stLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float lateral = dot(wpSt.xz,vec2(0.81,0.59));
      float rustStreak = millNoise(vec2(lateral * 0.29,wpSt.y*0.048));
      float drip = millNoise(vec2(lateral * 2.4,wpSt.y*0.19));
      rustStreak = mix(rustStreak,drip,0.32);
      // Accumulated grime under floor plates and exposed horizontal edges.
      float band = 1.0-smoothstep(0.02,0.19,fract(wpSt.y/7.2));
      stLum *= 1.0-(1.0-upSt)*(0.23*band+0.25*drip);
      float saltGrime = weatherNoise(vec2((wpSt.x - wpSt.z) * 0.42, wpSt.y * 0.14));
      float rustMask = smoothstep(0.62, 0.88, rustStreak) * (1.0 - upSt * 0.70);
      float saltMask = smoothstep(0.66, 0.92, saltGrime) * 0.30;

      // Balanced linear-space cold gunmetal steel & concrete (prevents black vertical walls & glaring white roofs)
      vec3 coldSteel = vec3(clamp(stLum * 0.92 + 0.038, 0.055, 0.36)) * vec3(0.84, 0.93, 1.05);
      coldSteel = mix(coldSteel, vec3(0.16, 0.075, 0.040), rustMask * 0.50);
      coldSteel = mix(coldSteel, vec3(0.22, 0.26, 0.31), saltMask * 0.36);
      // Subtle linear-space cold frost dust on upward structural ledges (not full snow cover!)
      float ledgeFrost = smoothstep(0.62, 0.95, upSt) * smoothstep(0.45, 0.85, saltGrime);
      coldSteel = mix(coldSteel, vec3(0.18, 0.22, 0.27), ledgeFrost * 0.30);

      float indMix = uIndustrialFactor * (1.0 - isHazardY * 0.90);
      diffuseColor.rgb = mix(diffuseColor.rgb, coldSteel, indMix * 0.82);
      metalnessFactor = mix(metalnessFactor, clamp(max(metalnessFactor, 0.44) * (1.0 - rustMask * 0.45), 0.12, 0.86), indMix * 0.62);
      roughnessFactor = mix(roughnessFactor, mix(0.56, 0.76, rustMask), indMix * 0.62);
    }
  #endif

  #if defined(ROAD)
    if (uIndustrialFactor > 0.001) {
      float rdLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rdLum * 0.74) * vec3(0.85, 0.93, 1.04), uIndustrialFactor * 0.80);
      roughnessFactor = mix(roughnessFactor, 0.64, uIndustrialFactor * 0.5);
    }
    if (uCyberpunkFactor > 0.001) {
      float rdCpLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(clamp(rdCpLum * 0.32, 0.015, 0.10)) * vec3(0.75, 0.88, 1.05), uCyberpunkFactor * 0.92);
    }
  #endif

  #if defined(INDUSTRIAL)
    // Rolled plate joints, runoff and thin frost on upward-facing metal.
    vec3 posM = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec3 face = nonPerturbedNormal * mat3(viewMatrix);
    vec2 panel = abs(face.y)>0.65 ? posM.xz :
      vec2(dot(posM.xz,vec2(face.z,-face.x)),posM.y);
    float detail = 1.0-smoothstep(150.,680.,length(vViewPosition));
    float runoff = millNoise(panel*vec2(1.7,0.14));
    float scale = millNoise(panel*0.34);
    float grain = millNoise(panel*vec2(12.,3.1));
    float wear = 0.45*runoff + 0.32*scale + 0.23*grain;
    vec2 spacing = vec2(3.2,4.0);
    vec2 joint = abs(fract(panel/spacing+0.5)-0.5)*spacing;
    float aa = clamp(max(fwidth(panel.x),fwidth(panel.y)),0.015,0.42);
    float groove = 1.0-smoothstep(0.025,0.055+aa,min(joint.x,joint.y));
    float seam = groove*min(1.,0.15/aa);
    vec2 rivets = vec2(joint.x-0.16,(fract(panel.y*1.5)-0.5)/1.5);
    float bolt = (1.-smoothstep(0.045,0.07+aa,length(rivets)))*min(1.,0.055/aa);
    float oxide = smoothstep(0.56,0.85,wear+0.08*seam);
    float plateTint = millHash(floor(panel/spacing));
    diffuseColor.rgb *= 0.59 + 0.36*wear + 0.33*plateTint + detail*(0.32*(grain-0.5)-0.48*seam+bolt*0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.18,0.072,0.029),oxide*0.56);
    // Perturb the actual shading normal from a millimetre-scale height field.
    float heightM = (grain*0.014 - seam*0.055 + bolt*0.045)*detail;
    vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
    vec3 tx = cross(dy,normal), ty = cross(normal,dx);
    float det = dot(dx,tx);
    vec3 grad = (tx*dFdx(heightM)+ty*dFdy(heightM))*sign(det);
    normal = normalize(normal-grad/max(0.0001,abs(det)));
    roughnessFactor = clamp(roughnessFactor + 0.42*oxide + 0.21*wear - 0.19,0.22,0.94);
    metalnessFactor = mix(metalnessFactor,0.12,oxide);
    float caution = smoothstep(0.12, 0.28, diffuseColor.g - diffuseColor.b) * step(0.22, diffuseColor.r);
    float stripe = step(0.52, fract((posM.x + posM.z + posM.y) * 0.84));
    diffuseColor.rgb *= 1.0 - 0.92 * caution * stripe;
    float frost = smoothstep(0.55,0.96,face.y) * (0.025+0.32*smoothstep(0.3,0.81,wear)) * (1.0-uRain);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.59,0.65,0.73), frost);
    metalnessFactor *= 1.0 - frost;
  #endif

  #if defined(VEGETATION)
    if (uStyleFactor > 0.001) {
      // Deepen bright green canopies into rich photographic forest olive-emerald while keeping pink sakura & autumn gold
      float isGreenLeaf = smoothstep(0.004, 0.055, diffuseColor.g - diffuseColor.r);
      vec3 deepForest = diffuseColor.rgb * vec3(0.74, 0.82, 0.58);
      diffuseColor.rgb = mix(diffuseColor.rgb, deepForest, uStyleFactor * isGreenLeaf * (1.0 - uSeason.z * 0.75));
    }
  #endif

  float effRain = max(uRain, uCyberpunkFactor * 0.78 * (1.0 - uSnow * 0.75));
  if (effRain + uSnow > 0.0) {
    vec3 wp = cameraPosition - vViewPosition * mat3(viewMatrix);
    float up = max(0.0, (nonPerturbedNormal * mat3(viewMatrix)).y);
    float patchiness = 0.6 * weatherNoise(wp.xz * 0.24) + 0.4 * weatherNoise(wp.xz * 1.92);
    float wet = effRain;
    float cover = smoothstep(0.18, 0.82, up);
    #if defined(TERRAIN) || defined(ROAD)
      #ifdef TERRAIN
        float paved = texture2D(uRoadMask, vMapUv).r;
      #else
        float paved = smoothstep(0.6, 0.95, up);
      #endif
      float puddle = paved * smoothstep(0.32, 0.66, patchiness);
      wet *= 0.45 + paved * 0.36 + puddle * 0.19;
      diffuseColor.rgb *= 1.0 - wet * (0.51 + 0.19 * paved);
      // Wet asphalt has darker diffuse colour and glancing sky/neon reflections.
      float grazing = pow(1.0 - max(0.0, dot(normalize(vViewPosition), normal)), 3.0);
      diffuseColor.rgb += vec3(0.085, 0.10, 0.117) * (0.25 + grazing) * puddle * wet * (1.0 - uCyberpunkFactor * 0.55);
      float baseWetRough = 0.33 - 0.13 * puddle;
      // Cyberpunk wet asphalt: crisp puddle sheen (0.06..0.12) vs damp concrete (0.35..0.52) + micro-bump & neon streaks
      if (uCyberpunkFactor > 0.001) {
        float cpRough = mix(mix(0.52, 0.36, paved), 0.07 + 0.04 * (1.0 - patchiness), puddle);
        baseWetRough = mix(baseWetRough, cpRough, uCyberpunkFactor);
        // Micro-asphalt roughness bump & subtle rain ripple normal perturbation in close/mid range
        float nearAsph = 1.0 - smoothstep(140.0, 620.0, length(vViewPosition));
        if (nearAsph > 0.01 && paved > 0.08) {
          float asphaltH = (weatherNoise(wp.xz * 6.5) * 0.65 + weatherNoise(wp.xz * 19.0) * 0.35) * (1.0 - puddle * 0.82);
          float rippleH = sin(length(fract(wp.xz * 0.55) - 0.5) * 32.0 - uClimateTime * 6.5) * 0.12 * puddle;
          float hBump = (asphaltH * 0.018 + rippleH * 0.006) * nearAsph * uCyberpunkFactor;
          vec3 dxR = dFdx(-vViewPosition), dyR = dFdy(-vViewPosition);
          vec3 txR = cross(dyR, normal), tyR = cross(normal, dxR);
          float detR = dot(dxR, txR);
          vec3 gradR = (txR * dFdx(hBump) + tyR * dFdy(hBump)) * sign(detR);
          normal = normalize(normal - gradR / max(0.0001, abs(detR)));
        }
        // Colored wet-road neon reflections (cyan / magenta / amber streaks in puddles)
        float nBand = weatherNoise(wp.xz * 0.032 + vec2(0.0, wp.x * 0.01));
        float nBand2 = weatherNoise(wp.xz * 0.085 - vec2(wp.z * 0.015, 0.0));
        vec3 neonRefl = mix(vec3(0.06, 0.65, 0.85), vec3(0.88, 0.12, 0.52), smoothstep(0.32, 0.68, nBand));
        neonRefl = mix(neonRefl, vec3(0.95, 0.52, 0.10), smoothstep(0.68, 0.90, nBand2) * 0.55);
        float poolGlow = (0.14 + 0.86 * grazing) * puddle * paved * (1.0 - uSnow * 0.85) * uCyberpunkFactor;
        totalEmissiveRadiance += neonRefl * poolGlow * 0.19;
      }
      roughnessFactor = mix(roughnessFactor, baseWetRough, wet);
      cover *= mix(0.57 + 0.37 * patchiness, 0.10 + 0.38 * patchiness, paved);
    #elif defined(VEGETATION)
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.48, 0.67, 0.61), wet);
      // Break up broad highlights on wet branch clusters. In snow, keep the
      // dark gaps between the outermost leaf tufts instead of filling a card.
      roughnessFactor = mix(roughnessFactor, 0.66 - 0.11 * patchiness, wet);
      cover = smoothstep(0.14, 0.80, up + 0.55 * (patchiness - 0.5));
      #ifdef USE_MAP
        float tuft = sampledDiffuseColor.r / max(sampledDiffuseColor.a, 0.001);
        cover *= smoothstep(0.28, 0.73, tuft + 0.15 * (patchiness - 0.5));
      #endif
    #else
      float streaks = weatherNoise(vec2((wp.x + wp.z) * 3.1, wp.y * 0.35 + uClimateTime * 1.85));
      wet *= mix(0.44 + streaks * 0.44, 0.95, up);
      diffuseColor.rgb *= 1.0 - 0.46 * wet * (1.0 - uCyberpunkFactor * 0.45);
      roughnessFactor = mix(roughnessFactor, max(0.11, roughnessFactor * 0.40), wet);
      cover *= 0.76 + patchiness * 0.24;
    #endif
    float accumulation = uSnow * cover;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.85, 0.94), accumulation);
    roughnessFactor = mix(roughnessFactor, 0.92, accumulation);
    metalnessFactor *= 1.0 - accumulation;
    totalEmissiveRadiance *= 1.0 - accumulation * 0.86;
  }
`;

/** Install once per material, preserving the underlying PBR maps and lighting. */
export class SurfaceWeather {
  private readonly installed = new WeakSet<THREE.Material>();

  constructor(public readonly climate: Climate) {}

  public apply(mat: THREE.MeshStandardMaterial, surface: Surface, mask?: THREE.IUniform): void {
    if (this.installed.has(mat)) return;
    this.installed.add(mat);
    const compile = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + ':' + surface;
    mat.onBeforeCompile = (shader, renderer) => {
      compile.call(mat, shader, renderer);
      Object.assign(shader.uniforms, this.climate.uniforms);
      if (mask) shader.uniforms.uRoadMask = mask;
      shader.fragmentShader = '#define ' + surface.toUpperCase() + '\n' + PARS +
        shader.fragmentShader
          .replace('#include <lights_physical_fragment>',
            SURFACE + '\n#include <lights_physical_fragment>')
          .replace('#include <fog_fragment>', CYBER_HEIGHT_FOG);
    };
  }

  public applyToStructures(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          this.apply(mat, mat.userData.surface ?? 'structure');
        }
      }
    });
  }
}
