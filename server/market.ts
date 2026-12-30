import { db } from './db.ts';

export interface MarketPriceRow {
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

export interface MarketPriceResponse {
  liveConfigured: boolean;
  sourceStatus: string;
  note: string;
  records: MarketPriceRow[];
}

export async function queryMarketPrices(params: {
  crop?: string;
  state?: string;
  district?: string;
}): Promise<MarketPriceResponse> {
  const apiKey = (process.env.DATA_GOV_API_KEY || '').trim();
  const crop = (params.crop || '').trim();
  const state = (params.state || '').trim();
  const district = (params.district || '').trim();

  // Real official AGMARKNET feed via data.gov.in resource ID when API key is configured
  if (apiKey) {
    try {
      const resourceId = '9ef84268-d588-465a-a308-a864a43d0070';
      const url = new URL(`https://api.data.gov.in/resource/${resourceId}`);
      url.searchParams.set('api-key', apiKey);
      url.searchParams.set('format', 'json');
      url.searchParams.set('limit', '30');
      if (state) url.searchParams.set('filters[state.keyword]', state);
      if (district) url.searchParams.set('filters[district]', district);
      if (crop) url.searchParams.set('filters[commodity]', crop);

      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        throw new Error(`AGMARKNET returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        records?: Array<{
          commodity: string;
          market: string;
          district: string;
          state: string;
          min_price: string | number;
          max_price: string | number;
          modal_price: string | number;
          arrival_date: string;
        }>;
      };

      const rows: MarketPriceRow[] = (data.records || []).map((r) => ({
        crop_name: String(r.commodity || ''),
        market_name: String(r.market || ''),
        district: String(r.district || ''),
        state: String(r.state || ''),
        min_price: Number(r.min_price || 0),
        max_price: Number(r.max_price || 0),
        modal_price: Number(r.modal_price || 0),
        unit: 'Rs/Quintal',
        source_type: 'Live AGMARKNET',
        source_name: 'data.gov.in / AGMARKNET',
        market_date: String(r.arrival_date || new Date().toISOString().slice(0, 10)),
      }));

      return {
        liveConfigured: true,
        sourceStatus: 'Connected to live AGMARKNET feed (data.gov.in).',
        note: rows.length === 0 ? 'No matching live mandi arrivals returned for the current filter.' : 'Prices reported in Rs. per Quintal from official AGMARKNET records.',
        records: rows,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AGMARKNET.';
      const localRows = queryLocalBenchmarks(crop, state, district);
      return {
        liveConfigured: true,
        sourceStatus: `Live AGMARKNET temporarily unavailable (${msg}).`,
        note: 'Showing verified GOI MSP benchmarks and saved mandi records instead. Do not treat benchmarks as live mandi rates.',
        records: localRows,
      };
    }
  }

  // Never fabricate live mandi prices — clearly disclose when DATA_GOV_API_KEY is unset.
  const localRows = queryLocalBenchmarks(crop, state, district);
  return {
    liveConfigured: false,
    sourceStatus: 'Live AGMARKNET API key not configured.',
    note: 'Showing official Government of India MSP reference benchmarks and admin-logged records only. Add DATA_GOV_API_KEY in server secrets for live daily APMC mandi prices from data.gov.in.',
    records: localRows,
  };
}

function queryLocalBenchmarks(crop: string, state: string, district: string): MarketPriceRow[] {
  const conditions: string[] = [];
  const args: string[] = [];

  if (crop) {
    conditions.push('LOWER(crop_name) LIKE ?');
    args.push(`%${crop.toLowerCase()}%`);
  }
  if (state && state !== 'All') {
    conditions.push("(LOWER(state) LIKE ? OR state = 'National')");
    args.push(`%${state.toLowerCase()}%`);
  }
  if (district) {
    conditions.push("(LOWER(district) LIKE ? OR district = 'All India')");
    args.push(`%${district.toLowerCase()}%`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT crop_name, market_name, district, state, min_price, max_price, modal_price,
           unit, source_type, source_name, market_date
    FROM market_prices
    ${where}
    ORDER BY market_date DESC, crop_name ASC
    LIMIT 50
  `;
  return db.prepare(sql).all(...args) as unknown as MarketPriceRow[];
}
