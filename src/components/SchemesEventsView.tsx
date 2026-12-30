import { useEffect, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { apiFetch } from '../api';

interface Scheme {
  id: number;
  title: string;
  short_code: string;
  category: string;
  summary: string;
  eligibility: string;
  benefits: string;
  application_info: string;
  deadline_note: string;
  official_url: string;
  state_scope: string;
  last_updated: string;
}

interface AgriEvent {
  id: number;
  title: string;
  event_type: string;
  organizer: string;
  location: string;
  state: string;
  event_date: string;
  description: string;
  registration_url: string;
  last_updated: string;
}

export function SchemesEventsView() {
  const [tab, setTab] = useState<'schemes' | 'events'>('schemes');
  const [query, setQuery] = useState('');
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [events, setEvents] = useState<AgriEvent[]>([]);

  useEffect(() => {
    apiFetch<{ schemes: Scheme[] }>(`/api/schemes${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then((res) => setSchemes(res.schemes))
      .catch(() => {});
  }, [query]);

  useEffect(() => {
    apiFetch<{ events: AgriEvent[] }>('/api/events')
      .then((res) => setEvents(res.events))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#162318]">Government Schemes & Events</h1>
          <p className="text-sm text-[#4A594C] mt-1">
            Official agricultural schemes, KVK trainings, workshops, and exhibitions with source links and updated dates.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#EAEFE7] rounded-lg">
          <button
            type="button"
            onClick={() => setTab('schemes')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${tab === 'schemes' ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C]'}`}
          >
            Government Schemes
          </button>
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${tab === 'events' ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C]'}`}
          >
            KVK & Agri Events
          </button>
        </div>
      </div>

      {tab === 'schemes' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-[#4A594C] absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search schemes (PM-KISAN, insurance, soil)..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
            />
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {schemes.map((s) => (
              <article key={s.id} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#4A594C]">{s.short_code} · {s.category} · {s.state_scope}</p>
                    <h2 className="text-base font-display font-semibold text-[#162318] mt-0.5">{s.title}</h2>
                  </div>
                  <a
                    href={s.official_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1A5E3B] hover:underline whitespace-nowrap shrink-0"
                  >
                    Official portal <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-sm text-[#4A594C] leading-relaxed">{s.summary}</p>
                <div className="text-xs text-[#4A594C] space-y-1.5 pt-2 border-t border-[#EDF1EB]">
                  <p><strong className="text-[#162318]">Benefits:</strong> {s.benefits}</p>
                  <p><strong className="text-[#162318]">Eligibility:</strong> {s.eligibility}</p>
                  <p><strong className="text-[#162318]">How to apply:</strong> {s.application_info}</p>
                  <p className="font-data"><strong className="font-sans text-[#162318]">Deadline:</strong> {s.deadline_note} · Updated {s.last_updated}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === 'events' && (
        <div className="grid md:grid-cols-2 gap-4">
          {events.map((ev) => (
            <article key={ev.id} className="bg-white border border-[#E2E8DF] rounded-xl p-6 space-y-2.5">
              <p className="text-xs text-[#4A594C]">
                {ev.event_type} · {ev.state} · <span className="font-data">{ev.event_date}</span>
              </p>
              <h2 className="text-base font-display font-semibold text-[#162318]">{ev.title}</h2>
              <p className="text-sm text-[#4A594C] leading-relaxed">{ev.description}</p>
              <div className="text-xs text-[#4A594C] pt-2 border-t border-[#EDF1EB] flex flex-wrap items-center justify-between gap-2">
                <span>{ev.organizer} · {ev.location}</span>
                {ev.registration_url && (
                  <a
                    href={ev.registration_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#1A5E3B] hover:underline whitespace-nowrap shrink-0"
                  >
                    Details <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
