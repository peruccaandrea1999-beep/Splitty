import { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronRight,
  Compass,
  Heart,
  Home,
  MessageSquare,
  Plane,
  Plus,
  Receipt,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { SPACE_KIND_META, type Space, type SpaceActivity, type SpaceKind } from '../types/domain';
import { formatCents } from '../utils/balanceMath';
import {
  buildGlobalNotificationFeed,
  computeSpaceNotifications,
  formatActivityBreakdown,
  formatActivitySummary,
  formatChatTimestampIt,
  formatRelativeTimeIt,
} from '../utils/spaceNotifications';
import { Avatar } from './Avatar';

interface SpacesStartViewProps {
  spaces: Space[];
  activitiesBySpace: Record<string, SpaceActivity[]>;
  currentUid: string;
  userDisplayName: string;
  userPhotoUrl?: string;
  userStatusText?: string;
  spaceLastSeenMs?: Record<string, number>;
  onSelectSpace: (spaceId: string, initialTab?: 'dashboard' | 'shopping') => void;
  onOpenNewSpace: () => void;
  onOpenProfile: () => void;
  onMarkAllRead: () => void;
}

const KIND_ICONS: Record<SpaceKind, typeof Heart> = {
  couple: Heart,
  home: Home,
  trip: Plane,
  adventure: Compass,
};

const KIND_ACCENTS: Record<SpaceKind, string> = {
  couple: 'bg-rose-50 text-rose-600 border-rose-200',
  home: 'bg-slate-900 text-white border-slate-900',
  trip: 'bg-blue-50 text-blue-600 border-blue-200',
  adventure: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export function SpacesStartView({
  spaces,
  activitiesBySpace,
  currentUid,
  userDisplayName,
  userPhotoUrl,
  userStatusText,
  spaceLastSeenMs,
  onSelectSpace,
  onOpenNewSpace,
  onOpenProfile,
  onMarkAllRead,
}: SpacesStartViewProps) {
  const [mobileView, setMobileView] = useState<'spaces' | 'notifications'>('spaces');
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');

  const spaceCards = useMemo(() => {
    return spaces
      .map((space) => {
        const activities = activitiesBySpace[space.id] ?? [];
        const summary = computeSpaceNotifications({
          space,
          activities,
          currentUid,
          spaceLastSeenMs,
        });
        return { space, summary };
      })
      .sort((a, b) => {
        if (a.summary.unreadCount > 0 && b.summary.unreadCount === 0) return -1;
        if (a.summary.unreadCount === 0 && b.summary.unreadCount > 0) return 1;
        const actDiff = b.summary.latestActivityMs - a.summary.latestActivityMs;
        if (actDiff !== 0) return actDiff;
        return a.space.name.localeCompare(b.space.name);
      });
  }, [spaces, activitiesBySpace, currentUid, spaceLastSeenMs]);

  const notificationFeed = useMemo(
    () =>
      buildGlobalNotificationFeed({
        spaces,
        activitiesBySpace,
        currentUid,
        spaceLastSeenMs,
        limit: 30,
      }),
    [spaces, activitiesBySpace, currentUid, spaceLastSeenMs],
  );

  const displayedNotifications = useMemo(() => {
    if (notifFilter === 'unread') {
      return notificationFeed.filter((n) => n.isUnread);
    }
    return notificationFeed;
  }, [notificationFeed, notifFilter]);

  const totalUnread = spaceCards.reduce((acc, item) => acc + item.summary.unreadCount, 0);
  const firstName = userDisplayName.split(' ')[0] || 'Ciao';

  return (
    <div className="space-y-5">
      {/* Start Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onOpenProfile}
            title="Modifica foto profilo e nome"
            aria-label="Modifica profilo"
            className="relative shrink-0 rounded-full group cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
          >
            <Avatar name={userDisplayName} photoURL={userPhotoUrl} size="lg" />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-bold ring-2 ring-[#F6F7F9] flex items-center justify-center group-hover:bg-emerald-500 transition-colors">
              ✎
            </span>
          </button>

          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500 truncate">
              <button
                type="button"
                onClick={onOpenProfile}
                className="hover:text-slate-900 underline decoration-slate-300 underline-offset-2 cursor-pointer"
              >
                Ciao, {firstName}
              </button>
              {userStatusText && (
                <>
                  <span className="text-slate-300 mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 font-medium">{userStatusText}</span>
                </>
              )}
              <span className="text-slate-300 mx-1.5 hidden sm:inline" aria-hidden="true">
                •
              </span>
              <span className="text-emerald-700 font-medium hidden sm:inline">
                Good times together, fair splits forever.
              </span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight font-display mt-0.5 text-balance">
              I tuoi spazi condivisi
            </h1>
            <p className="text-sm text-slate-500 mt-1 tabular-nums">
              <span>
                {spaces.length} {spaces.length === 1 ? 'gruppo attivo' : 'gruppi attivi'}
              </span>
              <span aria-hidden="true"> · </span>
              {totalUnread > 0 ? (
                <span className="font-semibold text-red-600">
                  {totalUnread}{' '}
                  {totalUnread === 1 ? 'messaggio non letto' : 'messaggi non letti'}
                </span>
              ) : (
                <span>Tutto aggiornato</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {totalUnread > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4 text-emerald-600" />
              <span>Segna tutto letto</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenNewSpace}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nuovo o unisciti</span>
          </button>
        </div>
      </section>

      {/* Mobile Segmented Switcher: Spazi vs Notifiche */}
      <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-2xl">
        <button
          type="button"
          onClick={() => setMobileView('spaces')}
          className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            mobileView === 'spaces'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span>Spazi ({spaces.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileView('notifications')}
          className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            mobileView === 'notifications'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Bell className="w-4 h-4 shrink-0" />
          <span>Notifiche</span>
          {totalUnread > 0 && (
            <span className="min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
              {totalUnread > 99 ? '99+' : totalUnread}
            </span>
          )}
        </button>
      </div>

      {/* Main Responsive 12-Column Split:
          LEFT (lg:col-span-7): WhatsApp / Messenger / Instagram DM style Space Selector
          RIGHT (lg:col-span-5): Live Messaging-style Notifications Feed right beside the Space Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* LEFT COLUMN: Space Selector (Chat / Inbox Conversation List Style) */}
        <section
          aria-label="Scelta degli spazi"
          className={`lg:col-span-7 bg-white rounded-3xl border border-slate-200 overflow-hidden ${
            mobileView === 'spaces' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Scegli uno spazio</h2>
              <p className="text-xs text-slate-500">
                Tocca un gruppo per entrare in saldi e lista spesa
              </p>
            </div>
            {totalUnread > 0 && (
              <span
                aria-label={`${totalUnread} messaggi non letti`}
                className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-red-600 text-white text-xs font-bold font-mono tabular-nums inline-flex items-center justify-center shrink-0"
              >
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {spaceCards.map(({ space, summary }) => {
              const KindIcon = KIND_ICONS[space.kind];
              const kindLabel = SPACE_KIND_META[space.kind].label;
              const hasUnread = summary.unreadCount > 0;
              const breakdown = formatActivityBreakdown(summary);
              const latestAct = summary.latestActivity;
              const latestActorMember = latestAct
                ? space.members[latestAct.actorUid]
                : undefined;

              const memberList = space.memberIds
                .map((id) => ({ id, member: space.members[id] }))
                .filter((entry) => Boolean(entry.member));
              const visibleMembers = memberList.slice(0, 3);
              const extraMembers = memberList.length - visibleMembers.length;

              const previewLine = latestAct
                ? formatActivitySummary(latestAct, currentUid)
                : 'Nessuna attività recente — tocca per iniziare';

              const timestampLabel =
                summary.latestActivityMs > 0
                  ? formatChatTimestampIt(summary.latestActivityMs)
                  : '';

              return (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => onSelectSpace(space.id)}
                  className={`group w-full min-h-[82px] px-4 sm:px-5 py-3.5 text-left flex items-center gap-3.5 transition-colors cursor-pointer ${
                    hasUnread
                      ? 'bg-red-50/25 hover:bg-red-50/45'
                      : 'bg-white hover:bg-slate-50/90'
                  }`}
                >
                  {/* Left: Chat-style Avatar / Group Badge + Small Actor Avatar Overlay */}
                  <div className="relative shrink-0">
                    <div
                      className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors ${
                        hasUnread
                          ? 'bg-slate-900 text-white border-slate-900'
                          : KIND_ACCENTS[space.kind]
                      }`}
                    >
                      <KindIcon className="w-5 h-5" />
                    </div>
                    {hasUnread && latestActorMember && (
                      <div className="absolute -bottom-1 -right-1 ring-2 ring-white rounded-full">
                        <Avatar
                          name={latestActorMember.displayName}
                          photoURL={latestActorMember.photoURL}
                          size="sm"
                        />
                      </div>
                    )}
                  </div>

                  {/* Middle: Group Title + Latest Message Preview + Quiet Metadata */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-sm sm:text-base truncate tracking-tight ${
                          hasUnread ? 'font-bold text-slate-950' : 'font-semibold text-slate-900'
                        }`}
                      >
                        {space.name}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 hidden sm:inline">
                        · {kindLabel}
                      </span>
                    </div>

                    {/* Message-style 1-line preview */}
                    <p
                      className={`text-xs sm:text-[13px] mt-0.5 truncate flex items-center gap-1 ${
                        hasUnread ? 'font-semibold text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      {!hasUnread && latestAct && (
                        <CheckCheck
                          className="w-3.5 h-3.5 text-blue-500 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{previewLine}</span>
                    </p>

                    {/* Unboxed Bottom Metadata: Unread breakdown or member avatars + budget */}
                    <div className="mt-1.5 flex items-center gap-2 min-w-0">
                      <div className="flex items-center -space-x-1.5 shrink-0">
                        {visibleMembers.map(({ id, member }) => (
                          <div key={id} className="ring-2 ring-white rounded-full">
                            <Avatar
                              name={member.displayName}
                              photoURL={member.photoURL}
                              size="sm"
                            />
                          </div>
                        ))}
                        {extraMembers > 0 && (
                          <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold ring-2 ring-white flex items-center justify-center">
                            +{extraMembers}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 truncate tabular-nums">
                        {hasUnread && breakdown ? (
                          <span className="font-semibold text-red-600">{breakdown}</span>
                        ) : (
                          <>
                            <span>
                              {space.memberIds.length}{' '}
                              {space.memberIds.length === 1 ? 'membro' : 'membri'}
                            </span>
                            {space.monthlyBudgetCents > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono">
                                  Budget{' '}
                                  {formatCents(space.monthlyBudgetCents, {
                                    omitDecimalsIfWhole: true,
                                  })}
                                </span>
                              </>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Right ("di fianco"): Chat Timestamp + Red Circle Unread Counter */}
                  <div className="flex flex-col items-end justify-between self-stretch py-0.5 shrink-0 min-w-[52px]">
                    <span
                      className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                        hasUnread ? 'font-bold text-red-600' : 'text-slate-400'
                      }`}
                    >
                      {timestampLabel}
                    </span>

                    {hasUnread ? (
                      <span
                        aria-label={`${summary.unreadCount} novità non lette`}
                        title={`${summary.unreadCount} notifiche non lette`}
                        className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-red-600 text-white text-xs font-bold font-mono tabular-nums inline-flex items-center justify-center shadow-sm"
                      >
                        {summary.unreadCount > 99 ? '99+' : summary.unreadCount}
                      </span>
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN ("di fianco alla scelta degli spazi"):
            WhatsApp / Instagram / Facebook Style Live Notifications Inbox */}
        <aside
          aria-label="Notifiche messaggi e novità dai gruppi"
          className={`lg:col-span-5 bg-white rounded-3xl border border-slate-200 overflow-hidden ${
            mobileView === 'notifications' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="px-5 py-4 border-b border-slate-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">Notifiche recenti</h2>
                {totalUnread > 0 && (
                  <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                    {totalUnread > 99 ? '99+' : totalUnread}
                  </span>
                )}
              </div>

              {/* Filter Toggle: Tutte vs Non lette */}
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => setNotifFilter('all')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    notifFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tutte
                </button>
                <button
                  type="button"
                  onClick={() => setNotifFilter('unread')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    notifFilter === 'unread'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Non lette
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Tocca una notifica per aprire subito lo spazio corrispondente
            </p>
          </div>

          {displayedNotifications.length === 0 ? (
            <div className="py-12 px-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {notifFilter === 'unread'
                    ? 'Nessuna notifica non letta'
                    : 'Nessun messaggio dai gruppi'}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  {notifFilter === 'unread'
                    ? 'Hai visto tutte le ultime spese, liste e movimenti.'
                    : 'Quando un membro aggiunge una spesa o un articolo in lista, apparirà qui in tempo reale.'}
                </p>
              </div>
              {notifFilter === 'unread' && notificationFeed.length > 0 && (
                <button
                  type="button"
                  onClick={() => setNotifFilter('all')}
                  className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 transition-colors cursor-pointer"
                >
                  Mostra tutte le notifiche
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {displayedNotifications.map(({ activity, space, isUnread }) => {
                const actorMember = space.members[activity.actorUid];
                const actorName = actorMember?.displayName || activity.actorName || 'Membro';
                const actorPhoto = actorMember?.photoURL || '';
                const targetTab = activity.kind === 'shopping' ? 'shopping' : 'dashboard';

                return (
                  <button
                    key={`${space.id}-${activity.id}`}
                    type="button"
                    onClick={() => onSelectSpace(space.id, targetTab)}
                    className={`group w-full min-h-[70px] px-4 sm:px-5 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                      isUnread
                        ? 'bg-red-50/35 hover:bg-red-50/60'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    {/* Facebook / Instagram Notification Style: Avatar + Small Type Badge */}
                    <div className="relative shrink-0 mt-0.5">
                      <Avatar name={actorName} photoURL={actorPhoto} size="md" />
                      <span
                        aria-hidden="true"
                        className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full ring-2 ring-white flex items-center justify-center text-white ${
                          activity.kind === 'shopping'
                            ? 'bg-blue-600'
                            : activity.kind === 'expense'
                              ? 'bg-emerald-600'
                              : 'bg-slate-800'
                        }`}
                      >
                        {activity.kind === 'shopping' ? (
                          <ShoppingCart className="w-2.5 h-2.5" />
                        ) : activity.kind === 'expense' ? (
                          <Receipt className="w-2.5 h-2.5" />
                        ) : (
                          <Users className="w-2.5 h-2.5" />
                        )}
                      </span>
                    </div>

                    {/* Message Body */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {space.name}
                        </span>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            isUnread ? 'font-bold text-red-600' : 'text-slate-400'
                          }`}
                        >
                          {formatChatTimestampIt(activity.createdAtMs) ||
                            formatRelativeTimeIt(activity.createdAtMs)}
                        </span>
                      </div>

                      <p
                        className={`text-xs mt-0.5 leading-snug ${
                          isUnread ? 'font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {formatActivitySummary(activity, currentUid)}
                      </p>

                      <p className="text-[11px] text-slate-400 mt-1">
                        {activity.kind === 'shopping'
                          ? 'Lista della spesa'
                          : activity.kind === 'expense'
                            ? 'Spese e saldi'
                            : 'Aggiornamento gruppo'}
                        <span aria-hidden="true"> · </span>
                        <span>{formatRelativeTimeIt(activity.createdAtMs)}</span>
                      </p>
                    </div>

                    {/* Unread Red Dot (Instagram / Messenger / WhatsApp unread dot) */}
                    <div className="shrink-0 self-center pl-1">
                      {isUnread ? (
                        <span
                          aria-label="Non letto"
                          className="block w-2.5 h-2.5 rounded-full bg-red-600"
                        />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 transition-colors" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
