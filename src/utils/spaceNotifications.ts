import type { Space, SpaceActivity } from '../types/domain';
import { formatCents } from './balanceMath';

export interface SpaceNotificationSummary {
  unreadCount: number;
  expenseCount: number;
  shoppingCount: number;
  otherCount: number;
  unreadActivities: SpaceActivity[];
  latestActivity: SpaceActivity | null;
  latestActivityMs: number;
}

export function getSpaceBaselineMs(
  space: Space,
  currentUid: string,
  spaceLastSeenMs?: Record<string, number>,
): number {
  const seenMs = spaceLastSeenMs?.[space.id] ?? 0;
  const joinedMs = space.members[currentUid]?.joinedAtMs ?? 0;
  return Math.max(seenMs, joinedMs);
}

export function computeSpaceNotifications(params: {
  space: Space;
  activities: SpaceActivity[];
  currentUid: string;
  spaceLastSeenMs?: Record<string, number>;
}): SpaceNotificationSummary {
  const { space, activities, currentUid, spaceLastSeenMs } = params;
  const baselineMs = getSpaceBaselineMs(space, currentUid, spaceLastSeenMs);

  const unreadActivities = activities.filter(
    (act) => act.createdAtMs > baselineMs && act.actorUid !== currentUid,
  );

  let expenseCount = 0;
  let shoppingCount = 0;
  let otherCount = 0;

  for (const act of unreadActivities) {
    if (act.kind === 'expense') expenseCount += 1;
    else if (act.kind === 'shopping') shoppingCount += 1;
    else otherCount += 1;
  }

  const latestActivity = unreadActivities[0] ?? activities[0] ?? null;
  const latestActivityMs =
    latestActivity?.createdAtMs ?? space.updatedAt?.toMillis?.() ?? 0;

  return {
    unreadCount: unreadActivities.length,
    expenseCount,
    shoppingCount,
    otherCount,
    unreadActivities,
    latestActivity,
    latestActivityMs,
  };
}

export function formatActivityBreakdown(summary: SpaceNotificationSummary): string {
  const parts: string[] = [];
  if (summary.expenseCount > 0) {
    parts.push(`${summary.expenseCount} ${summary.expenseCount === 1 ? 'spesa' : 'spese'}`);
  }
  if (summary.shoppingCount > 0) {
    parts.push(`${summary.shoppingCount} lista`);
  }
  if (summary.otherCount > 0) {
    parts.push(`${summary.otherCount} ${summary.otherCount === 1 ? 'altro' : 'altri'}`);
  }
  return parts.join(' · ');
}

export function formatActivitySummary(act: SpaceActivity, currentUid: string): string {
  const actor = act.actorUid === currentUid ? 'Tu' : act.actorName.split(' ')[0] || 'Membro';
  const amountText =
    typeof act.amountCents === 'number' && act.amountCents > 0
      ? ` · ${formatCents(act.amountCents)}`
      : '';

  if (act.kind === 'expense') {
    if (act.action === 'settled') return `${actor} ha pareggiato: ${act.title}${amountText}`;
    if (act.action === 'updated') return `${actor} ha modificato ${act.title}${amountText}`;
    if (act.action === 'deleted') return `${actor} ha eliminato ${act.title}${amountText}`;
    return `${actor} ha aggiunto ${act.title}${amountText}`;
  }

  if (act.kind === 'shopping') {
    if (act.action === 'checked') return `${actor} ha preso ${act.title}`;
    if (act.action === 'unchecked') return `${actor} ha rimesso in lista ${act.title}`;
    if (act.action === 'updated') return `${actor} ha aggiornato ${act.title}`;
    return `${actor} ha aggiunto ${act.title} in lista`;
  }

  if (act.kind === 'member') {
    return act.title;
  }

  return `${actor}: ${act.title}`;
}

export function formatRelativeTimeIt(ms: number): string {
  if (!ms || ms <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Adesso';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min fa`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} h fa`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Ieri';
  if (diffDays < 7) return `${diffDays} gg fa`;
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(
    new Date(ms),
  );
}

/**
 * Timestamp compatto in stile WhatsApp / Instagram DM / Messenger:
 * - Oggi: HH:mm (es. "14:32")
 * - Ieri: "Ieri"
 * - Ultimi 6 giorni: giorno breve (es. "mer")
 * - Oltre: "10 dic"
 */
export function formatChatTimestampIt(ms: number): string {
  if (!ms || ms <= 0) return '';
  const date = new Date(ms);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;

  if (ms >= startOfToday) {
    return new Intl.DateTimeFormat('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }
  if (ms >= startOfYesterday) {
    return 'Ieri';
  }
  if (ms >= startOfWeek) {
    return new Intl.DateTimeFormat('it-IT', { weekday: 'short' }).format(date);
  }
  return new Intl.DateTimeFormat('it-IT', {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export interface GlobalNotificationItem {
  activity: SpaceActivity;
  space: Space;
  isUnread: boolean;
}

export function buildGlobalNotificationFeed(params: {
  spaces: Space[];
  activitiesBySpace: Record<string, SpaceActivity[]>;
  currentUid: string;
  spaceLastSeenMs?: Record<string, number>;
  limit?: number;
}): GlobalNotificationItem[] {
  const { spaces, activitiesBySpace, currentUid, spaceLastSeenMs, limit = 30 } = params;
  const feed: GlobalNotificationItem[] = [];

  for (const space of spaces) {
    const baselineMs = getSpaceBaselineMs(space, currentUid, spaceLastSeenMs);
    const acts = activitiesBySpace[space.id] ?? [];
    for (const activity of acts) {
      if (activity.actorUid === currentUid) continue;
      feed.push({
        activity,
        space,
        isUnread: activity.createdAtMs > baselineMs,
      });
    }
  }

  feed.sort((a, b) => {
    if (a.isUnread !== b.isUnread) return a.isUnread ? -1 : 1;
    return b.activity.createdAtMs - a.activity.createdAtMs;
  });

  return feed.slice(0, limit);
}
