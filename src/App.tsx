import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Sprout,
  FlaskConical,
  ScanSearch,
  CloudSun,
  IndianRupee,
  MapPin,
  Landmark,
  BookOpen,
  Bell,
  UserCircle,
  ShieldCheck,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { apiFetch, setAuthToken } from './api';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';
import { ChatbotView } from './components/ChatbotView';
import { CropAdvisorView } from './components/CropAdvisorView';
import { SoilHealthView } from './components/SoilHealthView';
import { DiseaseDetectionView } from './components/DiseaseDetectionView';
import { WeatherView } from './components/WeatherView';
import { MarketPricesView } from './components/MarketPricesView';
import { FarmsView } from './components/FarmsView';
import { SchemesEventsView } from './components/SchemesEventsView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { NotificationsView, ProfileView } from './components/NotificationsProfileView';
import { AdminDashboardView } from './components/AdminDashboardView';
import type { FarmerProfile, PageId, User } from './types';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'chat', label: 'AI Chatbot', icon: MessageSquare },
  { id: 'recommend', label: 'Crop Advisor', icon: Sprout },
  { id: 'soil', label: 'Soil Testing', icon: FlaskConical },
  { id: 'disease', label: 'Disease Detection', icon: ScanSearch },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'market', label: 'Market Prices', icon: IndianRupee },
  { id: 'farms', label: 'My Farms', icon: MapPin },
  { id: 'schemes', label: 'Schemes & Events', icon: Landmark },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'profile', label: 'Profile', icon: UserCircle },
  { id: 'admin', label: 'Admin Console', icon: ShieldCheck },
];

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<FarmerProfile | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'admin' | null>(null);

  useEffect(() => {
    apiFetch<{ authenticated: boolean; user: User | null; profile: FarmerProfile | null }>('/api/auth/me')
      .then((res) => {
        if (res.authenticated && res.user) {
          setUser(res.user);
          setProfile(res.profile);
        }
      })
      .catch(() => {});
  }, []);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setProfile(null);
    if (page === 'admin') setPage('dashboard');
  }

  function handleNavigate(next: PageId) {
    setPage(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleAboutClick() {
    setMobileMenuOpen(false);
    if (page !== 'dashboard') {
      setPage('dashboard');
      setTimeout(() => {
        document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  if (authModalMode) {
    return (
      <AuthView
        initialMode={authModalMode}
        onSuccess={(u, p) => {
          setUser(u);
          setProfile(p);
          setAuthModalMode(null);
          if (u.role === 'admin' && authModalMode === 'admin') setPage('admin');
        }}
        onCancel={() => setAuthModalMode(null)}
      />
    );
  }

  const isHome = page === 'dashboard';
  const currentNav = NAV_ITEMS.find((n) => n.id === page) || NAV_ITEMS[0];

  // Clean Top Navigation Bar for the Home Page (Logo + Home, Crop Advisor, Soil Testing, Disease Detection, Weather, About + Login)
  if (isHome) {
    return (
      <div className="min-h-screen bg-[#F6F8F5] text-[#162318] flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-[#E2E8DF]">
          <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
            {/* Logo */}
            <button
              type="button"
              onClick={() => handleNavigate('dashboard')}
              className="flex items-center gap-2 text-[#1A5E3B] whitespace-nowrap shrink-0"
            >
              <Sprout className="w-5 h-5" />
              <span className="font-display font-semibold text-lg text-[#162318]">KisanMitra</span>
            </button>

            {/* Desktop Nav Links */}
            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#4A594C]">
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="text-[#1A5E3B] whitespace-nowrap shrink-0"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('recommend')}
                className="hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                Crop Advisor
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('soil')}
                className="hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                Soil Testing
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('disease')}
                className="hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                Disease Detection
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('weather')}
                className="hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                Weather
              </button>
              <button
                type="button"
                onClick={handleAboutClick}
                className="hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                About
              </button>
            </nav>

            {/* Right Login / Account Action */}
            <div className="flex items-center gap-2.5 shrink-0">
              {user ? (
                <div className="hidden sm:flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleNavigate('profile')}
                    className="text-xs font-medium text-[#162318] hover:text-[#1A5E3B] whitespace-nowrap shrink-0"
                  >
                    {profile?.full_name || user.full_name || user.email}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3 py-1.5 text-xs font-medium text-[#4A594C] hover:text-red-700 border border-[#D4DDD1] rounded-lg whitespace-nowrap shrink-0"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Login
                </button>
              )}

              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 text-[#4A594C] hover:text-[#162318]"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
            <div className="fixed inset-0 bg-black/35" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-72 max-w-[85vw] bg-white h-full shadow-xl flex flex-col">
              <div className="h-16 px-5 border-b border-[#E2E8DF] flex items-center justify-between">
                <span className="font-display font-semibold text-base text-[#162318]">Navigation</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-[#4A594C]">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg ${
                        page === item.id ? 'bg-[#EAF3EC] text-[#1A5E3B] font-medium' : 'text-[#4A594C] hover:bg-[#F3F6F1]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={handleAboutClick}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg text-[#4A594C] hover:bg-[#F3F6F1]"
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>About</span>
                </button>
              </nav>
              <div className="p-4 border-t border-[#E2E8DF]">
                {user ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg"
                  >
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAuthModalMode('login');
                    }}
                    className="w-full px-4 py-2 text-sm font-medium text-white bg-[#1A5E3B] rounded-lg"
                  >
                    Login / Register
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <main className="flex-1">
          <DashboardView
            user={user}
            profile={profile}
            onNavigate={handleNavigate}
            onOpenAuth={(m) => setAuthModalMode(m || 'login')}
          />
        </main>
      </div>
    );
  }

  // Full Sidebar Workspace Shell for all module pages
  return (
    <div className="min-h-screen bg-[#F6F8F5] text-[#162318] flex">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-white border-r border-[#E2E8DF] flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#E2E8DF] flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-2 text-[#1A5E3B] whitespace-nowrap shrink-0"
          >
            <Sprout className="w-5 h-5" />
            <span className="font-display font-semibold text-lg text-[#162318]">KisanMitra</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-[#4A594C]"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EAF3EC] text-[#1A5E3B] font-medium'
                    : 'text-[#4A594C] hover:bg-[#F3F6F1] hover:text-[#162318]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E8DF]">
          {user ? (
            <div className="space-y-2.5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#162318] truncate">{profile?.full_name || user.full_name || user.email}</p>
                <p className="text-[11px] text-[#4A594C] truncate">
                  {user.role === 'admin' ? 'Administrator' : profile?.preferred_language || 'Farmer'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full px-3 py-2 text-xs font-medium text-[#4A594C] hover:text-red-700 border border-[#E2E8DF] rounded-lg inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalMode('login')}
              className="w-full px-4 py-2 text-xs font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg"
            >
              Sign In / Register
            </button>
          )}
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E2E8DF] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#4A594C] hover:text-[#162318]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="text-[#4A594C] hover:text-[#162318] hidden sm:inline"
              >
                Home
              </button>
              <span className="text-[#C2CCC0] hidden sm:inline">/</span>
              <span className="font-medium text-[#162318] truncate">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {page !== 'chat' && (
              <button
                type="button"
                onClick={() => handleNavigate('dashboard')}
                className="px-4 py-2 text-xs font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Ask AI Advisor
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          {page === 'chat' && <ChatbotView user={user} onOpenAuth={() => setAuthModalMode('login')} />}
          {page === 'recommend' && (
            <CropAdvisorView user={user} profile={profile} onOpenAuth={() => setAuthModalMode('login')} />
          )}
          {page === 'soil' && <SoilHealthView user={user} onOpenAuth={() => setAuthModalMode('login')} />}
          {page === 'disease' && <DiseaseDetectionView user={user} onOpenAuth={() => setAuthModalMode('login')} />}
          {page === 'weather' && <WeatherView profile={profile} />}
          {page === 'market' && <MarketPricesView />}
          {page === 'farms' && (
            <FarmsView user={user} profile={profile} onOpenAuth={() => setAuthModalMode('login')} />
          )}
          {page === 'schemes' && <SchemesEventsView />}
          {page === 'knowledge' && <KnowledgeBaseView />}
          {page === 'alerts' && <NotificationsView user={user} onOpenAuth={() => setAuthModalMode('login')} />}
          {page === 'profile' && (
            <ProfileView
              user={user}
              profile={profile}
              onProfileUpdated={(p) => setProfile(p)}
              onOpenAuth={() => setAuthModalMode('login')}
            />
          )}
          {page === 'admin' && (
            <AdminDashboardView user={user} onOpenAdminAuth={() => setAuthModalMode('admin')} />
          )}
        </main>
      </div>
    </div>
  );
}
