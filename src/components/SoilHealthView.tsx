import { useEffect, useState } from 'react';
import { FlaskConical, Upload } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch } from '../api';
import { IMAGES, type SoilTestRecord, type User } from '../types';

interface SoilEvalResult {
  soilStatus: string;
  parameters: Array<{ name: string; value: string; referenceRange: string; rating: string; note: string }>;
  deficiencies: string[];
  suitableCrops: string[];
  improvementGuidance: string;
  fertilizerGuidance: string;
  disclaimer: string;
}

export function SoilHealthView({ user, onOpenAuth }: { user: User | null; onOpenAuth: () => void }) {
  const [sampleLabel, setSampleLabel] = useState('Main Field Plot');
  const [ph, setPh] = useState('6.4');
  const [nitrogen, setNitrogen] = useState('240');
  const [phosphorus, setPhosphorus] = useState('14');
  const [potassium, setPotassium] = useState('155');
  const [oc, setOc] = useState('0.45');
  const [ec, setEc] = useState('0.6');
  const [reportFile, setReportFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [latestResult, setLatestResult] = useState<{ analysis: SoilEvalResult; aiText: string } | null>(null);
  const [history, setHistory] = useState<SoilTestRecord[]>([]);

  useEffect(() => {
    if (!user) return;
    loadHistory();
  }, [user]);

  async function loadHistory() {
    try {
      const res = await apiFetch<{ tests: SoilTestRecord[] }>('/api/soil-tests');
      setHistory(res.tests);
    } catch {
      // ignore
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('sampleLabel', sampleLabel);
      fd.append('ph', ph);
      fd.append('nitrogen', nitrogen);
      fd.append('phosphorus', phosphorus);
      fd.append('potassium', potassium);
      if (oc) fd.append('organicCarbon', oc);
      if (ec) fd.append('electricalConductivity', ec);
      if (reportFile) fd.append('report', reportFile);

      const res = await apiFetch<{ analysis: SoilEvalResult; aiAnalysisText: string }>('/api/soil-tests', {
        method: 'POST',
        body: fd,
      });
      setLatestResult({ analysis: res.analysis, aiText: res.aiAnalysisText });
      loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate soil test.');
    } finally {
      setSubmitting(false);
    }
  }

  const chartData = history
    .slice(0, 6)
    .reverse()
    .map((h) => ({
      label: h.sample_label.slice(0, 12),
      N: h.nitrogen,
      P: h.phosphorus,
      K: h.potassium,
    }));

  return (
    <div className="space-y-8 max-w-[1220px]">
      <div className="bg-white border border-[#E2E8DF] rounded-2xl overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-6 sm:p-8 flex flex-col justify-center gap-2">
          <p className="text-xs font-medium text-[#4A594C]">ICAR Soil Health Card Reference Ranges</p>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Soil Testing & Health Analysis</h1>
          <p className="text-sm text-[#4A594C] max-w-2xl leading-relaxed">
            Enter soil pH, NPK, organic carbon, and electrical conductivity—or attach a soil test report (PDF/DOCX/TXT)—to flag deficiencies, improve soil health, and track test history.
          </p>
        </div>
        <div className="lg:col-span-4 min-h-[160px] bg-[#EAF3EC]">
          <img
            src={IMAGES.soilSample}
            alt="Agricultural soil sample with trowel"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-[#162318]">Log Soil Test Values</h2>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Sample label / plot</label>
            <input
              type="text"
              required
              value={sampleLabel}
              onChange={(e) => setSampleLabel(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil pH</label>
              <input type="number" step="0.1" required value={ph} onChange={(e) => setPh(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Nitrogen N (kg/ha)</label>
              <input type="number" required value={nitrogen} onChange={(e) => setNitrogen(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Phosphorus P (kg/ha)</label>
              <input type="number" required value={phosphorus} onChange={(e) => setPhosphorus(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Potassium K (kg/ha)</label>
              <input type="number" required value={potassium} onChange={(e) => setPotassium(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Organic Carbon (%)</label>
              <input type="number" step="0.01" value={oc} onChange={(e) => setOc(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">EC (dS/m)</label>
              <input type="number" step="0.05" value={ec} onChange={(e) => setEc(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Attach Soil Test Report (optional)</label>
            <label className="flex items-center gap-2 px-3 py-2.5 border border-dashed border-[#C7D3C2] rounded-lg cursor-pointer hover:bg-[#F6F8F5] text-xs text-[#4A594C]">
              <Upload className="w-4 h-4 text-[#1A5E3B]" />
              <span className="truncate">{reportFile ? reportFile.name : 'Upload PDF, DOCX, TXT, or CSV'}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.csv"
                className="hidden"
                onChange={(e) => setReportFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <FlaskConical className="w-4 h-4" />
            {submitting ? 'Evaluating soil...' : user ? 'Analyze Soil Health' : 'Sign in to Analyze'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-5">
          {latestResult ? (
            <section className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-5">
              <div>
                <p className="text-xs text-[#4A594C]">Overall Soil Status</p>
                <h2 className="text-xl font-display font-semibold text-[#162318] mt-0.5">{latestResult.analysis.soilStatus}</h2>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8DF] text-left text-xs text-[#4A594C]">
                      <th className="pb-2 font-medium">Parameter</th>
                      <th className="pb-2 font-medium">Measured</th>
                      <th className="pb-2 font-medium">ICAR Range</th>
                      <th className="pb-2 font-medium">Rating</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EB]">
                    {latestResult.analysis.parameters.map((p) => (
                      <tr key={p.name}>
                        <td className="py-2.5 font-medium text-[#162318]">{p.name}</td>
                        <td className="py-2.5 font-data text-[#162318]">{p.value}</td>
                        <td className="py-2.5 text-xs text-[#4A594C]">{p.referenceRange}</td>
                        <td className="py-2.5 text-xs font-medium">
                          <span className={p.rating === 'Optimal' ? 'text-[#15803D]' : p.rating === 'High' ? 'text-[#1A5E3B]' : 'text-amber-700'}>
                            {p.rating}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-[#EDF1EB] text-sm">
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Soil Improvement Guidance</h3>
                  <p className="text-[#4A594C] text-xs leading-relaxed">{latestResult.analysis.improvementGuidance}</p>
                </div>
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Fertilizer Recommendations</h3>
                  <p className="text-[#4A594C] text-xs leading-relaxed">{latestResult.analysis.fertilizerGuidance}</p>
                </div>
              </div>

              <div className="text-xs text-[#4A594C]">
                <strong className="text-[#162318]">Suitable crops for this pH:</strong> {latestResult.analysis.suitableCrops.join(', ')}
              </div>

              {latestResult.aiText && (
                <div className="pt-3 border-t border-[#EDF1EB]">
                  <h3 className="text-xs font-semibold text-[#162318] mb-1.5">Additional Agronomist Action Plan</h3>
                  <p className="text-sm text-[#4A594C] whitespace-pre-wrap leading-relaxed">{latestResult.aiText}</p>
                </div>
              )}

              <p className="text-xs text-[#4A594C] italic">{latestResult.analysis.disclaimer}</p>
            </section>
          ) : (
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-6 text-sm text-[#4A594C] leading-relaxed">
              Enter your lab test values on the left to view nutrient deficiencies, balanced fertilizer suggestions, and suitable crops grounded in ICAR Soil Health Card thresholds.
            </div>
          )}

          {chartData.length > 0 && (
            <section className="bg-white border border-[#E2E8DF] rounded-xl p-6">
              <h2 className="text-sm font-display font-semibold text-[#162318] mb-4">NPK History Comparison (kg/ha)</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDF1EB" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#4A594C' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#4A594C' }} />
                    <Tooltip />
                    <Bar dataKey="N" fill="#1A5E3B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="P" fill="#6BA37C" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="K" fill="#B5CEB8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Soil Test History Table */}
      {history.length > 0 && (
        <section className="bg-white border border-[#E2E8DF] rounded-xl p-6">
          <h2 className="text-base font-display font-semibold text-[#162318] mb-4">Soil Health History</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8DF] text-left text-xs text-[#4A594C]">
                  <th className="pb-2.5 font-medium">Date</th>
                  <th className="pb-2.5 font-medium">Sample</th>
                  <th className="pb-2.5 font-medium text-right">pH</th>
                  <th className="pb-2.5 font-medium text-right">N</th>
                  <th className="pb-2.5 font-medium text-right">P</th>
                  <th className="pb-2.5 font-medium text-right">K</th>
                  <th className="pb-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EB]">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 text-xs text-[#4A594C] font-data">{h.tested_at.slice(0, 10)}</td>
                    <td className="py-2.5 font-medium text-[#162318]">{h.sample_label}</td>
                    <td className="py-2.5 text-right font-data">{h.ph.toFixed(1)}</td>
                    <td className="py-2.5 text-right font-data">{h.nitrogen}</td>
                    <td className="py-2.5 text-right font-data">{h.phosphorus}</td>
                    <td className="py-2.5 text-right font-data">{h.potassium}</td>
                    <td className="py-2.5 text-xs text-[#4A594C]">{h.soil_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
