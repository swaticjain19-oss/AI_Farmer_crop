import { useEffect, useState } from 'react';
import { RefreshCw, Upload, Trash2, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import type { User } from '../types';

interface OverviewPayload {
  stats: {
    farmers: number;
    docs: number;
    chunks: number;
    chats: number;
    scans: number;
    aiCalls: number;
    failedCalls: number;
    schemes: number;
    events: number;
  };
  recentLogs: Array<{
    id: number;
    feature: string;
    model: string;
    status: string;
    error_message: string | null;
    function_calls_count: number;
    rag_chunks_used: number;
    latency_ms: number;
    created_at: string;
  }>;
}

interface FarmerRow {
  id: number;
  email: string;
  role: string;
  is_active: number;
  full_name: string;
  state: string;
  district: string;
  preferred_language: string;
  farm_count: number;
  created_at: string;
}

interface DocRow {
  id: number;
  title: string;
  category: string;
  filename: string;
  file_type: string;
  chunk_count: number;
  source_label: string;
  updated_at: string;
}

export function AdminDashboardView({ user, onOpenAdminAuth }: { user: User | null; onOpenAdminAuth: () => void }) {
  const [tab, setTab] = useState<'overview' | 'documents' | 'farmers' | 'content' | 'logs'>('overview');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [farmers, setFarmers] = useState<FarmerRow[]>([]);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Upload document state
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('Agriculture Handbook');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Add scheme state
  const [scheme, setScheme] = useState({
    title: '',
    short_code: '',
    category: 'Subsidy',
    summary: '',
    eligibility: '',
    benefits: '',
    application_info: '',
    official_url: 'https://agricoop.nic.in',
  });

  // Add event state
  const [eventForm, setEventForm] = useState({
    title: '',
    event_type: 'KVK Training',
    organizer: '',
    location: '',
    state: 'Karnataka',
    event_date: '',
    description: '',
  });

  // Add verified mandi price
  const [priceForm, setPriceForm] = useState({
    crop_name: '',
    market_name: '',
    district: '',
    state: 'Karnataka',
    min_price: '',
    max_price: '',
    modal_price: '',
    market_date: new Date().toISOString().slice(0, 10),
  });

  async function refreshAll() {
    if (!user || user.role !== 'admin') return;
    try {
      const [ov, fm, dc] = await Promise.all([
        apiFetch<OverviewPayload>('/api/admin/overview'),
        apiFetch<{ farmers: FarmerRow[] }>('/api/admin/farmers'),
        apiFetch<{ documents: DocRow[] }>('/api/admin/documents'),
      ]);
      setOverview(ov);
      setFarmers(fm.farmers);
      setDocs(dc.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }

  useEffect(() => {
    refreshAll();
  }, [user]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-xl bg-white border border-[#E2E8DF] rounded-xl p-8 space-y-4">
        <div className="flex items-center gap-2 text-[#1A5E3B]">
          <ShieldCheck className="w-5 h-5" />
          <h1 className="text-xl font-display font-semibold text-[#162318]">Administrator Console</h1>
        </div>
        <p className="text-sm text-[#4A594C]">
          Sign in with an administrator account to manage farmer accounts, upload RAG agriculture documents, update government schemes & events, and monitor AI usage and failed queries.
        </p>
        <button
          type="button"
          onClick={onOpenAdminAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg"
        >
          Open Admin Sign In
        </button>
      </div>
    );
  }

  async function handleDocUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('title', docTitle || docFile.name);
      fd.append('category', docCategory);
      fd.append('file', docFile);
      const res = await apiFetch<{ chunkCount: number }>('/api/admin/documents', { method: 'POST', body: fd });
      setNotice(`Indexed document into ${res.chunkCount} searchable chunks.`);
      setDocTitle('');
      setDocFile(null);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    }
  }

  async function handleSync() {
    setSyncing(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ scanned: number; indexed: number }>('/api/admin/documents/sync', { method: 'POST' });
      setNotice(`Knowledge base sync complete: scanned ${res.scanned} files, ${res.indexed} indexed.`);
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleDeleteDoc(id: number) {
    try {
      await apiFetch(`/api/admin/documents/${id}`, { method: 'DELETE' });
      setNotice('Document removed from knowledge base.');
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function toggleFarmer(id: number, active: boolean) {
    try {
      await apiFetch(`/api/admin/farmers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: active }),
      });
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleAddScheme(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/schemes', { method: 'POST', body: JSON.stringify(scheme) });
      setNotice('Government scheme published and farmer alert created.');
      setScheme({ title: '', short_code: '', category: 'Subsidy', summary: '', eligibility: '', benefits: '', application_info: '', official_url: 'https://agricoop.nic.in' });
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add scheme.');
    }
  }

  async function handleAddEvent(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/events', { method: 'POST', body: JSON.stringify(eventForm) });
      setNotice('Agricultural event published.');
      setEventForm({ title: '', event_type: 'KVK Training', organizer: '', location: '', state: 'Karnataka', event_date: '', description: '' });
      refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add event.');
    }
  }

  async function handleAddPrice(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/market-prices', { method: 'POST', body: JSON.stringify(priceForm) });
      setNotice('Verified market price entry saved.');
      setPriceForm({ ...priceForm, crop_name: '', market_name: '', min_price: '', max_price: '', modal_price: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save price entry.');
    }
  }

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Admin Dashboard</h1>
          <p className="text-sm text-[#4A594C] mt-1">Manage farmers, RAG documents, schemes, events, verified market entries, and AI usage logs.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EAEFE7] rounded-lg">
          {(['overview', 'documents', 'farmers', 'content', 'logs'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${tab === t ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C]'}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {notice && <div className="p-3 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">{notice}</div>}
      {error && <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">{error}</div>}

      {tab === 'overview' && overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
            <p className="text-xs text-[#4A594C]">Registered Farmers</p>
            <p className="text-2xl font-display font-semibold tabular-nums mt-1">{overview.stats.farmers}</p>
          </div>
          <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
            <p className="text-xs text-[#4A594C]">RAG Documents / Chunks</p>
            <p className="text-2xl font-display font-semibold tabular-nums mt-1">{overview.stats.docs} / {overview.stats.chunks}</p>
          </div>
          <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
            <p className="text-xs text-[#4A594C]">AI Requests (Failed)</p>
            <p className="text-2xl font-display font-semibold tabular-nums mt-1">{overview.stats.aiCalls} ({overview.stats.failedCalls})</p>
          </div>
          <div className="bg-white border border-[#E2E8DF] rounded-xl p-5">
            <p className="text-xs text-[#4A594C]">Chat Messages / Leaf Scans</p>
            <p className="text-2xl font-display font-semibold tabular-nums mt-1">{overview.stats.chats} / {overview.stats.scans}</p>
          </div>
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-6">
          <form onSubmit={handleDocUpload} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-display font-semibold text-[#162318]">Upload & Index Knowledge Document</h2>
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing}
                className="px-3.5 py-1.5 text-xs font-medium text-[#1A5E3B] border border-[#1A5E3B]/30 rounded-lg inline-flex items-center gap-1.5 hover:bg-[#EAF3EC]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Folder'}
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Document title" className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              <select value={docCategory} onChange={(e) => setDocCategory(e.target.value)} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
                <option>Agriculture Handbook</option>
                <option>Soil Management</option>
                <option>Pest Management</option>
                <option>Fertilizer Guide</option>
                <option>Government Scheme</option>
                <option>Crop Calendar</option>
              </select>
              <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-[#C7D3C2] rounded-lg cursor-pointer text-xs text-[#4A594C]">
                <Upload className="w-4 h-4 text-[#1A5E3B]" />
                <span className="truncate">{docFile ? docFile.name : 'PDF, DOCX, TXT, CSV'}</span>
                <input type="file" accept=".pdf,.docx,.txt,.csv,.md" className="hidden" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
              </label>
            </div>
            <button type="submit" disabled={!docFile} className="px-5 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg disabled:opacity-50">
              Upload & Index
            </button>
          </form>

          <section className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#FAFBF9] text-left text-xs text-[#4A594C]">
                  <th className="py-2.5 px-4 font-medium">Document</th>
                  <th className="py-2.5 px-4 font-medium">Category</th>
                  <th className="py-2.5 px-4 font-medium text-right">Chunks</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EB]">
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#162318]">{d.title}</p>
                      <p className="text-xs text-[#4A594C]">{d.filename} · {d.file_type}</p>
                    </td>
                    <td className="py-3 px-4 text-[#4A594C]">{d.category}</td>
                    <td className="py-3 px-4 text-right font-data">{d.chunk_count}</td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => handleDeleteDoc(d.id)} className="text-[#4A594C] hover:text-red-700 p-1" title="Remove document">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {tab === 'farmers' && (
        <section className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#FAFBF9] text-left text-xs text-[#4A594C]">
                  <th className="py-2.5 px-4 font-medium">Farmer</th>
                  <th className="py-2.5 px-4 font-medium">Location</th>
                  <th className="py-2.5 px-4 font-medium">Language</th>
                  <th className="py-2.5 px-4 font-medium text-right">Farms</th>
                  <th className="py-2.5 px-4 font-medium text-right">Account</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EB]">
                {farmers.map((f) => (
                  <tr key={f.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#162318]">{f.full_name || '—'}</p>
                      <p className="text-xs text-[#4A594C]">{f.email} · {f.role}</p>
                    </td>
                    <td className="py-3 px-4 text-[#4A594C]">{[f.district, f.state].filter(Boolean).join(', ') || '—'}</td>
                    <td className="py-3 px-4 text-[#4A594C]">{f.preferred_language}</td>
                    <td className="py-3 px-4 text-right font-data">{f.farm_count}</td>
                    <td className="py-3 px-4 text-right">
                      {f.role === 'farmer' ? (
                        <button
                          type="button"
                          onClick={() => toggleFarmer(f.id, !f.is_active)}
                          className="text-xs font-medium text-[#1A5E3B] hover:underline"
                        >
                          {f.is_active ? 'Active (Deactivate)' : 'Disabled (Enable)'}
                        </button>
                      ) : (
                        <span className="text-xs text-[#4A594C]">Admin</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'content' && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <form onSubmit={handleAddScheme} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
            <h2 className="text-base font-display font-semibold text-[#162318]">Add Government Scheme</h2>
            <input required placeholder="Scheme title" value={scheme.title} onChange={(e) => setScheme({ ...scheme, title: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Short code" value={scheme.short_code} onChange={(e) => setScheme({ ...scheme, short_code: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              <input required placeholder="Category" value={scheme.category} onChange={(e) => setScheme({ ...scheme, category: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            </div>
            <textarea required rows={2} placeholder="Summary" value={scheme.summary} onChange={(e) => setScheme({ ...scheme, summary: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <input required placeholder="Eligibility" value={scheme.eligibility} onChange={(e) => setScheme({ ...scheme, eligibility: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <input required placeholder="Benefits" value={scheme.benefits} onChange={(e) => setScheme({ ...scheme, benefits: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <input required placeholder="Application steps" value={scheme.application_info} onChange={(e) => setScheme({ ...scheme, application_info: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <input required type="url" placeholder="https://official-url.gov.in" value={scheme.official_url} onChange={(e) => setScheme({ ...scheme, official_url: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">Publish Scheme</button>
          </form>

          <div className="space-y-6">
            <form onSubmit={handleAddEvent} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
              <h2 className="text-base font-display font-semibold text-[#162318]">Add Agriculture Event</h2>
              <input required placeholder="Event title" value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Type (KVK Training, Seminar...)" value={eventForm.event_type} onChange={(e) => setEventForm({ ...eventForm, event_type: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
                <input required type="date" value={eventForm.event_date} onChange={(e) => setEventForm({ ...eventForm, event_date: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Organizer" value={eventForm.organizer} onChange={(e) => setEventForm({ ...eventForm, organizer: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
                <input required placeholder="Location" value={eventForm.location} onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              </div>
              <textarea required rows={2} placeholder="Description" value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">Publish Event</button>
            </form>

            <form onSubmit={handleAddPrice} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
              <h2 className="text-base font-display font-semibold text-[#162318]">Log Verified Mandi Price</h2>
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Crop name" value={priceForm.crop_name} onChange={(e) => setPriceForm({ ...priceForm, crop_name: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
                <input required placeholder="APMC Market name" value={priceForm.market_name} onChange={(e) => setPriceForm({ ...priceForm, market_name: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
                <input required placeholder="District" value={priceForm.district} onChange={(e) => setPriceForm({ ...priceForm, district: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
                <input required type="date" value={priceForm.market_date} onChange={(e) => setPriceForm({ ...priceForm, market_date: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input required type="number" placeholder="Min ₹" value={priceForm.min_price} onChange={(e) => setPriceForm({ ...priceForm, min_price: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
                <input required type="number" placeholder="Max ₹" value={priceForm.max_price} onChange={(e) => setPriceForm({ ...priceForm, max_price: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
                <input required type="number" placeholder="Modal ₹" value={priceForm.modal_price} onChange={(e) => setPriceForm({ ...priceForm, modal_price: e.target.value })} className="px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
              </div>
              <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">Save Price Record</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'logs' && overview && (
        <section className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8DF] bg-[#FAFBF9] text-left text-xs text-[#4A594C]">
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-4 font-medium">Feature</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Tools / RAG</th>
                  <th className="py-2.5 px-4 font-medium text-right">Latency</th>
                  <th className="py-2.5 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1EB]">
                {overview.recentLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-sm text-[#4A594C]">No AI activity recorded yet.</td>
                  </tr>
                ) : (
                  overview.recentLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-data text-xs text-[#4A594C] whitespace-nowrap">{l.created_at}</td>
                      <td className="py-2.5 px-4 font-medium text-[#162318]">{l.feature}</td>
                      <td className="py-2.5 px-4 text-xs">
                        <span className={l.status === 'ok' ? 'text-[#15803D]' : 'text-red-700'}>{l.status}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-data text-xs text-[#4A594C]">{l.function_calls_count} / {l.rag_chunks_used}</td>
                      <td className="py-2.5 px-4 text-right font-data text-xs text-[#4A594C]">{l.latency_ms} ms</td>
                      <td className="py-2.5 px-4 text-xs text-red-700">{l.error_message || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
