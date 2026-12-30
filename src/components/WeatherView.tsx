import { useEffect, useState } from 'react';
import { CloudSun, Search, Wind, Droplets, CloudRain } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch } from '../api';
import type { FarmerProfile, WeatherSummary } from '../types';

export function WeatherView({ profile }: { profile: FarmerProfile | null }) {
  const [query, setQuery] = useState(profile?.district || profile?.state || 'Bengaluru');
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function lookup(loc: string) {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<WeatherSummary>(`/api/weather?location=${encodeURIComponent(loc)}`);
      setWeather(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live weather.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    lookup(query);
  }, []);

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Weather Advisory</h1>
          <p className="text-sm text-[#4A594C] mt-1">
            Live forecast from Open-Meteo translated into practical irrigation, spraying, and crop protection advisories.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) lookup(query.trim());
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="w-4 h-4 text-[#4A594C] absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="District or city (e.g. Mysuru)"
              className="pl-9 pr-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white w-60"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg whitespace-nowrap shrink-0"
          >
            {loading ? 'Loading...' : 'Check Weather'}
          </button>
        </form>
      </div>

      {error && <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">{error}</div>}

      {weather && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-[#4A594C] mb-1">
                <span>Temperature</span>
                <CloudSun className="w-4 h-4 text-[#1A5E3B]" />
              </div>
              <p className="text-2xl font-display font-semibold tabular-nums text-[#162318]">
                {weather.temperatureC.toFixed(1)}°C
              </p>
              <p className="text-xs text-[#4A594C] mt-1">{weather.condition}</p>
            </div>
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-[#4A594C] mb-1">
                <span>Humidity</span>
                <Droplets className="w-4 h-4 text-[#1A5E3B]" />
              </div>
              <p className="text-2xl font-display font-semibold tabular-nums text-[#162318]">
                {Math.round(weather.humidityPct)}%
              </p>
              <p className="text-xs text-[#4A594C] mt-1">{weather.resolvedName}</p>
            </div>
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-[#4A594C] mb-1">
                <span>Rainfall</span>
                <CloudRain className="w-4 h-4 text-[#1A5E3B]" />
              </div>
              <p className="text-2xl font-display font-semibold tabular-nums text-[#162318]">
                {weather.rainfallMm.toFixed(1)} mm
              </p>
              <p className="text-xs text-[#4A594C] mt-1">Current precipitation</p>
            </div>
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-[#4A594C] mb-1">
                <span>Wind Speed</span>
                <Wind className="w-4 h-4 text-[#1A5E3B]" />
              </div>
              <p className="text-2xl font-display font-semibold tabular-nums text-[#162318]">
                {weather.windSpeedKmh.toFixed(1)} km/h
              </p>
              <p className="text-xs text-[#4A594C] mt-1">Source: {weather.provider}</p>
            </div>
          </div>

          <section className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
            <h2 className="text-base font-display font-semibold text-[#162318]">Agricultural Advisories</h2>
            <div className="divide-y divide-[#EDF1EB]">
              {weather.advisories.map((a, i) => (
                <div key={i} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium text-[#162318]">
                    <span className={a.level === 'alert' ? 'text-red-700' : a.level === 'warning' ? 'text-amber-700' : 'text-[#15803D]'}>
                      {a.level === 'alert' ? 'Rain / Field Alert' : a.level === 'warning' ? 'Watch' : 'Favorable'}
                    </span>
                    {' · '}
                    {a.title}
                  </p>
                  <p className="text-sm text-[#4A594C] mt-1 leading-relaxed">{a.advice}</p>
                </div>
              ))}
            </div>
          </section>

          {weather.forecast && weather.forecast.length > 0 && (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-7 bg-white border border-[#E2E8DF] rounded-xl p-6">
                <h2 className="text-base font-display font-semibold text-[#162318] mb-4">5-Day Temperature & Rain Forecast</h2>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weather.forecast}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EB" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#4A594C' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#4A594C' }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="tempMaxC" name="Max °C" stroke="#1A5E3B" fill="#EAF3EC" />
                      <Area type="monotone" dataKey="tempMinC" name="Min °C" stroke="#6BA37C" fill="#F4F8F4" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="lg:col-span-5 bg-white border border-[#E2E8DF] rounded-xl p-6">
                <h2 className="text-base font-display font-semibold text-[#162318] mb-3">Daily Outlook</h2>
                <div className="divide-y divide-[#EDF1EB]">
                  {weather.forecast.map((d) => (
                    <div key={d.date} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div>
                        <p className="font-medium text-[#162318] font-data">{d.date}</p>
                        <p className="text-xs text-[#4A594C]">{d.condition}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-data text-[#162318]">{d.tempMinC.toFixed(0)}° / {d.tempMaxC.toFixed(0)}°C</p>
                        <p className="text-xs text-[#4A594C] font-data">{d.rainMm.toFixed(1)} mm · {d.windMaxKmh.toFixed(0)} km/h</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
