import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CloudSun,
  FlaskConical,
  ScanSearch,
  Sprout,
  IndianRupee,
  MapPin,
  Landmark,
  BookOpen,
  Mail,
  Phone,
  ExternalLink,
} from 'lucide-react';
import { apiFetch } from '../api';
import { HomeChatbot } from './HomeChatbot';
import {
  IMAGES,
  type FarmerProfile,
  type PageId,
  type User,
  type WeatherSummary,
} from '../types';

interface DashboardProps {
  user: User | null;
  profile: FarmerProfile | null;
  onNavigate: (page: PageId) => void;
  onOpenAuth: (mode?: 'login' | 'register') => void;
}

const FEATURE_CARDS: Array<{
  id: PageId;
  title: string;
  description: string;
  icon: typeof Sprout;
  image?: string;
}> = [
  {
    id: 'recommend',
    title: 'AI Crop Advisor',
    description: 'Get crop options matched to your state, soil pH, NPK, seasonal rainfall, and irrigation.',
    icon: Sprout,
  },
  {
    id: 'soil',
    title: 'Soil Testing & Health',
    description: 'Analyze pH, nitrogen, phosphorus, potassium, OC, and EC using ICAR reference ranges.',
    icon: FlaskConical,
    image: IMAGES.soilSample,
  },
  {
    id: 'disease',
    title: 'Crop Disease Detection',
    description: 'Upload leaf photographs for screening of fungal blight, pests, and nutrient deficiencies.',
    icon: ScanSearch,
    image: IMAGES.diseaseSample,
  },
  {
    id: 'weather',
    title: 'Weather Advisory',
    description: 'Live Open-Meteo forecasts translated into irrigation, spraying, and wind precautions.',
    icon: CloudSun,
  },
  {
    id: 'market',
    title: 'Market Prices & MSP',
    description: 'Official AGMARKNET integration alongside verified Government of India MSP benchmarks.',
    icon: IndianRupee,
    image: IMAGES.marketProduce,
  },
  {
    id: 'farms',
    title: 'My Farms & Calendar',
    description: 'Track multiple land plots, soil types, irrigation sources, sowing, and harvest dates.',
    icon: MapPin,
  },
  {
    id: 'schemes',
    title: 'Government Schemes & Events',
    description: 'Explore PM-KISAN, PMFBY, Soil Health Card, KCC, and upcoming KVK training programs.',
    icon: Landmark,
  },
  {
    id: 'knowledge',
    title: 'Agriculture Knowledge Base',
    description: 'Search indexed ICAR handbooks, soil manuals, and pest guides powering the AI chatbot.',
    icon: BookOpen,
  },
];

export function DashboardView({ user, profile, onNavigate, onOpenAuth }: DashboardProps) {
  const [liveWeather, setLiveWeather] = useState<WeatherSummary | null>(null);

  useEffect(() => {
    const loc = profile?.district || profile?.state || 'Bengaluru';
    apiFetch<WeatherSummary>(`/api/weather?location=${encodeURIComponent(loc)}`)
      .then((w) => setLiveWeather(w))
      .catch(() => {});
  }, [profile?.district, profile?.state]);

  return (
    <div className="flex flex-col min-h-[calc(100vh-64px)]">
      {/* 1. Agricultural Hero Section + Centered AI Farmer Chatbot */}
      <section className="relative overflow-hidden py-10 sm:py-14 lg:py-16 px-4 sm:px-6 lg:px-8">
        <img
          src={IMAGES.heroFarmland}
          alt="Lush green irrigated Indian farmland"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0E2B19]/75 via-[#133822]/65 to-[#0D2516]/85" />

        <div className="relative z-10 max-w-6xl mx-auto">
          <HomeChatbot
            user={user}
            onOpenAuth={() => onOpenAuth('login')}
            onOpenFullChat={() => onNavigate('chat')}
          />

          {liveWeather && (
            <div className="mt-6 text-center text-xs text-white/85 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <span>Live weather in {liveWeather.resolvedName}:</span>
              <span className="font-data font-medium text-white">{liveWeather.temperatureC.toFixed(1)}°C</span>
              <span aria-hidden="true">·</span>
              <span>{liveWeather.condition}</span>
              <span aria-hidden="true">·</span>
              <span className="font-data">{Math.round(liveWeather.humidityPct)}% humidity</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('weather')}
                className="underline underline-offset-4 hover:text-white"
              >
                5-day advisory
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 2. Feature Cards Below the Chatbot */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-14 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-display font-semibold text-[#162318]">
              Complete Farming Tools
            </h2>
            <p className="text-sm sm:text-base text-[#4A594C]">
              {user && profile?.full_name
                ? `Welcome back, ${profile.full_name}. Open any advisory module below or manage your saved farm records.`
                : 'Explore soil testing, leaf disease screening, live weather advisories, market prices, and government schemes.'}
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => onNavigate('farms')}
              className="text-sm font-medium text-[#1A5E3B] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Manage my farms <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigate(card.id)}
                className="group text-left bg-white border border-[#E2E8DF] hover:border-[#1A5E3B]/45 rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:shadow-sm"
              >
                {card.image ? (
                  <div className="h-32 overflow-hidden bg-[#EAF3EC]">
                    <img
                      src={card.image}
                      alt={card.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                ) : (
                  <div className="h-24 px-5 pt-5 bg-[#F4F8F3] flex items-start">
                    <div className="w-10 h-10 rounded-xl bg-white border border-[#DCE5D8] flex items-center justify-center text-[#1A5E3B]">
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#162318] group-hover:text-[#1A5E3B] transition-colors">
                      {card.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#4A594C] mt-1.5 leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#1A5E3B] inline-flex items-center gap-1">
                    Open tool <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. About Section */}
      <section id="about" className="bg-white border-y border-[#E2E8DF] py-14 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-2xl sm:text-3xl font-display font-semibold text-[#162318] text-balance">
              Built for practical, reliable Indian farm decisions
            </h2>
            <p className="text-sm sm:text-base text-[#4A594C] leading-relaxed">
              KisanMitra brings together multilingual AI conversation, ICAR Soil Health Card reference ranges, live Open-Meteo weather forecasts, official agricultural schemes, and a curated RAG handbook library into one calm, farmer-friendly workspace.
            </p>
            <p className="text-sm text-[#4A594C] leading-relaxed">
              Live weather and market data are never invented—estimates and reference benchmarks are clearly labeled, and every critical disease screening recommends confirming with your nearest Krishi Vigyan Kendra (KVK) or Agriculture Officer.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {!user && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg transition-colors"
                >
                  Create Free Farmer Account
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('knowledge')}
                className="px-5 py-2.5 text-sm font-medium text-[#162318] bg-[#F1F5EF] hover:bg-[#E5ECE2] rounded-lg transition-colors"
              >
                Browse Knowledge Library
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-[#F6F8F5] border border-[#E2E8DF]">
              <p className="text-2xl font-display font-semibold text-[#1A5E3B] tabular-nums">10+</p>
              <p className="text-xs text-[#4A594C] mt-1">Indian languages supported with voice input</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#F6F8F5] border border-[#E2E8DF]">
              <p className="text-2xl font-display font-semibold text-[#1A5E3B] tabular-nums">11</p>
              <p className="text-xs text-[#4A594C] mt-1">Connected database & live advisory AI tools</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#F6F8F5] border border-[#E2E8DF]">
              <p className="text-2xl font-display font-semibold text-[#1A5E3B]">ICAR</p>
              <p className="text-xs text-[#4A594C] mt-1">Aligned soil health & crop reference ranges</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#F6F8F5] border border-[#E2E8DF]">
              <p className="text-2xl font-display font-semibold text-[#1A5E3B]">RAG</p>
              <p className="text-xs text-[#4A594C] mt-1">Indexed handbooks with source citations</p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Footer with Contact Info & Agricultural Resources */}
      <footer className="bg-[#122618] text-white/85 py-12 px-4 sm:px-6 lg:px-8 mt-auto">
        <div className="max-w-6xl mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-white">
              <Sprout className="w-5 h-5 text-[#7AC792]" />
              <span className="font-display font-semibold text-lg">KisanMitra</span>
            </div>
            <p className="text-xs text-white/70 leading-relaxed">
              Digital agricultural advisory platform supporting Indian farmers with multilingual AI guidance, soil health tools, and official scheme information.
            </p>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-display font-semibold text-white">Platform</h3>
            <ul className="space-y-1.5 text-xs text-white/75">
              <li><button type="button" onClick={() => onNavigate('recommend')} className="hover:text-white">Crop Advisor</button></li>
              <li><button type="button" onClick={() => onNavigate('soil')} className="hover:text-white">Soil Health Testing</button></li>
              <li><button type="button" onClick={() => onNavigate('disease')} className="hover:text-white">Disease Detection</button></li>
              <li><button type="button" onClick={() => onNavigate('weather')} className="hover:text-white">Weather Advisory</button></li>
              <li><button type="button" onClick={() => onNavigate('market')} className="hover:text-white">Market Prices & MSP</button></li>
              <li><button type="button" onClick={() => onNavigate('admin')} className="hover:text-white">Admin Console</button></li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-display font-semibold text-white">Official Agricultural Resources</h3>
            <ul className="space-y-1.5 text-xs text-white/75">
              <li>
                <a href="https://pmkisan.gov.in" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
                  PM-KISAN Portal <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href="https://pmfby.gov.in" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
                  PMFBY Crop Insurance <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href="https://soilhealth.dac.gov.in" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
                  Soil Health Card <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href="https://www.enam.gov.in" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
                  e-NAM National Market <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href="https://kvk.icar.gov.in" target="_blank" rel="noreferrer" className="hover:text-white inline-flex items-center gap-1">
                  ICAR Krishi Vigyan Kendra <ExternalLink className="w-3 h-3" />
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-display font-semibold text-white">Farmer Support</h3>
            <div className="space-y-2 text-xs text-white/75">
              <p className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#7AC792]" />
                <span>Kisan Call Centre: <strong className="text-white font-data">1800-180-1551</strong></span>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#7AC792]" />
                <span>support@kisanmitra-advisor.in</span>
              </p>
              <p className="text-white/60 leading-relaxed pt-1">
                Always verify critical pesticide and fertilizer dosages with your local District Agriculture Office or KVK expert.
              </p>
            </div>
          </div>
        </div>
        <div className="max-w-6xl mx-auto mt-10 pt-6 border-t border-white/10 text-xs text-white/60 flex flex-wrap items-center justify-between gap-2">
          <span>© 2026 KisanMitra AI Farmer Crop Advisor</span>
          <span>Live weather by Open-Meteo · Official scheme references</span>
        </div>
      </footer>
    </div>
  );
}
