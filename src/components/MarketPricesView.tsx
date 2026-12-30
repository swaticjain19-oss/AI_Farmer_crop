import { useEffect, useState } from 'react';
import { Search, Info } from 'lucide-react';
import { apiFetch } from '../api';
import { IMAGES, INDIAN_STATES } from '../types';

interface PriceRow {
  crop_name: string;
  market_name: string;
  district: string;
  state: string;
  min_price: number;
  max_price: number;
  modal_price: number;
  unit: string;
  source_type: string;
  source_name: string;
  market_date: string;
}

interface MarketPayload {
  liveConfigured: boolean;
  sourceStatus: string;
  note: string;
  records: PriceRow[];
}

export function MarketPricesView() {
  const [crop, setCrop] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [data, setData] = useState<MarketPayload | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadPrices() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (crop.trim()) qs.set('crop', crop.trim());
      if (state.trim()) qs.set('state', state.trim());
      if (district.trim()) qs.set('district', district.trim());
      const res = await apiFetch<MarketPayload>(`/api/market-prices?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPrices();
  }, []);

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div className="bg-white border border-[#E2E8DF] rounded-2xl overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-6 sm:p-8 flex flex-col justify-center gap-2">
          <p className="text-xs font-medium text-[#4A594C]">Official Mandi & MSP Reference</p>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Market Price Information</h1>
          <p className="text-sm text-[#4A594C] max-w-2xl leading-relaxed">
            Connects directly to the official data.gov.in AGMARKNET API when configured. Live prices are never fabricated—when no API key is attached, only verified Government of India MSP benchmarks and admin-logged mandi records are displayed.
          </p>
        </div>
        <div className="lg:col-span-4 min-h-[160px] bg-[#EAF3EC]">
          <img
            src={IMAGES.marketProduce}
            alt="Harvested Indian grains and vegetables"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {data && (
        <div className="p-4 rounded-xl bg-white border border-[#E2E8DF] flex items-start gap-3 text-sm">
          <Info className="w-4 h-4 text-[#1A5E3B] shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-[#162318]">{data.sourceStatus}</p>
            <p className="text-xs text-[#4A594C] mt-0.5">{data.note}</p>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadPrices();
        }}
        className="bg-white border border-[#E2E8DF] rounded-xl p-4 flex flex-wrap items-end gap-3"
      >
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-medium text-[#4A594C] mb-1">Crop / Commodity</label>
          <input
            type="text"
            value={crop}
            onChange={(e) => setCrop(e.target.value)}
            placeholder="e.g. Paddy, Ragi, Wheat"
            className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
          />
        </div>
        <div className="w-48">
          <label className="block text-xs font-medium text-[#4A594C] mb-1">State</label>
          <select
            value={state}
            onChange={(e) => setState(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
          >
            <option value="">All States</option>
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="w-48">
          <label className="block text-xs font-medium text-[#4A594C] mb-1">District</label>
          <input
            type="text"
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            placeholder="Optional"
            className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Search className="w-4 h-4" />
          Filter Prices
        </button>
      </form>

      <section className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#FAFBF9] text-left text-xs text-[#4A594C]">
                <th className="py-3 px-4 font-medium">Crop</th>
                <th className="py-3 px-4 font-medium">Market / Source</th>
                <th className="py-3 px-4 font-medium">District / State</th>
                <th className="py-3 px-4 font-medium text-right">Min (₹/Q)</th>
                <th className="py-3 px-4 font-medium text-right">Max (₹/Q)</th>
                <th className="py-3 px-4 font-medium text-right">Modal (₹/Q)</th>
                <th className="py-3 px-4 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EB]">
              {!data || data.records.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-[#4A594C]">
                    No matching price records found.
                  </td>
                </tr>
              ) : (
                data.records.map((r, i) => (
                  <tr key={i} className="hover:bg-[#F9FBF8]">
                    <td className="py-3 px-4 font-medium text-[#162318]">{r.crop_name}</td>
                    <td className="py-3 px-4">
                      <p className="text-[#162318]">{r.market_name}</p>
                      <p className="text-xs text-[#4A594C]">{r.source_type}</p>
                    </td>
                    <td className="py-3 px-4 text-[#4A594C]">{r.district}, {r.state}</td>
                    <td className="py-3 px-4 text-right font-data">₹{r.min_price.toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 text-right font-data">₹{r.max_price.toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 text-right font-data font-medium text-[#1A5E3B]">₹{r.modal_price.toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 font-data text-xs text-[#4A594C] whitespace-nowrap">{r.market_date}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
