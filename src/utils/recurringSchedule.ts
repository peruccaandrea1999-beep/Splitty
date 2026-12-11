import type { RecurringExpenseRule, RecurringFrequency } from '../types/domain';
import { getTodayDateString } from './balanceMath';

/**
 * Converte YYYY-MM-DD in oggetto UTC puro (ore 12:00) per evitare shift di fuso orario.
 */
function parseIsoDateUtc(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function formatUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Avanza una scadenza YYYY-MM-DD di un ciclo (mensile o settimanale)
 * gestendo correttamente i fine mese (es. 31 gen -> 28/29 feb).
 */
export function advanceDueDate(dateStr: string, frequency: RecurringFrequency): string {
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return getTodayDateString();

  if (frequency === 'weekly') {
    const next = new Date(parsed.getTime() + 7 * 24 * 60 * 60 * 1000);
    return formatUtcDate(next);
  }

  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();

  const targetYear = month === 11 ? year + 1 : year;
  const targetMonth = (month + 1) % 12;
  const maxDayInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0, 12)).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);

  return formatUtcDate(new Date(Date.UTC(targetYear, targetMonth, clampedDay, 12)));
}

export function diffDaysBetweenDates(fromDateStr: string, toDateStr: string): number {
  const from = parseIsoDateUtc(fromDateStr);
  const to = parseIsoDateUtc(toDateStr);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
}

export type RuleDueStatus = 'due' | 'upcoming' | 'scheduled' | 'paused';

export function getRecurringRuleStatus(
  rule: RecurringExpenseRule,
  todayStr: string = getTodayDateString(),
): RuleDueStatus {
  if (!rule.active) return 'paused';
  if (rule.nextDueDate <= todayStr) return 'due';
  const daysUntil = diffDaysBetweenDates(todayStr, rule.nextDueDate);
  if (daysUntil <= 3) return 'upcoming';
  return 'scheduled';
}

export function formatShortDueDateIt(
  dateStr: string,
  todayStr: string = getTodayDateString(),
): string {
  const diff = diffDaysBetweenDates(todayStr, dateStr);
  if (diff === 0) return 'Oggi';
  if (diff === 1) return 'Domani';
  if (diff === -1) return 'Ieri';
  const parsed = parseIsoDateUtc(dateStr);
  if (!parsed) return dateStr;
  const formatted = new Intl.DateTimeFormat('it-IT', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(parsed);
  if (diff < -1) return `Scaduta ${formatted}`;
  return formatted;
}
