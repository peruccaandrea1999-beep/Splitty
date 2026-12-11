import type { Expense, ExpenseCategory, SpaceMember, SplitMode } from '../types/domain';

/**
 * ============================================================================
 * LOGICA MATEMATICA PURA — CASSACOMUNE
 * ============================================================================
 * Principio cardine: TUTTI i calcoli finanziari usano esclusivamente INTERI in
 * centesimi di euro (`amountCents`: 100 = 1,00 €).
 * In questo modo eliminiamo alla radice gli errori IEEE-754 in virgola mobile
 * (es. 0.1 + 0.2 !== 0.3) e garantiamo la conservazione esatta del centesimo.
 * ============================================================================
 */

export interface DebtTransfer {
  fromUid: string;
  toUid: string;
  amountCents: number;
}

export interface MonthlySummary {
  monthKey: string;
  totalSpentCents: number;
  budgetCents: number;
  remainingCents: number;
  percentUsed: number;
  expenseCount: number;
  byCategoryCents: Record<ExpenseCategory, number>;
}

/**
 * Converte in modo sicuro una stringa numerica inserita dall'utente (es. "42,50"
 * o "42.5") in centesimi interi (4250), senza passare mai da float * 100.
 */
export function parseEuroInputToCents(rawInput: string): number {
  const cleaned = rawInput.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned || !/^\d+(\.\d{0,2})?$/.test(cleaned)) {
    return 0;
  }
  const [eurosPart, centsPart = ''] = cleaned.split('.');
  const euros = Number.parseInt(eurosPart || '0', 10);
  const paddedCents = (centsPart + '00').slice(0, 2);
  const cents = Number.parseInt(paddedCents, 10);
  if (!Number.isSafeInteger(euros) || !Number.isSafeInteger(cents)) {
    return 0;
  }
  return euros * 100 + cents;
}

/**
 * Formatta un valore intero in centesimi secondo la convenzione italiana.
 */
export function formatCents(
  cents: number,
  options?: { omitDecimalsIfWhole?: boolean; showSign?: boolean },
): string {
  const safeCents = Math.round(cents);
  const absCents = Math.abs(safeCents);
  const isWhole = absCents % 100 === 0;
  const euros = absCents / 100;

  const formatted = new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: options?.omitDecimalsIfWhole && isWhole ? 0 : 2,
    maximumFractionDigits: options?.omitDecimalsIfWhole && isWhole ? 0 : 2,
  }).format(euros);

  if (options?.showSign && safeCents !== 0) {
    return `${safeCents > 0 ? '+' : '-'}${formatted} €`;
  }
  return `${safeCents < 0 ? '-' : ''}${formatted} €`;
}

/**
 * Distribuzione esatta di un importo intero (`totalCents`) in base a pesi
 * arbitrari usando il Metodo dei Resti Più Grandi (Hamilton).
 *
 * Invariante matematica garantita:
 *   sum(Object.values(result)) === totalCents
 *
 * Anche con divisioni non esatte (es. 10,00 € divisi tra 3 persone, oppure
 * quote 60/40 su 0,03 €), i centesimi residui vengono assegnati in modo
 * deterministico a chi ha il resto frazionario maggiore (e in caso di parità,
 * in ordine lessicografico per UID così il risultato è 100% riproducibile).
 */
export function allocateCentsByWeights(
  totalCents: number,
  participants: Array<{ uid: string; weight: number }>,
): Record<string, number> {
  if (totalCents <= 0 || participants.length === 0) {
    return {};
  }

  // Normalizza i pesi: se tutti i pesi sono <= 0, ricade su ripartizione equa
  const positiveSum = participants.reduce((acc, p) => acc + Math.max(0, p.weight), 0);
  const normalized = participants.map((p) => ({
    uid: p.uid,
    weight: positiveSum > 0 ? Math.max(0, p.weight) : 1,
  }));
  const weightSum = normalized.reduce((acc, p) => acc + p.weight, 0);

  // Calcoliamo floor e resto esatto per ciascun partecipante
  const allocations = normalized.map((p) => {
    // Usiamo aritmetica ad alta precisione; weightSum è tipicamente <= 1000
    const exactQuota = (totalCents * p.weight) / weightSum;
    const floorCents = Math.floor(exactQuota);
    const remainder = exactQuota - floorCents;
    return {
      uid: p.uid,
      floorCents,
      remainder,
    };
  });

  const allocatedFloorSum = allocations.reduce((acc, a) => acc + a.floorCents, 0);
  let remainingCents = totalCents - allocatedFloorSum;

  // Ordiniamo per resto decrescente; a parità di resto, ordine alfabetico UID
  const sortedForRemainder = [...allocations].sort((a, b) => {
    const diff = b.remainder - a.remainder;
    if (Math.abs(diff) > 1e-9) {
      return diff;
    }
    return a.uid.localeCompare(b.uid);
  });

  const result: Record<string, number> = {};
  for (const item of allocations) {
    result[item.uid] = item.floorCents;
  }

  let idx = 0;
  while (remainingCents > 0 && sortedForRemainder.length > 0) {
    const target = sortedForRemainder[idx % sortedForRemainder.length];
    result[target.uid] += 1;
    remainingCents -= 1;
    idx += 1;
  }

  return result;
}

/**
 * Calcola la mappa `sharesCents` (`{ [uid]: centesimiDovuti }`) per una spesa
 * data la modalità di divisione, chi ha pagato e i partecipanti coinvolti.
 */
export function computeExpenseSharesCents(params: {
  amountCents: number;
  splitMode: SplitMode;
  paidBy: string;
  participantIds: string[];
  members: Record<string, SpaceMember>;
  customSharesCents?: Record<string, number>;
}): Record<string, number> {
  const { amountCents, splitMode, paidBy, participantIds, members, customSharesCents } = params;
  const uniqueParticipants = Array.from(new Set(participantIds)).filter(Boolean);

  if (amountCents <= 0 || uniqueParticipants.length === 0) {
    return {};
  }

  if (splitMode === 'custom' && customSharesCents) {
    const sumCustom = uniqueParticipants.reduce(
      (acc, uid) => acc + Math.max(0, Math.round(customSharesCents[uid] ?? 0)),
      0,
    );
    if (sumCustom === amountCents) {
      const clean: Record<string, number> = {};
      for (const uid of uniqueParticipants) {
        clean[uid] = Math.max(0, Math.round(customSharesCents[uid] ?? 0));
      }
      return clean;
    }
  }

  if (splitMode === 'settlement') {
    // Nel pareggio conti, chi riceve il trasferimento (i partecipanti diversi da paidBy)
    // assorbe il 100% della quota, compensando il proprio credito precedente.
    const recipients = uniqueParticipants.filter((uid) => uid !== paidBy);
    const targets = recipients.length > 0 ? recipients : uniqueParticipants;
    return allocateCentsByWeights(
      amountCents,
      targets.map((uid) => ({ uid, weight: 1 })),
    );
  }

  if (splitMode === 'full_other') {
    // Anticipo totale: chi ha pagato non deve nulla; il 100% ricade sugli altri partecipanti
    const others = uniqueParticipants.filter((uid) => uid !== paidBy);
    if (others.length > 0) {
      return allocateCentsByWeights(
        amountCents,
        others.map((uid) => ({
          uid,
          weight: members[uid]?.sharePercent ?? 1,
        })),
      );
    }
    // Se l'utente è solo nello spazio, la quota ricade su sé stesso
    return { [paidBy]: amountCents };
  }

  if (splitMode === 'proportional') {
    return allocateCentsByWeights(
      amountCents,
      uniqueParticipants.map((uid) => ({
        uid,
        weight: members[uid]?.sharePercent ?? 50,
      })),
    );
  }

  // Modalità 'equal' (predefinita)
  return allocateCentsByWeights(
    amountCents,
    uniqueParticipants.map((uid) => ({ uid, weight: 1 })),
  );
}

/**
 * Calcola il saldo netto (in centesimi) di ciascun membro dello spazio.
 *
 * Convenzione segni:
 * - Saldo POSITIVO (`> 0`): il membro è in CREDITO (ha anticipato più della propria quota).
 * - Saldo NEGATIVO (`< 0`): il membro è in DEBITO (deve versare la differenza).
 *
 * Invariante matematica: sum(Object.values(balances)) === 0
 */
export function calculateMemberBalances(
  expenses: Expense[],
  memberIds: string[],
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const uid of memberIds) {
    balances[uid] = 0;
  }

  for (const expense of expenses) {
    if (!Number.isInteger(expense.amountCents) || expense.amountCents <= 0) {
      continue;
    }

    // Chi ha pagato riceve un credito pari all'importo totale anticipato
    balances[expense.paidBy] = (balances[expense.paidBy] ?? 0) + expense.amountCents;

    // Ogni partecipante subisce un addebito pari alla propria quota esatta
    for (const [uid, share] of Object.entries(expense.sharesCents ?? {})) {
      if (Number.isInteger(share) && share > 0) {
        balances[uid] = (balances[uid] ?? 0) - share;
      }
    }
  }

  return balances;
}

/**
 * Semplificazione greedy dei debiti tra N membri (da 2 persone in coppia fino a 12
 * amici in vacanza). Produce il numero minimo di movimenti per azzerare tutti i saldi.
 */
export function simplifyDebts(netBalancesCents: Record<string, number>): DebtTransfer[] {
  const creditors: Array<{ uid: string; amount: number }> = [];
  const debtors: Array<{ uid: string; amount: number }> = [];

  for (const [uid, balance] of Object.entries(netBalancesCents)) {
    if (balance > 0) {
      creditors.push({ uid, amount: balance });
    } else if (balance < 0) {
      debtors.push({ uid, amount: Math.abs(balance) });
    }
  }

  creditors.sort((a, b) => b.amount - a.amount || a.uid.localeCompare(b.uid));
  debtors.sort((a, b) => b.amount - a.amount || a.uid.localeCompare(b.uid));

  const transfers: DebtTransfer[] = [];
  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];
    const transferCents = Math.min(creditor.amount, debtor.amount);

    if (transferCents > 0) {
      transfers.push({
        fromUid: debtor.uid,
        toUid: creditor.uid,
        amountCents: transferCents,
      });
    }

    creditor.amount -= transferCents;
    debtor.amount -= transferCents;

    if (creditor.amount === 0) cIdx += 1;
    if (debtor.amount === 0) dIdx += 1;
  }

  return transfers;
}

/**
 * Calcola il riepilogo mensile per la barra del budget condiviso.
 * NOTA FONDAMENTALE: i movimenti di tipo `settlement` (pareggio conti) sono
 * esclusi dal totale speso, perché rappresentano un giroconto interno tra
 * membri e non una nuova spesa verso l'esterno.
 */
export function calculateMonthlySummary(
  expenses: Expense[],
  monthKey: string,
  budgetCents: number,
): MonthlySummary {
  const byCategoryCents: Record<ExpenseCategory, number> = {
    groceries: 0,
    home: 0,
    bills: 0,
    dining: 0,
    transport: 0,
    travel: 0,
    other: 0,
    settlement: 0,
  };

  let totalSpentCents = 0;
  let expenseCount = 0;

  for (const exp of expenses) {
    if (exp.monthKey !== monthKey) continue;
    if (exp.category === 'settlement' || exp.splitMode === 'settlement') {
      byCategoryCents.settlement += exp.amountCents;
      continue;
    }
    totalSpentCents += exp.amountCents;
    expenseCount += 1;
    byCategoryCents[exp.category] = (byCategoryCents[exp.category] ?? 0) + exp.amountCents;
  }

  const remainingCents = budgetCents > 0 ? budgetCents - totalSpentCents : 0;
  const percentUsed =
    budgetCents > 0 ? Math.min(999, Math.round((totalSpentCents / budgetCents) * 100)) : 0;

  return {
    monthKey,
    totalSpentCents,
    budgetCents,
    remainingCents,
    percentUsed,
    expenseCount,
    byCategoryCents,
  };
}

/**
 * Normalizza le percentuali dei membri affinché sommino sempre esattamente a 100
 * quando ci sono due membri o più.
 */
export function normalizeMemberSharePercents(
  members: Record<string, SpaceMember>,
): Record<string, number> {
  const entries = Object.entries(members);
  if (entries.length === 0) return {};
  const allocated = allocateCentsByWeights(
    100,
    entries.map(([uid, m]) => ({ uid, weight: m.sharePercent })),
  );
  return allocated;
}

export interface MemberLedgerRow {
  uid: string;
  paidExpensesCents: number;
  fairShareCents: number;
  settlementsPaidCents: number;
  settlementsReceivedCents: number;
  netBalanceCents: number;
}

/**
 * Calcola il resoconto analitico per ciascun membro:
 * - quanto ha anticipato di spese reali (`paidExpensesCents`)
 * - qual è la propria quota spettante (`fairShareCents`)
 * - eventuali pareggi già effettuati o ricevuti
 * - saldo netto risultante (`+credito` / `-debito`), identico a `calculateMemberBalances`.
 */
export function calculateMemberLedger(
  expenses: Expense[],
  memberIds: string[],
): MemberLedgerRow[] {
  const rowsMap: Record<string, MemberLedgerRow> = {};
  for (const uid of memberIds) {
    rowsMap[uid] = {
      uid,
      paidExpensesCents: 0,
      fairShareCents: 0,
      settlementsPaidCents: 0,
      settlementsReceivedCents: 0,
      netBalanceCents: 0,
    };
  }

  const ensureRow = (uid: string): MemberLedgerRow => {
    if (!rowsMap[uid]) {
      rowsMap[uid] = {
        uid,
        paidExpensesCents: 0,
        fairShareCents: 0,
        settlementsPaidCents: 0,
        settlementsReceivedCents: 0,
        netBalanceCents: 0,
      };
    }
    return rowsMap[uid];
  };

  for (const exp of expenses) {
    if (!Number.isInteger(exp.amountCents) || exp.amountCents <= 0) continue;
    const isSettlement = exp.category === 'settlement' || exp.splitMode === 'settlement';

    const payerRow = ensureRow(exp.paidBy);
    payerRow.netBalanceCents += exp.amountCents;
    if (isSettlement) {
      payerRow.settlementsPaidCents += exp.amountCents;
    } else {
      payerRow.paidExpensesCents += exp.amountCents;
    }

    for (const [uid, share] of Object.entries(exp.sharesCents ?? {})) {
      if (!Number.isInteger(share) || share <= 0) continue;
      const targetRow = ensureRow(uid);
      targetRow.netBalanceCents -= share;
      if (isSettlement) {
        targetRow.settlementsReceivedCents += share;
      } else {
        targetRow.fairShareCents += share;
      }
    }
  }

  return Object.values(rowsMap).sort(
    (a, b) => b.netBalanceCents - a.netBalanceCents || a.uid.localeCompare(b.uid),
  );
}

/**
 * Genera un resoconto testuale pronto da copiare o condividere su WhatsApp
 * con i movimenti minimi per pareggiare e il totale pagato da ciascuno.
 */
export function buildDebtReportText(params: {
  spaceName: string;
  members: Record<string, SpaceMember>;
  transfers: DebtTransfer[];
  ledger: MemberLedgerRow[];
}): string {
  const { spaceName, members, transfers, ledger } = params;
  const nameOf = (uid: string) => members[uid]?.displayName || 'Membro';

  const lines: string[] = [`Resoconto Splitty — ${spaceName}`, ''];

  if (transfers.length === 0) {
    lines.push('Tutti i conti sono perfettamente in pari.');
  } else {
    lines.push('Chi deve cosa a chi:');
    for (const t of transfers) {
      lines.push(`- ${nameOf(t.fromUid)} deve ${formatCents(t.amountCents)} a ${nameOf(t.toUid)}`);
    }
  }

  if (ledger.length > 0) {
    lines.push('');
    lines.push('Riepilogo spese per partecipante:');
    for (const row of ledger) {
      const status =
        row.netBalanceCents > 0
          ? `credito ${formatCents(row.netBalanceCents)}`
          : row.netBalanceCents < 0
            ? `debito ${formatCents(Math.abs(row.netBalanceCents))}`
            : 'in pari';
      lines.push(
        `- ${nameOf(row.uid)}: pagato ${formatCents(row.paidExpensesCents)} (quota ${formatCents(row.fairShareCents)}) · ${status}`,
      );
    }
  }

  return lines.join('\n');
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(): string {
  return getTodayDateString().slice(0, 7);
}
