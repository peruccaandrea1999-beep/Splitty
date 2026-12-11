import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  confirmRecurringRuleOccurrence,
  settleUpDebt,
  skipRecurringRuleOccurrence,
  toggleRecurringRuleActive,
} from '../services/firestoreService';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type RecurringExpenseRule,
  type RecurringMode,
  type Space,
} from '../types/domain';
import {
  buildDebtReportText,
  calculateMemberBalances,
  calculateMemberLedger,
  calculateMonthlySummary,
  formatCents,
  getCurrentMonthKey,
  getTodayDateString,
  parseEuroInputToCents,
  simplifyDebts,
} from '../utils/balanceMath';
import { formatShortDueDateIt, getRecurringRuleStatus } from '../utils/recurringSchedule';
import { Avatar } from './Avatar';
import { CategoryIcon } from './CategoryIcon';

interface DashboardViewProps {
  space: Space;
  currentUid: string;
  expenses: Expense[];
  recurringRules: RecurringExpenseRule[];
  autoProcessedNotice?: string;
  onDismissAutoNotice?: () => void;
  onQuickAdd: () => void;
  onEditExpense: (expense: Expense) => void;
  onOpenNewRule: (mode: RecurringMode) => void;
  onEditRule: (rule: RecurringExpenseRule) => void;
  onGoToSettings: () => void;
}

const FILTER_CATEGORIES: Array<{ id: 'all' | ExpenseCategory; label: string }> = [
  { id: 'all', label: 'Tutte' },
  { id: 'groceries', label: 'Spesa' },
  { id: 'home', label: 'Casa' },
  { id: 'bills', label: 'Bollette' },
  { id: 'dining', label: 'Svago' },
  { id: 'transport', label: 'Trasporti' },
  { id: 'travel', label: 'Viaggi' },
];

function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1, 1);
  const formatted = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(d);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatExpenseDate(dateStr: string): string {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  if (dateStr === todayStr) return 'Oggi';

  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(parsed);
}

function splitModeLabel(mode: Expense['splitMode']): string {
  switch (mode) {
    case 'equal':
      return 'Equa';
    case 'proportional':
      return 'Proporzionale';
    case 'full_other':
      return '100% altro';
    case 'settlement':
      return 'Pareggio';
    case 'custom':
    default:
      return 'Personalizzata';
  }
}

function centsToEditStr(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function DashboardView({
  space,
  currentUid,
  expenses,
  recurringRules,
  autoProcessedNotice = '',
  onDismissAutoNotice,
  onQuickAdd,
  onEditExpense,
  onOpenNewRule,
  onEditRule,
  onGoToSettings,
}: DashboardViewProps) {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey());
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [ledgerScope, setLedgerScope] = useState<'all' | 'month'>('all');
  const [settlingKey, setSettlingKey] = useState<string | null>(null);
  const [settleError, setSettleError] = useState('');
  const [reportCopied, setReportCopied] = useState(false);

  // State per gestione spese automatiche e semiautomatiche
  const [showAllRules, setShowAllRules] = useState(false);
  const [semiAutoAmountDrafts, setSemiAutoAmountDrafts] = useState<Record<string, string>>({});
  const [semiAutoPayerDrafts, setSemiAutoPayerDrafts] = useState<Record<string, string>>({});
  const [ruleBusyId, setRuleBusyId] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState('');

  const netBalances = useMemo(
    () => calculateMemberBalances(expenses, space.memberIds),
    [expenses, space.memberIds],
  );

  const transfers = useMemo(() => simplifyDebts(netBalances), [netBalances]);

  const allTimeLedger = useMemo(
    () => calculateMemberLedger(expenses, space.memberIds),
    [expenses, space.memberIds],
  );

  const monthLedger = useMemo(
    () =>
      calculateMemberLedger(
        expenses.filter((e) => e.monthKey === selectedMonth),
        space.memberIds,
      ),
    [expenses, selectedMonth, space.memberIds],
  );

  const activeLedger = ledgerScope === 'month' ? monthLedger : allTimeLedger;

  const monthlySummary = useMemo(
    () => calculateMonthlySummary(expenses, selectedMonth, space.monthlyBudgetCents),
    [expenses, selectedMonth, space.monthlyBudgetCents],
  );

  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      if (exp.monthKey !== selectedMonth) return false;
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) return false;
      return true;
    });
  }, [expenses, selectedMonth, categoryFilter]);

  const topCategories = useMemo(() => {
    return (Object.entries(monthlySummary.byCategoryCents) as Array<[ExpenseCategory, number]>)
      .filter(([cat, cents]) => cat !== 'settlement' && cents > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [monthlySummary]);

  const todayStr = getTodayDateString();
  const pendingSemiAutoRules = useMemo(() => {
    return recurringRules.filter((rule) => {
      if (rule.mode !== 'semi_auto' || !rule.active) return false;
      const status = getRecurringRuleStatus(rule, todayStr);
      return status === 'due' || status === 'upcoming';
    });
  }, [recurringRules, todayStr]);

  const myBalanceCents = netBalances[currentUid] ?? 0;

  const memberName = (uid: string, short = true): string => {
    const raw = space.members[uid]?.displayName || 'Membro';
    return short ? raw.split(' ')[0] : raw;
  };

  const handleSettleTransfer = async (fromUid: string, toUid: string, amountCents: number) => {
    const key = `${fromUid}->${toUid}`;
    setSettleError('');
    setSettlingKey(key);
    try {
      await settleUpDebt({
        space,
        createdBy: currentUid,
        fromUid,
        toUid,
        amountCents,
      });
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Errore nel pareggio conti.');
    } finally {
      setSettlingKey(null);
    }
  };

  const handleCopyDebtReport = async () => {
    const text = buildDebtReportText({
      spaceName: space.name,
      members: space.members,
      transfers,
      ledger: allTimeLedger,
    });
    try {
      await navigator.clipboard.writeText(text);
      setReportCopied(true);
      setTimeout(() => setReportCopied(false), 2200);
    } catch {
      setReportCopied(false);
    }
  };

  const debtReportText = buildDebtReportText({
    spaceName: space.name,
    members: space.members,
    transfers,
    ledger: allTimeLedger,
  });

  const debtReportWhatsAppUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(debtReportText)}`;

  const handleConfirmRule = async (rule: RecurringExpenseRule) => {
    setRuleError('');
    setRuleBusyId(rule.id);
    try {
      const draftAmtStr = semiAutoAmountDrafts[rule.id];
      const overrideAmountCents =
        draftAmtStr !== undefined ? parseEuroInputToCents(draftAmtStr) : rule.amountCents;
      const overridePaidBy = semiAutoPayerDrafts[rule.id] ?? rule.paidBy;
      await confirmRecurringRuleOccurrence({
        space,
        rule,
        actorUid: currentUid,
        overrideAmountCents,
        overridePaidBy,
      });
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Errore nella conferma della spesa.');
    } finally {
      setRuleBusyId(null);
    }
  };

  const handleSkipRule = async (rule: RecurringExpenseRule) => {
    setRuleError('');
    setRuleBusyId(rule.id);
    try {
      await skipRecurringRuleOccurrence({ spaceId: space.id, rule });
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Impossibile saltare la scadenza.');
    } finally {
      setRuleBusyId(null);
    }
  };

  const handleToggleRuleActive = async (rule: RecurringExpenseRule) => {
    setRuleError('');
    setRuleBusyId(rule.id);
    try {
      await toggleRecurringRuleActive(space.id, rule.id, !rule.active);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Errore nella modifica della regola.');
    } finally {
      setRuleBusyId(null);
    }
  };

  const budgetBarPercent = Math.min(100, monthlySummary.percentUsed);
  const isOverBudget =
    space.monthlyBudgetCents > 0 && monthlySummary.totalSpentCents > space.monthlyBudgetCents;
  const isNearBudget =
    space.monthlyBudgetCents > 0 && !isOverBudget && monthlySummary.percentUsed >= 85;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      {/* LEFT COLUMN: Balance Hero + Who-Owes-What Ledger + Shared Monthly Budget */}
      <div className="lg:col-span-5 space-y-5">
        {/* Hero Balance & Direct Transfers Card */}
        <section className="bg-slate-900 text-white rounded-3xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-400">Situazione saldi</span>
            <span className="text-xs font-medium text-slate-400 tabular-nums">
              {space.memberIds.length}{' '}
              {space.memberIds.length === 1 ? 'partecipante' : 'partecipanti'}
            </span>
          </div>

          {settleError && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-100">
              {settleError}
            </div>
          )}

          {space.memberIds.length === 1 ? (
            <div>
              <p className="text-2xl font-bold tracking-tight mb-2">
                Invita chi divide con te
              </p>
              <p className="text-sm text-slate-300 leading-relaxed mb-5">
                Sei ancora l&apos;unico membro di questo spazio. Condividi il codice{' '}
                <span className="font-mono font-bold text-white">{space.inviteCode}</span> per
                sincronizzare spese e saldi in tempo reale.
              </p>
              <button
                type="button"
                onClick={onGoToSettings}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-slate-900 text-sm font-semibold flex items-center gap-2 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Invita partner o amici</span>
              </button>
            </div>
          ) : transfers.length === 0 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight">
                    Siete perfettamente in pari
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Nessun debito aperto tra i membri di {space.name}.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* My Net Balance Headline */}
              <div>
                <p className="text-xs font-medium text-slate-400 mb-1">
                  {myBalanceCents > 0
                    ? 'Il tuo credito netto'
                    : myBalanceCents < 0
                      ? 'Il tuo debito netto'
                      : 'Il tuo saldo netto'}
                </p>
                <p
                  className={`text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight ${
                    myBalanceCents > 0
                      ? 'text-emerald-400'
                      : myBalanceCents < 0
                        ? 'text-rose-400'
                        : 'text-white'
                  }`}
                >
                  {formatCents(myBalanceCents, { showSign: true })}
                </p>
              </div>

              {/* Explicit "Chi deve cosa a chi" Transfer List (for 2 to 12 members) */}
              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-300">
                  Chi deve cosa a chi ({transfers.length}{' '}
                  {transfers.length === 1 ? 'movimento' : 'movimenti'})
                </p>
                <div className="space-y-2">
                  {transfers.map((t) => {
                    const key = `${t.fromUid}->${t.toUid}`;
                    const fromDisplay =
                      t.fromUid === currentUid ? 'Tu' : memberName(t.fromUid);
                    const toDisplay =
                      t.toUid === currentUid ? 'Te' : memberName(t.toUid);
                    const fromMember = space.members[t.fromUid];
                    const toMember = space.members[t.toUid];

                    return (
                      <div
                        key={key}
                        className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar
                            name={fromMember?.displayName || 'Membro'}
                            photoURL={fromMember?.photoURL}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-white flex items-center gap-1.5 truncate">
                              <span className="truncate">{fromDisplay}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="truncate">{toDisplay}</span>
                            </p>
                            <p className="text-xs font-mono font-bold tabular-nums text-emerald-400">
                              {formatCents(t.amountCents)}
                            </p>
                          </div>
                          <Avatar
                            name={toMember?.displayName || 'Membro'}
                            photoURL={toMember?.photoURL}
                            size="sm"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={settlingKey === key}
                          onClick={() => handleSettleTransfer(t.fromUid, t.toUid, t.amountCents)}
                          className="min-h-[36px] px-3 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          {settlingKey === key ? '...' : 'Pareggia'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Share / Copy Settlement Report Actions */}
          {space.memberIds.length > 1 && (
            <div className="pt-3 border-t border-slate-800 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyDebtReport}
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                {reportCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Resoconto copiato</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copia resoconto</span>
                  </>
                )}
              </button>
              <a
                href={debtReportWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  navigator.clipboard?.writeText(debtReportText).catch(() => {});
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            </div>
          )}
        </section>

        {/* Detailed Member Ledger: Who Paid What & Net Balance */}
        {space.memberIds.length > 1 && (
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Resoconto per partecipante
                </h2>
                <p className="text-xs text-slate-500">
                  Quanto ha anticipato ciascuno rispetto alla propria quota
                </p>
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => setLedgerScope('all')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerScope === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Totale
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerScope('month')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerScope === 'month'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mese
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {activeLedger.map((row) => {
                const member = space.members[row.uid];
                const displayName = member?.displayName || 'Membro';
                const isMe = row.uid === currentUid;
                const isCreditor = row.netBalanceCents > 0;
                const isDebtor = row.netBalanceCents < 0;

                return (
                  <div
                    key={row.uid}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={displayName}
                        photoURL={member?.photoURL}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {displayName}
                          {isMe ? ' (Tu)' : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                          Pagato {formatCents(row.paidExpensesCents)}
                          <span aria-hidden="true"> · </span>
                          Quota {formatCents(row.fairShareCents)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p
                        className={`text-sm font-bold font-mono tabular-nums ${
                          isCreditor
                            ? 'text-emerald-700'
                            : isDebtor
                              ? 'text-rose-600'
                              : 'text-slate-500'
                        }`}
                      >
                        {row.netBalanceCents === 0
                          ? 'In pari'
                          : formatCents(row.netBalanceCents, { showSign: true })}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {isCreditor
                          ? 'in credito'
                          : isDebtor
                            ? 'da versare'
                            : 'saldo zero'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Shared Monthly Budget Card */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Budget mensile condiviso</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatMonthLabel(selectedMonth)} · {monthlySummary.expenseCount}{' '}
                {monthlySummary.expenseCount === 1 ? 'spesa' : 'spese'}
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToSettings}
              aria-label="Imposta budget"
              className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Budget</span>
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-2 mb-3">
            <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900">
              {formatCents(monthlySummary.totalSpentCents, { omitDecimalsIfWhole: true })}
            </span>
            {space.monthlyBudgetCents > 0 ? (
              <span className="text-sm font-mono tabular-nums text-slate-500">
                / {formatCents(space.monthlyBudgetCents, { omitDecimalsIfWhole: true })}
              </span>
            ) : (
              <span className="text-xs text-slate-400">Nessun tetto impostato</span>
            )}
          </div>

          {space.monthlyBudgetCents > 0 && (
            <>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden mb-2.5">
                <div
                  style={{ width: `${budgetBarPercent}%` }}
                  className={`h-full rounded-full transition-all duration-300 ${
                    isOverBudget
                      ? 'bg-rose-500'
                      : isNearBudget
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                  }`}
                />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span
                  className={`font-semibold tabular-nums ${
                    isOverBudget
                      ? 'text-rose-600'
                      : isNearBudget
                        ? 'text-amber-600'
                        : 'text-emerald-700'
                  }`}
                >
                  {isOverBudget
                    ? `Superato di ${formatCents(Math.abs(monthlySummary.remainingCents))}`
                    : `Restano ${formatCents(monthlySummary.remainingCents)}`}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {monthlySummary.percentUsed}%
                </span>
              </div>
            </>
          )}

          {topCategories.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
              {topCategories.map(([cat, cents]) => (
                <div key={cat} className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-500">
                    {EXPENSE_CATEGORIES[cat].shortLabel}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatCents(cents, { omitDecimalsIfWhole: true })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* RIGHT COLUMN: Automatic/Semi-Auto Expense Rules + Real-Time Expense Feed */}
      <div className="lg:col-span-7 space-y-5">
        {/* Auto-Processed Toast Banner */}
        {autoProcessedNotice && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-emerald-900">
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{autoProcessedNotice}</span>
            </div>
            {onDismissAutoNotice && (
              <button
                type="button"
                onClick={onDismissAutoNotice}
                aria-label="Chiudi avviso"
                className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Automatic & Semi-Automatic Expenses Section */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Spese automatiche e semiauto
                </h2>
                {pendingSemiAutoRules.length > 0 && (
                  <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                    {pendingSemiAutoRules.length}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {recurringRules.length === 0
                  ? 'Automatizza affitto, abbonamenti e bollette ricorrenti.'
                  : `${recurringRules.filter((r) => r.active).length} attive · ${pendingSemiAutoRules.length} da confermare`}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onOpenNewRule('auto')}
                className="min-h-[36px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
                <span>+ Automatica</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenNewRule('semi_auto')}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5 text-blue-600" />
                <span>+ Semiauto</span>
              </button>
            </div>
          </div>

          {ruleError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {ruleError}
            </div>
          )}

          {/* Pending Semi-Automatic Confirmations (1-Tap Confirm with Inline Euro Edit) */}
          {pendingSemiAutoRules.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-700">
                Da confermare in 1 tocco
              </p>
              <div className="space-y-2">
                {pendingSemiAutoRules.map((rule) => {
                  const catMeta = EXPENSE_CATEGORIES[rule.category] ?? EXPENSE_CATEGORIES.other;
                  const amountDraft =
                    semiAutoAmountDrafts[rule.id] ?? centsToEditStr(rule.amountCents);
                  const payerDraft = semiAutoPayerDrafts[rule.id] ?? rule.paidBy;
                  const busy = ruleBusyId === rule.id;
                  const dueStatus = getRecurringRuleStatus(rule, todayStr);

                  return (
                    <div
                      key={rule.id}
                      className="rounded-2xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-xl ${catMeta.accentBg} ${catMeta.accentText} flex items-center justify-center shrink-0`}
                          >
                            <CategoryIcon category={rule.category} className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {rule.title}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              <span
                                className={
                                  dueStatus === 'due'
                                    ? 'font-semibold text-red-600'
                                    : 'font-semibold text-blue-700'
                                }
                              >
                                {formatShortDueDateIt(rule.nextDueDate, todayStr)}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {rule.frequency === 'weekly' ? 'Settimanale' : 'Mensile'}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>{splitModeLabel(rule.splitMode)}</span>
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onEditRule(rule)}
                          aria-label={`Modifica regola ${rule.title}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-slate-900 hover:bg-white flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-28 shrink-0">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Importo effettivo per ${rule.title}`}
                            value={amountDraft}
                            onChange={(e) =>
                              setSemiAutoAmountDrafts((prev) => ({
                                ...prev,
                                [rule.id]: e.target.value,
                              }))
                            }
                            className="w-full min-h-[38px] pl-3 pr-6 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold tabular-nums text-slate-900 focus:outline-none focus:border-blue-600"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold">
                            €
                          </span>
                        </div>

                        {space.memberIds.length > 1 && (
                          <select
                            aria-label={`Chi paga ${rule.title}`}
                            value={payerDraft}
                            onChange={(e) =>
                              setSemiAutoPayerDrafts((prev) => ({
                                ...prev,
                                [rule.id]: e.target.value,
                              }))
                            }
                            className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-600"
                          >
                            {space.memberIds.map((uid) => (
                              <option key={uid} value={uid}>
                                {uid === currentUid ? 'Pago io' : `Paga ${memberName(uid)}`}
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSkipRule(rule)}
                            title="Salta questo ciclo"
                            className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-600 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            <span>Salta</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleConfirmRule(rule)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>{busy ? '...' : 'Conferma'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* All Configured Rules List */}
          {recurringRules.length > 0 && (
            <div className="space-y-2">
              {pendingSemiAutoRules.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllRules((p) => !p)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                >
                  {showAllRules ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {showAllRules
                      ? 'Nascondi tutte le regole'
                      : `Vedi tutte le regole (${recurringRules.length})`}
                  </span>
                </button>
              )}

              {(pendingSemiAutoRules.length === 0 || showAllRules) && (
                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/40">
                  {recurringRules.map((rule) => {
                    const catMeta = EXPENSE_CATEGORIES[rule.category] ?? EXPENSE_CATEGORIES.other;
                    const busy = ruleBusyId === rule.id;
                    const payer =
                      rule.paidBy === currentUid ? 'Tu' : memberName(rule.paidBy);

                    return (
                      <div
                        key={rule.id}
                        className={`px-3.5 py-3 flex items-center justify-between gap-2.5 ${
                          rule.active ? 'bg-white' : 'bg-slate-50/70 opacity-75'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-xl ${catMeta.accentBg} ${catMeta.accentText} flex items-center justify-center shrink-0`}
                          >
                            {rule.mode === 'auto' ? (
                              <Zap className="w-4 h-4" />
                            ) : (
                              <BellRing className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                              {rule.title}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              <span
                                className={
                                  rule.mode === 'auto'
                                    ? 'font-semibold text-emerald-700'
                                    : 'font-semibold text-blue-700'
                                }
                              >
                                {rule.mode === 'auto' ? 'Automatica' : 'Semiauto'}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {rule.frequency === 'weekly' ? 'Settimanale' : 'Mensile'}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {rule.active
                                  ? `Prossima ${formatShortDueDateIt(rule.nextDueDate, todayStr)}`
                                  : 'In pausa'}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>{payer}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-900 pr-1">
                            {formatCents(rule.amountCents)}
                          </span>
                          {rule.active && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConfirmRule(rule)}
                              title="Registra subito questa ricorrenza"
                              aria-label={`Registra ora ${rule.title}`}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                            >
                              Registra
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleRuleActive(rule)}
                            title={rule.active ? 'Metti in pausa' : 'Riattiva'}
                            aria-label={rule.active ? `Pausa ${rule.title}` : `Riattiva ${rule.title}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                          >
                            {rule.active ? (
                              <Pause className="w-3.5 h-3.5" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onEditRule(rule)}
                            aria-label={`Modifica ${rule.title}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Real-Time Expense Feed */}
        <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">Movimenti</h2>

              {/* Month Selector */}
              <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                  aria-label="Mese precedente"
                  className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-white text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-semibold text-slate-800 whitespace-nowrap">
                  {formatMonthLabel(selectedMonth)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                  aria-label="Mese successivo"
                  className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-white text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Interactive Category Filter Buttons */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {FILTER_CATEGORIES.map((f) => {
                const active = categoryFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCategoryFilter(f.id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                <Sparkles className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                Nessuna spesa registrata in questo periodo
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5">
                Aggiungi uno scontrino al volo con il pulsante rapido qui sotto.
              </p>
              <button
                type="button"
                onClick={onQuickAdd}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Aggiungi prima spesa</span>
              </button>
            </div>
          ) : (
            <div>
              {filteredExpenses.map((exp) => {
                const catMeta = EXPENSE_CATEGORIES[exp.category] ?? EXPENSE_CATEGORIES.other;
                const payerName = exp.paidBy === currentUid ? 'Tu' : memberName(exp.paidBy);
                const myShare = exp.sharesCents?.[currentUid] ?? 0;
                const isSettlement = exp.category === 'settlement' || exp.splitMode === 'settlement';

                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => onEditExpense(exp)}
                    className="w-full px-4 sm:px-6 py-3.5 min-h-[68px] border-b border-slate-100 last:border-b-0 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-2xl ${catMeta.accentBg} ${catMeta.accentText} flex items-center justify-center shrink-0`}
                      >
                        <CategoryIcon category={exp.category} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {exp.title}
                          </p>
                          {exp.isRecurring && (
                            <Repeat
                              className="w-3.5 h-3.5 text-blue-600 shrink-0"
                              aria-label="Spesa ricorrente"
                            />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          <span>Pagato da {payerName}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{formatExpenseDate(exp.expenseDate)}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{splitModeLabel(exp.splitMode)}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p
                          className={`text-sm font-bold font-mono tabular-nums ${
                            isSettlement ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {formatCents(exp.amountCents)}
                        </p>
                        {!isSettlement && space.memberIds.length > 1 && (
                          <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                            {exp.paidBy === currentUid
                              ? `credito ${formatCents(Math.max(0, exp.amountCents - myShare))}`
                              : myShare > 0
                                ? `tua quota ${formatCents(myShare)}`
                                : 'escluso'}
                          </p>
                        )}
                      </div>
                      <Avatar
                        name={space.members[exp.paidBy]?.displayName || 'Membro'}
                        photoURL={space.members[exp.paidBy]?.photoURL}
                        size="sm"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
