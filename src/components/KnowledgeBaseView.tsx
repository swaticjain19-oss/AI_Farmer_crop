import { useEffect, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { apiFetch } from '../api';

interface DocItem {
  id: number;
  title: string;
  category: string;
  filename: string;
  file_type: string;
  source_label: string;
  chunk_count: number;
  updated_at: string;
}

interface SearchHit {
  documentId: number;
  title: string;
  filename: string;
  category: string;
  excerpt: string;
  score: number;
}

export function KnowledgeBaseView() {
  const [query, setQuery] = useState('');
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);

  async function load(q: string) {
    const res = await apiFetch<{ documents: DocItem[]; results: SearchHit[] }>(
      `/api/knowledge/search${q ? `?q=${encodeURIComponent(q)}` : ''}`
    );
    setDocuments(res.documents);
    setResults(res.results);
    setSearched(Boolean(q.trim()));
  }

  useEffect(() => {
    load('');
  }, []);

  return (
    <div className="space-y-6 max-w-[1220px]">
      <div>
        <h1 className="text-2xl font-display font-semibold text-[#162318]">Agriculture Knowledge Base</h1>
        <p className="text-sm text-[#4A594C] mt-1">
          Indexed handbooks, soil management rules, pest guides, and crop calendars powering Retrieval Augmented Generation (RAG) answers.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load(query.trim());
        }}
        className="flex items-center gap-2 max-w-xl"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#4A594C] absolute left-3 top-2.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search soil pH, blight, fall armyworm, Kharif crops..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
          />
        </div>
        <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg">
          Search
        </button>
      </form>

      {searched && (
        <section className="space-y-3">
          <h2 className="text-base font-display font-semibold text-[#162318]">
            Retrieved Excerpts ({results.length})
          </h2>
          {results.length === 0 ? (
            <p className="text-sm text-[#4A594C] bg-white border border-[#E2E8DF] rounded-xl p-5">
              No matching passages found in the indexed documents.
            </p>
          ) : (
            <div className="space-y-3">
              {results.map((r, i) => (
                <article key={i} className="bg-white border border-[#E2E8DF] rounded-xl p-5 space-y-2">
                  <p className="text-xs text-[#4A594C]">
                    {r.title} · {r.filename} · Relevance <span className="font-data">{r.score}</span>
                  </p>
                  <p className="text-sm text-[#162318] whitespace-pre-wrap leading-relaxed">{r.excerpt}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="bg-white border border-[#E2E8DF] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8DF] flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#1A5E3B]" />
          <h2 className="text-base font-display font-semibold text-[#162318]">Indexed Documents ({documents.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E2E8DF] text-left text-xs text-[#4A594C] bg-[#FAFBF9]">
                <th className="py-2.5 px-5 font-medium">Title</th>
                <th className="py-2.5 px-4 font-medium">Category</th>
                <th className="py-2.5 px-4 font-medium">Format</th>
                <th className="py-2.5 px-4 font-medium text-right">Chunks</th>
                <th className="py-2.5 px-5 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1EB]">
              {documents.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-5">
                    <p className="font-medium text-[#162318]">{d.title}</p>
                    <p className="text-xs text-[#4A594C]">{d.filename} · {d.source_label}</p>
                  </td>
                  <td className="py-3 px-4 text-[#4A594C]">{d.category}</td>
                  <td className="py-3 px-4 font-data text-xs text-[#4A594C]">{d.file_type}</td>
                  <td className="py-3 px-4 text-right font-data text-[#162318]">{d.chunk_count}</td>
                  <td className="py-3 px-5 font-data text-xs text-[#4A594C]">{d.updated_at.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
