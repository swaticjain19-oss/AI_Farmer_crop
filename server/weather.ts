import { db } from './db.ts';

export interface WeatherForecastDay {
  date: string;
  tempMaxC: number;
  tempMinC: number;
  rainMm: number;
  windMaxKmh: number;
  condition: string;
}

export interface WeatherAdvisoryResult {
  locationQuery: string;
  resolvedName: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  humidityPct: number;
  rainfallMm: number;
  windSpeedKmh: number;
  condition: string;
  forecast: WeatherForecastDay[];
  advisories: Array<{ level: 'info' | 'warning' | 'alert'; title: string; advice: string }>;
  provider: string;
  fetchedAt: string;
}

const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
};

function generateAdvisories(
  tempC: number,
  humidityPct: number,
  rainMm: number,
  windKmh: number,
  forecast: WeatherForecastDay[]
): Array<{ level: 'info' | 'warning' | 'alert'; title: string; advice: string }> {
  const advisories: Array<{ level: 'info' | 'warning' | 'alert'; title: string; advice: string }> = [];
  const rainNext2Days = forecast.slice(0, 2).reduce((sum, d) => sum + d.rainMm, 0);

  if (rainMm >= 5 || rainNext2Days >= 8) {
    advisories.push({
      level: 'alert',
      title: 'Rain expected — postpone irrigation',
      advice: `Approximately ${Math.max(rainMm, rainNext2Days).toFixed(1)} mm rainfall is forecast. Hold off on flood/drip irrigation and avoid spraying foliar nutrients or pesticides until foliage dries.`,
    });
  } else if (rainNext2Days >= 2) {
    advisories.push({
      level: 'warning',
      title: 'Light showers possible',
      advice: 'Check soil moisture before irrigating. Schedule any spraying for a dry morning window.',
    });
  }

  if (tempC >= 35 || forecast.some((d) => d.tempMaxC >= 36)) {
    advisories.push({
      level: 'warning',
      title: 'High temperature — monitor crop moisture',
      advice: 'Irrigate early morning or late evening to cut evaporation loss. Mulching around vegetables helps retain root-zone moisture.',
    });
  }

  if (windKmh >= 22 || forecast.some((d) => d.windMaxKmh >= 25)) {
    advisories.push({
      level: 'warning',
      title: 'Strong wind precautions',
      advice: 'Stake tall crops (tomato, banana, papaya) and check shade-net/polyhouse anchors. Postpone chemical spraying to avoid drift.',
    });
  }

  if (humidityPct >= 82 && tempC >= 20 && tempC <= 32) {
    advisories.push({
      level: 'warning',
      title: 'High humidity — watch for fungal disease',
      advice: 'Warm humid air favors early/late blight, downy mildew, and rice blast. Scout lower leaves and keep field spacing well ventilated.',
    });
  }

  if (advisories.length === 0) {
    advisories.push({
      level: 'info',
      title: 'Favorable field conditions',
      advice: 'Weather is calm for routine intercultural operations, weeding, soil sampling, and morning fertigation.',
    });
  }

  return advisories;
}

export async function fetchLiveWeather(locationInput: string, userId?: number | null): Promise<WeatherAdvisoryResult> {
  const cleanLocation = locationInput.trim() || 'Bengaluru';

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanLocation)}&count=1&language=en&format=json`;
  const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(8000) });
  if (!geoRes.ok) {
    throw new Error(`Geocoding service unavailable (HTTP ${geoRes.status}).`);
  }
  const geoData = (await geoRes.json()) as {
    results?: Array<{ name: string; admin1?: string; country?: string; latitude: number; longitude: number }>;
  };

  let lat = 12.9716;
  let lon = 77.5946;
  let resolvedName = cleanLocation;

  if (geoData.results && geoData.results.length > 0) {
    const first = geoData.results[0];
    lat = first.latitude;
    lon = first.longitude;
    resolvedName = [first.name, first.admin1, first.country].filter(Boolean).join(', ');
  } else {
    throw new Error(`Location "${cleanLocation}" was not found by the weather service. Try a nearby district or city name.`);
  }

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}` +
    `&current=temperature_2m,relative_humidity_2m,rain,wind_speed_10m,weather_code` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,rain_sum,wind_speed_10m_max` +
    `&timezone=Asia%2FKolkata&forecast_days=5`;

  const wRes = await fetch(weatherUrl, { signal: AbortSignal.timeout(8000) });
  if (!wRes.ok) {
    throw new Error(`Weather forecast API returned HTTP ${wRes.status}.`);
  }
  const wData = (await wRes.json()) as {
    current: {
      temperature_2m: number;
      relative_humidity_2m: number;
      rain: number;
      wind_speed_10m: number;
      weather_code: number;
    };
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      rain_sum: number[];
      wind_speed_10m_max: number[];
    };
  };

  const current = wData.current;
  const forecast: WeatherForecastDay[] = (wData.daily.time || []).map((date, idx) => ({
    date,
    tempMaxC: Number(wData.daily.temperature_2m_max[idx] ?? 0),
    tempMinC: Number(wData.daily.temperature_2m_min[idx] ?? 0),
    rainMm: Number(wData.daily.rain_sum[idx] ?? 0),
    windMaxKmh: Number(wData.daily.wind_speed_10m_max[idx] ?? 0),
    condition: WMO_CODES[wData.daily.weather_code[idx]] ?? 'Partly cloudy',
  }));

  const condition = WMO_CODES[current.weather_code] ?? 'Variable clouds';
  const advisories = generateAdvisories(
    Number(current.temperature_2m),
    Number(current.relative_humidity_2m),
    Number(current.rain),
    Number(current.wind_speed_10m),
    forecast
  );
  const fetchedAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO weather_records (
      user_id, location_query, resolved_name, latitude, longitude,
      temperature_c, humidity_pct, rainfall_mm, wind_speed_kmh,
      condition_text, forecast_json, advisories_json, provider, fetched_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    userId ?? null,
    cleanLocation,
    resolvedName,
    lat,
    lon,
    Number(current.temperature_2m),
    Number(current.relative_humidity_2m),
    Number(current.rain),
    Number(current.wind_speed_10m),
    condition,
    JSON.stringify(forecast),
    JSON.stringify(advisories),
    'Open-Meteo Live API',
    fetchedAt
  );

  return {
    locationQuery: cleanLocation,
    resolvedName,
    latitude: lat,
    longitude: lon,
    temperatureC: Number(current.temperature_2m),
    humidityPct: Number(current.relative_humidity_2m),
    rainfallMm: Number(current.rain),
    windSpeedKmh: Number(current.wind_speed_10m),
    condition,
    forecast,
    advisories,
    provider: 'Open-Meteo Live API',
    fetchedAt,
  };
}
