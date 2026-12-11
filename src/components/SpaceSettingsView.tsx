import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Crown,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  Save,
  Share2,
  Shield,
  ShieldCheck,
  ShieldOff,
  UserX,
} from 'lucide-react';
import {
  getInviteShareUrl,
  leaveSpace,
  removeSpaceMember,
  updateSpaceMemberRole,
  updateSpaceSettings,
} from '../services/firestoreService';
import {
  getSpaceAccessLevel,
  isSpaceAdmin,
  SPACE_KIND_META,
  type Space,
  type SpaceKind,
  type SpaceMember,
  type SpaceMemberRole,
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
  onOpenProfile?: () => void;
}

export function SpaceSettingsView({
  space,
  allSpaces,
  currentUid,
  unreadCountsBySpace = {},
  onSelectSpace,
  onOpenNewSpace,
  onOpenProfile,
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
  const [memberActionBusyUid, setMemberActionBusyUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [memberActionFeedback, setMemberActionFeedback] = useState('');
  const [memberActionError, setMemberActionError] = useState('');

  const amAdmin = isSpaceAdmin(space, currentUid);
  const myLevel = getSpaceAccessLevel(space, currentUid);

  useEffect(() => {
    setName(space.name);
    setKind(space.kind);
    setBudgetStr(
      space.monthlyBudgetCents > 0 ? String(Math.round(space.monthlyBudgetCents / 100)) : '',
    );
    setMembersDraft(space.members);
    setFeedback('');
    setErrorMsg('');
    setConfirmRemoveUid(null);
    setMemberActionError('');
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

  const whatsappInviteText = `Unisciti al nostro spazio "${space.name}" su Splitty! Usa il codice ${space.inviteCode} oppure apri questo link: ${shareUrl}`;
  const whatsappInviteUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappInviteText)}`;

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
    if (!amAdmin) return;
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

  const handleToggleMemberRole = async (targetUid: string, nextRole: SpaceMemberRole) => {
    setMemberActionError('');
    setMemberActionFeedback('');
    setMemberActionBusyUid(targetUid);
    try {
      await updateSpaceMemberRole({
        space,
        actorUid: currentUid,
        targetUid,
        nextRole,
      });
      const targetName = space.members[targetUid]?.displayName || 'Membro';
      setMemberActionFeedback(
        nextRole === 'admin'
          ? `${targetName} ora ha privilegi da Admin.`
          : `${targetName} è tornato al livello Membro.`,
      );
    } catch (err) {
      setMemberActionError(err instanceof Error ? err.message : 'Errore nel cambio ruolo.');
    } finally {
      setMemberActionBusyUid(null);
    }
  };

  const handleConfirmRemoveMember = async (targetUid: string) => {
    setMemberActionError('');
    setMemberActionFeedback('');
    setMemberActionBusyUid(targetUid);
    try {
      const targetName = space.members[targetUid]?.displayName || 'Membro';
      await removeSpaceMember({
        space,
        actorUid: currentUid,
        targetUid,
      });
      setConfirmRemoveUid(null);
      setMemberActionFeedback(`${targetName} è stato rimosso dallo spazio.`);
    } catch (err) {
      setMemberActionError(
        err instanceof Error ? err.message : 'Impossibile rimuovere il partecipante.',
      );
    } finally {
      setMemberActionBusyUid(null);
    }
  };

  const sortedMemberIds = [...space.memberIds].sort((a, b) => {
    const rank = (uid: string) => {
      const lvl = getSpaceAccessLevel(space, uid);
      return lvl === 'founder' ? 0 : lvl === 'admin' ? 1 : 2;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return (space.members[a]?.displayName || '').localeCompare(
      space.members[b]?.displayName || '',
    );
  });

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

          <a
            href={whatsappInviteUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              navigator.clipboard?.writeText(whatsappInviteText).catch(() => {});
            }}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Condividi su WhatsApp</span>
          </a>
        </section>

        {/* Members List & Role Management */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Membri e livelli ({space.memberIds.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {amAdmin
                  ? 'Come Admin puoi nominare altri Admin o rimuovere utenti.'
                  : 'Livelli di accesso dei partecipanti a questo spazio.'}
              </p>
            </div>
          </div>

          {memberActionError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {memberActionError}
            </div>
          )}
          {memberActionFeedback && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
              {memberActionFeedback}
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {sortedMemberIds.map((uid) => {
              const member = space.members[uid];
              if (!member) return null;
              const level = getSpaceAccessLevel(space, uid);
              const isFounder = level === 'founder';
              const isAdmin = level === 'admin' || isFounder;
              const isMe = uid === currentUid;
              const canManageMember = amAdmin && !isFounder && !isMe;
              const isBusy = memberActionBusyUid === uid;
              const confirmingRemove = confirmRemoveUid === uid;

              return (
                <div key={uid} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={member.displayName} photoURL={member.photoURL} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {member.displayName}
                            {isMe ? ' (Tu)' : ''}
                          </p>
                          {isFounder ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">
                              <Crown className="w-3 h-3" />
                              <span>Fondatore · Admin</span>
                            </span>
                          ) : isAdmin ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              <ShieldCheck className="w-3 h-3" />
                              <span>Admin</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                              Membro
                            </span>
                          )}
                        </div>
                        {member.statusText && (
                          <p className="text-xs text-emerald-700 truncate mt-0.5">
                            {member.statusText}
                          </p>
                        )}
                        <p className="text-xs text-slate-500 mt-0.5">
                          Quota proporzionale{' '}
                          <span className="font-mono font-semibold text-slate-700">
                            {normalizedPercents[uid] ?? 0}%
                          </span>
                        </p>
                      </div>
                    </div>

                    {isMe && onOpenProfile && (
                      <button
                        type="button"
                        onClick={onOpenProfile}
                        className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 transition-colors cursor-pointer shrink-0"
                      >
                        Modifica profilo
                      </button>
                    )}
                  </div>

                  {canManageMember && !confirmingRemove && (
                    <div className="flex flex-wrap items-center gap-2 pl-[52px]">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleToggleMemberRole(uid, isAdmin ? 'member' : 'admin')
                        }
                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                          isAdmin
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {isAdmin ? (
                          <>
                            <ShieldOff className="w-3.5 h-3.5" />
                            <span>Togli Admin</span>
                          </>
                        ) : (
                          <>
                            <Shield className="w-3.5 h-3.5" />
                            <span>Nomina Admin</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRemoveUid(uid)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Elimina utente</span>
                      </button>
                    </div>
                  )}

                  {canManageMember && confirmingRemove && (
                    <div className="ml-[52px] rounded-xl bg-rose-50 border border-rose-200 p-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-rose-800">
                        Rimuovere <span className="font-bold">{member.displayName}</span> dallo
                        spazio?
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRemoveUid(null)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-white border border-rose-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmRemoveMember(uid)}
                          className="min-h-[32px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                        >
                          {isBusy ? 'Rimozione...' : 'Conferma'}
                        </button>
                      </div>
                    </div>
                  )}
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
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Impostazioni spazio e quote</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Modifica il budget mensile e le percentuali usate per la divisione proporzionale.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
              myLevel === 'founder'
                ? 'bg-amber-100 text-amber-800'
                : myLevel === 'admin'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {myLevel === 'founder' ? (
              <Crown className="w-3.5 h-3.5" />
            ) : myLevel === 'admin' ? (
              <ShieldCheck className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span>
              {myLevel === 'founder'
                ? 'Fondatore · Admin'
                : myLevel === 'admin'
                  ? 'Admin'
                  : 'Livello Membro'}
            </span>
          </span>
        </div>

        {!amAdmin && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600 flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              Solo un <strong className="text-slate-900">Admin</strong> può modificare nome, budget
              mensile, quote proporzionali o gestire i livelli dei partecipanti.
            </span>
          </div>
        )}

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
              disabled={!amAdmin}
              maxLength={VALIDATION_LIMITS.SPACE_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Tipologia
            </label>
            <select
              value={kind}
              disabled={!amAdmin}
              onChange={(e) => setKind(e.target.value as SpaceKind)}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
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
            disabled={!amAdmin}
            value={budgetStr}
            onChange={(e) => setBudgetStr(e.target.value)}
            placeholder="0 per disattivare il tetto mensile"
            className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums text-slate-900 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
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
                    disabled={!amAdmin}
                    value={p1}
                    onChange={(e) => handleTwoMemberSlider(u1, u2, Number(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  />

                  {amAdmin && (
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
                  )}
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
                      disabled={!amAdmin}
                      value={Math.round(member.sharePercent)}
                      onChange={(e) => handleMultiMemberWeight(uid, Number(e.target.value))}
                      className="w-full accent-slate-900 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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

          {amAdmin && (
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] px-6 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Salvataggio...' : 'Salva impostazioni'}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
