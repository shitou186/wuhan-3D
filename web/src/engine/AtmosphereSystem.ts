import * as THREE from 'three';
import { Climate } from './Climate';
import { AtmosphereMode, VisualStyle } from '../types/wuhan';

interface MoodPreset {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  cloudTint: THREE.Color;
  cloudAlpha: number;
  starsAlpha: number;
  nightFactor: number;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
}

const PRESETS_REALISTIC: Record<AtmosphereMode, MoodPreset> = {
  sunny: {
    sunDir: new THREE.Vector3(0.54, 0.68, 0.49).normalize(),
    sunColor: new THREE.Color('#fff6e6'),
    sunIntensity: 2.55,
    hemiSky: new THREE.Color('#9ec9f5'),
    hemiGround: new THREE.Color('#4c6352'),
    hemiIntensity: 1.05,
    fillColor: new THREE.Color('#b6d6f5'),
    fillIntensity: 0.48,
    skyTop: new THREE.Color('#2c65ad'),
    skyMid: new THREE.Color('#619bd6'),
    skyHorizon: new THREE.Color('#accde8'),
    fogColor: new THREE.Color('#9fc2df'),
    fogDensity: 0.000112,
    cloudTint: new THREE.Color('#f4f8fc'),
    cloudAlpha: 0.42,
    starsAlpha: 0.0,
    nightFactor: 0.0,
    exposure: 1.06,
    bloomStrength: 0.12,
    bloomThreshold: 0.92,
    bloomRadius: 0.35,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.78, 0.21, 0.58).normalize(),
    sunColor: new THREE.Color('#ff9d4c'),
    sunIntensity: 2.85,
    hemiSky: new THREE.Color('#b87d8a'),
    hemiGround: new THREE.Color('#3d3238'),
    hemiIntensity: 0.85,
    fillColor: new THREE.Color('#7a84b8'),
    fillIntensity: 0.42,
    skyTop: new THREE.Color('#27365e'),
    skyMid: new THREE.Color('#8e5c72'),
    skyHorizon: new THREE.Color('#f0a268'),
    fogColor: new THREE.Color('#c88a6d'),
    fogDensity: 0.000125,
    cloudTint: new THREE.Color('#ffd09e'),
    cloudAlpha: 0.52,
    starsAlpha: 0.12,
    nightFactor: 0.32,
    exposure: 1.02,
    bloomStrength: 0.28,
    bloomThreshold: 0.78,
    bloomRadius: 0.45,
  },
  night: {
    sunDir: new THREE.Vector3(-0.45, 0.52, -0.72).normalize(),
    sunColor: new THREE.Color('#6c8fc7'),
    sunIntensity: 0.62,
    hemiSky: new THREE.Color('#1d2e4c'),
    hemiGround: new THREE.Color('#101520'),
    hemiIntensity: 0.58,
    fillColor: new THREE.Color('#364d75'),
    fillIntensity: 0.28,
    skyTop: new THREE.Color('#050914'),
    skyMid: new THREE.Color('#0b1629'),
    skyHorizon: new THREE.Color('#1a2a42'),
    fogColor: new THREE.Color('#0f1b2e'),
    fogDensity: 0.000135,
    cloudTint: new THREE.Color('#263854'),
    cloudAlpha: 0.22,
    starsAlpha: 0.92,
    nightFactor: 1.0,
    exposure: 1.08,
    bloomStrength: 0.42,
    bloomThreshold: 0.64,
    bloomRadius: 0.48,
  },
};

const PRESETS_SOLARPUNK: Record<AtmosphereMode, MoodPreset> = {
  sunny: {
    sunDir: new THREE.Vector3(0.76, 0.34, 0.55).normalize(),
    sunColor: new THREE.Color('#ffeed0'),
    sunIntensity: 3.35,
    hemiSky: new THREE.Color('#8ec5f5'),
    hemiGround: new THREE.Color('#1a2b14'),
    hemiIntensity: 0.62,
    fillColor: new THREE.Color('#9ec4e8'),
    fillIntensity: 0.24,
    skyTop: new THREE.Color('#1f5fa8'),
    skyMid: new THREE.Color('#5a9fd8'),
    skyHorizon: new THREE.Color('#dce6ec'),
    fogColor: new THREE.Color('#d8e2e6'),
    fogDensity: 0.000078,
    cloudTint: new THREE.Color('#fff9ee'),
    cloudAlpha: 0.72,
    starsAlpha: 0.0,
    nightFactor: 0.0,
    exposure: 1.0,
    bloomStrength: 0.22,
    bloomThreshold: 1.08,
    bloomRadius: 0.42,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.80, 0.22, 0.56).normalize(),
    sunColor: new THREE.Color('#ffaa58'),
    sunIntensity: 3.0,
    hemiSky: new THREE.Color('#c79690'),
    hemiGround: new THREE.Color('#324228'),
    hemiIntensity: 0.92,
    fillColor: new THREE.Color('#8ba0cc'),
    fillIntensity: 0.44,
    skyTop: new THREE.Color('#24406e'),
    skyMid: new THREE.Color('#a16e74'),
    skyHorizon: new THREE.Color('#f8b976'),
    fogColor: new THREE.Color('#dfb086'),
    fogDensity: 0.000132,
    cloudTint: new THREE.Color('#ffdfb3'),
    cloudAlpha: 0.48,
    starsAlpha: 0.10,
    nightFactor: 0.30,
    exposure: 1.02,
    bloomStrength: 0.36,
    bloomThreshold: 0.82,
    bloomRadius: 0.48,
  },
  night: {
    sunDir: new THREE.Vector3(-0.45, 0.52, -0.72).normalize(),
    sunColor: new THREE.Color('#76a4d6'),
    sunIntensity: 0.68,
    hemiSky: new THREE.Color('#1a324d'),
    hemiGround: new THREE.Color('#112018'),
    hemiIntensity: 0.62,
    fillColor: new THREE.Color('#365978'),
    fillIntensity: 0.30,
    skyTop: new THREE.Color('#060c18'),
    skyMid: new THREE.Color('#0d1d30'),
    skyHorizon: new THREE.Color('#1c3548'),
    fogColor: new THREE.Color('#122434'),
    fogDensity: 0.000135,
    cloudTint: new THREE.Color('#284056'),
    cloudAlpha: 0.20,
    starsAlpha: 0.94,
    nightFactor: 1.0,
    exposure: 1.08,
    bloomStrength: 0.44,
    bloomThreshold: 0.66,
    bloomRadius: 0.48,
  },
};

const PRESETS_INDUSTRIAL: Record<AtmosphereMode, MoodPreset> = {
  sunny: {
    sunDir: new THREE.Vector3(-0.58, 0.36, 0.73).normalize(),
    sunColor: new THREE.Color('#c6d7e8'),
    sunIntensity: 1.72,
    hemiSky: new THREE.Color('#7c93aa'),
    hemiGround: new THREE.Color('#25303b'),
    hemiIntensity: 1.32,
    fillColor: new THREE.Color('#6b8299'),
    fillIntensity: 0.68,
    skyTop: new THREE.Color('#253240'),
    skyMid: new THREE.Color('#3d4e5f'),
    skyHorizon: new THREE.Color('#5a6d7f'),
    fogColor: new THREE.Color('#384756'),
    fogDensity: 0.000235,
    cloudTint: new THREE.Color('#627486'),
    cloudAlpha: 0.90,
    starsAlpha: 0.0,
    nightFactor: 0.0,
    exposure: 1.14,
    bloomStrength: 0.56,
    bloomThreshold: 1.0,
    bloomRadius: 0.44,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.82, 0.20, 0.54).normalize(),
    sunColor: new THREE.Color('#d69262'),
    sunIntensity: 1.55,
    hemiSky: new THREE.Color('#526072'),
    hemiGround: new THREE.Color('#1a2028'),
    hemiIntensity: 0.94,
    fillColor: new THREE.Color('#566a80'),
    fillIntensity: 0.48,
    skyTop: new THREE.Color('#171e28'),
    skyMid: new THREE.Color('#2d3542'),
    skyHorizon: new THREE.Color('#5c4b46'),
    fogColor: new THREE.Color('#2d333d'),
    fogDensity: 0.000245,
    cloudTint: new THREE.Color('#5c5457'),
    cloudAlpha: 0.88,
    starsAlpha: 0.06,
    nightFactor: 0.42,
    exposure: 1.10,
    bloomStrength: 0.60,
    bloomThreshold: 0.92,
    bloomRadius: 0.46,
  },
  night: {
    sunDir: new THREE.Vector3(-0.45, 0.52, -0.72).normalize(),
    sunColor: new THREE.Color('#6788ad'),
    sunIntensity: 0.56,
    hemiSky: new THREE.Color('#1f3045'),
    hemiGround: new THREE.Color('#0c1118'),
    hemiIntensity: 0.66,
    fillColor: new THREE.Color('#324861'),
    fillIntensity: 0.34,
    skyTop: new THREE.Color('#060a10'),
    skyMid: new THREE.Color('#0e1722'),
    skyHorizon: new THREE.Color('#1b2837'),
    fogColor: new THREE.Color('#121c27'),
    fogDensity: 0.000225,
    cloudTint: new THREE.Color('#1e2b3a'),
    cloudAlpha: 0.62,
    starsAlpha: 0.35,
    nightFactor: 1.0,
    exposure: 1.12,
    bloomStrength: 0.64,
    bloomThreshold: 0.88,
    bloomRadius: 0.48,
  },
};

const PRESETS_CYBERPUNK: Record<AtmosphereMode, MoodPreset> = {
  sunny: {
    sunDir: new THREE.Vector3(-0.42, 0.44, 0.79).normalize(),
    sunColor: new THREE.Color('#5a7e9e'),
    sunIntensity: 0.44,
    hemiSky: new THREE.Color('#3a546d'),
    hemiGround: new THREE.Color('#090d12'),
    hemiIntensity: 0.74,
    fillColor: new THREE.Color('#284c66'),
    fillIntensity: 0.36,
    skyTop: new THREE.Color('#091119'),
    skyMid: new THREE.Color('#13202c'),
    skyHorizon: new THREE.Color('#131f2a'),
    fogColor: new THREE.Color('#121e29'),
    fogDensity: 0.000235,
    cloudTint: new THREE.Color('#253746'),
    cloudAlpha: 0.94,
    starsAlpha: 0.0,
    nightFactor: 0.86,
    exposure: 0.88,
    bloomStrength: 0.68,
    bloomThreshold: 1.05,
    bloomRadius: 0.56,
  },
  sunset: {
    sunDir: new THREE.Vector3(-0.78, 0.20, 0.59).normalize(),
    sunColor: new THREE.Color('#d85c4a'),
    sunIntensity: 0.52,
    hemiSky: new THREE.Color('#3c3952'),
    hemiGround: new THREE.Color('#0a0b12'),
    hemiIntensity: 0.68,
    fillColor: new THREE.Color('#2b4a62'),
    fillIntensity: 0.32,
    skyTop: new THREE.Color('#080b14'),
    skyMid: new THREE.Color('#181d2c'),
    skyHorizon: new THREE.Color('#1e1828'),
    fogColor: new THREE.Color('#191524'),
    fogDensity: 0.000245,
    cloudTint: new THREE.Color('#332b3d'),
    cloudAlpha: 0.94,
    starsAlpha: 0.0,
    nightFactor: 0.90,
    exposure: 0.86,
    bloomStrength: 0.72,
    bloomThreshold: 1.05,
    bloomRadius: 0.58,
  },
  night: {
    sunDir: new THREE.Vector3(-0.45, 0.50, -0.74).normalize(),
    sunColor: new THREE.Color('#385a7a'),
    sunIntensity: 0.30,
    hemiSky: new THREE.Color('#2b4259'),
    hemiGround: new THREE.Color('#070a0f'),
    hemiIntensity: 0.60,
    fillColor: new THREE.Color('#1f3e58'),
    fillIntensity: 0.30,
    skyTop: new THREE.Color('#050910'),
    skyMid: new THREE.Color('#0d1722'),
    skyHorizon: new THREE.Color('#111b26'),
    fogColor: new THREE.Color('#101a24'),
    fogDensity: 0.000230,
    cloudTint: new THREE.Color('#1d2d3c'),
    cloudAlpha: 0.94,
    starsAlpha: 0.0,
    nightFactor: 1.0,
    exposure: 0.86,
    bloomStrength: 0.72,
    bloomThreshold: 1.05,
    bloomRadius: 0.58,
  },
};

const STYLE_PRESETS: Record<VisualStyle, Record<AtmosphereMode, MoodPreset>> = {
  realistic: PRESETS_REALISTIC,
  solarpunk: PRESETS_SOLARPUNK,
  industrial: PRESETS_INDUSTRIAL,
  cyberpunk: PRESETS_CYBERPUNK,
};

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudTint;
  uniform float uCloudAlpha;
  uniform float uStarsAlpha;
  uniform float uStyleFactor, uIndustrial, uCyberpunk;
  uniform float uTime;
  varying vec3 vWorldDir;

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
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Rayleigh-inspired vertical gradient
    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
    col = mix(col, uTopColor, smoothstep(0.20, 0.85, h));

    // Mie solar/lunar scattering halo (rich golden atmospheric glow on sun side in Solarpunk!)
    float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
    float mieHorizon = pow(sunCos, 3.0) * (1.0 - smoothstep(0.0, 0.48, h)) * 0.42 * uStyleFactor * (1.0 - uStarsAlpha);
    float mieWide = pow(sunCos, 6.0) * mix(0.32, 0.48, uStyleFactor);
    float mieTight = pow(sunCos, 96.0) * 0.65;
    float sunDisc = smoothstep(0.9992, 0.99985, sunCos) * 1.4;
    col += uSunColor * (mieHorizon + mieWide + mieTight + sunDisc) * (1.0 - uStarsAlpha * 0.72);

    // Clouds: wispy realistic cirrus in realistic mode; sunlit sculpted 3D cumulus puffs in Solarpunk mode!
    if (h > 0.015) {
      vec2 uv = dir.xz / (h + 0.18) * 1.4 + vec2(uTime * 0.0035, -uTime * 0.0015);
      float c1 = fbm(uv * 1.6);
      float c2 = fbm(uv * 3.4 - vec2(uTime * 0.002, 0.0));
      float fade = smoothstep(0.015, 0.16, h) * (1.0 - smoothstep(0.62, 0.96, h) * 0.35);

      float wispy = smoothstep(0.46, 0.82, c1 * 0.72 + c2 * 0.28);
      vec3 wispyCol = uCloudTint + uSunColor * mieWide * 0.4;

      if (uStyleFactor > 0.01) {
        vec2 cuv = dir.xz / (h + 0.24) * 1.05 + vec2(uTime * 0.0022, -uTime * 0.001);
        float shapeBase = fbm(cuv * 1.25 + vec2(3.1, 1.4));
        float shapeBillow = fbm(cuv * 2.85 + vec2(shapeBase * 0.65));
        float cumDensity = smoothstep(0.48, 0.74, shapeBase * 0.62 + shapeBillow * 0.38);
        // Self-shadowing towards sun direction for sculpted cumulus volume
        vec2 sunStep = normalize(uSunDir.xz + vec2(0.001)) * 0.14;
        float sunSample = fbm((cuv + sunStep) * 1.25 + vec2(3.1, 1.4)) * 0.62 +
                          fbm((cuv + sunStep) * 2.85 + vec2(shapeBase * 0.65)) * 0.38;
        float selfLit = clamp(0.55 + (shapeBase * 0.62 + shapeBillow * 0.38 - sunSample) * 4.2 + h * 0.35, 0.18, 1.0);
        float silverRim = pow(sunCos, 4.0) * (1.0 - cumDensity * 0.45) * 0.42;
        vec3 cloudShadow = mix(vec3(0.54, 0.63, 0.74), vec3(0.14, 0.20, 0.30), uStarsAlpha);
        vec3 cloudLit = uCloudTint + uSunColor * (0.28 + silverRim) * (1.0 - uStarsAlpha * 0.85);
        vec3 cumCol = mix(cloudShadow, cloudLit, selfLit);
        float cumFade = smoothstep(0.025, 0.13, h) * (1.0 - smoothstep(0.42, 0.78, h));
        float cBlend = mix(wispy * fade, cumDensity * cumFade, uStyleFactor);
        vec3 finalCloudCol = mix(wispyCol, cumCol, uStyleFactor);
        col = mix(col, finalCloudCol, clamp(cBlend * uCloudAlpha, 0.0, 0.94));
      } else {
        col = mix(col, wispyCol, wispy * uCloudAlpha * fade);
      }
    }

    if (uIndustrial > 0.001) {
      vec2 p = dir.xz / (h + 0.07) + vec2(uTime * 0.009, 0.0);
      float n = fbm(p * 1.4 + fbm(p * 0.62)) * 0.72 + fbm(p * 5.0) * 0.28;
      vec3 deck = mix(uMidColor * 0.48, uHorizonColor, smoothstep(0.24, 0.78, n));
      col = mix(col, mix(uHorizonColor, deck, smoothstep(0.0, 0.17, h)), uIndustrial);
    }
    if (uCyberpunk > 0.001) {
      // Heavy turbulent dark storm cloud deck seamlessly grounded into horizon fog (zero dark horizon seam!)
      vec2 cp = dir.xz / (h + 0.11) + vec2(uTime * 0.0055, -uTime * 0.0028);
      float cBase = fbm(cp * 1.15 + fbm(cp * 0.55));
      float cDetail = fbm(cp * 3.8 - vec2(uTime * 0.004, 0.0));
      float billow = smoothstep(0.18, 0.84, cBase * 0.68 + cDetail * 0.32);
      vec3 darkDeck = mix(uTopColor * 0.68, uCloudTint * 1.12, billow);
      float az = atan(dir.z, dir.x);
      float neonBand = exp(-h * 8.5) * smoothstep(0.0, 0.06, h);
      vec3 cyanPollute = vec3(0.04, 0.16, 0.22) * (0.55 + 0.45 * sin(az * 2.0 + 0.6));
      vec3 magPollute = vec3(0.14, 0.03, 0.10) * (0.5 + 0.5 * cos(az * 3.0 - 1.1));
      vec3 ambPollute = vec3(0.12, 0.06, 0.02) * (0.45 + 0.55 * sin(az * 1.5 - 2.0));
      vec3 cloudUnderGlow = (cyanPollute + magPollute + ambPollute) * neonBand * (0.55 + 0.55 * billow);
      vec3 cyberSky = mix(uHorizonColor, darkDeck, smoothstep(0.03, 0.28, h)) + cloudUnderGlow;
      col = mix(col, cyberSky, uCyberpunk);
    }
    // Subtle crisp starfield at night (suppressed under heavy cyberpunk storm deck)
    if (uStarsAlpha > 0.02 && h > 0.08 && uCyberpunk < 0.95) {
      vec2 sp = floor(dir.xz / (dir.y + 0.35) * 190.0);
      float s = hash(sp);
      if (s > 0.994) {
        float twinkle = 0.7 + 0.3 * sin(uTime * 2.4 + s * 90.0);
        col += vec3(0.85, 0.92, 1.0) * ((s - 0.994) / 0.006) * uStarsAlpha * (1.0 - uCyberpunk) * twinkle * smoothstep(0.08, 0.35, h);
      }
    }

    // Warm subtle city-glow band along horizon at night
    if (uStarsAlpha > 0.2) {
      float hBand = exp(-h * 11.0);
      col += vec3(0.32, 0.22, 0.14) * hBand * uStarsAlpha * 0.45;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly fog: THREE.FogExp2;
  public readonly currentState: MoodPreset;

  private readonly base = this.clonePreset(PRESETS_REALISTIC.sunny);
  private readonly cloudColor = new THREE.Color();
  private mode: AtmosphereMode = 'sunny';
  private style: VisualStyle = 'realistic';
  private targetPreset: MoodPreset = PRESETS_REALISTIC.sunny;
  private skyMat: THREE.ShaderMaterial;
  private envMaps: Record<string, THREE.Texture> = {};
  private pmremGenerator: THREE.PMREMGenerator;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly climate: Climate) {
    this.scene = scene;
    this.renderer = renderer;
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.currentState = this.clonePreset(PRESETS_REALISTIC.sunny);

    // Fog
    this.fog = new THREE.FogExp2(this.currentState.fogColor, this.currentState.fogDensity);
    scene.fog = this.fog;

    // Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: this.currentState.skyTop.clone() },
        uMidColor: { value: this.currentState.skyMid.clone() },
        uHorizonColor: { value: this.currentState.skyHorizon.clone() },
        uSunDir: { value: this.currentState.sunDir.clone() },
        uSunColor: { value: this.currentState.sunColor.clone() },
        uCloudTint: { value: this.currentState.cloudTint.clone() },
        uCloudAlpha: { value: this.currentState.cloudAlpha },
        uStarsAlpha: { value: this.currentState.starsAlpha },
        uStyleFactor: { value: 0 }, uIndustrial: { value: 0 }, uCyberpunk: { value: 0 },
        uTime: { value: 0 },
      },
    });
    const skyGeo = new THREE.SphereGeometry(26000, 32, 20);
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    scene.add(this.skyMesh);

    // Primary shadow-casting Directional Sun/Moon Light
    this.sunLight = new THREE.DirectionalLight(this.currentState.sunColor, this.currentState.sunIntensity);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 1400;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 50;
    this.sunLight.shadow.camera.far = 6200;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.65;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Hemisphere sky/ground bounce
    this.hemiLight = new THREE.HemisphereLight(
      this.currentState.hemiSky,
      this.currentState.hemiGround,
      this.currentState.hemiIntensity
    );
    scene.add(this.hemiLight);

    // Soft opposite rim/sky fill light so shaded facades show crisp depth instead of dead black
    this.fillLight = new THREE.DirectionalLight(this.currentState.fillColor, this.currentState.fillIntensity);
    this.fillLight.position.set(-900, 600, -700);
    scene.add(this.fillLight);

    // Pre-bake PMREM IBL for sunny immediately; other style/mode variants baked lazily on switch
    this.applyEnvMap(this.style, 'sunny');
  }

  private clonePreset(p: MoodPreset): MoodPreset {
    return {
      sunDir: p.sunDir.clone(),
      sunColor: p.sunColor.clone(),
      sunIntensity: p.sunIntensity,
      hemiSky: p.hemiSky.clone(),
      hemiGround: p.hemiGround.clone(),
      hemiIntensity: p.hemiIntensity,
      fillColor: p.fillColor.clone(),
      fillIntensity: p.fillIntensity,
      skyTop: p.skyTop.clone(),
      skyMid: p.skyMid.clone(),
      skyHorizon: p.skyHorizon.clone(),
      fogColor: p.fogColor.clone(),
      fogDensity: p.fogDensity,
      cloudTint: p.cloudTint.clone(),
      cloudAlpha: p.cloudAlpha,
      starsAlpha: p.starsAlpha,
      nightFactor: p.nightFactor,
      exposure: p.exposure,
      bloomStrength: p.bloomStrength,
      bloomThreshold: p.bloomThreshold,
      bloomRadius: p.bloomRadius,
    };
  }

  private bakeEnvMap(style: VisualStyle, mode: AtmosphereMode): THREE.Texture {
    const cacheKey = `${style}:${mode}`;
    if (this.envMaps[cacheKey]) return this.envMaps[cacheKey];
    const p = STYLE_PRESETS[style][mode];
    const tmpScene = new THREE.Scene();
    const tmpMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      uniforms: {
        uTopColor: { value: p.skyTop },
        uMidColor: { value: p.skyMid },
        uHorizonColor: { value: p.skyHorizon },
        uSunDir: { value: p.sunDir },
        uSunColor: { value: p.sunColor },
        uCloudTint: { value: p.cloudTint },
        uCloudAlpha: { value: p.cloudAlpha },
        uStarsAlpha: { value: p.starsAlpha },
        uStyleFactor: { value: style === 'solarpunk' ? 1 : 0 }, uIndustrial: { value: Number(style === 'industrial') }, uCyberpunk: { value: Number(style === 'cyberpunk') },
        uTime: { value: 12.0 },
      },
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), tmpMat);
    tmpScene.add(sphere);
    const rt = this.pmremGenerator.fromScene(tmpScene, 0.04);
    tmpMat.dispose();
    sphere.geometry.dispose();
    this.envMaps[cacheKey] = rt.texture;
    return rt.texture;
  }

  private applyEnvMap(style: VisualStyle, mode: AtmosphereMode): void {
    this.scene.environment = this.bakeEnvMap(style, mode);
  }

  public setMode(mode: AtmosphereMode, instant = false): void {
    this.mode = mode;
    this.targetPreset = STYLE_PRESETS[this.style][mode];
    this.applyEnvMap(this.style, mode);
    if (instant) {
      this.blendPreset(this.base, this.targetPreset, 1);
      this.applyClimate();
    }
  }

  public setStyle(style: VisualStyle, instant = false): void {
    this.style = style;
    this.targetPreset = STYLE_PRESETS[style][this.mode];
    this.applyEnvMap(style, this.mode);
    if (instant) {
      this.blendPreset(this.base, this.targetPreset, 1);
      this.applyClimate();
    }
  }

  public getMode(): AtmosphereMode {
    return this.mode;
  }

  public getStyle(): VisualStyle {
    return this.style;
  }

  private blendPreset(c: MoodPreset, t: MoodPreset, k: number): void {
    c.sunDir.lerp(t.sunDir, k).normalize();
    c.sunColor.lerp(t.sunColor, k);
    c.sunIntensity = THREE.MathUtils.lerp(c.sunIntensity, t.sunIntensity, k);
    c.hemiSky.lerp(t.hemiSky, k);
    c.hemiGround.lerp(t.hemiGround, k);
    c.hemiIntensity = THREE.MathUtils.lerp(c.hemiIntensity, t.hemiIntensity, k);
    c.fillColor.lerp(t.fillColor, k);
    c.fillIntensity = THREE.MathUtils.lerp(c.fillIntensity, t.fillIntensity, k);
    c.skyTop.lerp(t.skyTop, k);
    c.skyMid.lerp(t.skyMid, k);
    c.skyHorizon.lerp(t.skyHorizon, k);
    c.fogColor.lerp(t.fogColor, k);
    c.fogDensity = THREE.MathUtils.lerp(c.fogDensity, t.fogDensity, k);
    c.cloudTint.lerp(t.cloudTint, k);
    c.cloudAlpha = THREE.MathUtils.lerp(c.cloudAlpha, t.cloudAlpha, k);
    c.starsAlpha = THREE.MathUtils.lerp(c.starsAlpha, t.starsAlpha, k);
    c.nightFactor = THREE.MathUtils.lerp(c.nightFactor, t.nightFactor, k);
    c.exposure = THREE.MathUtils.lerp(c.exposure, t.exposure, k);
    c.bloomStrength = THREE.MathUtils.lerp(c.bloomStrength, t.bloomStrength, k);
    c.bloomThreshold = THREE.MathUtils.lerp(c.bloomThreshold, t.bloomThreshold, k);
    c.bloomRadius = THREE.MathUtils.lerp(c.bloomRadius, t.bloomRadius, k);
  }

  // Always start from the unmodified time-of-day state. Weather changes can be
  // interrupted or reversed without compounding fog or dimming the next frame.
  private applyClimate(): void {
    const c = this.currentState;
    this.blendPreset(c, this.base, 1);
    const { uSeason, uRain, uSnow, uStyleFactor, uIndustrialFactor, uCyberpunkFactor } = this.climate.uniforms;
    const { x: spring, y: summer, z: autumn, w: winter } = uSeason.value;
    const rain = uRain.value, snow = uSnow.value, cloud = Math.min(1, rain + snow);
    const ind = uIndustrialFactor.value;
    const cyber = uCyberpunkFactor.value;
    const seasonSkyScale = 1.0 - Math.max(ind * 0.80, cyber * 0.92);
    const day = 1 - c.nightFactor;
    c.sunDir.y *= 1 + (summer * 0.36 - autumn * 0.24 - winter * 0.42) * seasonSkyScale;
    c.sunDir.normalize();
    // Spring: soft misty pastel-spring light | Summer: dazzling high-cobalt midday sun | Autumn: golden hour | Winter: crisp silver-blue
    c.sunColor.r *= 1 + (0.05 * summer + 0.08 * autumn) * seasonSkyScale;
    c.sunColor.g *= 1 + (0.04 * spring + 0.03 * summer - 0.14 * autumn) * seasonSkyScale;
    c.sunColor.b *= 1 + (0.05 * spring - 0.04 * summer + 0.14 * winter - 0.34 * autumn) * seasonSkyScale;
    c.sunIntensity *= 1 + (0.18 * summer * (1 - cloud) - 0.06 * spring * (1 - cloud)) * seasonSkyScale;
    c.fogDensity *= 1 + (0.08 * spring - 0.14 * summer - 0.10 * autumn) * seasonSkyScale;

    // Spring dreamy pastel-mist sky
    c.skyMid.lerp(this.cloudColor.setHex(0x88bde0), 0.24 * spring * day * seasonSkyScale);
    c.skyHorizon.lerp(this.cloudColor.setHex(0xd6ebf2), 0.34 * spring * day * seasonSkyScale);
    c.fogColor.lerp(this.cloudColor.setHex(0xcbe2ec), 0.28 * spring * day * seasonSkyScale);

    // Summer vivid deep royal-cobalt zenith & bright crisp cumulus clouds ("盛夏湛蓝晴空")
    c.skyTop.lerp(this.cloudColor.setHex(0x0b3a94), 0.56 * summer * day * seasonSkyScale);
    c.skyMid.lerp(this.cloudColor.setHex(0x2676d6), 0.42 * summer * day * seasonSkyScale);
    c.skyHorizon.lerp(this.cloudColor.setHex(0x96cef2), 0.26 * summer * day * seasonSkyScale);
    c.cloudTint.lerp(this.cloudColor.setHex(0xffffff), 0.45 * summer * day * seasonSkyScale);
    c.cloudAlpha = Math.min(0.92, c.cloudAlpha + 0.16 * summer * day * seasonSkyScale);
    c.hemiGround.lerp(this.cloudColor.setHex(0x224434), 0.36 * summer * day * seasonSkyScale);

    // Autumn warm honey-gold horizon & foliage bounce
    c.skyHorizon.lerp(this.cloudColor.setHex(0xe8c49a), 0.38 * autumn * day * seasonSkyScale);
    c.fogColor.lerp(this.cloudColor.setHex(0xdcb992), 0.34 * autumn * day * seasonSkyScale);
    c.hemiSky.lerp(this.cloudColor.setHex(0xf2d2a8), 0.28 * autumn * day * seasonSkyScale);
    c.hemiGround.lerp(this.cloudColor.setHex(0x6e4e32), 0.46 * autumn * day * seasonSkyScale);
    c.cloudTint.lerp(this.cloudColor.setHex(0xffe4c2), 0.38 * autumn * day * seasonSkyScale);
    c.skyHorizon.lerp(this.cloudColor.setHex(0xdbe8f5), 0.24 * winter * day * seasonSkyScale);

    const sky = this.cloudColor.setRGB(0.16, 0.22, 0.30)
      .multiplyScalar((1 + snow * 1.15) * (1 - 0.92 * c.nightFactor));
    const indOvercast = Math.min(1, cloud + ind * 0.28 * day);
    c.skyMid.lerp(sky, cloud * 0.94 * (1.0 - cyber * 0.72));
    c.skyTop.lerp(sky.multiplyScalar(0.48), cloud * (1.0 - cyber * 0.72));
    sky.multiplyScalar(3.55);
    c.fogColor.lerp(sky, cloud * (0.91 - ind * 0.35) * (1.0 - cyber * 0.75));
    c.skyHorizon.lerp(c.fogColor, cloud * (1.0 - cyber * 0.65));
    c.cloudTint.lerp(sky, cloud * (1.0 - ind * 0.45) * (1.0 - cyber * 0.75));
    c.cloudAlpha += (0.95 - c.cloudAlpha) * cloud;
    c.starsAlpha *= (1 - cloud) * (1 - cyber);
    this.sunLight.color.copy(c.sunColor);
    c.sunColor.multiplyScalar(1 - 0.95 * cloud - ind * 0.42 * day * (1 - cloud)); // subdue overcast industrial solar disc
    c.sunIntensity *= 1 - rain * (0.72 * (1 - cyber * 0.65)) - snow * (0.52 * (1 - cyber * 0.45));
    c.hemiIntensity *= 1 + cloud * (0.34 - ind * 0.14 - cyber * 0.28);
    c.hemiSky.lerp(sky.setHex(0x6e89ac), cloud * c.nightFactor * 0.68 * (1 - cyber * 0.75));
    c.fogDensity += rain * (0.00020 * (1 - ind * 0.35 - cyber * 0.60)) + snow * (0.000235 * (1 - ind * 0.40 - cyber * 0.35));
    c.fogColor.lerp(this.cloudColor.setHex(0x82939f), ind * day * 0.95);
    c.skyHorizon.lerp(c.fogColor, ind);
    c.fogDensity += ind * day * 0.00035;
    c.hemiSky.lerp(this.cloudColor.setHex(0xd4dde6), ind * day * 0.85);
    c.hemiGround.lerp(this.cloudColor.setHex(0x777c82), ind * day * 0.85);
    c.hemiIntensity += ind * day * 0.64;
    const styleEnvBase = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(1.0, 0.90, uStyleFactor.value),
        1.12,
        ind
      ),
      0.44,
      cyber
    );
    this.scene.environmentIntensity = styleEnvBase * (1 - 0.45 * rain * (1 - cyber * 0.75) - 0.24 * snow * (1 - cyber * 0.4)) * (1 - indOvercast * 0.05);
  }

  public update(dt: number, elapsed: number, focusPoint: THREE.Vector3, cameraPos: THREE.Vector3): void {
    this.blendPreset(this.base, this.targetPreset, 1 - Math.exp(-dt * 2.8));
    this.applyClimate();
    const c = this.currentState;

    // Sync lights
    this.sunLight.intensity = c.sunIntensity;
    // Reserve texels for small branches and roof overhangs in close views.
    // Switch in steps so a slow zoom does not resize the shadow map every frame.
    const range = cameraPos.distanceTo(focusPoint);
    const span = range < 250 ? 320 : range < 560 ? 700 : 1400;
    const shadow = this.sunLight.shadow;
    if (shadow.camera.right !== span) {
      Object.assign(shadow.camera, { left: -span, right: span, bottom: -span, top: span });
      shadow.camera.updateProjectionMatrix();
      shadow.bias = -0.00045 * span / 1400;
      shadow.normalBias = 0.65 * span / 1400;
    }
    const snap = span / 128;
    const fx = Math.round(focusPoint.x / snap) * snap;
    const fz = Math.round(focusPoint.z / snap) * snap;
    this.sunLight.target.position.set(fx, focusPoint.y, fz);
    this.sunLight.position.set(
      fx + c.sunDir.x * 2200,
      focusPoint.y + c.sunDir.y * 2200,
      fz + c.sunDir.z * 2200
    );

    this.hemiLight.color.copy(c.hemiSky);
    this.hemiLight.groundColor.copy(c.hemiGround);
    this.hemiLight.intensity = c.hemiIntensity;

    this.fillLight.color.copy(c.fillColor);
    this.fillLight.intensity = c.fillIntensity;

    // Height-attenuated fog density (higher aerial camera sees clearer across Wuhan's lakes & rivers!)
    const altScale = THREE.MathUtils.clamp(1.0 - (cameraPos.y - 120) / 3600, 0.58, 1.0);
    this.fog.color.copy(c.fogColor);
    // Preserve the distant opposite bank in wide city panoramas.
    const wide = THREE.MathUtils.smoothstep(range, 500, 3300);
    const cyberF = this.climate.uniforms.uCyberpunkFactor.value;
    this.fog.density = c.fogDensity * altScale * (1 - 0.58 * wide * this.climate.uniforms.uIndustrialFactor.value - 0.28 * wide * cyberF);

    // SkyDome follows camera
    this.skyMesh.position.copy(cameraPos);
    const u = this.skyMat.uniforms;
    u.uTopColor.value.copy(c.skyTop);
    u.uMidColor.value.copy(c.skyMid);
    u.uHorizonColor.value.copy(c.skyHorizon);
    u.uSunDir.value.copy(c.sunDir);
    u.uSunColor.value.copy(c.sunColor);
    u.uCloudTint.value.copy(c.cloudTint);
    u.uCloudAlpha.value = c.cloudAlpha;
    u.uStarsAlpha.value = c.starsAlpha;
    u.uIndustrial.value = this.climate.uniforms.uIndustrialFactor.value;
    u.uCyberpunk.value = cyberF;
    u.uStyleFactor.value = this.climate.uniforms.uStyleFactor.value;
    u.uTime.value = elapsed;

    this.renderer.toneMappingExposure = c.exposure;
  }

  public dispose(): void {
    for (const tex of Object.values(this.envMaps)) {
      tex.dispose();
    }
    this.envMaps = {};
    this.pmremGenerator.dispose();
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
  }
}
