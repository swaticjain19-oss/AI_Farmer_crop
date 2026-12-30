import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  Plus,
  Trash2,
  Search,
  BookOpen,
  Wrench,
  Square,
} from 'lucide-react';
import { apiFetch } from '../api';
import { INDIAN_LANGUAGES, type User } from '../types';

interface ChatSession {
  id: number;
  title: string;
  language: string;
  updated_at: string;
  last_message?: string;
}

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  language: string;
  related_docs?: Array<{ title: string; filename: string; excerpt: string; score: number }>;
  function_calls?: Array<{ name: string; summary: string }>;
  created_at: string;
}

const SAMPLE_QUESTIONS = [
  'Which crop should I grow in my village this season?',
  'Why are my plant leaves turning yellow?',
  'What is today’s weather advisory for Mysuru?',
  'ನನ್ನ ರಾಗಿ ಬೆಳೆಗೆ ಯಾವ ಗೊಬ್ಬರ ಉತ್ತಮ?',
  'मेरी फसल के लिए PM-KISAN और फसल बीमा की जानकारी दें।',
  'How much water does tomato crop need?',
];

export function ChatbotView({ user, onOpenAuth }: { user: User | null; onOpenAuth: () => void }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [input, setInput] = useState('');
  const [selectedLang, setSelectedLang] = useState('Auto-Detect');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (!user) return;
    loadSessions('');
  }, [user]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function loadSessions(q: string) {
    try {
      const res = await apiFetch<{ sessions: ChatSession[] }>(`/api/chat/sessions${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      setSessions(res.sessions);
      if (res.sessions.length > 0 && !activeSessionId) {
        selectSession(res.sessions[0].id);
      }
    } catch {
      // handled silently
    }
  }

  async function selectSession(id: number) {
    setActiveSessionId(id);
    setError('');
    try {
      const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/chat/sessions/${id}/messages`);
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load conversation.');
    }
  }

  async function handleNewChat(): Promise<number | null> {
    if (!user) {
      onOpenAuth();
      return null;
    }
    setError('');
    try {
      const res = await apiFetch<{ session: ChatSession }>('/api/chat/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Conversation', language: selectedLang }),
      });
      setSessions((prev) => [res.session, ...prev]);
      setActiveSessionId(res.session.id);
      setMessages([]);
      return res.session.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create conversation.');
      return null;
    }
  }

  async function handleDeleteSession(id: number, e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await apiFetch(`/api/chat/sessions/${id}`, { method: 'DELETE' });
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setMessages([]);
        if (remaining.length > 0) selectSession(remaining[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete conversation.');
    }
  }

  async function handleSend(customText?: string) {
    if (!user) {
      onOpenAuth();
      return;
    }
    const text = (customText ?? input).trim();
    if (!text || sending) return;
    setError('');
    setInput('');
    setSending(true);

    try {
      let sid = activeSessionId;
      if (!sid) {
        sid = await handleNewChat();
        if (!sid) {
          setSending(false);
          return;
        }
      }

      const tempUserMsg: ChatMessage = {
        id: Date.now(),
        role: 'user',
        content: text,
        language: selectedLang,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUserMsg]);

      const res = await apiFetch<{ message: ChatMessage; sessionTitle: string }>(`/api/chat/sessions/${sid}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: text, language: selectedLang === 'Auto-Detect' ? 'Auto' : selectedLang.split(' ')[0] }),
      });

      setMessages((prev) => [...prev, res.message]);
      setSessions((prev) =>
        prev.map((s) => (s.id === sid ? { ...s, title: res.sessionTitle, language: res.message.language, updated_at: res.message.created_at } : s))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI advisor.');
    } finally {
      setSending(false);
    }
  }

  function toggleVoiceInput() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setError('Voice recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    const langObj = INDIAN_LANGUAGES.find((l) => l.label === selectedLang);
    const recognition = new SpeechCtor();
    recognition.lang = langObj?.code || 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  function toggleSpeak(msg: ChatMessage) {
    if (!('speechSynthesis' in window)) {
      setError('Text-to-speech is not supported in this browser.');
      return;
    }
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(msg.content);
    const langObj = INDIAN_LANGUAGES.find((l) => l.label.startsWith(msg.language));
    utter.lang = langObj?.code || 'en-IN';
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  }

  if (!user) {
    return (
      <div className="max-w-2xl bg-white border border-[#E2E8DF] rounded-xl p-8 space-y-4">
        <h1 className="text-xl font-display font-semibold text-[#162318]">Multilingual AI Farmer Chatbot</h1>
        <p className="text-sm text-[#4A594C] leading-relaxed">
          Sign in to start private conversations in Kannada, Hindi, English, Telugu, Tamil, Malayalam, Marathi, Bengali, Gujarati, or Punjabi. All chat history, RAG sources, and tool results are saved securely to your account.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg"
        >
          Sign in to start chatting
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#E2E8DF] rounded-2xl overflow-hidden grid lg:grid-cols-12 h-[calc(100vh-148px)] min-h-[580px]">
      {/* Saved History Sidebar */}
      <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#E2E8DF] flex flex-col bg-[#FAFBF9] max-h-56 lg:max-h-full">
        <div className="p-3.5 border-b border-[#E2E8DF] space-y-2.5">
          <button
            type="button"
            onClick={() => handleNewChat()}
            className="w-full px-3 py-2 text-xs font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            New Conversation
          </button>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#4A594C] absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                loadSessions(e.target.value);
              }}
              placeholder="Search chat history..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#D4DDD1] rounded-lg focus:outline-none focus:border-[#1A5E3B]"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-[#EDF1EB]">
          {sessions.length === 0 ? (
            <p className="p-4 text-xs text-[#4A594C]">No saved conversations yet.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => selectSession(s.id)}
                className={`p-3 cursor-pointer flex items-start justify-between gap-2 transition-colors ${activeSessionId === s.id ? 'bg-[#EAF3EC]' : 'hover:bg-[#F1F5EF]'}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[#162318] truncate">{s.title}</p>
                  <p className="text-[11px] text-[#4A594C] mt-0.5">
                    {s.language} · {s.updated_at.slice(0, 10)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(s.id, e)}
                  title="Delete conversation"
                  className="text-[#4A594C] hover:text-red-700 p-1 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Panel */}
      <div className="lg:col-span-9 flex flex-col min-h-0">
        <div className="px-5 py-3 border-b border-[#E2E8DF] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-display font-semibold text-[#162318]">AI Agricultural Advisor</h1>
            <p className="text-xs text-[#4A594C]">Auto-detects Indian languages · Connects to live weather, RAG handbooks, and farm tools</p>
          </div>
          <select
            value={selectedLang}
            onChange={(e) => setSelectedLang(e.target.value)}
            aria-label="Preferred chat language"
            className="px-3 py-1.5 text-xs border border-[#D4DDD1] rounded-lg bg-white text-[#162318]"
          >
            {INDIAN_LANGUAGES.map((l) => (
              <option key={l.label} value={l.label}>{l.label}</option>
            ))}
          </select>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 && (
            <div className="max-w-xl mx-auto py-8 space-y-5">
              <div className="text-center space-y-1.5">
                <h2 className="text-lg font-display font-semibold text-[#162318]">Ask any farming question</h2>
                <p className="text-sm text-[#4A594C]">
                  Type or tap the microphone to speak in Kannada, Hindi, English, Telugu, Tamil, or any Indian language.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {SAMPLE_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="text-left p-3 text-xs text-[#162318] bg-[#F6F8F5] hover:bg-[#EAF3EC] border border-[#E2E8DF] rounded-lg transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-xl px-4 py-3 ${m.role === 'user' ? 'bg-[#1A5E3B] text-white' : 'bg-[#F6F8F5] text-[#162318] border border-[#E2E8DF]'}`}>
                <div className="flex items-center justify-between gap-4 mb-1">
                  <span className={`text-[11px] ${m.role === 'user' ? 'text-white/75' : 'text-[#4A594C]'}`}>
                    {m.role === 'user' ? 'You' : 'KisanMitra Advisor'} · {m.language}
                  </span>
                  {m.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => toggleSpeak(m)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#1A5E3B] hover:underline"
                    >
                      {speakingId === m.id ? <Square className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                      {speakingId === m.id ? 'Stop' : 'Listen'}
                    </button>
                  )}
                </div>
                <div className="text-sm whitespace-pre-wrap leading-relaxed">{m.content}</div>

                {m.role === 'assistant' && m.function_calls && m.function_calls.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-[#E2E8DF] space-y-1">
                    <p className="text-[11px] font-medium text-[#4A594C] inline-flex items-center gap-1">
                      <Wrench className="w-3 h-3" /> Tools used
                    </p>
                    <div className="space-y-0.5">
                      {m.function_calls.map((fc, i) => (
                        <p key={i} className="text-xs text-[#4A594C]">
                          <span className="font-data text-[#162318]">{fc.name}()</span> — {fc.summary}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {m.role === 'assistant' && m.related_docs && m.related_docs.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-[#E2E8DF] space-y-1">
                    <p className="text-[11px] font-medium text-[#4A594C] inline-flex items-center gap-1">
                      <BookOpen className="w-3 h-3" /> Sources
                    </p>
                    {m.related_docs.map((doc, i) => (
                      <p key={i} className="text-xs text-[#4A594C]">
                        {doc.title} ({doc.filename})
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-[#F6F8F5] border border-[#E2E8DF] rounded-xl px-4 py-3 text-sm text-[#4A594C]">
                Thinking and checking agricultural sources...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="mx-5 mb-2 p-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-[#E2E8DF] flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            title={listening ? 'Stop voice input' : 'Speak question'}
            className={`p-2.5 rounded-lg border transition-colors shrink-0 ${listening ? 'bg-red-50 border-red-300 text-red-700' : 'bg-white border-[#D4DDD1] text-[#4A594C] hover:text-[#1A5E3B]'}`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={listening ? 'Listening...' : 'Ask about crops, fertilizers, pests, weather, or schemes...'}
            className="flex-1 px-3.5 py-2.5 text-sm border border-[#D4DDD1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-4 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
