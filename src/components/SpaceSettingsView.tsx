import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, LogOut, MessageCircle, Plus, Save, Share2 } from 'lucide-react';
import {
  getInviteShareUrl,
  leaveSpace,
  updateSpaceSettings,
} from '../services/firestoreService';
import {
  SPACE_KIND_META,
  type Space,
  type SpaceKind,
  type SpaceMember,
  VALIDATION_LIMITS,
} from '../types/domain';
import {
  formatCents,
  normalizeMemberSharePercents,
  parseEuroInputToCents,
} from '../utils/balanceMath';
import { Avatar } from './Avatar';

interface SpaceSettingsViewProps {
  space: Space;
  allSpaces: Space[];
  currentUid: string;
  unreadCountsBySpace?: Record<string, number>;
  onSelectSpace: (spaceId: string) => void;
  onOpenNewSpace: () => void;
}

export function SpaceSettingsView({
  space,
  allSpaces,
  currentUid,
  unreadCountsBySpace = {},
  onSelectSpace,
  onOpenNewSpace,
}: SpaceSettingsViewProps) {
  const [name, setName] = useState(space.name);
  const [kind, setKind] = useState<SpaceKind>(space.kind);
  const [budgetStr, setBudgetStr] = useState(
    space.monthlyBudgetCents > 0 ? String(Math.round(space.monthlyBudgetCents / 100)) : '',
  );
  const [membersDraft, setMembersDraft] = useState<Record<string, SpaceMember>>(space.members);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setName(space.name);
    setKind(space.kind);
    setBudgetStr(
      space.monthlyBudgetCents > 0 ? String(Math.round(space.monthlyBudgetCents / 100)) : '',
    );
    setMembersDraft(space.members);
    setFeedback('');
    setErrorMsg('');
  }, [space]);

  const shareUrl = getInviteShareUrl(space.inviteCode);
  const normalizedPercents = normalizeMemberSharePercents(membersDraft);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl || space.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const handleWhatsAppShare = () => {
    const text = encodeURIComponent(
      `Unisciti al nostro spazio "${space.name}" su Splitty! Usa il codice ${space.inviteCode} oppure apri questo link: ${shareUrl}`,
    );
    window.location.href = `https://wa.me/?text=${text}`;
  };

  const handleTwoMemberSlider = (firstUid: string, secondUid: string, firstPct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(firstPct)));
    setMembersDraft((prev) => ({
      ...prev,
      [firstUid]: { ...prev[firstUid], sharePercent: clamped },
      [secondUid]: { ...prev[secondUid], sharePercent: 100 - clamped },
    }));
  };

  const handleMultiMemberWeight = (uid: string, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    setMembersDraft((prev) => ({
      ...prev,
      [uid]: { ...prev[uid], sharePercent: clamped },
    }));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    setSaving(true);
    try {
      const budgetCents = budgetStr.trim() ? parseEuroInputToCents(budgetStr) : 0;
      await updateSpaceSettings({
        spaceId: space.id,
        name,
        kind,
        monthlyBudgetCents: budgetCents,
        members: membersDraft,
        actorUid: currentUid,
        actorName: space.members[currentUid]?.displayName || 'Membro',
      });
      setFeedback('Impostazioni salvate e sincronizzate.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel salvataggio.');
    } finally {
      setSaving(false);
    }
  };

  const handleLeaveSpace = async () => {
    setErrorMsg('');
    setLeaving(true);
    try {
      await leaveSpace({ space, uid: currentUid });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossibile uscire dallo spazio.');
    } finally {
      setLeaving(false);
    }
  };

  const twoMemberIds = space.memberIds.length === 2 ? space.memberIds : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      {/* Left: Invite & Space Switcher */}
      <div className="lg:col-span-5 space-y-5">
        <section className="bg-slate-900 text-white rounded-3xl p-6">
          <div className="flex items-center gap-2 text-slate-300 text-xs font-medium mb-2">
            <Share2 className="w-4 h-4" />
            <span>Invita partner, coinquilini o amici</span>
          </div>
          <p className="text-sm text-slate-300 mb-4 leading-relaxed">
            Condividi questo codice di 6 caratteri o il link diretto per sincronizzare subito le
            spese.
          </p>

          <div className="bg-white/10 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 mb-4">
            <span className="text-2xl font-bold font-mono tracking-[0.25em] text-white">
              {space.inviteCode}
            </span>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="min-h-[40px] px-3.5 rounded-xl bg-white text-slate-900 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copiato' : 'Copia link'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Condividi su WhatsApp</span>
          </button>
        </section>

        {/* Members List */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6">
          <h3 className="text-base font-bold text-slate-900 mb-4">
            Membri dello spazio ({space.memberIds.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {space.memberIds.map((uid) => {
              const member = space.members[uid];
              if (!member) return null;
              const isOwner = uid === space.ownerId;
              const isMe = uid === currentUid;
              return (
                <div key={uid} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={member.displayName} photoURL={member.photoURL} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {member.displayName}
                        {isMe ? ' (Tu)' : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {isOwner ? 'Creatore' : 'Membro'} · Quota proporzionale{' '}
                        <span className="font-mono font-semibold text-slate-700">
                          {normalizedPercents[uid] ?? 0}%
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Switch / Create Another Space */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base font-bold text-slate-900">I tuoi spazi</h3>
            <button
              type="button"
              onClick={onOpenNewSpace}
              className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nuovo / Unisciti</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {allSpaces.map((sp) => {
              const active = sp.id === space.id;
              const unread = active ? 0 : (unreadCountsBySpace[sp.id] ?? 0);
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => onSelectSpace(sp.id)}
                  className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{sp.name}</p>
                    <p className={`text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                      {SPACE_KIND_META[sp.kind].label} · {sp.memberIds.length} membri
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {unread > 0 && (
                      <span
                        aria-label={`${unread} notifiche non lette`}
                        className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono tabular-nums inline-flex items-center justify-center"
                      >
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                    <span
                      className={`text-xs font-mono ${active ? 'text-slate-300' : 'text-slate-400'}`}
                    >
                      {sp.inviteCode}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right: Budget & Proportional Split Settings */}
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-6"
      >
        <div>
          <h2 className="text-lg font-bold text-slate-900">Impostazioni spazio e quote</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Modifica il budget mensile e le percentuali usate per la divisione proporzionale.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-700">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Nome dello spazio
            </label>
            <input
              type="text"
              required
              maxLength={VALIDATION_LIMITS.SPACE_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Tipologia
            </label>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as SpaceKind)}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {(Object.keys(SPACE_KIND_META) as SpaceKind[]).map((k) => (
                <option key={k} value={k}>
                  {SPACE_KIND_META[k].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
            Budget mensile condiviso (€)
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={budgetStr}
            onChange={(e) => setBudgetStr(e.target.value)}
            placeholder="0 per disattivare il tetto mensile"
            className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          <p className="text-xs text-slate-500 mt-1.5">
            Attualmente:{' '}
            {budgetStr.trim()
              ? formatCents(parseEuroInputToCents(budgetStr), { omitDecimalsIfWhole: true })
              : 'Nessun budget massimo'}
          </p>
        </div>

        {/* Proportional Split Sliders */}
        <div className="border-t border-slate-100 pt-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">
            Quote personalizzate (modalità Proporzionale)
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Utile per dividere affitto o bollette in base al reddito (es. 60% / 40%). Le spese già
            registrate non cambiano retroattivamente.
          </p>

          {twoMemberIds ? (
            (() => {
              const [u1, u2] = twoMemberIds;
              const m1 = membersDraft[u1];
              const m2 = membersDraft[u2];
              const p1 = normalizedPercents[u1] ?? 50;
              const p2 = normalizedPercents[u2] ?? 50;
              return (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-sm font-semibold">
                    <span className="text-slate-900">
                      {m1?.displayName.split(' ')[0]}:{' '}
                      <span className="font-mono text-blue-600">{p1}%</span>
                    </span>
                    <span className="text-slate-900">
                      {m2?.displayName.split(' ')[0]}:{' '}
                      <span className="font-mono text-blue-600">{p2}%</span>
                    </span>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={p1}
                    onChange={(e) => handleTwoMemberSlider(u1, u2, Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />

                  <div className="flex flex-wrap gap-2">
                    {[
                      [50, 50],
                      [60, 40],
                      [70, 30],
                      [40, 60],
                    ].map(([a, b]) => (
                      <button
                        key={`${a}-${b}`}
                        type="button"
                        onClick={() => handleTwoMemberSlider(u1, u2, a)}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-mono font-semibold text-slate-800 transition-colors cursor-pointer"
                      >
                        {a}% / {b}%
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="space-y-3">
              {space.memberIds.map((uid) => {
                const member = membersDraft[uid];
                if (!member) return null;
                return (
                  <div key={uid} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-slate-800">{member.displayName}</span>
                      <span className="font-mono text-blue-600">
                        peso {Math.round(member.sharePercent)} · effettivo {normalizedPercents[uid]}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(member.sharePercent)}
                      onChange={(e) => handleMultiMemberWeight(uid, Number(e.target.value))}
                      className="w-full accent-slate-900 cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          {space.ownerId !== currentUid ? (
            <button
              type="button"
              disabled={leaving}
              onClick={handleLeaveSpace}
              className="min-h-[44px] px-4 rounded-xl border border-rose-200 text-rose-600 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{leaving ? 'Uscita...' : 'Esci da questo spazio'}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-6 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvataggio...' : 'Salva impostazioni'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
