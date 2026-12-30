import { useEffect, useState } from 'react';
import { Upload, ScanSearch, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../api';
import { IMAGES, type DiseaseReport, type User } from '../types';

interface ScanOutput {
  cropName: string;
  possibleDisease: string;
  visibleSymptoms: string[];
  confidenceNote: string;
  isUnclearPhoto: boolean;
  possibleCauses: string;
  preventiveMeasures: string;
  suggestedTreatment: string;
  whenToContactExpert: string;
}

export function DiseaseDetectionView({ user, onOpenAuth }: { user: User | null; onOpenAuth: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanOutput | null>(null);
  const [history, setHistory] = useState<DiseaseReport[]>([]);

  useEffect(() => {
    if (!user) return;
    loadReports();
  }, [user]);

  async function loadReports() {
    try {
      const res = await apiFetch<{ reports: DiseaseReport[] }>('/api/disease-reports');
      setHistory(res.reports);
    } catch {
      // ignore
    }
  }

  function handleFileChange(selected: File | null) {
    setFile(selected);
    setResult(null);
    setError('');
    if (selected) {
      setPreview(URL.createObjectURL(selected));
    } else {
      setPreview('');
    }
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!file) {
      setError('Select a clear leaf or crop photograph first.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      if (notes.trim()) fd.append('notes', notes.trim());
      const res = await apiFetch<{ analysis: ScanOutput }>('/api/disease-reports', {
        method: 'POST',
        body: fd,
      });
      setResult(res.analysis);
      loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze photograph.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8 max-w-[1220px]">
      <div className="bg-white border border-[#E2E8DF] rounded-2xl overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 p-6 sm:p-8 flex flex-col justify-center gap-2">
          <p className="text-xs font-medium text-[#4A594C]">Multimodal Leaf Inspection</p>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Crop Disease Detection</h1>
          <p className="text-sm text-[#4A594C] max-w-2xl leading-relaxed">
            Upload a sharp, daylight photograph of an affected leaf or stem to screen for possible fungal blight, pest damage, leaf discoloration, or nutrient deficiency. Photo checks are screening aids—never definitive laboratory diagnoses.
          </p>
        </div>
        <div className="lg:col-span-4 min-h-[170px] bg-[#EAF3EC]">
          <img
            src={IMAGES.diseaseSample}
            alt="Example tomato leaf showing early yellowing blight spots"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAnalyze} className="lg:col-span-5 bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
          <label className="block border-2 border-dashed border-[#C7D3C2] rounded-xl p-6 text-center cursor-pointer hover:bg-[#F6F8F5] transition-colors">
            {preview ? (
              <img src={preview} alt="Selected leaf preview" className="max-h-56 mx-auto rounded-lg object-contain mb-3" />
            ) : (
              <Upload className="w-7 h-7 text-[#1A5E3B] mx-auto mb-2" />
            )}
            <span className="block text-sm font-medium text-[#162318]">
              {file ? file.name : 'Choose a crop or leaf photo'}
            </span>
            <span className="block text-xs text-[#4A594C] mt-1">JPG, PNG, or WebP · max 8 MB</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
            />
          </label>

          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Optional field observations</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Spotted on lower leaves after 3 days of rain..."
              className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg"
            />
          </div>

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <ScanSearch className="w-4 h-4" />
            {loading ? 'Inspecting photo...' : user ? 'Analyze Leaf Photo' : 'Sign in to Scan'}
          </button>
        </form>

        <div className="lg:col-span-7">
          {result ? (
            <section className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
              {result.isUnclearPhoto && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>The uploaded image may be unclear or too distant for reliable visual screening. Try retaking a close-up in bright daylight.</span>
                </div>
              )}
              <div>
                <p className="text-xs text-[#4A594C]">Detected Crop · {result.cropName}</p>
                <h2 className="text-xl font-display font-semibold text-[#162318] mt-0.5">{result.possibleDisease}</h2>
                <p className="text-xs text-[#4A594C] mt-1">{result.confidenceNote}</p>
              </div>

              <div className="space-y-3 pt-3 border-t border-[#EDF1EB] text-sm">
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Visible Symptoms</h3>
                  <ul className="list-disc pl-5 text-[#4A594C] space-y-0.5">
                    {result.visibleSymptoms.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Possible Causes</h3>
                  <p className="text-[#4A594C] leading-relaxed">{result.possibleCauses}</p>
                </div>
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Preventive Measures</h3>
                  <p className="text-[#4A594C] leading-relaxed">{result.preventiveMeasures}</p>
                </div>
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">Suggested Treatment</h3>
                  <p className="text-[#4A594C] leading-relaxed">{result.suggestedTreatment}</p>
                </div>
                <div>
                  <h3 className="font-medium text-[#162318] mb-1">When to Contact an Agricultural Expert</h3>
                  <p className="text-[#4A594C] leading-relaxed">{result.whenToContactExpert}</p>
                </div>
              </div>
            </section>
          ) : (
            <div className="bg-white border border-[#E2E8DF] rounded-xl p-6 text-sm text-[#4A594C] leading-relaxed">
              For the most helpful visual inspection, photograph one affected leaf up close against a neutral background in natural morning daylight. Avoid flash glare or distant canopy shots.
            </div>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-base font-display font-semibold text-[#162318]">Previous Leaf Scans</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {history.map((r) => (
              <article key={r.id} className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
                <div className="h-36 bg-[#F1F5EF]">
                  <img src={r.imageUrl} alt={`${r.crop_name} leaf scan`} className="w-full h-full object-cover" />
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-xs text-[#4A594C]">{r.crop_name} · {r.created_at.slice(0, 10)}</p>
                  <h3 className="text-sm font-medium text-[#162318]">{r.possible_disease}</h3>
                  <p className="text-xs text-[#4A594C] line-clamp-2">{r.suggested_treatment}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
