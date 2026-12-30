import { useEffect, useState } from 'react';
import { Bell, Check, Plus, Save } from 'lucide-react';
import { apiFetch } from '../api';
import {
  IMAGES,
  INDIAN_LANGUAGES,
  INDIAN_STATES,
  IRRIGATION_TYPES,
  SOIL_TYPES,
  type FarmerProfile,
  type NotificationItem,
  type User,
} from '../types';

export function NotificationsView({ user, onOpenAuth }: { user: User | null; onOpenAuth: () => void }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [category, setCategory] = useState('Irrigation Reminder');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState('');

  async function load() {
    if (!user) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, [user]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({ category, title, message, due_date: dueDate || null, severity: 'info' }),
      });
      setTitle('');
      setMessage('');
      setDueDate('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    }
  }

  async function markRead(id: number) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      load();
    } catch {
      // ignore
    }
  }

  if (!user) {
    return (
      <div className="max-w-2xl bg-white border border-[#E2E8DF] rounded-xl p-8 space-y-4">
        <h1 className="text-xl font-display font-semibold text-[#162318]">Alerts & Farm Reminders</h1>
        <p className="text-sm text-[#4A594C]">Sign in to create irrigation, fertilizer, sowing, and harvest reminders and view weather/scheme alerts.</p>
        <button type="button" onClick={onOpenAuth} className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">
          Sign in to manage alerts
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div>
        <h1 className="text-2xl font-display font-semibold text-[#162318]">Alerts & Reminders</h1>
        <p className="text-sm text-[#4A594C] mt-1">Track weather advisories, irrigation schedules, fertilizer top-dressing, sowing, and harvest dates.</p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAdd} className="lg:col-span-4 bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-[#162318] flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#1A5E3B]" />
            Add Reminder
          </h2>
          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">{error}</p>}
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
              <option>Irrigation Reminder</option>
              <option>Fertilizer Reminder</option>
              <option>Sowing Reminder</option>
              <option>Harvest Reminder</option>
              <option>Weather Alert</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Title</label>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Top-dress Urea for Ragi" className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Notes</label>
            <textarea required rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Short reminder note..." className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Due date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <button type="submit" className="w-full px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg">
            Save Reminder
          </button>
        </form>

        <section className="lg:col-span-8 bg-white border border-[#E2E8DF] rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Bell className="w-4 h-4 text-[#1A5E3B]" />
            <h2 className="text-base font-display font-semibold text-[#162318]">Active Notifications ({items.length})</h2>
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-[#4A594C]">No alerts right now.</p>
          ) : (
            <div className="divide-y divide-[#EDF1EB]">
              {items.map((n) => (
                <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className={n.is_read ? 'opacity-60' : ''}>
                    <p className="text-xs text-[#4A594C]">
                      {n.category}
                      {n.due_date ? ` · Due ${n.due_date}` : ''}
                      {n.is_read ? ' · Read' : ''}
                    </p>
                    <p className="text-sm font-medium text-[#162318] mt-0.5">{n.title}</p>
                    <p className="text-xs text-[#4A594C] mt-1 leading-relaxed">{n.message}</p>
                  </div>
                  {!n.is_read && n.user_id !== null && (
                    <button
                      type="button"
                      onClick={() => markRead(n.id)}
                      className="text-xs text-[#1A5E3B] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function ProfileView({
  user,
  profile,
  onProfileUpdated,
  onOpenAuth,
}: {
  user: User | null;
  profile: FarmerProfile | null;
  onProfileUpdated: (p: FarmerProfile) => void;
  onOpenAuth: () => void;
}) {
  const [form, setForm] = useState({
    full_name: profile?.full_name || '',
    mobile_number: profile?.mobile_number || '',
    state: profile?.state || 'Karnataka',
    district: profile?.district || '',
    village: profile?.village || '',
    preferred_language: profile?.preferred_language || 'English',
    land_area_acres: String(profile?.land_area_acres ?? 0),
    soil_type: profile?.soil_type || 'Red Loamy',
    irrigation_availability: profile?.irrigation_availability || 'Borewell',
    main_crops: profile?.main_crops || '',
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (profile) {
      setForm({
        full_name: profile.full_name || '',
        mobile_number: profile.mobile_number || '',
        state: profile.state || 'Karnataka',
        district: profile.district || '',
        village: profile.village || '',
        preferred_language: profile.preferred_language || 'English',
        land_area_acres: String(profile.land_area_acres ?? 0),
        soil_type: profile.soil_type || 'Red Loamy',
        irrigation_availability: profile.irrigation_availability || 'Borewell',
        main_crops: profile.main_crops || '',
      });
    }
  }, [profile]);

  if (!user) {
    return (
      <div className="max-w-2xl bg-white border border-[#E2E8DF] rounded-xl p-8 space-y-4">
        <h1 className="text-xl font-display font-semibold text-[#162318]">Farmer Profile</h1>
        <p className="text-sm text-[#4A594C]">Sign in to save your location, preferred language, land area, soil type, and main crops.</p>
        <button type="button" onClick={onOpenAuth} className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">
          Sign in
        </button>
      </div>
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await apiFetch<{ profile: FarmerProfile }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ ...form, land_area_acres: Number(form.land_area_acres) || 0 }),
      });
      onProfileUpdated(res.profile);
      setMessage('Profile saved. AI recommendations will now reflect your updated details.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center gap-4">
        <img
          src={IMAGES.farmerAvatar}
          alt="Farmer profile avatar"
          referrerPolicy="no-referrer"
          className="w-16 h-16 rounded-full object-cover border border-[#E2E8DF]"
        />
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">{profile?.full_name || user.email}</h1>
          <p className="text-sm text-[#4A594C]">{user.email} · {user.role === 'admin' ? 'Administrator' : 'Registered Farmer'}</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-4">
        {message && <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3">{message}</p>}
        {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>}

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Full name</label>
            <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Mobile number</label>
            <input value={form.mobile_number} onChange={(e) => setForm({ ...form, mobile_number: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">State</label>
            <select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
              {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">District</label>
            <input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Village</label>
            <input value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Preferred language</label>
            <select value={form.preferred_language} onChange={(e) => setForm({ ...form, preferred_language: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
              {INDIAN_LANGUAGES.filter((l) => l.label !== 'Auto-Detect').map((l) => (
                <option key={l.label} value={l.label.split(' ')[0]}>{l.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Total land area (acres)</label>
            <input type="number" step="0.1" value={form.land_area_acres} onChange={(e) => setForm({ ...form, land_area_acres: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg font-data" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Primary soil type</label>
            <select value={form.soil_type} onChange={(e) => setForm({ ...form, soil_type: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
              {SOIL_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Irrigation availability</label>
            <select value={form.irrigation_availability} onChange={(e) => setForm({ ...form, irrigation_availability: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white">
              {IRRIGATION_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#4A594C] mb-1">Main crops cultivated</label>
            <input value={form.main_crops} onChange={(e) => setForm({ ...form, main_crops: e.target.value })} className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg" />
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg inline-flex items-center gap-2"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>
    </div>
  );
}
