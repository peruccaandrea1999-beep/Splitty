import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { ArrowRight, Compass, Heart, Home, KeyRound, Plane, Plus, X } from 'lucide-react';
import { createSpace, joinSpaceByCode } from '../services/firestoreService';
import { SPACE_KIND_META, type SpaceKind, VALIDATION_LIMITS } from '../types/domain';
import { parseEuroInputToCents } from '../utils/balanceMath';

interface SpaceOnboardingProps {
  user: User;
  initialInviteCode?: string;
  isModal?: boolean;
  onClose?: () => void;
  onSuccess: (spaceId: string) => void;
}

const KIND_ICONS: Record<SpaceKind, typeof Heart> = {
  couple: Heart,
  home: Home,
  trip: Plane,
  adventure: Compass,
};

const QUICK_SUGGESTIONS: Record<SpaceKind, string[]> = {
  couple: ['Casa nostra', 'Io & Giulia', 'Spese di coppia'],
  home: ['Appartamento Centro', 'Coinquilini', 'Casa condivisa'],
  trip: ['Weekend Dolomiti', 'Estate in Sicilia', 'Viaggio Lisbona'],
  adventure: ['Gita al lago', 'Cena & Serata', 'Escursione sabato'],
};

export function SpaceOnboarding({
  user,
  initialInviteCode = '',
  isModal = false,
  onClose,
  onSuccess,
}: SpaceOnboardingProps) {
  const [tab, setTab] = useState<'create' | 'join'>(initialInviteCode ? 'join' : 'create');
  const [kind, setKind] = useState<SpaceKind>('couple');
  const [spaceName, setSpaceName] = useState('');
  const [budgetInput, setBudgetInput] = useState('1200');
  const [inviteCode, setInviteCode] = useState(initialInviteCode.toUpperCase());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSelectKind = (nextKind: SpaceKind) => {
    setKind(nextKind);
    const defaultEuros = Math.round(SPACE_KIND_META[nextKind].defaultBudgetCents / 100);
    setBudgetInput(defaultEuros > 0 ? String(defaultEuros) : '');
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const budgetCents = budgetInput.trim() ? parseEuroInputToCents(budgetInput) : 0;
      const created = await createSpace({
        user,
        name: spaceName,
        kind,
        monthlyBudgetCents: budgetCents,
      });
      onSuccess(created.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nella creazione dello spazio.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);
    try {
      const joinedSpaceId = await joinSpaceByCode({
        user,
        rawCode: inviteCode,
      });
      onSuccess(joinedSpaceId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossibile accedere con questo codice.');
    } finally {
      setLoading(false);
    }
  };

  const content = (
    <div className="w-full max-w-xl bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 relative">
      {isModal && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi"
          className="absolute right-5 top-5 min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      )}

      <div className="mb-6 pr-10">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          {isModal ? 'Aggiungi uno spazio condiviso' : 'Inizia con uno Spazio Condiviso'}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Crea una cassa comune per casa, coppia o vacanza, oppure entra con un codice invito.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl mb-6">
        <button
          type="button"
          onClick={() => {
            setTab('create');
            setErrorMsg('');
          }}
          className={`min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            tab === 'create'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Plus className="w-4 h-4" />
          <span>Crea nuovo</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('join');
            setErrorMsg('');
          }}
          className={`min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            tab === 'join'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          <span>Ho un codice</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mb-5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}

      {tab === 'create' ? (
        <form onSubmit={handleCreate} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-2">
              Tipo di spazio
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {(Object.keys(SPACE_KIND_META) as SpaceKind[]).map((k) => {
                const meta = SPACE_KIND_META[k];
                const Icon = KIND_ICONS[k];
                const active = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleSelectKind(k)}
                    className={`min-h-[60px] p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 shrink-0 mt-0.5 ${active ? 'text-white' : 'text-slate-500'}`}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-tight">{meta.label}</p>
                      <p
                        className={`text-xs mt-0.5 line-clamp-1 ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {meta.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Nome dello spazio
            </label>
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.SPACE_NAME_MAX}
              value={spaceName}
              onChange={(e) => setSpaceName(e.target.value)}
              placeholder={`Es. ${QUICK_SUGGESTIONS[kind][0]}`}
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {QUICK_SUGGESTIONS[kind].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setSpaceName(suggestion)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Budget mensile condiviso (opzionale, in €)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="Es. 1200 (lascia vuoto per avventure senza tetto)"
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <span>{loading ? 'Creazione in corso...' : 'Crea Spazio e genera codice'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      ) : (
        <form onSubmit={handleJoin} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Codice invito a 6 caratteri
            </label>
            <input
              type="text"
              required
              maxLength={6}
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="ES. K7M9P2"
              className="w-full min-h-[56px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-center text-2xl font-bold font-mono tracking-[0.25em] uppercase text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <p className="text-xs text-slate-500 mt-2">
              Chiedi al tuo partner, coinquilino o compagno di viaggio il codice di 6 caratteri dalle
              impostazioni dello spazio.
            </p>
          </div>

          <button
            type="submit"
            disabled={loading || inviteCode.length !== 6}
            className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <span>{loading ? 'Accesso in corso...' : 'Unisciti allo Spazio'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-4 sm:p-6">
      {content}
    </div>
  );
}
