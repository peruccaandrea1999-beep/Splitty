import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { ArrowRight, CheckCircle2, Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { SplittyLogo } from './SplittyLogo';

interface AuthScreenProps {
  unverifiedUser: User | null;
  onVerificationComplete: () => Promise<void>;
}

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Accesso annullato. Riprova quando sei pronto.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email o password non corretti.';
    case 'auth/email-already-in-use':
      return 'Esiste già un account con questa email. Prova ad accedere.';
    case 'auth/weak-password':
      return 'La password deve contenere almeno 6 caratteri.';
    case 'auth/operation-not-allowed':
      return 'Accesso con Email/Password non abilitato su Firebase Console. Usa "Continua con Google" oppure attiva Email/Password in Authentication → Sign-in method.';
    case 'auth/too-many-requests':
      return 'Troppi tentativi. Attendi qualche secondo e riprova.';
    default:
      return err instanceof Error ? err.message : 'Errore durante l’autenticazione.';
  }
}

export function AuthScreen({ unverifiedUser, onVerificationComplete }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const cleanName = name.trim();
        if (!cleanName) {
          throw new Error('Inserisci il tuo nome per farti riconoscere nello spazio condiviso.');
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
        setInfoMsg('Abbiamo inviato un link di verifica alla tua email.');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!unverifiedUser) return;
    setLoading(true);
    setErrorMsg('');
    try {
      await unverifiedUser.reload();
      await unverifiedUser.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        await onVerificationComplete();
      } else {
        setErrorMsg('Email non ancora verificata. Apri il link nella tua casella di posta e riprova.');
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!unverifiedUser) return;
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      await sendEmailVerification(unverifiedUser);
      setInfoMsg('Nuova email di verifica inviata.');
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  if (unverifiedUser) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-7">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-5">
            <Mail className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mb-2">Verifica la tua email</h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Per proteggere le spese condivise, conferma il tuo indirizzo{' '}
            <span className="font-semibold text-slate-900">{unverifiedUser.email}</span> cliccando sul
            link che ti abbiamo appena inviato.
          </p>

          {errorMsg && (
            <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-700">
              {infoMsg}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleCheckVerification}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Ho verificato, entra</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleResendVerification}
              className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 text-slate-800 text-sm font-medium flex items-center justify-center gap-2 hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Invia di nuovo l&apos;email</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => signOut(auth)}
              className="w-full min-h-[44px] text-sm font-medium text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              Cambia account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col lg:flex-row">
      {/* Left Brand / Editorial Fintech Panel */}
      <div className="lg:w-1/2 bg-slate-900 text-white px-6 py-10 lg:p-16 flex flex-col justify-between">
        <div className="flex items-center gap-3">
          <SplittyLogo size="md" className="ring-1 ring-white/15 rounded-[14px]" />
          <div>
            <span className="block text-xl font-bold tracking-tight font-display leading-none">
              Splitty
            </span>
            <span className="block text-xs font-medium text-emerald-300 mt-1">
              Good times together, fair splits forever.
            </span>
          </div>
        </div>

        <div className="my-10 lg:my-0 max-w-lg">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.1] mb-5 text-balance">
            Spese condivise chiare al centesimo, in due secondi.
          </h1>
          <p className="text-slate-300 text-base sm:text-lg leading-relaxed mb-8">
            Progettata per coppie, coinquilini, famiglie e vacanze tra amici. Registra uno scontrino
            con una mano sola al supermercato e guarda chi deve cosa in tempo reale.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-800 pt-6">
            <div>
              <p className="text-lg font-bold font-mono tabular-nums text-white">50/50 · 60/40</p>
              <p className="text-xs text-slate-400 mt-1">Quote eque o su misura</p>
            </div>
            <div>
              <p className="text-lg font-bold font-mono tabular-nums text-white">0,00 €</p>
              <p className="text-xs text-slate-400 mt-1">Zero errori di arrotondamento</p>
            </div>
            <div>
              <p className="text-lg font-bold font-mono tabular-nums text-white">Real-time</p>
              <p className="text-xs text-slate-400 mt-1">Lista spesa e saldi live</p>
            </div>
          </div>
        </div>

        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Accesso protetto e dati isolati per ogni spazio condiviso</span>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-16">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 sm:p-8">
          <h2 className="text-2xl font-bold text-slate-900 mb-1.5">Accedi a Splitty</h2>
          <p className="text-sm text-slate-500 mb-6">
            Entra in un attimo per creare uno spazio o unirti con un codice invito.
          </p>

          {errorMsg && (
            <div className="mb-5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 leading-snug">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-3 hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
              />
            </svg>
            <span>Continua con Google</span>
          </button>

          <div className="relative my-6 flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <button
              type="button"
              onClick={() => setShowEmailForm((prev) => !prev)}
              className="px-3 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            >
              {showEmailForm ? 'Nascondi accesso con email' : 'Oppure usa Email e Password'}
            </button>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          {showEmailForm && (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Accedi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg('');
                  }}
                  className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Registrati
                </button>
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Il tuo nome
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Es. Marco"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@esempio.it"
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Almeno 6 caratteri"
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <span>{mode === 'login' ? 'Accedi con email' : 'Crea account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
