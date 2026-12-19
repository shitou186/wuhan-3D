export type AtmosphereMode = 'sunny' | 'sunset' | 'night';
export type Weather = 'clear' | 'rain' | 'snow';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export type VisualStyle = 'realistic' | 'solarpunk' | 'industrial' | 'cyberpunk';

export interface ChunkMeta {
  roadMask?: string;
  cx: number;
  cz: number;
  file: string;
  texture: string;
  has_water: boolean;
  bldg_count: number;
  tree_count: number;
  min_elev: number;
  max_elev: number;
}

export interface ChunkData {
  cx: number;
  cz: number;
  bounds: [number, number, number, number];
  grid_n: number;
  texture: string;
  elev: number[];
  wmask: number[];
  shore_d: number[];
  water_bodies: number[];
  /** [cx_rel, cz_rel, base_y, plinth_y, height, tier, mat, roof, color_seed, lit_seed, flat_ring[]] */
  buildings: [number, number, number, number, number, number, number, number, number, number, number[]][];
  /** flat stride-7: x_rel, y, z_rel, h, r, eco, seed */
  trees: number[];
  /** First tree index of the lightweight ridge canopy, when present. */
  forestStart?: number;
}

export interface HeroLandmarkMeta {
  id: string;
  name: string;
  tier: number;
  lon: number;
  lat: number;
  x: number;
  z: number;
  ground_y: number;
  min_ground_y: number;
  max_ground_y: number;
  rotation_deg?: number;
  height_m?: number;
  category: string;
  glb_override?: string;
  start_xz?: [number, number];
  end_xz?: [number, number];
  start_ground_y?: number;
  end_ground_y?: number;
  approach_start_xz?: [number, number];
  approach_end_xz?: [number, number];
  approach_start_y?: number;
  approach_end_y?: number;
  bridge_type?: string;
  deck_elevation_m?: number;
  width_m?: number;
  archway_xyz?: [number, number, number];
  sub_elements_enu?: Record<string, { x: number; z: number; ground_y: number; min_ground_y: number }>;
}

export interface Tier1BridgeMeta {
  id: string;
  name: string;
  type: string;
  color: string;
  start_xz: [number, number];
  end_xz: [number, number];
  start_y: number;
  end_y: number;
  deck_elevation_m: number;
  width_m: number;
  pylon_height_m: number;
}

export interface CausewayArchBridgeMeta {
  name: string;
  x: number;
  y: number;
  z: number;
  span_m: number;
  width_m: number;
  yaw_rad: number;
}

export interface IslandPavilionMeta {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
}

export interface FerryRouteMeta {
  id: string;
  name: string;
  vessel_type: 'ferry' | 'cruise' | 'cargo' | 'huafang';
  speed_mps: number;
  water_level_m: number;
  points: [number, number][];
}

export interface ViewpointMeta {
  id: string;
  name: string;
  district: string;
  subdistrict: string;
  description: string;
  target_lon: number;
  target_lat: number;
  target_alt: number;
  camera_lon: number;
  camera_lat: number;
  camera_alt: number;
  target_xyz: [number, number, number];
  camera_xyz: [number, number, number];
  dock_icon?: string;
}

export interface DataSourceGroup {
  group: string;
  items: { name: string; desc: string; url: string }[];
}

export interface WuhanManifest {
  profile: string;
  city: {
    name: string;
    name_en: string;
    title: string;
    origin_lon: number;
    origin_lat: number;
    chunk_size_m: number;
  };
  enu: {
    origin_lon: number;
    origin_lat: number;
    meters_per_deg_lon: number;
    meters_per_deg_lat: number;
    bbox_xz: [number, number, number, number];
  };
  chunk_size_m: number;
  water_levels: Record<string, number>;
  water_colors: Record<string, { color: string; deep: string }>;
  chunks: ChunkMeta[];
  hero_landmarks: HeroLandmarkMeta[];
  tier1_bridges: Tier1BridgeMeta[];
  causeway_arch_bridges: CausewayArchBridgeMeta[];
  island_pavilions: IslandPavilionMeta[];
  ferry_routes: FerryRouteMeta[];
  dock_shortcuts: string[];
  districts: string[];
  viewpoints: ViewpointMeta[];
  data_sources: DataSourceGroup[];
  custom_facades: string[];
  urban_summary: Record<string, unknown>;
}

export interface GlobalDemData {
  min_x: number;
  min_z: number;
  step_m: number;
  width: number;
  height: number;
  elev: number[];
}

export interface Map2DData {
  bounds: [number, number, number, number];
  water: { ext: [number, number][]; holes: [number, number][][] }[];
  roads_major: [number, number][][];
  roads_minor: [number, number][][];
}
