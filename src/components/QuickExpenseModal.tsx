import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BellRing,
  Calendar,
  Check,
  Delete,
  Sparkles,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  createExpense,
  createRecurringRule,
  deleteExpense,
  deleteRecurringRule,
  updateExpense,
  updateRecurringRule,
} from '../services/firestoreService';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type RecurringExpenseRule,
  type RecurringFrequency,
  type RecurringMode,
  type Space,
  type SplitMode,
  VALIDATION_LIMITS,
} from '../types/domain';
import {
  computeExpenseSharesCents,
  formatCents,
  getTodayDateString,
  parseEuroInputToCents,
} from '../utils/balanceMath';
import {
  buildFrequentExpenseShortcuts,
  detectCategoryFromTitle,
  getTitleSuggestions,
  type ExpenseShortcut,
} from '../utils/expenseSuggestions';
import { advanceDueDate, formatShortDueDateIt } from '../utils/recurringSchedule';
import { CategoryIcon } from './CategoryIcon';

interface QuickExpenseModalProps {
  isOpen: boolean;
  space: Space;
  currentUid: string;
  expenses: Expense[];
  editingExpense?: Expense | null;
  editingRule?: RecurringExpenseRule | null;
  initialRuleMode?: RecurringMode | null;
  prefillTitle?: string;
  prefillAmountCents?: number;
  prefillCategory?: ExpenseCategory;
  prefillNotes?: string;
  onSaved?: () => void;
  onClose: () => void;
}

type ModalScheduleType = 'single' | 'auto' | 'semi_auto';

const SELECTABLE_CATEGORIES: Array<Exclude<ExpenseCategory, 'settlement'>> = [
  'groceries',
  'dining',
  'home',
  'bills',
  'transport',
  'travel',
  'other',
];

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'BACK'] as const;
const QUICK_AMOUNTS_EUROS = [5, 10, 20, 50] as const;

function centsToInputStr(cents: number): string {
  const euros = (cents / 100).toFixed(2).replace('.', ',');
  return euros.endsWith(',00') ? euros.slice(0, -3) : euros;
}

export function QuickExpenseModal({
  isOpen,
  space,
  currentUid,
  expenses,
  editingExpense = null,
  editingRule = null,
  initialRuleMode = null,
  prefillTitle = '',
  prefillAmountCents = 0,
  prefillCategory = 'groceries',
  prefillNotes = '',
  onSaved,
  onClose,
}: QuickExpenseModalProps) {
  const [amountStr, setAmountStr] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Exclude<ExpenseCategory, 'settlement'>>('groceries');
  const [categoryLocked, setCategoryLocked] = useState(false);
  const [paidBy, setPaidBy] = useState(currentUid);
  const [splitMode, setSplitMode] = useState<Extract<SplitMode, 'equal' | 'proportional' | 'full_other'>>('equal');
  const [participantIds, setParticipantIds] = useState<string[]>(space.memberIds);
  const [scheduleType, setScheduleType] = useState<ModalScheduleType>('single');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [logTodayAlso, setLogTodayAlso] = useState(true);
  const [expenseDate, setExpenseDate] = useState(getTodayDateString());
  const [notes, setNotes] = useState('');
  const [showParticipantsPicker, setShowParticipantsPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isRuleOnlyMode = Boolean(editingRule || initialRuleMode);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');

    if (editingRule) {
      setAmountStr(centsToInputStr(editingRule.amountCents));
      setTitle(editingRule.title);
      setCategory(editingRule.category);
      setCategoryLocked(true);
      setPaidBy(editingRule.paidBy);
      setSplitMode(editingRule.splitMode);
      setParticipantIds(
        editingRule.participantIds.length > 0 ? editingRule.participantIds : space.memberIds,
      );
      setScheduleType(editingRule.mode);
      setFrequency(editingRule.frequency);
      setLogTodayAlso(false);
      setExpenseDate(editingRule.nextDueDate);
      setNotes(editingRule.notes || '');
      setShowParticipantsPicker(space.memberIds.length > 2);
      return;
    }

    if (editingExpense) {
      setAmountStr(centsToInputStr(editingExpense.amountCents));
      setTitle(editingExpense.title);
      setCategory(editingExpense.category === 'settlement' ? 'other' : editingExpense.category);
      setCategoryLocked(true);
      setPaidBy(editingExpense.paidBy);
      setSplitMode(
        editingExpense.splitMode === 'settlement' || editingExpense.splitMode === 'custom'
          ? 'equal'
          : editingExpense.splitMode,
      );
      setParticipantIds(
        editingExpense.participantIds.length > 0
          ? editingExpense.participantIds
          : space.memberIds,
      );
      setScheduleType(editingExpense.isRecurring ? 'semi_auto' : 'single');
      setFrequency('monthly');
      setLogTodayAlso(true);
      setExpenseDate(editingExpense.expenseDate);
      setNotes(editingExpense.notes || '');
      setShowParticipantsPicker(space.memberIds.length > 2);
      return;
    }

    setAmountStr(prefillAmountCents > 0 ? centsToInputStr(prefillAmountCents) : '');
    setTitle(prefillTitle);
    setCategory(prefillCategory === 'settlement' ? 'other' : prefillCategory);
    setCategoryLocked(Boolean(prefillTitle));
    setPaidBy(currentUid);
    setSplitMode('equal');
    setParticipantIds(space.memberIds);
    setScheduleType(initialRuleMode ?? 'single');
    setFrequency('monthly');
    setLogTodayAlso(!initialRuleMode);
    setExpenseDate(getTodayDateString());
    setNotes(prefillNotes);
    setShowParticipantsPicker(space.memberIds.length > 2);
  }, [
    isOpen,
    editingExpense,
    editingRule,
    initialRuleMode,
    prefillTitle,
    prefillAmountCents,
    prefillCategory,
    prefillNotes,
    currentUid,
    space.memberIds,
  ]);

  const amountCents = useMemo(() => parseEuroInputToCents(amountStr), [amountStr]);

  const frequentShortcuts = useMemo(
    () => (editingExpense || editingRule ? [] : buildFrequentExpenseShortcuts(expenses, 5)),
    [expenses, editingExpense, editingRule],
  );

  const titleSuggestions = useMemo(
    () =>
      getTitleSuggestions({
        category,
        expenses,
        queryText: title,
        limit: 6,
      }),
    [category, expenses, title],
  );

  const previewShares = useMemo(
    () =>
      computeExpenseSharesCents({
        amountCents,
        splitMode,
        paidBy,
        participantIds,
        members: space.members,
      }),
    [amountCents, splitMode, paidBy, participantIds, space.members],
  );

  if (!isOpen) return null;

  const handleKeypadTap = (key: (typeof KEYPAD_KEYS)[number]) => {
    setErrorMsg('');
    if (key === 'BACK') {
      setAmountStr((prev) => prev.slice(0, -1));
      return;
    }
    if (key === ',') {
      setAmountStr((prev) => {
        if (prev.includes(',')) return prev;
        return prev ? `${prev},` : '0,';
      });
      return;
    }
    setAmountStr((prev) => {
      if (prev === '0') return key;
      const commaIdx = prev.indexOf(',');
      if (commaIdx !== -1 && prev.length - commaIdx > 2) {
        return prev;
      }
      if (prev.length >= 9) return prev;
      return `${prev}${key}`;
    });
  };

  const handleQuickAmountTap = (eurosToAdd: number) => {
    setErrorMsg('');
    const nextCents = amountCents + eurosToAdd * 100;
    if (nextCents <= VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
      setAmountStr(centsToInputStr(nextCents));
    }
  };

  const handleApplyShortcut = (shortcut: ExpenseShortcut) => {
    setErrorMsg('');
    setAmountStr(centsToInputStr(shortcut.amountCents));
    setTitle(shortcut.title);
    setCategory(shortcut.category === 'settlement' ? 'other' : shortcut.category);
    setCategoryLocked(true);
    setSplitMode(
      shortcut.splitMode === 'custom' || shortcut.splitMode === 'settlement'
        ? 'equal'
        : shortcut.splitMode,
    );
    if (!isRuleOnlyMode) {
      setScheduleType(shortcut.isRecurring ? 'semi_auto' : 'single');
    }
  };

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!categoryLocked) {
      const detected = detectCategoryFromTitle(nextTitle);
      if (detected && detected !== 'settlement') {
        setCategory(detected);
      }
    }
  };

  const handlePickCategory = (catId: Exclude<ExpenseCategory, 'settlement'>) => {
    setCategory(catId);
    setCategoryLocked(true);
  };

  const toggleParticipant = (uid: string) => {
    setParticipantIds((prev) => {
      if (prev.includes(uid)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== uid);
      }
      return [...prev, uid];
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (amountCents <= 0) {
      setErrorMsg('Digita un importo maggiore di 0 €.');
      return;
    }
    setErrorMsg('');
    setSaving(true);
    try {
      const effectiveTitle = title.trim() || EXPENSE_CATEGORIES[category].label;

      // 1. Modifica regola automatica / semiautomatica esistente
      if (editingRule) {
        await updateRecurringRule({
          space,
          ruleId: editingRule.id,
          title: effectiveTitle,
          amountCents,
          category,
          paidBy,
          splitMode,
          participantIds,
          mode: scheduleType === 'auto' ? 'auto' : 'semi_auto',
          frequency,
          nextDueDate: expenseDate,
          active: editingRule.active,
          notes,
        });
        onSaved?.();
        onClose();
        return;
      }

      // 2. Modifica spesa già registrata
      if (editingExpense) {
        await updateExpense({
          space,
          expense: editingExpense,
          title: effectiveTitle,
          amountCents,
          category,
          paidBy,
          splitMode,
          participantIds,
          isRecurring: scheduleType !== 'single',
          expenseDate,
          notes,
          updatedByUid: currentUid,
        });
        onSaved?.();
        onClose();
        return;
      }

      // 3. Creazione nuova regola (da "+ Nuova regola" o da nuova spesa automatica/semiauto)
      if (scheduleType !== 'single') {
        const shouldRecordNow = !isRuleOnlyMode && logTodayAlso;
        if (shouldRecordNow) {
          await createExpense({
            space,
            createdBy: currentUid,
            title: effectiveTitle,
            amountCents,
            category,
            paidBy,
            splitMode,
            participantIds,
            isRecurring: true,
            expenseDate,
            notes,
          });
        }
        const nextDueDate = shouldRecordNow
          ? advanceDueDate(expenseDate, frequency)
          : expenseDate;
        await createRecurringRule({
          space,
          createdBy: currentUid,
          title: effectiveTitle,
          amountCents,
          category,
          paidBy,
          splitMode,
          participantIds,
          mode: scheduleType,
          frequency,
          nextDueDate,
          lastRunDate: shouldRecordNow ? expenseDate : '',
          notes,
        });
      } else {
        // 4. Spesa singola standard
        await createExpense({
          space,
          createdBy: currentUid,
          title: effectiveTitle,
          amountCents,
          category,
          paidBy,
          splitMode,
          participantIds,
          isRecurring: false,
          expenseDate,
          notes,
        });
      }

      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel salvataggio.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      if (editingRule) {
        await deleteRecurringRule(space.id, editingRule.id);
        onClose();
        return;
      }
      if (editingExpense) {
        await deleteExpense(space.id, editingExpense.id, {
          title: editingExpense.title,
          amountCents: editingExpense.amountCents,
          actorUid: currentUid,
          actorName: space.members[currentUid]?.displayName || 'Membro',
        });
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante l’eliminazione.');
    } finally {
      setSaving(false);
    }
  };

  const hasMultipleMembers = space.memberIds.length > 1;
  const scheduledPreviewDate =
    !isRuleOnlyMode && logTodayAlso ? advanceDueDate(expenseDate, frequency) : expenseDate;

  const modalTitle = editingRule
    ? 'Modifica regola ricorrente'
    : initialRuleMode
      ? 'Nuova spesa automatica / semiauto'
      : editingExpense
        ? 'Modifica spesa'
        : 'Nuova spesa rapida';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 max-h-[94dvh] flex flex-col overflow-hidden">
        {/* Top handle & header */}
        <div className="px-5 pt-3 pb-3 border-b border-slate-100 flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-slate-900">{modalTitle}</h2>
          <div className="flex items-center gap-1">
            {(editingExpense || editingRule) && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                aria-label={editingRule ? 'Elimina regola' : 'Elimina spesa'}
                className="min-h-[44px] min-w-[44px] rounded-xl text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi"
              className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* History 1-Tap Shortcuts ("Ripeti al volo") */}
          {frequentShortcuts.length > 0 && !prefillTitle && !isRuleOnlyMode && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-2">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                <span>Ripeti al volo</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {frequentShortcuts.map((sc) => (
                  <button
                    key={sc.title}
                    type="button"
                    onClick={() => handleApplyShortcut(sc)}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:border-slate-900 hover:bg-white text-xs font-semibold text-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>{sc.title}</span>
                    <span className="font-mono text-slate-500">
                      {formatCents(sc.amountCents, { omitDecimalsIfWhole: true })}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Hero Amount Display + Direct Keyboard Input */}
          <div className="bg-slate-50 rounded-2xl border border-slate-200/80 px-4 py-3 text-center">
            <div className="flex items-baseline justify-center gap-1.5">
              <input
                type="text"
                inputMode="decimal"
                aria-label="Importo in euro"
                value={amountStr}
                onChange={(e) => {
                  const val = e.target.value.replace('.', ',').replace(/[^0-9,]/g, '');
                  const parts = val.split(',');
                  if (parts.length <= 2 && (parts[1]?.length ?? 0) <= 2) {
                    setAmountStr(val);
                  }
                }}
                placeholder="0,00"
                className="w-44 bg-transparent text-center text-4xl font-bold font-mono tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none"
              />
              <span className="text-2xl font-bold text-slate-400">€</span>
            </div>
            {amountCents > 0 && hasMultipleMembers && (
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {participantIds
                  .map((uid) => {
                    const memberLabel =
                      uid === currentUid
                        ? 'Tu'
                        : space.members[uid]?.displayName.split(' ')[0] || 'Membro';
                    return `${memberLabel}: ${formatCents(previewShares[uid] ?? 0)}`;
                  })
                  .join(' · ')}
              </p>
            )}
          </div>

          {/* Quick Amount Accelerators */}
          <div className="flex items-center justify-between gap-1.5">
            {QUICK_AMOUNTS_EUROS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => handleQuickAmountTap(val)}
                className="flex-1 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.97] text-xs font-mono font-semibold text-slate-700 transition-all cursor-pointer"
              >
                +{val} €
              </button>
            ))}
            {amountStr && (
              <button
                type="button"
                onClick={() => setAmountStr('')}
                className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-600 transition-colors cursor-pointer"
              >
                Azzera
              </button>
            )}
          </div>

          {/* One-handed Large Numeric Keypad */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {KEYPAD_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleKeypadTap(k)}
                className="min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.97] text-lg font-semibold font-mono text-slate-900 flex items-center justify-center transition-all cursor-pointer select-none"
              >
                {k === 'BACK' ? <Delete className="w-5 h-5 text-slate-700" /> : k}
              </button>
            ))}
          </div>

          {/* Quick Category Selector */}
          <div>
            <p className="text-xs font-semibold text-slate-500 mb-2">Categoria</p>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {SELECTABLE_CATEGORIES.map((catId) => {
                const meta = EXPENSE_CATEGORIES[catId];
                const active = category === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => handlePickCategory(catId)}
                    className={`min-h-[54px] px-1.5 py-2 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <CategoryIcon category={catId} className="w-4 h-4 shrink-0" />
                    <span className="text-[11px] font-medium whitespace-nowrap truncate max-w-full">
                      {meta.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title & Date + Smart Suggestions */}
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Descrizione
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.EXPENSE_TITLE_MAX}
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder={`Es. ${EXPENSE_CATEGORIES[category].label}`}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  {isRuleOnlyMode ? 'Prossima scadenza' : 'Data'}
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full min-h-[44px] pl-9 pr-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>
            </div>

            {/* Smart Title Suggestions */}
            {titleSuggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {titleSuggestions.map((suggested) => (
                  <button
                    key={suggested}
                    type="button"
                    onClick={() => handleTitleChange(suggested)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                  >
                    {suggested}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Paid By & Split Mode */}
          {hasMultipleMembers && (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1.5">Chi ha pagato</p>
                <div className="flex flex-wrap gap-1.5">
                  {space.memberIds.map((uid) => {
                    const memberName =
                      uid === currentUid
                        ? 'Tu'
                        : space.members[uid]?.displayName.split(' ')[0] || 'Membro';
                    const active = paidBy === uid;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => setPaidBy(uid)}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {memberName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-xs font-semibold text-slate-500">Modalità divisione</p>
                  {space.memberIds.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setShowParticipantsPicker((p) => !p)}
                      className="text-xs font-medium text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        Partecipanti ({participantIds.length}/{space.memberIds.length})
                      </span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setSplitMode('equal')}
                    className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      splitMode === 'equal'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Equa ({space.memberIds.length === 2 ? '50/50' : '1/N'})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('proportional')}
                    className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      splitMode === 'proportional'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Proporzionale
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('full_other')}
                    className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      splitMode === 'full_other'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    100% altro
                  </button>
                </div>

                {showParticipantsPicker && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {space.memberIds.map((uid) => {
                      const included = participantIds.includes(uid);
                      const label =
                        uid === currentUid
                          ? 'Tu'
                          : space.members[uid]?.displayName.split(' ')[0] || 'Membro';
                      return (
                        <button
                          key={uid}
                          type="button"
                          onClick={() => toggleParticipant(uid)}
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            included
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-400 line-through'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Automation Mode: Singola vs Automatica vs Semiautomatica */}
          {!editingExpense && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">Frequenza & Automazione</p>
                {scheduleType !== 'single' && (
                  <span className="text-[11px] font-medium text-slate-500">
                    Prossima: {formatShortDueDateIt(scheduledPreviewDate)}
                  </span>
                )}
              </div>

              <div
                className={`grid gap-1.5 p-1 bg-slate-200/70 rounded-xl ${
                  isRuleOnlyMode ? 'grid-cols-2' : 'grid-cols-3'
                }`}
              >
                {!isRuleOnlyMode && (
                  <button
                    type="button"
                    onClick={() => setScheduleType('single')}
                    className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      scheduleType === 'single'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Singola
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScheduleType('auto')}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    scheduleType === 'auto'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span>Automatica</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleType('semi_auto')}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    scheduleType === 'semi_auto'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>Semiauto</span>
                </button>
              </div>

              {scheduleType !== 'single' && (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {scheduleType === 'auto'
                      ? 'Importo fisso (es. affitto, internet): Splitty registra automaticamente la spesa alla scadenza.'
                      : 'Importo variabile (es. bollette, spesa settimanale): Splitty te la propone alla scadenza per confermarla in 1 tocco.'}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFrequency('monthly')}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          frequency === 'monthly'
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Ogni mese
                      </button>
                      <button
                        type="button"
                        onClick={() => setFrequency('weekly')}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          frequency === 'weekly'
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Ogni settimana
                      </button>
                    </div>

                    {!isRuleOnlyMode && (
                      <button
                        type="button"
                        onClick={() => setLogTodayAlso((prev) => !prev)}
                        aria-pressed={logTodayAlso}
                        className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                          logTodayAlso
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Registra anche oggi</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {notes && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs text-slate-600">
              Note: {notes}
            </div>
          )}
        </form>

        {/* Sticky Bottom Confirm CTA */}
        <div className="p-4 border-t border-slate-100 bg-white shrink-0 pb-safe">
          <button
            type="button"
            disabled={saving || amountCents <= 0}
            onClick={handleSubmit}
            className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 active:scale-[0.99] disabled:opacity-45 transition-all cursor-pointer"
          >
            <span>
              {saving
                ? 'Salvataggio...'
                : editingRule
                  ? 'Salva regola ricorrente'
                  : editingExpense
                    ? 'Salva modifiche'
                    : amountCents > 0
                      ? isRuleOnlyMode
                        ? `Salva regola (${formatCents(amountCents)})`
                        : scheduleType !== 'single' && !logTodayAlso
                          ? `Programma ${formatCents(amountCents)}`
                          : `Registra ${formatCents(amountCents)}`
                      : 'Inserisci importo'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
