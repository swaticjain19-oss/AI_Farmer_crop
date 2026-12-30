import { useEffect, useState } from 'react';
import { Plus, Trash2, Edit2, Calendar } from 'lucide-react';
import { apiFetch } from '../api';
import { INDIAN_STATES, IRRIGATION_TYPES, SOIL_TYPES, type Farm, type FarmerProfile, type User } from '../types';

export function FarmsView({
  user,
  profile,
  onOpenAuth,
}: {
  user: User | null;
  profile: FarmerProfile | null;
  onOpenAuth: () => void;
}) {
  const [farms, setFarms] = useState<Farm[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: '',
    village: profile?.village || '',
    district: profile?.district || '',
    state: profile?.state || 'Karnataka',
    land_area_acres: '1.5',
    soil_type: profile?.soil_type || 'Red Loamy',
    soil_ph: '6.5',
    irrigation_type: profile?.irrigation_availability || 'Borewell',
    crops_cultivated: '',
    sowing_date: '',
    harvesting_date: '',
    notes: '',
  });

  async function loadFarms() {
    if (!user) return;
    try {
      const res = await apiFetch<{ farms: Farm[] }>('/api/farms');
      setFarms(res.farms);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadFarms();
  }, [user]);

  function startEdit(f: Farm) {
    setEditingId(f.id);
    setForm({
      name: f.name,
      village: f.village,
      district: f.district,
      state: f.state,
      land_area_acres: String(f.land_area_acres),
      soil_type: f.soil_type,
      soil_ph: f.soil_ph ? String(f.soil_ph) : '',
      irrigation_type: f.irrigation_type,
      crops_cultivated: f.crops_cultivated,
      sowing_date: f.sowing_date || '',
      harvesting_date: f.harvesting_date || '',
      notes: f.notes,
    });
    setShowForm(true);
  }

  function resetForm() {
    setEditingId(null);
    setShowForm(false);
    setError('');
    setForm({
      name: '',
      village: profile?.village || '',
      district: profile?.district || '',
      state: profile?.state || 'Karnataka',
      land_area_acres: '1.5',
      soil_type: profile?.soil_type || 'Red Loamy',
      soil_ph: '6.5',
      irrigation_type: profile?.irrigation_availability || 'Borewell',
      crops_cultivated: '',
      sowing_date: '',
      harvesting_date: '',
      notes: '',
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (editingId) {
        await apiFetch(`/api/farms/${editingId}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/farms', { method: 'POST', body: JSON.stringify(form) });
      }
      resetForm();
      loadFarms();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save farm.');
    }
  }

  async function handleDelete(id: number) {
    try {
      await apiFetch(`/api/farms/${id}`, { method: 'DELETE' });
      loadFarms();
    } catch {
      // ignore
    }
  }

  if (!user) {
    return (
      <div className="max-w-2xl bg-white border border-[#E2E8DF] rounded-xl p-8 space-y-4">
        <h1 className="text-xl font-display font-semibold text-[#162318]">Farm Management & Crop Calendar</h1>
        <p className="text-sm text-[#4A594C]">Sign in to manage multiple land plots, track soil details, irrigation types, and sowing/harvesting calendars.</p>
        <button type="button" onClick={onOpenAuth} className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">
          Sign in to manage farms
        </button>
      </div>
    );
  }

  const calendarItems = farms.filter((f) => f.sowing_date || f.harvesting_date);

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">My Farms & Crop Calendar</h1>
          <p className="text-sm text-[#4A594C] mt-1">Manage multiple farm plots and track sowing and harvest schedules.</p>
        </div>
        <button
          type="button"
          onClick={() => { resetForm(); setShowForm(true); }}
          className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Add Farm Plot
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-[#162318]">{editingId ? 'Edit Farm Plot' : 'New Farm Plot'}</h2>
          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Plot name</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. North Borewell Field" className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Area (acres)</label>
              <input required type="number" step="0.05" value={form.land_area_acres} onChange={(e) => setForm({ ...form, land_area_acres: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Crops cultivated</label>
              <input value={form.crops_cultivated} onChange={(e) => setForm({ ...form, crops_cultivated: e.target.value })} placeholder="e.g. Ragi, Tur Dal" className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil type</label>
              <select value={form.soil_type} onChange={(e) => setForm({ ...form, soil_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
                {SOIL_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil pH (optional)</label>
              <input type="number" step="0.1" value={form.soil_ph} onChange={(e) => setForm({ ...form, soil_ph: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Irrigation type</label>
              <select value={form.irrigation_type} onChange={(e) => setForm({ ...form, irrigation_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
                {IRRIGATION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">State</label>
              <select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Sowing date</label>
              <input type="date" value={form.sowing_date} onChange={(e) => setForm({ ...form, sowing_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4A594C] mb-1">Expected harvest date</label>
              <input type="date" value={form.harvesting_date} onChange={(e) => setForm({ ...form, harvesting_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button type="submit" className="px-5 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">
              {editingId ? 'Save Changes' : 'Save Farm'}
            </button>
            <button type="button" onClick={resetForm} className="px-4 py-2 text-sm text-[#4A594C] hover:text-[#162318]">
              Cancel
            </button>
          </div>
        </form>
      )}

      {farms.length === 0 ? (
        <div className="bg-white border border-[#E2E8DF] rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-[#4A594C]">No farm plots recorded yet. Add your plots to view your crop calendar and tailored advice.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {farms.map((f) => (
            <article key={f.id} className="bg-white border border-[#E2E8DF] rounded-xl p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#162318]">{f.name}</h3>
                    <p className="text-xs text-[#4A594C]">
                      {[f.village, f.district, f.state].filter(Boolean).join(', ')} · <span className="font-data">{f.land_area_acres}</span> acres
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => startEdit(f)} className="p-1.5 text-[#4A594C] hover:text-[#1A5E3B]" title="Edit farm">
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => handleDelete(f.id)} className="p-1.5 text-[#4A594C] hover:text-red-700" title="Delete farm">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-[#EDF1EB] text-xs text-[#4A594C] space-y-1">
                  <p><strong className="text-[#162318]">Crops:</strong> {f.crops_cultivated || 'Not assigned'}</p>
                  <p><strong className="text-[#162318]">Soil:</strong> {f.soil_type}{f.soil_ph ? ` (pH ${f.soil_ph})` : ''} · {f.irrigation_type}</p>
                  {(f.sowing_date || f.harvesting_date) && (
                    <p className="font-data"><strong className="font-sans text-[#162318]">Dates:</strong> Sow {f.sowing_date || '—'} · Harvest {f.harvesting_date || '—'}</p>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {calendarItems.length > 0 && (
        <section className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#1A5E3B]" />
            <h2 className="text-base font-display font-semibold text-[#162318]">Crop Activity Calendar</h2>
          </div>
          <div className="divide-y divide-[#EDF1EB]">
            {calendarItems.map((f) => (
              <div key={f.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-medium text-[#162318]">{f.name} — {f.crops_cultivated || 'General Plot'}</p>
                  <p className="text-xs text-[#4A594C]">{f.soil_type} · {f.irrigation_type}</p>
                </div>
                <p className="font-data text-xs text-[#4A594C]">
                  Sow: {f.sowing_date || 'TBD'} · Harvest: {f.harvesting_date || 'TBD'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
