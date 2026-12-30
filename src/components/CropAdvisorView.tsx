import { useEffect, useState } from 'react';
import { Sprout, Search } from 'lucide-react';
import { apiFetch } from '../api';
import { INDIAN_STATES, IRRIGATION_TYPES, SOIL_TYPES, type FarmerProfile, type User } from '../types';

interface CropRec {
  cropName: string;
  reasons: string;
  growingSeason: string;
  expectedDuration: string;
  waterRequirement: string;
  soilSuitability: string;
  fertilizerGuidance: string;
  possibleRisks: string;
  estimateNote: string;
}

interface CatalogCrop {
  id: number;
  name: string;
  local_names: string;
  season: string;
  suitable_soils: string;
  ph_min: number;
  ph_max: number;
  duration_days: string;
  water_requirement: string;
  npk_ratio: string;
  msp_inr_quintal: number | null;
  msp_season: string;
}

export function CropAdvisorView({
  user,
  profile,
  onOpenAuth,
}: {
  user: User | null;
  profile: FarmerProfile | null;
  onOpenAuth: () => void;
}) {
  const [form, setForm] = useState({
    state: profile?.state || 'Karnataka',
    district: profile?.district || 'Bengaluru Rural',
    village: profile?.village || '',
    soilType: profile?.soil_type || 'Red Loamy',
    soilPh: '6.5',
    nitrogen: '260',
    phosphorus: '18',
    potassium: '170',
    temperature: '27',
    rainfall: '750',
    season: 'Kharif',
    irrigation: profile?.irrigation_availability || 'Borewell',
    landArea: String(profile?.land_area_acres || 2.5),
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recommendations, setRecommendations] = useState<CropRec[]>([]);
  const [advisory, setAdvisory] = useState('');
  const [catalog, setCatalog] = useState<CatalogCrop[]>([]);
  const [seasonFilter, setSeasonFilter] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    apiFetch<{ crops: CatalogCrop[] }>(`/api/crops${seasonFilter ? `?season=${encodeURIComponent(seasonFilter)}` : ''}`)
      .then((res) => setCatalog(res.crops))
      .catch(() => {});
  }, [seasonFilter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ recommendations: CropRec[]; generalAdvisory: string }>('/api/recommendations', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setRecommendations(res.recommendations);
      setAdvisory(res.generalAdvisory);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate recommendations.');
    } finally {
      setLoading(false);
    }
  }

  const filteredCatalog = catalog.filter(
    (c) =>
      !search.trim() ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.local_names.toLowerCase().includes(search.toLowerCase()) ||
      c.suitable_soils.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-8 max-w-[1220px]">
      <div>
        <h1 className="text-2xl font-display font-semibold text-[#162318]">AI Crop Recommendation</h1>
        <p className="text-sm text-[#4A594C] mt-1">
          Enter field, soil, and expected seasonal climate details to receive tailored crop guidance. Expected durations and moisture estimates are clearly noted.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-[#162318]">Field Inputs</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">State</label>
              <select
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">District</label>
              <input
                type="text"
                required
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Village</label>
              <input
                type="text"
                value={form.village}
                onChange={(e) => setForm({ ...form, village: e.target.value })}
                placeholder="Optional"
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Season</label>
              <select
                value={form.season}
                onChange={(e) => setForm({ ...form, season: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
              >
                <option value="Kharif">Kharif (Monsoon)</option>
                <option value="Rabi">Rabi (Winter)</option>
                <option value="Summer / Zaid">Summer / Zaid</option>
                <option value="All Season">All Season</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil type</label>
              <select
                value={form.soilType}
                onChange={(e) => setForm({ ...form, soilType: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
              >
                {SOIL_TYPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Irrigation availability</label>
              <select
                value={form.irrigation}
                onChange={(e) => setForm({ ...form, irrigation: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
              >
                {IRRIGATION_TYPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil pH</label>
              <input
                type="number"
                step="0.1"
                value={form.soilPh}
                onChange={(e) => setForm({ ...form, soilPh: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">N (kg/ha)</label>
              <input
                type="number"
                value={form.nitrogen}
                onChange={(e) => setForm({ ...form, nitrogen: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">P (kg/ha)</label>
              <input
                type="number"
                value={form.phosphorus}
                onChange={(e) => setForm({ ...form, phosphorus: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">K (kg/ha)</label>
              <input
                type="number"
                value={form.potassium}
                onChange={(e) => setForm({ ...form, potassium: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Avg temp (°C)</label>
              <input
                type="number"
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Rainfall (mm)</label>
              <input
                type="number"
                value={form.rainfall}
                onChange={(e) => setForm({ ...form, rainfall: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Area (acres)</label>
              <input
                type="number"
                step="0.1"
                value={form.landArea}
                onChange={(e) => setForm({ ...form, landArea: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data"
              />
            </div>
          </div>

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <Sprout className="w-4 h-4" />
            {loading ? 'Analyzing crops...' : user ? 'Get Recommendations' : 'Sign in to Recommend'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {recommendations.length > 0 ? (
            <>
              <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
                <h2 className="text-base font-display font-semibold text-[#162318]">Recommended Crops</h2>
                {advisory && <p className="text-sm text-[#4A594C] mt-1.5 leading-relaxed">{advisory}</p>}
              </div>
              {recommendations.map((rec, i) => (
                <article key={i} className="bg-white border border-[#E2E8DF] rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-lg font-display font-semibold text-[#162318]">{rec.cropName}</h3>
                    <span className="text-xs text-[#4A594C]">
                      {rec.growingSeason} · {rec.expectedDuration}
                    </span>
                  </div>
                  <p className="text-sm text-[#162318] leading-relaxed">{rec.reasons}</p>
                  <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#EDF1EB] text-xs text-[#4A594C]">
                    <div><strong className="text-[#162318]">Water requirement:</strong> {rec.waterRequirement}</div>
                    <div><strong className="text-[#162318]">Soil suitability:</strong> {rec.soilSuitability}</div>
                    <div><strong className="text-[#162318]">Fertilizer guidance:</strong> {rec.fertilizerGuidance}</div>
                    <div><strong className="text-[#162318]">Possible risks:</strong> {rec.possibleRisks}</div>
                  </div>
                  <p className="text-xs text-[#4A594C] italic">{rec.estimateNote}</p>
                </article>
              ))}
            </>
          ) : (
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-6 text-sm text-[#4A594C] leading-relaxed">
              Submit your field conditions to generate AI-reasoned crop options matched against Indian soil, pH, seasonal rainfall, and irrigation availability. Browse the ICAR crop reference table below at any time.
            </div>
          )}
        </div>
      </div>

      {/* Reference Crop Catalog Table */}
      <section className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-[#162318]">ICAR-Aligned Indian Crop Reference Catalog</h2>
            <p className="text-xs text-[#4A594C]">Baseline soil pH, NPK, duration, and official GOI MSP benchmarks (where applicable)</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#4A594C] absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search crops..."
                className="pl-8 pr-3 py-1.5 text-xs border border-[#D4DDD1] rounded-lg"
              />
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-[#F1F5EF] rounded-lg">
              {['', 'Kharif', 'Rabi'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSeasonFilter(s)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors ${seasonFilter === s ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C]'}`}
                >
                  {s || 'All'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8DF] text-left text-xs text-[#4A594C]">
                <th className="pb-2.5 font-medium">Crop</th>
                <th className="pb-2.5 font-medium">Season</th>
                <th className="pb-2.5 font-medium">Soils</th>
                <th className="pb-2.5 font-medium">pH Range</th>
                <th className="pb-2.5 font-medium">Duration</th>
                <th className="pb-2.5 font-medium">NPK</th>
                <th className="pb-2.5 font-medium text-right">GOI MSP (Rs/Q)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EB]">
              {filteredCatalog.map((c) => (
                <tr key={c.id} className="hover:bg-[#F9FBF8]">
                  <td className="py-3">
                    <p className="font-medium text-[#162318]">{c.name}</p>
                    <p className="text-xs text-[#4A594C]">{c.local_names}</p>
                  </td>
                  <td className="py-3 text-[#4A594C] whitespace-nowrap">{c.season}</td>
                  <td className="py-3 text-[#4A594C]">{c.suitable_soils}</td>
                  <td className="py-3 font-data text-[#162318] whitespace-nowrap">{c.ph_min.toFixed(1)}–{c.ph_max.toFixed(1)}</td>
                  <td className="py-3 text-[#4A594C] whitespace-nowrap">{c.duration_days}</td>
                  <td className="py-3 font-data text-xs text-[#4A594C] whitespace-nowrap">{c.npk_ratio}</td>
                  <td className="py-3 text-right font-data text-[#162318] whitespace-nowrap">
                    {c.msp_inr_quintal ? `₹${c.msp_inr_quintal.toLocaleString('en-IN')}` : 'Market'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
