export type PageId =
  | 'dashboard'
  | 'chat'
  | 'recommend'
  | 'soil'
  | 'disease'
  | 'weather'
  | 'market'
  | 'farms'
  | 'schemes'
  | 'knowledge'
  | 'alerts'
  | 'profile'
  | 'admin';

export interface User {
  id: number;
  email: string;
  role: 'farmer' | 'admin';
  is_active: number;
  full_name: string;
  preferred_language: string;
}

export interface FarmerProfile {
  user_id: number;
  full_name: string;
  mobile_number: string;
  state: string;
  district: string;
  village: string;
  preferred_language: string;
  land_area_acres: number;
  soil_type: string;
  irrigation_availability: string;
  main_crops: string;
  updated_at?: string;
}

export interface Farm {
  id: number;
  name: string;
  village: string;
  district: string;
  state: string;
  land_area_acres: number;
  soil_type: string;
  soil_ph: number | null;
  irrigation_type: string;
  crops_cultivated: string;
  sowing_date: string | null;
  harvesting_date: string | null;
  notes: string;
}

export interface SoilTestRecord {
  id: number;
  sample_label: string;
  ph: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  organic_carbon: number | null;
  electrical_conductivity: number | null;
  report_original_name: string | null;
  soil_status: string;
  deficiencies: string[];
  suitableCrops: string[];
  improvement_guidance: string;
  fertilizer_guidance: string;
  ai_analysis_text: string;
  tested_at: string;
}

export interface DiseaseReport {
  id: number;
  imageUrl: string;
  crop_name: string;
  possible_disease: string;
  symptoms: string[];
  confidence_note: string;
  possible_causes: string;
  preventive_measures: string;
  suggested_treatment: string;
  when_to_contact_expert: string;
  created_at: string;
}

export interface WeatherSummary {
  resolvedName: string;
  temperatureC: number;
  humidityPct: number;
  rainfallMm: number;
  windSpeedKmh: number;
  condition: string;
  fetchedAt?: string;
  provider: string;
  forecast?: Array<{
    date: string;
    tempMaxC: number;
    tempMinC: number;
    rainMm: number;
    windMaxKmh: number;
    condition: string;
  }>;
  advisories: Array<{ level: 'info' | 'warning' | 'alert'; title: string; advice: string }>;
}

export interface NotificationItem {
  id: number;
  user_id: number | null;
  category: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'alert' | 'success';
  is_read: number;
  due_date: string | null;
  created_at: string;
}

export const INDIAN_STATES = [
  'Karnataka',
  'Maharashtra',
  'Punjab',
  'Haryana',
  'Uttar Pradesh',
  'Madhya Pradesh',
  'Andhra Pradesh',
  'Telangana',
  'Tamil Nadu',
  'Kerala',
  'Gujarat',
  'Rajasthan',
  'West Bengal',
  'Bihar',
  'Odisha',
  'Assam',
  'Uttarakhand',
  'Chhattisgarh',
  'Jharkhand',
];

export const INDIAN_LANGUAGES = [
  { label: 'Auto-Detect', code: 'en-IN' },
  { label: 'English', code: 'en-IN' },
  { label: 'Kannada (ಕನ್ನಡ)', code: 'kn-IN' },
  { label: 'Hindi (हिन्दी)', code: 'hi-IN' },
  { label: 'Telugu (తెలుగు)', code: 'te-IN' },
  { label: 'Tamil (தமிழ்)', code: 'ta-IN' },
  { label: 'Malayalam (മലയാളം)', code: 'ml-IN' },
  { label: 'Marathi (मराठी)', code: 'mr-IN' },
  { label: 'Bengali (বাংলা)', code: 'bn-IN' },
  { label: 'Gujarati (ગુજરાતી)', code: 'gu-IN' },
  { label: 'Punjabi (ਪੰਜਾਬੀ)', code: 'pa-IN' },
];

export const SOIL_TYPES = [
  'Red Loamy',
  'Black (Regur)',
  'Alluvial',
  'Sandy Loam',
  'Clay Loam',
  'Laterite',
  'Loam',
];

export const IRRIGATION_TYPES = [
  'Rainfed',
  'Drip Irrigation',
  'Sprinkler',
  'Borewell',
  'Canal',
  'Tank / Pond',
];

export const IMAGES = {
  heroFarmland: '/src/assets/images/hero_indian_farmland_1798616205482.jpg',
  diseaseSample: '/src/assets/images/crop_disease_sample_1798616204690.jpg',
  soilSample: '/src/assets/images/soil_testing_sample_1798616206714.jpg',
  farmerAvatar: '/src/assets/images/farmer_avatar_portrait_1798616206185.jpg',
  marketProduce: '/src/assets/images/mandi_market_produce_1798616208016.jpg',
};
