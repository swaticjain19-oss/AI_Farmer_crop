import { useEffect, useState } from 'react';
import { Sprout, ShieldCheck, ArrowLeft } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import { INDIAN_LANGUAGES, INDIAN_STATES, IRRIGATION_TYPES, SOIL_TYPES, IMAGES, type FarmerProfile, type User } from '../types';

interface AuthViewProps {
  initialMode?: 'login' | 'register' | 'admin';
  onSuccess: (user: User, profile: FarmerProfile | null) => void;
  onCancel?: () => void;
}

export function AuthView({ initialMode = 'login', onSuccess, onCancel }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'admin'>(initialMode);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [state, setState] = useState('Karnataka');
  const [district, setDistrict] = useState('Bengaluru Rural');
  const [village, setVillage] = useState('');
  const [language, setLanguage] = useState('English');
  const [landArea, setLandArea] = useState('2.5');
  const [soilType, setSoilType] = useState('Red Loamy');
  const [irrigation, setIrrigation] = useState('Borewell');
  const [mainCrops, setMainCrops] = useState('Ragi, Tomato');

  const [adminStatus, setAdminStatus] = useState<{
    hasEnvPasscode: boolean;
    hasAdminAccount: boolean;
    needsInitialClaim: boolean;
  } | null>(null);
  const [passcode, setPasscode] = useState('');

  useEffect(() => {
    apiFetch<{ hasEnvPasscode: boolean; hasAdminAccount: boolean; needsInitialClaim: boolean }>('/api/auth/admin-status')
      .then(setAdminStatus)
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: User; profile: FarmerProfile | null }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        onSuccess(res.user, res.profile);
      } else if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: User; profile: FarmerProfile | null }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            full_name: fullName,
            mobile_number: mobile,
            state,
            district,
            village,
            preferred_language: language,
            land_area_acres: Number(landArea) || 0,
            soil_type: soilType,
            irrigation_availability: irrigation,
            main_crops: mainCrops,
          }),
        });
        setAuthToken(res.token);
        onSuccess(res.user, res.profile);
      } else if (mode === 'forgot') {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
      } else if (mode === 'admin') {
        if (adminStatus?.needsInitialClaim) {
          const res = await apiFetch<{ token: string; user: User }>('/api/auth/admin-claim', {
            method: 'POST',
            body: JSON.stringify({ email, password, full_name: fullName || 'System Administrator' }),
          });
          setAuthToken(res.token);
          onSuccess(res.user, null);
        } else if (adminStatus?.hasEnvPasscode) {
          const res = await apiFetch<{ token: string; user: User }>('/api/auth/admin-passcode-login', {
            method: 'POST',
            body: JSON.stringify({ passcode }),
          });
          setAuthToken(res.token);
          onSuccess(res.user, null);
        } else {
          const res = await apiFetch<{ token: string; user: User; profile: FarmerProfile | null }>('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          });
          setAuthToken(res.token);
          onSuccess(res.user, res.profile);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F8F5] flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-5xl bg-white border border-[#E2E8DF] rounded-2xl overflow-hidden grid lg:grid-cols-12 items-stretch">
        {/* Left editorial photograph panel */}
        <div className="lg:col-span-5 relative hidden lg:flex flex-col justify-end bg-[#143723] overflow-hidden min-h-[540px]">
          <img
            src={IMAGES.heroFarmland}
            alt="Irrigated farmland in Karnataka India"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15" />
          <div className="relative p-8 text-white space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-white/90">
              <Sprout className="w-4 h-4" />
              <span>KisanMitra Digital Extension</span>
            </div>
            <h2 className="text-2xl font-display font-semibold leading-tight text-balance">
              Practical crop, soil, and weather guidance for Indian farmers.
            </h2>
            <p className="text-sm text-white/80 leading-relaxed">
              Ask questions in Kannada, Hindi, English, Telugu, Tamil, and more. Save your farm plots, soil tests, leaf disease checks, and chat history securely.
            </p>
          </div>
        </div>

        {/* Right form panel */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2 text-[#1A5E3B]">
              <Sprout className="w-5 h-5" />
              <span className="font-display font-semibold text-lg text-[#162318]">KisanMitra</span>
            </div>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 text-sm text-[#4A594C] hover:text-[#162318] transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to overview
              </button>
            )}
          </div>

          {/* Segmented mode switcher */}
          <div className="flex items-center gap-1 p-1 bg-[#F1F5EF] rounded-lg mb-6 w-fit">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); setNotice(''); }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${mode === 'login' ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C] hover:text-[#162318]'}`}
            >
              Farmer Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); setNotice(''); }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${mode === 'register' ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C] hover:text-[#162318]'}`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => { setMode('admin'); setError(''); setNotice(''); }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${mode === 'admin' ? 'bg-white text-[#162318] shadow-sm' : 'text-[#4A594C] hover:text-[#162318]'}`}
            >
              Admin
            </button>
          </div>

          <h1 className="text-2xl font-display font-semibold text-[#162318] mb-1">
            {mode === 'login' && 'Sign in to your farm dashboard'}
            {mode === 'register' && 'Create a farmer account'}
            {mode === 'forgot' && 'Reset your password'}
            {mode === 'admin' && (adminStatus?.needsInitialClaim ? 'Set up administrator account' : 'Administrator sign in')}
          </h1>
          <p className="text-sm text-[#4A594C] mb-6">
            {mode === 'login' && 'Access your saved farms, soil health history, leaf scans, and multilingual chats.'}
            {mode === 'register' && 'Complete your profile so recommendations match your state, soil, and irrigation.'}
            {mode === 'forgot' && 'Enter your registered email address to request a password reset.'}
            {mode === 'admin' && (
              adminStatus?.needsInitialClaim
                ? 'First-run setup: choose an administrator email and password (min 8 characters) to manage documents, schemes, and farmer accounts.'
                : adminStatus?.hasEnvPasscode
                ? 'Enter the server administrator passcode configured in your environment.'
                : 'Sign in with your administrator email and password.'
            )}
          </p>

          {error && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'admin' && adminStatus?.hasEnvPasscode && !adminStatus.needsInitialClaim ? (
              <div>
                <label className="block text-xs font-medium text-[#4A594C] mb-1.5">Administrator passcode</label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D4DDD1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
                  placeholder="Enter admin passcode"
                />
              </div>
            ) : (
              <>
                {(mode === 'register' || (mode === 'admin' && adminStatus?.needsInitialClaim)) && (
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#4A594C] mb-1.5">Full name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={mode === 'admin' ? 'System Administrator' : 'e.g. Ramesh Gowda'}
                        className="w-full px-3.5 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
                      />
                    </div>
                    {mode === 'register' && (
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1.5">Mobile number</label>
                        <input
                          type="tel"
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="+91 98XXXXXXXX"
                          className="w-full px-3.5 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className={mode === 'forgot' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-[#4A594C] mb-1.5">Email address</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="farmer@example.com"
                      className="w-full px-3.5 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
                    />
                  </div>
                  {mode !== 'forgot' && (
                    <div>
                      <label className="block text-xs font-medium text-[#4A594C] mb-1.5">Password</label>
                      <input
                        type="password"
                        required
                        minLength={mode === 'admin' && adminStatus?.needsInitialClaim ? 8 : 6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter password'}
                        className="w-full px-3.5 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1A5E3B]/25 focus:border-[#1A5E3B]"
                      />
                    </div>
                  )}
                </div>

                {mode === 'register' && (
                  <>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">State</label>
                        <select
                          value={state}
                          onChange={(e) => setState(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        >
                          {INDIAN_STATES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">District</label>
                        <input
                          type="text"
                          value={district}
                          onChange={(e) => setDistrict(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Village</label>
                        <input
                          type="text"
                          value={village}
                          onChange={(e) => setVillage(e.target.value)}
                          placeholder="Optional"
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Preferred language</label>
                        <select
                          value={language}
                          onChange={(e) => setLanguage(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        >
                          {INDIAN_LANGUAGES.filter((l) => l.label !== 'Auto-Detect').map((l) => (
                            <option key={l.label} value={l.label.split(' ')[0]}>{l.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Land area (acres)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={landArea}
                          onChange={(e) => setLandArea(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white font-data"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Soil type</label>
                        <select
                          value={soilType}
                          onChange={(e) => setSoilType(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        >
                          {SOIL_TYPES.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Irrigation availability</label>
                        <select
                          value={irrigation}
                          onChange={(e) => setIrrigation(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        >
                          {IRRIGATION_TYPES.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4A594C] mb-1">Main crops cultivated</label>
                        <input
                          type="text"
                          value={mainCrops}
                          onChange={(e) => setMainCrops(e.target.value)}
                          placeholder="e.g. Ragi, Maize, Tomato"
                          className="w-full px-3 py-2 text-sm border border-[#D4DDD1] rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            <div className="flex items-center justify-between pt-2 gap-4">
              <button
                type="submit"
                disabled={loading}
                className="px-6 py-2.5 text-sm font-medium text-white bg-[#1A5E3B] hover:bg-[#144A2E] rounded-lg transition-colors disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                {mode === 'admin' && <ShieldCheck className="w-4 h-4" />}
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                  ? 'Request Reset'
                  : adminStatus?.needsInitialClaim
                  ? 'Claim Admin Account'
                  : 'Sign In as Admin'}
              </button>

              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}
                  className="text-xs text-[#4A594C] hover:text-[#1A5E3B] hover:underline whitespace-nowrap shrink-0"
                >
                  Forgot password?
                </button>
              )}
              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); setNotice(''); }}
                  className="text-xs text-[#4A594C] hover:text-[#1A5E3B] hover:underline whitespace-nowrap shrink-0"
                >
                  Back to sign in
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
