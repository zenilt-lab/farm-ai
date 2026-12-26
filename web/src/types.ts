import type { DayWeather } from './dangers';

export type Language = 'en' | 'gu' | 'hi';
export type AreaUnit = 'bigha' | 'acre' | 'ha';
export type WeightUnit = 'kg' | 'qtl' | 'ton';

export interface User {
  id: number;
  name: string;
  phone: string;
  language: Language;
  area_unit: AreaUnit;
  is_demo: boolean;
}

export interface Plot {
  id: number;
  farm_id: number;
  name: string;
  boundary_geojson: [number, number][];
  area_ha: number;
  farming_method: string;
  current_crop_id: string | null;
  notes: string;
}

export interface Landmark {
  id: number;
  farm_id: number;
  kind: 'well' | 'borewell' | 'tank' | 'shed' | 'pump' | 'gate' | 'pond' | 'river' | 'canal' | 'water';
  label: string;
  latitude: number;
  longitude: number;
  photo_url: string | null;
  notes: string;
}

export interface EnvForecastDay extends DayWeather {
  et0_mm: number | null;
}

export interface DayPart {
  date: string;
  part: 'night' | 'morning' | 'afternoon' | 'evening';
  temp_c: number | null;
  rain_mm: number;
  rain_chance_pct: number | null;
}

/** A job that should wait because of the forecast */
export interface WeatherMove {
  task_id: number;
  title_i18n: Record<string, string>;
  from: string;
  to: string;
  reason: string;
}

export interface EnvSnapshot {
  data_label: 'LIVE' | 'SIMULATED';
  source: string;
  fetched_at: string;
  elevation_m: number | null;
  current: {
    temp_c: number | null;
    humidity_pct: number | null;
    rain_mm: number;
    wind_kmh: number | null;
  };
  forecast_5d: EnvForecastDay[];
  day_parts?: DayPart[];
  soil_surface_hint: string;
  water_table_hint: string;
}

export interface Farm {
  id: number;
  user_id: number;
  name: string;
  village: string;
  district: string;
  state: string;
  latitude: number;
  longitude: number;
  boundary_geojson: [number, number][];
  mapping_method: string;
  area_ha: number;
  perimeter_m: number;
  soil_type: string;
  water_source: string;
  water_availability: string;
  ownership: 'own' | 'rented' | null;
  /** Rent for the whole farm for one season */
  rent_inr: number | null;
  /** Last finished step of the guided start */
  setup_step: number | null;
  elevation_m: number | null;
  land_plan_photo_url: string | null;
  env_snapshot: EnvSnapshot | Record<string, never>;
  env_updated_at: string | null;
  plots: Plot[];
  landmarks: Landmark[];
}

export interface SoilTest {
  id: number;
  farm_id: number;
  plot_id: number | null;
  tested_on: string;
  source: string;
  ph: number;
  ec: number | null;
  organic_carbon: number | null;
  nitrogen_kg_ha: number;
  phosphorus_kg_ha: number;
  potassium_kg_ha: number;
  zinc_ppm: number | null;
  iron_ppm: number | null;
  sulphur_ppm: number | null;
  soil_texture: string;
  card_photo_url: string | null;
  notes: string;
}

type FitCode = 'soil_ok' | 'soil_bad' | 'ph_ok' | 'ph_bad' | 'water_ok' | 'water_short' | 'season_ok' | 'season_bad' | 'heat' | 'can_lose' | 'price_jumps';

export interface CropRec {
  crop_id: string;
  name: { en: string; gu: string; hi: string };
  season: string;
  /** 1 is January */
  sowing_months: number[];
  harvest_price: HarvestPrice;
  /** The first possible sowing day: seedlings and soil need time */
  sowing_date: string;
  duration_days: number;
  score: number;
  water_needed_mm: number;
  water_liters_total_estimate: number;
  water_liters_per_watering: number;
  water_level: string;
  irrigation_count: number;
  risk_level: 'Low' | 'Medium' | 'High';
  yield_qtl_range: { low: number; expected: number; high: number };
  cost_estimate_inr: number;
  cost_breakdown_inr: Record<string, number>;
  own_cost_parts: string[];
  own_yield: boolean;
  fit_notes: { code: FitCode; good: boolean; temp_c?: number }[];
  profit_range_inr: { low: number; expected: number; high: number };
  reference_price_inr_per_qtl: number;
  market_note: string;
  is_estimate: boolean;
  rule_source: string;
  reasons: string[];
  simple_explanation: string;
}

export interface PlanTask {
  id: number;
  plan_id: number;
  due_date: string;
  original_date: string;
  category: string;
  title: string;
  title_i18n: Record<string, string>;
  description: string;
  description_i18n: Record<string, string>;
  quantity_text: string;
  quantity_breakdown: Record<string, number | string>;
  rule_source: string;
  status: 'pending' | 'done' | 'skipped';
  moved_reason: string | null;
  priority: 'normal' | 'urgent';
  is_organic: boolean;
  weather_sensitive: string[];
  proof_photo_url: string | null;
  completed_at: string | null;
  completed_by: string | null;
  /** The person who should do it. Empty: the farmer. */
  helper_id: number | null;
}

/** A person with their own account who does jobs on this farm */
export interface Helper {
  id: number;
  name: string;
  status: 'asked' | 'yes';
}

/** A farm of somebody else where I help */
export interface HelperFarm {
  helper_id: number;
  status: 'asked' | 'yes';
  farm_name: string;
  village: string;
  owner_name: string;
  owner_phone: string;
  latitude: number | null;
  longitude: number | null;
  jobs: (PlanTask & { crop_id: string; plot_name: string | null })[];
}

export interface SeasonPlan {
  id: number;
  farm_id: number;
  plot_id: number | null;
  crop_id: string;
  crop_name: string;
  sowing_date: string;
  area_ha: number;
  soil_test_id: number | null;
  farming_method: string;
  rule_source: string;
  quantities_summary: {
    seed_kg: number;
    fym_kg: number;
    duration_days?: number;
    water_needed_mm: number;
    quantities_from_ai: boolean;
    npk: {
      ratings: { n: string; p: string; k: string };
      bags: { urea_45kg: number; dap_50kg: number; mop_50kg: number };
      adjustment_note: string;
    };
  };
  share_token: string;
  status: string;
  tasks: PlanTask[];
}

export interface LeafCheck {
  id: number;
  farm_id: number;
  crop_id: string;
  photo_url: string | null;
  farmer_note: string;
  disease_id: string;
  disease_name: string;
  severity: string;
  confidence: number;
  symptoms: string;
  organic_options: { name: string; dose: string; timing: string; source: string }[];
  inorganic_options: { name: string; dose: string; when?: string; safety_note: string; source: string }[];
  /** SIMULATED only appears on old records made before real photo checks */
  data_label: 'LIVE_AI' | 'NOTE_MATCH' | 'NOT_IDENTIFIED' | 'SIMULATED';
  created_at: string;
}

export interface MandiRow {
  id: number;
  mandi_name: string;
  district: string;
  distance_km: number;
  modal_price_inr_per_qtl: number;
  min_price_inr_per_qtl: number;
  max_price_inr_per_qtl: number;
  /** Empty until the farmer tells what a trip costs */
  transport_cost_per_qtl: number | null;
  own_trip: { trip_inr: number; load_qtl: number; km: number } | null;
  /** The market price while the transport cost is not known */
  net_price_inr_per_qtl: number;
  price_date: string;
  source: string;
  is_sample: boolean;
}

/** The likely price on the day of harvest. In 8 of 10 past cases it was between low and high. */
export interface HarvestPrice {
  month: number;
  price: number;
  low: number | null;
  high: number | null;
  basis: 'markets' | 'last_month' | 'rules';
  /** yyyy-mm, when no market reports the crop now */
  basis_month: string | null;
}

export interface PriceHistory {
  /** January to December, per quintal */
  usual: number[];
  dear_month: number | null;
  cheap_month: number | null;
  first_year: number;
}

/** Prices, for any crop */
export interface MarketView {
  crop_id: string;
  crop_name: { en: string; gu: string; hi: string };
  transport_known: boolean;
  best_mandi: MandiRow | null;
  mandis: MandiRow[];
  /** The nearest ones, the best price after transport first */
  local_mandis: MandiRow[];
  /** Farther away, only when it pays clearly more */
  far_mandi: (MandiRow & { gain_inr_per_qtl: number }) | null;
  price_history: PriceHistory | null;
}

/** Prices with harvest, cost and income, for a crop with a season plan */
export interface HarvestEstimate extends MarketView {
  harvest_price: HarvestPrice;
  area_ha: number;
  is_estimate: boolean;
  disclaimer: string;
  yield_qtl_range: { low: number; expected: number; high: number };
  cost_estimate_inr: number;
  cost_breakdown_inr: Record<string, number>;
  own_cost_parts: string[];
  own_yield: boolean;
  income_range_inr: {
    gross_low: number;
    gross_expected: number;
    gross_high: number;
    net_low: number;
    net_expected: number;
    net_high: number;
  };
}

export interface AssistantReply {
  reply: string;
  /** Set when the helper asks something back. It is sent again with the answer. */
  asked?: { wants: 'price' | 'sell'; place: string | null };
  choices?: string[];
}

export interface AlertItem {
  id: number;
  farm_id: number;
  kind: string;
  severity: 'info' | 'warning' | 'urgent';
  title: string;
  message: string;
  whatsapp_preview: string;
  read: boolean;
  created_at: string;
}
