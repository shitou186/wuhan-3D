import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AtmosphereMode, GlobalDemData, Map2DData, Season, ViewpointMeta, VisualStyle, Weather, WuhanManifest } from '../types/wuhan';
import { AtmosphereSystem } from './AtmosphereSystem';
import { BridgeAndLakeStructureBuilder } from './BridgeBuilder';
import { CameraController } from './CameraController';
import { ChunkManager } from './ChunkManager';
import { Climate } from './Climate';
import { CyberpunkHoloSystem, JIANGHAN_SHOWCASE_CENTER } from './CyberpunkHoloSystem';
import { CyberpunkJianghanStreet, JIANGHAN_STREET_Y } from './CyberpunkJianghanStreet';
import { CyberpunkTrafficSystem } from './CyberpunkTrafficSystem';
import { EcoRailSystem } from './EcoRailSystem';
import { IndustrialEffectsSystem } from './IndustrialEffectsSystem';
import { IndustrialNetwork } from './IndustrialNetwork';
import { QingshanPort, portViews } from './QingshanPort';
import { IndustrialInfraSystem } from './IndustrialInfraSystem';
import { IndustrialTrafficSystem } from './IndustrialTrafficSystem';
import { Precipitation } from './Precipitation';
import { SurfaceWeather } from './SurfaceWeather';
import { FerrySystem } from './FerrySystem';
import { LandmarkManager } from './landmarks/LandmarkManager';
import { MaterialLibrary } from './MaterialLibrary';
import { SolarpunkOpticsValley } from './SolarpunkOpticsValley';
import { StylizedFoliageSystem } from './StylizedFoliageSystem';
import { VegetationLibrary } from './VegetationBuilder';
import { VerticalForestSystem } from './VerticalForestSystem';
import { VolumetricLightShafts } from './VolumetricLightShafts';
import { WaterMaterialController } from './WaterShader';
import { installContactShadows, WaterReflection } from './IndustrialLighting';
import { WindTurbineSystem } from './WindTurbineSystem';

/** Unified sRGB Style Color Grading + Industrial FilmGrain & Cyberpunk Teal-Magenta/Chromatic Aberration pass. */
const StyleColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStyleFactor: { value: 0 },
    uIndustrialFactor: { value: 0 },
    uCyberpunkFactor: { value: 0 },
    uNightFactor: { value: 0 },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStyleFactor;
    uniform float uIndustrialFactor;
    uniform float uCyberpunkFactor;
    uniform float uNightFactor;
    uniform float uTime;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float grainHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      if (uStyleFactor > 0.001) {
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float dayWeight = 1.0 - uNightFactor * 0.82;

        // 1) Crisp photographic micro-contrast (deep architectural shadows + bright sunlit whites)
        vec3 sCurve = mix(col, col * col * (3.0 - 2.0 * col), 0.16 * dayWeight);

        // 2) Warm golden highlights & subtle cool shadow balance (Reference Image 1 & 2 grade)
        float hiMask = smoothstep(0.46, 0.96, lum) * dayWeight;
        float shMask = (1.0 - smoothstep(0.08, 0.42, lum)) * dayWeight;
        vec3 graded = mix(sCurve, sCurve * vec3(1.045, 1.012, 0.935) + vec3(0.014, 0.008, -0.006), hiMask * 0.58);
        graded = mix(graded, graded * vec3(0.95, 0.99, 1.04), shMask * 0.32);

        // 3) Rich deep botanical greens (saturate slightly without brightening into pastel lime)
        float greenMask = smoothstep(0.012, 0.085, col.g - max(col.r, col.b)) * (1.0 - uNightFactor * 0.55);
        vec3 lumaVec = vec3(dot(graded, vec3(0.2126, 0.7152, 0.0722)));
        graded = mix(lumaVec, graded, 1.0 + (0.14 * greenMask + 0.04 * dayWeight));
        graded *= mix(1.0, 0.92, greenMask * smoothstep(0.48, 0.85, lum) * dayWeight);

        graded = clamp(graded, 0.0, 1.0);
        col = mix(col, graded, uStyleFactor);
      }

      if (uIndustrialFactor > 0.001) {
        // Documentary cold-steel color grading while preserving red aviation strobes & hazard yellow accents
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float redBeacon = smoothstep(0.22, 0.45, col.r - max(col.g, col.b));
        float hazardYellow = smoothstep(0.18, 0.36, col.r - col.b) * smoothstep(0.12, 0.28, col.g - col.b);
        float accentKeep = clamp(max(redBeacon, hazardYellow), 0.0, 1.0);

        vec3 desat = mix(vec3(lum), col, mix(0.48, 0.96, accentKeep));
        vec3 coldTint = mix(vec3(0.88, 0.96, 1.06), vec3(0.96, 1.01, 1.06), smoothstep(0.25, 0.85, lum));
        vec3 graded = desat * mix(coldTint, vec3(1.0), 0.65 + 0.35 * accentKeep) + 0.026 * (1.0 - lum);
        graded = mix(graded, smoothstep(0.02, 0.98, graded), 0.22);

        // Subtle documentary FilmGrain (high-frequency pixel noise)
        vec2 grainCoord = floor(vUv * uResolution) + vec2(fract(uTime * 19.7) * 251.0, fract(uTime * 31.3) * 193.0);
        float grain = (grainHash(grainCoord) - 0.5) * 0.032;
        graded += grain * (0.65 + 0.35 * (1.0 - lum));

        // Gentle photographic edge vignette (coordinated with CSS .vignette-overlay)
        vec2 dv = vUv - 0.5;
        float vig = 1.0 - smoothstep(0.24, 0.78, dot(dv, dv)) * 0.22;
        graded = clamp(graded * vig, 0.0, 1.0);
        col = mix(col, graded, uIndustrialFactor);
      }

      if (uCyberpunkFactor > 0.001) {
        // Subtle radial Chromatic Aberration (zero shift at screen center, faint split near corners)
        vec2 dvC = vUv - 0.5;
        float r2 = dot(dvC, dvC);
        vec2 caOff = dvC * (0.0028 * r2 * uCyberpunkFactor);
        vec3 caCol = vec3(
          texture2D(tDiffuse, clamp(vUv + caOff, 0.0, 1.0)).r,
          col.g,
          texture2D(tDiffuse, clamp(vUv - caOff, 0.0, 1.0)).b
        );

        // Teal-Cyan shadow split & Warm Amber / Neon Magenta highlight filmic curve
        float lumC = dot(caCol, vec3(0.2126, 0.7152, 0.0722));
        float shMaskC = 1.0 - smoothstep(0.06, 0.44, lumC);
        float hiMaskC = smoothstep(0.45, 0.94, lumC);
        vec3 cp = mix(caCol, caCol * caCol * (3.0 - 2.0 * caCol), 0.14);
        cp = mix(cp, cp * vec3(0.84, 1.04, 1.14) + vec3(0.0, 0.008, 0.014), shMaskC * 0.52);
        cp = mix(cp, cp * vec3(1.06, 0.98, 1.04), hiMaskC * 0.36);

        // Slight vibrance boost for cyberpunk neon accents while keeping wet dark concrete grounded
        float maxC = max(cp.r, max(cp.g, cp.b));
        float minC = min(cp.r, min(cp.g, cp.b));
        float sat = maxC - minC;
        cp = mix(vec3(dot(cp, vec3(0.2126, 0.7152, 0.0722))), cp, 1.0 + 0.18 * (1.0 - sat));

        // Gentle filmic edge vignette (coordinated with CSS .style-cyberpunk .vignette-overlay)
        float vigC = 1.0 - smoothstep(0.22, 0.76, r2) * 0.24;
        cp = clamp(cp * vigC, 0.0, 1.0);
        col = mix(col, cp, uCyberpunkFactor);
      }
      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export interface TelemetrySnapshot {
  altM: number;
  headingDeg: number;
  fps: number;
  drawCalls: number;
  loadedChunks: number;
}

export class SceneEngine {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  private readonly colorGradePass = new ShaderPass(StyleColorGradingShader);
  private readonly fxaa = new ShaderPass(FXAAShader);
  public readonly bloomPass: UnrealBloomPass;
  public readonly climate = new Climate();
  private readonly precipitation = new Precipitation(this.climate);
  public readonly atmosphere: AtmosphereSystem;
  public readonly materials: MaterialLibrary;
  public readonly waterCtrl: WaterMaterialController;
  public readonly vegLib: VegetationLibrary;
  public readonly foliage: StylizedFoliageSystem;
  public readonly verticalForest: VerticalForestSystem;
  public readonly windTurbines: WindTurbineSystem;
  public readonly lightShafts: VolumetricLightShafts;
  public readonly ecoRail: EcoRailSystem;
  public readonly opticsValleyShowcase: SolarpunkOpticsValley;
  private readonly port: QingshanPort;
  private network?: IndustrialNetwork;
  private readonly makeNetwork: () => IndustrialNetwork;
  private readonly reflection = new WaterReflection();
  private readonly contactShadows: ShaderPass;
  private readonly portViews: ViewpointMeta[];
  public readonly industrialInfra: IndustrialInfraSystem;
  public readonly industrialEffects: IndustrialEffectsSystem;
  public readonly industrialTraffic: IndustrialTrafficSystem;
  public readonly cyberpunkHolo: CyberpunkHoloSystem;
  public readonly cyberpunkTraffic: CyberpunkTrafficSystem;
  public readonly cyberpunkStreet: CyberpunkJianghanStreet;
  private readonly cyberViews: ViewpointMeta[];
  public readonly chunks: ChunkManager;
  public readonly landmarks: LandmarkManager;
  public readonly bridges: BridgeAndLakeStructureBuilder;
  public readonly ferries: FerrySystem;
  public readonly cameraCtrl: CameraController;
  public readonly manifest: WuhanManifest;
  public readonly map2d: Map2DData;

  private clock = new THREE.Clock();
  private elapsed = 0;
  private rafId = 0;
  private frameCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private paused = false;
  private onTelemetry?: (t: TelemetrySnapshot) => void;

  constructor(
    container: HTMLElement,
    manifest: WuhanManifest,
    dem: GlobalDemData,
    map2d: Map2DData
  ) {
    this.manifest = manifest;
    this.map2d = map2d;

    // WebGL2 Renderer with ACESFilmicToneMapping & PCFSoftShadowMap
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Camera (large far plane 36km so distant Wuhan mountains & skyline never clip)
    this.camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / Math.max(1, container.clientHeight),
      2.0,
      36000
    );

    // Post-processing: RenderPass + refined UnrealBloomPass + OutputPass
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.contactShadows = installContactShadows(this.composer, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(container.clientWidth, container.clientHeight),
      0.12,
      0.35,
      0.92
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.colorGradePass.enabled = false;
    this.composer.addPass(this.colorGradePass);
    // The composer's offscreen buffers bypass the default canvas antialiasing.
    this.composer.addPass(this.fxaa);
    this.updateFxaa();

    // Core world subsystems
    this.scene.add(this.precipitation.root);
    const surfaces = new SurfaceWeather(this.climate);
    this.atmosphere = new AtmosphereSystem(this.scene, this.renderer, this.climate);
    this.materials = new MaterialLibrary(surfaces, manifest.custom_facades || []);
    this.waterCtrl = new WaterMaterialController(this.climate);
    this.vegLib = new VegetationLibrary(surfaces);
    this.scene.add(this.vegLib.root);

    this.foliage = new StylizedFoliageSystem(manifest, surfaces);
    this.scene.add(this.foliage.root);

    // Solarpunk opt-in subsystems (hidden with 0 Draw Calls in other modes)
    this.verticalForest = new VerticalForestSystem(surfaces);
    this.scene.add(this.verticalForest.root);
    this.windTurbines = new WindTurbineSystem(surfaces);
    this.scene.add(this.windTurbines.root);
    this.lightShafts = new VolumetricLightShafts();
    this.scene.add(this.lightShafts.root);
    this.ecoRail = new EcoRailSystem(manifest, dem, surfaces, this.verticalForest.foliageAtlas);
    this.scene.add(this.ecoRail.root);
    this.opticsValleyShowcase = new SolarpunkOpticsValley(
      surfaces,
      this.verticalForest.foliageAtlas,
      this.waterCtrl,
      this.windTurbines
    );
    this.scene.add(this.opticsValleyShowcase.root);

    // Register 2 curated Optics Valley Solarpunk Showcase viewpoints (Reference Image 1 & Image 2 framing)
    const registerVp = (vp: ViewpointMeta) => {
      if (!this.manifest.viewpoints.some((v) => v.id === vp.id)) {
        this.manifest.viewpoints.push(vp);
      }
    };
    const { origin_lon, origin_lat, meters_per_deg_lon, meters_per_deg_lat } = manifest.enu;
    const toLonLat = (x: number, z: number): [number, number] => [
      origin_lon + x / meters_per_deg_lon,
      origin_lat - z / meters_per_deg_lat,
    ];
    const [spCamLon, spCamLat] = toLonLat(9774, 5746);
    const [spTgtLon, spTgtLat] = toLonLat(10008, 5466);
    registerVp({
      id: 'solarpunk_panorama',
      name: '光谷生态样板全景',
      district: '光谷新城',
      subdistrict: '光谷科创走廊 · 太阳朋克示范区',
      description: '俯瞰光谷生态未来地标群：流线扭转生态主塔、层叠悬挑垂直森林塔楼、跨空绿化连廊、光伏顶棚轻轨与阶梯水渠交织成景。',
      camera_lon: spCamLon,
      camera_lat: spCamLat,
      camera_alt: 156,
      target_lon: spTgtLon,
      target_lat: spTgtLat,
      target_alt: 76,
      camera_xyz: [9774, 156, 5746],
      target_xyz: [10008, 76, 5466],
    });
    const [skCamLon, skCamLat] = toLonLat(9976, 5560);
    const [skTgtLon, skTgtLat] = toLonLat(10008, 5466);
    registerVp({
      id: 'solarpunk_skywalk',
      name: '光谷生态连廊街景',
      district: '光谷新城',
      subdistrict: '光谷科创走廊 · 亲水步道与空中连廊',
      description: '漫步阶梯水渠与弧形木栏立体步道，仰望光伏高架生态轻轨与层叠绿瀑空中连廊在金色阳光下穿行。',
      camera_lon: skCamLon,
      camera_lat: skCamLat,
      camera_alt: 52,
      target_lon: skTgtLon,
      target_lat: skTgtLat,
      target_alt: 64,
      camera_xyz: [9976, 52, 5560],
      target_xyz: [10008, 64, 5466],
    });

    // Industrial opt-in subsystems (hidden with 0 Draw Calls in realistic & solarpunk modes)
    this.industrialInfra = new IndustrialInfraSystem(manifest, dem, surfaces);
    this.scene.add(this.industrialInfra.root);
    this.industrialEffects = new IndustrialEffectsSystem(manifest);
    this.scene.add(this.industrialEffects.root);
    this.industrialTraffic = new IndustrialTrafficSystem(manifest, dem, surfaces);
    this.scene.add(this.industrialTraffic.root);

    this.makeNetwork = () => new IndustrialNetwork(map2d,manifest,dem,surfaces);
    this.portViews = portViews(manifest.enu);
    this.port = new QingshanPort(this.industrialInfra, surfaces);
    this.industrialInfra.root.add(this.port.root);
    this.industrialEffects.addStaticAnchors(
      this.industrialInfra.staticBeacons,
      this.industrialInfra.staticVents,
      this.industrialInfra.staticSearchlights
    );
    this.industrialEffects.addStaticAnchors(
      this.industrialTraffic.craneBeacons,
      [],
      this.industrialTraffic.craneSearchlights
    );
    this.industrialInfra.onDynamicAnchorsChanged = () => {
      this.industrialEffects.setDynamicAnchors(
        this.industrialInfra.dynamicBeacons,
        this.industrialInfra.dynamicVents
      );
    };

    // Cyberpunk 2077 opt-in subsystems (hidden with 0 Draw Calls in realistic / solarpunk / industrial modes)
    this.cyberpunkHolo = new CyberpunkHoloSystem(manifest);
    this.scene.add(this.cyberpunkHolo.root);
    this.cyberpunkTraffic = new CyberpunkTrafficSystem(manifest, map2d, dem, surfaces);
    this.scene.add(this.cyberpunkTraffic.root);
    this.cyberpunkStreet = new CyberpunkJianghanStreet(this.cyberpunkHolo.neonAtlas, surfaces);
    this.scene.add(this.cyberpunkStreet.root);

    const [cpPanCamLon, cpPanCamLat] = toLonLat(240, -4480);
    const [cpPanTgtLon, cpPanTgtLat] = toLonLat(1380, -3840);
    const [cpAlleyCamLon, cpAlleyCamLat] = toLonLat(JIANGHAN_SHOWCASE_CENTER[0] - 0.5, JIANGHAN_SHOWCASE_CENTER[1] + 33.5);
    const [cpAlleyTgtLon, cpAlleyTgtLat] = toLonLat(JIANGHAN_SHOWCASE_CENTER[0] + 0.5, JIANGHAN_SHOWCASE_CENTER[1] - 18.0);
    this.cyberViews = [
      {
        id: 'cyberpunk_panorama',
        name: '两江赛博巨构',
        district: '两江四岸',
        subdistrict: '夜之江城 · 暗雨高架与巨构霓虹全景',
        description: '俯瞰雨夜长江与多层盘旋光流高架，遥望霓虹巨构绿地中心、浮空全息锦鲤与巡航浮空车刺入阴云。',
        camera_lon: cpPanCamLon,
        camera_lat: cpPanCamLat,
        camera_alt: 168,
        target_lon: cpPanTgtLon,
        target_lat: cpPanTgtLat,
        target_alt: 118,
        camera_xyz: [240, 168, -4480],
        target_xyz: [1380, 118, -3840],
      },
      {
        id: 'cyberpunk_jianghan_alley',
        name: '江汉暗雨街',
        district: '汉口风貌',
        subdistrict: '江汉路步行街 · 赛博雨夜峡谷街景',
        description: '步入霓虹密集的雨夜江汉路，潮湿积水路面倒映粉青招牌与复古跑车，仰望多层玻璃连廊、高架桥与低空悬停巡逻浮空车。',
        camera_lon: cpAlleyCamLon,
        camera_lat: cpAlleyCamLat,
        camera_alt: JIANGHAN_STREET_Y + 2.9,
        target_lon: cpAlleyTgtLon,
        target_lat: cpAlleyTgtLat,
        target_alt: JIANGHAN_STREET_Y + 8.4,
        camera_xyz: [JIANGHAN_SHOWCASE_CENTER[0] - 0.5, JIANGHAN_STREET_Y + 2.9, JIANGHAN_SHOWCASE_CENTER[1] + 33.5],
        target_xyz: [JIANGHAN_SHOWCASE_CENTER[0] + 0.5, JIANGHAN_STREET_Y + 8.4, JIANGHAN_SHOWCASE_CENTER[1] - 18.0],
      },
    ];

    this.chunks = new ChunkManager(
      manifest,
      this.materials,
      this.vegLib,
      this.foliage,
      this.verticalForest,
      this.windTurbines,
      this.industrialInfra,
      this.cyberpunkHolo,
      this.waterCtrl,
      surfaces
    );
    this.scene.add(this.chunks.root);

    this.landmarks = new LandmarkManager(manifest.hero_landmarks, this.materials);
    this.scene.add(this.landmarks.root);

    this.bridges = new BridgeAndLakeStructureBuilder();
    const bridgeGroup = this.bridges.buildAll(
      manifest.hero_landmarks,
      manifest.tier1_bridges,
      manifest.causeway_arch_bridges,
      manifest.island_pavilions,
      this.materials
    );
    this.scene.add(bridgeGroup);

    this.ferries = new FerrySystem(manifest.ferry_routes);
    this.scene.add(this.ferries.root);

    this.cameraCtrl = new CameraController(
      this.camera,
      this.renderer.domElement,
      dem,
      manifest.enu.bbox_xz
    );

    // Start at curated #1 viewpoint: Two Rivers Panorama (两江全景)
    if (manifest.viewpoints.length > 0) {
      this.cameraCtrl.flyToViewpoint(manifest.viewpoints[0], true);
    }

    window.addEventListener('resize', () => this.onResize(container));
  }

  public setTelemetryHandler(cb: (t: TelemetrySnapshot) => void): void {
    this.onTelemetry = cb;
  }

  public setMood(mode: AtmosphereMode, instant = false): void {
    this.atmosphere.setMode(mode, instant);
    if (instant) {
      const f = this.atmosphere.currentState.nightFactor;
      this.materials.setNightFactor(f);
      this.landmarks.setNightFactor(f);
      this.bridges.setNightFactor(f);
      this.ferries.setNightFactor(f);
      this.ecoRail.setNightFactor(f);
      this.opticsValleyShowcase.setNightFactor(f);
    }
  }

  public setWeather(weather: Weather, instant = false): void {
    this.climate.setWeather(weather, instant);
  }

  public setSeason(season: Season, instant = false): void {
    this.climate.setSeason(season, instant);
  }

  public setStyle(style: VisualStyle, instant = false): void {
    this.climate.setStyle(style, instant);
    this.atmosphere.setStyle(style, instant);
    this.materials.setStyle(style);
    this.landmarks.setStyle(style);
    this.bridges.setStyle(style);
    this.ferries.setStyle(style);
    const isEco = style === 'solarpunk';
    const isInd = style === 'industrial';
    const isCyber = style === 'cyberpunk';
    this.cameraCtrl.industrial = isInd;
    this.cameraCtrl.cyberpunk = isCyber;
    this.verticalForest.setActive(isEco);
    this.windTurbines.setActive(isEco);
    this.ecoRail.setActive(isEco);
    this.opticsValleyShowcase.setActive(isEco);
    this.chunks.setStyle(style);
    if (isInd && !this.network) {
      this.network=this.makeNetwork();
      this.industrialInfra.root.add(this.network.root);
    }
    this.industrialInfra.setActive(isInd);
    this.industrialEffects.setActive(isInd);
    this.industrialTraffic.setActive(isInd);
    this.cyberpunkHolo.setActive(isCyber);
    this.cyberpunkTraffic.setActive(isCyber);
    this.cyberpunkStreet.setActive(isCyber);
    if (instant) {
      const sf = this.climate.uniforms.uStyleFactor.value;
      const indF = this.climate.uniforms.uIndustrialFactor.value;
      const cyberF = this.climate.uniforms.uCyberpunkFactor.value;
      const s = this.atmosphere.currentState;
      this.chunks.syncStyle(sf, indF, cyberF);
      this.materials.setNightFactor(s.nightFactor);
      this.landmarks.setNightFactor(s.nightFactor);
      this.bridges.setNightFactor(s.nightFactor);
      this.ferries.setNightFactor(s.nightFactor);
      this.materials.update(this.elapsed);
      this.industrialEffects.update(this.elapsed, this.camera.position, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      this.industrialTraffic.update(0, this.camera.position, s.nightFactor, indF);
      this.cyberpunkHolo.update(this.elapsed, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      this.cyberpunkTraffic.update(0, cyberF, this.renderer.getPixelRatio());
      this.cyberpunkStreet.update(this.elapsed, this.camera.position, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      this.syncCameraFov(cyberF);
      this.colorGradePass.uniforms.uStyleFactor.value = sf;
      this.colorGradePass.uniforms.uIndustrialFactor.value = indF;
      this.colorGradePass.uniforms.uCyberpunkFactor.value = cyberF;
      this.colorGradePass.uniforms.uNightFactor.value = s.nightFactor;
      this.colorGradePass.uniforms.uTime.value = this.elapsed;
      this.colorGradePass.enabled = sf > 0.002 || indF > 0.002 || cyberF > 0.002;
      this.bloomPass.strength = s.bloomStrength;
      this.bloomPass.threshold = s.bloomThreshold;
      this.bloomPass.radius = s.bloomRadius;
    }
  }

  public getMood(): AtmosphereMode {
    return this.atmosphere.getMode();
  }

  public getStyle(): VisualStyle {
    return this.climate.style;
  }

  private syncCameraFov(cyberF: number): void {
    const targetFov = 46 + cyberF * 8; // 46° default -> 54° wide-angle megastructure lens in Cyberpunk
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public flyToViewpointById(id: string, instant = false): ViewpointMeta | null {
    const vp =
      this.manifest.viewpoints.find((v) => v.id === id) ||
      (this.getStyle() === 'industrial' && this.portViews.find((v) => v.id === id)) ||
      (this.getStyle() === 'cyberpunk' && this.cyberViews.find((v) => v.id === id)) ||
      null;
    if (vp) this.cameraCtrl.flyToViewpoint(vp, instant);
    return vp;
  }

  public setPaused(p: boolean): void {
    this.paused = p;
  }

  public start(): void {
    this.clock.start();
    const tick = () => {
      this.rafId = requestAnimationFrame(tick);
      if (this.paused) {
        this.clock.getDelta();
        return;
      }
      const frameSeconds = this.clock.getDelta();
      const dt = Math.min(frameSeconds, 0.08);
      this.elapsed += dt;

      this.cameraCtrl.update(dt);
      this.climate.update(frameSeconds, this.elapsed);
      this.atmosphere.update(dt, this.elapsed, this.cameraCtrl.target, this.camera.position);

      const s = this.atmosphere.currentState;
      const styleF = this.climate.uniforms.uStyleFactor.value;
      const indF = this.climate.uniforms.uIndustrialFactor.value;
      const cyberF = this.climate.uniforms.uCyberpunkFactor.value;
      this.syncCameraFov(cyberF);
      this.materials.setNightFactor(s.nightFactor);
      this.materials.update(this.elapsed);
      this.landmarks.setNightFactor(s.nightFactor);
      this.bridges.setNightFactor(s.nightFactor);
      this.ferries.setNightFactor(s.nightFactor);
      this.ecoRail.setNightFactor(s.nightFactor);
      this.opticsValleyShowcase.setNightFactor(s.nightFactor);

      this.waterCtrl.update(this.elapsed, this.atmosphere);
      this.vegLib.update(this.atmosphere, this.camera.position.y);
      this.foliage.update(this.elapsed, this.camera.position, this.atmosphere);
      this.verticalForest.update(this.elapsed);
      this.windTurbines.update(dt, this.climate.uniforms.uRain.value);
      this.lightShafts.update(this.elapsed, this.camera.position, this.atmosphere, this.climate);
      this.opticsValleyShowcase.update(this.elapsed);
      if(this.industrialInfra.root.visible) {
        this.network?.update(this.camera,this.cameraCtrl.target,this.industrialEffects);
      }
      this.industrialEffects.update(this.elapsed, this.camera.position, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      if (this.industrialInfra.root.visible) this.port.update(this.elapsed);
      this.industrialTraffic.update(dt, this.camera.position, s.nightFactor, indF);
      this.cyberpunkHolo.update(this.elapsed, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      this.cyberpunkTraffic.update(dt, cyberF, this.renderer.getPixelRatio());
      this.cyberpunkStreet.update(this.elapsed, this.camera.position, this.atmosphere, this.climate, this.renderer.getPixelRatio());
      this.landmarks.updateShadows(this.cameraCtrl.target);
      this.precipitation.update(s.nightFactor, this.renderer.getPixelRatio());
      this.ferries.update(dt, this.elapsed);
      this.ecoRail.update(dt);
      this.chunks.syncStyle(styleF, indF, cyberF);
      this.chunks.update(this.camera, this.cameraCtrl.target);

      // Sync bloom & unified style color grading pass parameters with active mood/style
      this.bloomPass.strength = s.bloomStrength;
      this.bloomPass.threshold = s.bloomThreshold;
      this.bloomPass.radius = s.bloomRadius;
      this.colorGradePass.uniforms.uStyleFactor.value = styleF;
      this.colorGradePass.uniforms.uIndustrialFactor.value = indF;
      this.colorGradePass.uniforms.uCyberpunkFactor.value = cyberF;
      this.colorGradePass.uniforms.uNightFactor.value = s.nightFactor;
      this.colorGradePass.uniforms.uTime.value = this.elapsed;
      this.colorGradePass.enabled = styleF > 0.002 || indF > 0.002 || cyberF > 0.002;

      this.renderer.info.reset();
      const postFxAmt = Math.max(indF, cyberF * 0.65);
      this.contactShadows.enabled = postFxAmt > 0.002;
      if (this.contactShadows.enabled) {
        this.contactShadows.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
        this.contactShadows.uniforms.amount.value = postFxAmt;
        const useStreetMirror = cyberF > 0.5 && this.cyberpunkStreet.isCameraInsideStreet(this.camera.position);
        const activeMirrorMat = useStreetMirror ? this.cyberpunkStreet.streetMirrorMat : this.waterCtrl.material;
        const inactiveMirrorMat = useStreetMirror ? this.waterCtrl.material : this.cyberpunkStreet.streetMirrorMat;
        const mirrorLevel = useStreetMirror
          ? JIANGHAN_STREET_Y + 0.02
          : this.chunks.reflectionLevel(this.camera);
        // Prevent WebGL framebuffer feedback loop: unbind & hide the inactive mirror shader during reflection render
        inactiveMirrorMat.uniforms.uMirror.value = null;
        inactiveMirrorMat.uniforms.uMirrorLevel.value = -100;
        const prevInactiveVis = inactiveMirrorMat.visible;
        inactiveMirrorMat.visible = false;
        try {
          this.reflection.render(
            this.renderer,
            this.scene,
            this.camera,
            activeMirrorMat,
            this.precipitation.root,
            mirrorLevel
          );
        } finally {
          inactiveMirrorMat.visible = prevInactiveVis;
        }
      } else {
        this.waterCtrl.material.uniforms.uMirror.value = null;
        this.waterCtrl.material.uniforms.uMirrorLevel.value = -100;
        this.cyberpunkStreet.streetMirrorMat.uniforms.uMirror.value = null;
        this.cyberpunkStreet.streetMirrorMat.uniforms.uMirrorLevel.value = -100;
      }
      this.composer.render();

      // Update lightweight telemetry every frame so HUD stays 100% crisp even under software WebGL
      this.frameCounter++;
      this.fpsAccum += frameSeconds;
      if (this.fpsAccum >= 0.25) {
        this.currentFps = Math.round(this.frameCounter / this.fpsAccum);
        this.frameCounter = 0;
        this.fpsAccum = 0;
      }
      this.onTelemetry?.({
        altM: this.cameraCtrl.getAltitudeM(),
        headingDeg: Math.round(this.cameraCtrl.getHeadingDeg()),
        fps: this.currentFps,
        drawCalls: this.renderer.info.render.calls,
        loadedChunks: this.chunks.getLoadedCount(),
      });
    };
    tick();
  }

  public getStats(): TelemetrySnapshot & { pendingChunks: number; ready: boolean } {
    return {
      altM: this.cameraCtrl.getAltitudeM(),
      headingDeg: Math.round(this.cameraCtrl.getHeadingDeg()),
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      loadedChunks: this.chunks.getLoadedCount(),
      pendingChunks: this.chunks.getPendingCount(),
      ready: this.chunks.isAreaReady(this.cameraCtrl.target, 2800),
    };
  }

  private updateFxaa(): void {
    const { width, height } = this.renderer.domElement;
    this.fxaa.uniforms.resolution.value.set(1 / width, 1 / height);
    this.colorGradePass.uniforms.uResolution.value.set(width, height);
  }

  private onResize(container: HTMLElement): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.updateFxaa();
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.precipitation.dispose();
    this.vegLib.dispose();
    this.foliage.dispose();
    this.verticalForest.dispose();
    this.windTurbines.dispose();
    this.lightShafts.dispose();
    this.ecoRail.dispose();
    this.opticsValleyShowcase.dispose();
    this.reflection.dispose();
    this.contactShadows.dispose();
    this.composer.dispose();
    this.network?.dispose();
    this.port.dispose();
    this.industrialInfra.dispose();
    this.industrialEffects.dispose();
    this.industrialTraffic.dispose();
    this.cyberpunkHolo.dispose();
    this.cyberpunkTraffic.dispose();
    this.cyberpunkStreet.dispose();
    this.materials.dispose();
    this.atmosphere.dispose();
    this.colorGradePass.dispose();
    this.fxaa.dispose();
    this.renderer.dispose();
  }
}
