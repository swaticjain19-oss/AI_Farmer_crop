import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  ImagePlus,
  RotateCcw,
  Volume2,
  Square,
  X,
  BookOpen,
  Wrench,
  History,
} from 'lucide-react';
import { apiFetch } from '../api';
import { INDIAN_LANGUAGES, type User } from '../types';

interface HomeChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  language: string;
  imagePreview?: string;
  related_docs?: Array<{ title: string; filename: string; excerpt?: string }>;
  function_calls?: Array<{ name: string; summary: string }>;
  created_at: string;
}

const WELCOME_MESSAGE = `Namaste! Welcome to AI Farmer Crop Advisor 🌱

I am your intelligent farming assistant. I can help you with:

🌾 Crop recommendations
🌱 Soil testing and analysis
🦠 Crop disease identification
💧 Irrigation guidance
🧪 Fertilizer recommendations
🌦️ Weather information
💰 Agricultural market prices
🏛️ Government schemes

Ask me any farming question in your preferred Indian language!`;

const SUGGESTED_QUESTIONS = [
  'Which crop is suitable for my soil?',
  'How can I improve soil fertility?',
  'Identify my crop disease.',
  'Which fertilizer should I use?',
  'What is the best season for growing tomatoes?',
  'How can I increase crop yield?',
];

function renderFormattedText(text: string) {
  return text.split('\n').map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).filter(Boolean);
    return (
      <div key={lineIdx} className={line === '' ? 'h-2' : ''}>
        {parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={pIdx} className="font-semibold">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('_') && part.endsWith('_')) {
            return (
              <em key={pIdx} className="italic opacity-85">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <span key={pIdx}>{part}</span>;
        })}
      </div>
    );
  });
}

export function HomeChatbot({
  user,
  onOpenAuth,
  onOpenFullChat,
}: {
  user: User | null;
  onOpenAuth: () => void;
  onOpenFullChat: () => void;
}) {
  const [messages, setMessages] = useState<HomeChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const [selectedLang, setSelectedLang] = useState('Auto-Detect');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      const el = scrollAreaRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [imagePreview]);

  function handleSelectImage(file: File | null) {
    setError('');
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    if (!file) {
      setImageFile(null);
      setImagePreview('');
      return;
    }
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError('Please upload a JPG, PNG, or WebP crop photograph.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Image must be smaller than 8 MB.');
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  function handleClearConversation() {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
    setMessages([]);
    setSessionId(null);
    setInput('');
    setError('');
    handleSelectImage(null);
  }

  async function handleSend(customPrompt?: string) {
    const text = (customPrompt ?? input).trim();
    if ((!text && !imageFile) || sending) return;

    setError('');
    setInput('');
    setSending(true);

    const attachedFile = imageFile;
    const attachedPreview = attachedFile ? imagePreview : '';
    setImageFile(null);
    setImagePreview('');

    const userMsg: HomeChatMessage = {
      id: Date.now(),
      role: 'user',
      content: text || 'Please identify any disease or issue visible in this crop photograph.',
      language: selectedLang === 'Auto-Detect' ? 'Auto' : selectedLang.split(' ')[0],
      imagePreview: attachedPreview || undefined,
      created_at: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);

    try {
      const fd = new FormData();
      fd.append('message', text);
      fd.append('language', selectedLang === 'Auto-Detect' ? 'Auto' : selectedLang.split(' ')[0]);
      if (sessionId) fd.append('sessionId', String(sessionId));
      fd.append('history', JSON.stringify(nextHistory.slice(0, -1)));
      if (attachedFile) fd.append('image', attachedFile);

      const res = await apiFetch<{
        sessionId: number | null;
        savedToAccount: boolean;
        message: HomeChatMessage;
      }>('/api/chat/home', {
        method: 'POST',
        body: fd,
      });

      if (res.sessionId) setSessionId(res.sessionId);
      setMessages((prev) => [...prev, res.message]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the AI advisor right now. Please try again.');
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
      setError('Voice recognition is not supported in this browser. Try Google Chrome or Microsoft Edge.');
      return;
    }

    const langObj = INDIAN_LANGUAGES.find((l) => l.label === selectedLang);
    const recognition = new SpeechCtor();
    recognition.lang = langObj?.code || 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setError('Microphone input could not be captured. Please check microphone permissions.');
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setError('');
    setListening(true);
    recognition.start();
  }

  function toggleSpeak(msg: HomeChatMessage) {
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
    const cleanText = msg.content.replace(/\*\*/g, '').replace(/_/g, '');
    const utter = new SpeechSynthesisUtterance(cleanText);
    const langObj = INDIAN_LANGUAGES.find((l) => l.label.startsWith(msg.language));
    utter.lang = langObj?.code || 'en-IN';
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  }

  return (
    <div className="w-full max-w-[850px] mx-auto">
      {/* Centered Heading */}
      <div className="text-center mb-6 space-y-2">
        <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-display font-semibold text-white tracking-tight text-balance drop-shadow-sm">
          Your Smart Farming Assistant 🌱
        </h1>
        <p className="text-sm sm:text-base text-white/90 max-w-xl mx-auto leading-relaxed">
          Ask anything about farming, crops, soil, fertilizers and plant diseases.
        </p>
      </div>

      {/* Glassmorphism Chat Container */}
      <div className="bg-white/92 backdrop-blur-md border border-white/70 rounded-3xl shadow-[0_24px_60px_-16px_rgba(16,42,24,0.38)] overflow-hidden flex flex-col">
        {/* Top Toolbar inside Chat Container */}
        <div className="px-4 sm:px-6 py-3 border-b border-[#DCE5D8] bg-white/70 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#4A594C] flex items-center gap-2">
            <span className="font-medium text-[#162318]">KisanMitra Advisor</span>
            <span aria-hidden="true">·</span>
            <span>{user ? 'Conversations saved to your account' : 'Instant preview chat'}</span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              aria-label="Select chat language"
              className="px-2.5 py-1.5 text-xs border border-[#CED9CA] rounded-lg bg-white text-[#162318] focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/20"
            >
              {INDIAN_LANGUAGES.map((l) => (
                <option key={l.label} value={l.label}>
                  {l.label}
                </option>
              ))}
            </select>

            {user && (
              <button
                type="button"
                onClick={onOpenFullChat}
                className="px-2.5 py-1.5 text-xs font-medium text-[#1A5E3B] hover:bg-[#EAF3EC] rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                title="View saved chat history"
              >
                <History className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">History</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClearConversation}
              className="px-2.5 py-1.5 text-xs font-medium text-[#4A594C] hover:text-[#162318] hover:bg-[#EEF2EC] rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              title="Clear conversation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </div>
        </div>

        {/* Scrollable Chat History Area */}
        <div
          ref={scrollAreaRef}
          className="px-4 sm:px-6 py-5 space-y-4 max-h-[400px] sm:max-h-[430px] overflow-y-auto"
        >
          {/* Welcome Message */}
          <div className="flex justify-start animate-km-fade-in">
            <div className="max-w-[92%] sm:max-w-[85%] bg-[#F4F8F3] border border-[#DCE5D8] text-[#162318] rounded-2xl rounded-tl-md px-5 py-4 text-sm leading-relaxed">
              <div className="whitespace-pre-wrap">{WELCOME_MESSAGE}</div>
            </div>
          </div>

          {/* Conversation Messages */}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex animate-km-fade-in ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#1A5E3B] text-white rounded-tr-md'
                    : 'bg-[#F4F8F3] text-[#162318] border border-[#DCE5D8] rounded-tl-md'
                }`}
              >
                <div className="flex items-center justify-between gap-4 mb-1">
                  <span className={`text-[11px] ${m.role === 'user' ? 'text-white/75' : 'text-[#4A594C]'}`}>
                    {m.role === 'user' ? 'You' : 'KisanMitra'} · {m.language}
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

                {m.imagePreview && (
                  <img
                    src={m.imagePreview}
                    alt="Uploaded crop leaf"
                    className="max-h-48 rounded-xl object-cover mb-2.5 border border-white/25"
                  />
                )}

                <div className="space-y-0.5">{renderFormattedText(m.content)}</div>

                {m.role === 'assistant' && m.function_calls && m.function_calls.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-[#DCE5D8] space-y-0.5">
                    <p className="text-[11px] font-medium text-[#4A594C] inline-flex items-center gap-1">
                      <Wrench className="w-3 h-3" /> Tools used
                    </p>
                    {m.function_calls.map((fc, i) => (
                      <p key={i} className="text-xs text-[#4A594C]">
                        <span className="font-data text-[#162318]">{fc.name}()</span> — {fc.summary}
                      </p>
                    ))}
                  </div>
                )}

                {m.role === 'assistant' && m.related_docs && m.related_docs.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-[#DCE5D8] space-y-0.5">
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

          {/* Typing Indicator */}
          {sending && (
            <div className="flex justify-start animate-km-fade-in" aria-live="polite">
              <div className="bg-[#F4F8F3] border border-[#DCE5D8] rounded-2xl rounded-tl-md px-4 py-3 flex items-center gap-2 text-xs text-[#4A594C]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1A5E3B] typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1A5E3B] typing-dot" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1A5E3B] typing-dot" />
                </span>
                <span>KisanMitra is thinking...</span>
              </div>
            </div>
          )}
        </div>

        {/* Error notice */}
        {error && (
          <div className="mx-4 sm:mx-6 mb-2 px-3 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Attached Image Preview */}
        {imagePreview && (
          <div className="mx-4 sm:mx-6 mb-2 p-2 bg-[#F4F8F3] border border-[#DCE5D8] rounded-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img src={imagePreview} alt="Selected crop photo" className="w-11 h-11 rounded-lg object-cover border border-[#DCE5D8]" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#162318] truncate">{imageFile?.name}</p>
                <p className="text-[11px] text-[#4A594C]">Ready for leaf disease inspection</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSelectImage(null)}
              className="p-1.5 text-[#4A594C] hover:text-red-700"
              aria-label="Remove attached image"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="px-4 sm:px-6 pb-4 pt-2 bg-white/80 border-t border-[#E4EBE0]"
        >
          <div className="flex items-center gap-2 bg-white border border-[#C9D6C5] focus-within:border-[#1A5E3B] focus-within:ring-2 focus-within:ring-[#1A5E3B]/20 rounded-2xl p-1.5 transition-all">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                handleSelectImage(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload crop or leaf photograph"
              className="p-2.5 rounded-xl text-[#4A594C] hover:text-[#1A5E3B] hover:bg-[#EAF3EC] transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <ImagePlus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={toggleVoiceInput}
              title={listening ? 'Stop voice input' : 'Speak your question'}
              className={`p-2.5 rounded-xl transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center ${
                listening
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'text-[#4A594C] hover:text-[#1A5E3B] hover:bg-[#EAF3EC]'
              }`}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                listening
                  ? 'Listening to your voice...'
                  : 'Ask about crops, soil, fertilizers, weather, or upload a leaf photo...'
              }
              className="flex-1 min-w-0 px-2 py-2.5 text-sm sm:text-base text-[#162318] placeholder:text-[#6B7A6D] bg-transparent focus:outline-none"
            />

            <button
              type="submit"
              disabled={sending || (!input.trim() && !imageFile)}
              className="px-4 sm:px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-xl disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 min-h-[42px]"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>

          {!user && (
            <p className="text-[11px] text-[#4A594C] text-center mt-2.5">
              Want to save chat history, farms, and soil tests?{' '}
              <button type="button" onClick={onOpenAuth} className="text-[#1A5E3B] font-medium hover:underline">
                Sign in or create a farmer account
              </button>
              .
            </p>
          )}
        </form>
      </div>

      {/* Suggested Farming Questions Row below the Chatbot */}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => handleSend(q)}
            disabled={sending}
            className="text-xs font-medium text-white bg-black/35 hover:bg-black/50 backdrop-blur-sm border border-white/25 rounded-full px-3.5 py-2 transition-colors disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
