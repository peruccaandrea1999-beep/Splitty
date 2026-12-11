import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Plus,
  Settings,
  ShoppingCart,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProfileModal } from './components/ProfileModal';
import { QuickExpenseModal } from './components/QuickExpenseModal';
import { ShoppingListView } from './components/ShoppingListView';
import { SpaceOnboarding } from './components/SpaceOnboarding';
import { SpaceSettingsView } from './components/SpaceSettingsView';
import { SpacesStartView } from './components/SpacesStartView';
import { SplittyLogo } from './components/SplittyLogo';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  clearCheckedShoppingItems,
  ensureUserProfile,
  markAllSpacesAsRead,
  markSpaceAsRead,
  processDueAutoRules,
  setUserActiveSpace,
} from './services/firestoreService';
import type {
  Expense,
  RecurringExpenseRule,
  RecurringMode,
  ShoppingBundle,
  ShoppingItem,
  ShoppingPreset,
  Space,
  SpaceActivity,
  UserProfile,
} from './types/domain';
import { getTodayDateString } from './utils/balanceMath';
import {
  computeSpaceNotifications,
  formatActivitySummary,
  formatRelativeTimeIt,
} from './utils/spaceNotifications';

type ActiveTab = 'dashboard' | 'shopping' | 'settings';

function readJoinCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const code = new URLSearchParams(window.location.search).get('join') || '';
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function CassaComuneApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [spacesLoaded, setSpacesLoaded] = useState(false);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);

  // Per-space real-time activity logs (for multi-group unread notifications)
  const [activitiesBySpace, setActivitiesBySpace] = useState<Record<string, SpaceActivity[]>>({});
  const [entryUnreadActivities, setEntryUnreadActivities] = useState<SpaceActivity[]>([]);

  // Active space real-time data
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringExpenseRule[]>([]);
  const [autoProcessedNotice, setAutoProcessedNotice] = useState('');
  const processedAutoKeyRef = useRef('');
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>([]);
  const [shoppingPresets, setShoppingPresets] = useState<ShoppingPreset[]>([]);
  const [shoppingBundles, setShoppingBundles] = useState<ShoppingBundle[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [showNewSpaceModal, setShowNewSpaceModal] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  // Quick Expense Modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [editingRule, setEditingRule] = useState<RecurringExpenseRule | null>(null);
  const [initialRuleMode, setInitialRuleMode] = useState<RecurringMode | null>(null);
  const [expensePrefill, setExpensePrefill] = useState<{
    title: string;
    amountCents: number;
    notes: string;
    clearCheckedAfterSave: boolean;
  } | null>(null);

  const [initialInviteCode, setInitialInviteCode] = useState<string>(() => readJoinCodeFromUrl());

  // 1. Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser && firebaseUser.emailVerified) {
        try {
          const profile = await ensureUserProfile(firebaseUser);
          setUserProfile(profile);
        } catch {
          // Propagate to boundary if fatal or allow listener to settle
        }
      } else {
        setUserProfile(null);
        setSpaces([]);
        setSpacesLoaded(false);
        setSelectedSpaceId(null);
        setActivitiesBySpace({});
        setEntryUnreadActivities([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // 2. Listen to current user profile (activeSpaceId & spaceLastSeenMs sync)
  const uid = user?.emailVerified ? user.uid : undefined;
  useEffect(() => {
    if (!authReady || !uid) return;
    const path = `users/${uid}`;
    const unsubscribe = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid]);

  // 3. Listen to spaces where user is a member
  useEffect(() => {
    if (!authReady || !uid) return;
    const path = 'spaces';
    const spacesQuery = query(
      collection(db, path),
      where('memberIds', 'array-contains', uid),
      limit(20),
    );
    const unsubscribe = onSnapshot(
      spacesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as Space);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setSpaces(list);
        setSpacesLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid]);

  // 4. Listen to recent activity feeds across all joined spaces (for live notification badges)
  const spaceIdsKey = useMemo(() => spaces.map((s) => s.id).join(','), [spaces]);
  useEffect(() => {
    if (!authReady || !uid || !spaceIdsKey) {
      setActivitiesBySpace({});
      return;
    }

    const ids = spaceIdsKey.split(',').filter(Boolean).slice(0, 20);
    const unsubscribers = ids.map((spId) => {
      const path = `spaces/${spId}/activities`;
      const actQuery = query(
        collection(db, 'spaces', spId, 'activities'),
        orderBy('createdAtMs', 'desc'),
        limit(25),
      );
      return onSnapshot(
        actQuery,
        (snapshot) => {
          const list = snapshot.docs.map((d) => d.data() as SpaceActivity);
          setActivitiesBySpace((prev) => ({ ...prev, [spId]: list }));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, path);
        },
      );
    });

    return () => {
      for (const unsub of unsubscribers) {
        unsub();
      }
    };
  }, [authReady, uid, spaceIdsKey]);

  // Selected space (null -> Start Page showing all spaces & notifications)
  const activeSpace = useMemo(() => {
    if (!selectedSpaceId || spaces.length === 0) return null;
    return spaces.find((s) => s.id === selectedSpaceId) ?? null;
  }, [spaces, selectedSpaceId]);

  const activeSpaceId = activeSpace?.id;

  // Compute unread notifications per space & count for other spaces while inside one
  const unreadCountsBySpace = useMemo(() => {
    const map: Record<string, number> = {};
    if (!uid) return map;
    for (const sp of spaces) {
      const summary = computeSpaceNotifications({
        space: sp,
        activities: activitiesBySpace[sp.id] ?? [],
        currentUid: uid,
        spaceLastSeenMs: userProfile?.spaceLastSeenMs,
      });
      map[sp.id] = summary.unreadCount;
    }
    return map;
  }, [spaces, activitiesBySpace, uid, userProfile?.spaceLastSeenMs]);

  const otherSpacesUnreadCount = useMemo(() => {
    let total = 0;
    for (const sp of spaces) {
      if (sp.id !== activeSpaceId) {
        total += unreadCountsBySpace[sp.id] ?? 0;
      }
    }
    return total;
  }, [spaces, activeSpaceId, unreadCountsBySpace]);

  // Open invite modal automatically if URL contains ?join=CODE
  useEffect(() => {
    if (authReady && uid && spacesLoaded && initialInviteCode && spaces.length > 0) {
      setShowNewSpaceModal(true);
    }
  }, [authReady, uid, spacesLoaded, initialInviteCode, spaces.length]);

  // 5. Listen to active space expenses in real time
  useEffect(() => {
    if (!authReady || !uid || !activeSpaceId) {
      setExpenses([]);
      return;
    }
    const path = `spaces/${activeSpaceId}/expenses`;
    const expQuery = query(
      collection(db, 'spaces', activeSpaceId, 'expenses'),
      orderBy('expenseDate', 'desc'),
      limit(250),
    );
    const unsubscribe = onSnapshot(
      expQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as Expense);
        list.sort((a, b) => {
          const dateDiff = b.expenseDate.localeCompare(a.expenseDate);
          if (dateDiff !== 0) return dateDiff;
          const aSec = a.createdAt?.toMillis?.() ?? 0;
          const bSec = b.createdAt?.toMillis?.() ?? 0;
          return bSec - aSec;
        });
        setExpenses(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, activeSpaceId]);

  // 6. Listen to active space shopping list items in real time
  useEffect(() => {
    if (!authReady || !uid || !activeSpaceId) {
      setShoppingItems([]);
      return;
    }
    const path = `spaces/${activeSpaceId}/shopping_items`;
    const itemsQuery = query(
      collection(db, 'spaces', activeSpaceId, 'shopping_items'),
      limit(150),
    );
    const unsubscribe = onSnapshot(
      itemsQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ShoppingItem);
        list.sort((a, b) => {
          if (a.checked !== b.checked) return a.checked ? 1 : -1;
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          return bMs - aMs;
        });
        setShoppingItems(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, activeSpaceId]);

  // 7. Listen to active space customizable shopping presets in real time
  useEffect(() => {
    if (!authReady || !uid || !activeSpaceId) {
      setShoppingPresets([]);
      return;
    }
    const path = `spaces/${activeSpaceId}/shopping_presets`;
    const presetsQuery = query(
      collection(db, 'spaces', activeSpaceId, 'shopping_presets'),
      limit(60),
    );
    const unsubscribe = onSnapshot(
      presetsQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ShoppingPreset);
        list.sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          return aMs - bMs;
        });
        setShoppingPresets(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, activeSpaceId]);

  // 8. Listen to active space pre-assembled shopping bundles in real time
  useEffect(() => {
    if (!authReady || !uid || !activeSpaceId) {
      setShoppingBundles([]);
      return;
    }
    const path = `spaces/${activeSpaceId}/shopping_bundles`;
    const bundlesQuery = query(
      collection(db, 'spaces', activeSpaceId, 'shopping_bundles'),
      limit(30),
    );
    const unsubscribe = onSnapshot(
      bundlesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ShoppingBundle);
        list.sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          return aMs - bMs;
        });
        setShoppingBundles(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, activeSpaceId]);

  // 9. Listen to active space recurring expense rules in real time
  useEffect(() => {
    if (!authReady || !uid || !activeSpaceId) {
      setRecurringRules([]);
      setAutoProcessedNotice('');
      return;
    }
    const path = `spaces/${activeSpaceId}/recurring_rules`;
    const rulesQuery = query(
      collection(db, 'spaces', activeSpaceId, 'recurring_rules'),
      limit(40),
    );
    const unsubscribe = onSnapshot(
      rulesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as RecurringExpenseRule);
        list.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
        setRecurringRules(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, activeSpaceId]);

  // 10. Process due AUTOMATIC rules idempotently via Firestore transaction
  useEffect(() => {
    if (!authReady || !uid || !activeSpace || recurringRules.length === 0) return;
    const todayStr = getTodayDateString();
    const dueRules = recurringRules.filter(
      (r) => r.active && r.mode === 'auto' && r.nextDueDate <= todayStr,
    );
    if (dueRules.length === 0) return;

    const batchKey = `${activeSpace.id}:${todayStr}:${dueRules
      .map((r) => `${r.id}@${r.nextDueDate}`)
      .join('|')}`;
    if (processedAutoKeyRef.current === batchKey) return;
    processedAutoKeyRef.current = batchKey;

    let cancelled = false;
    void processDueAutoRules({
      space: activeSpace,
      rules: dueRules,
      actorUid: uid,
    }).then((count) => {
      if (!cancelled && count > 0) {
        setAutoProcessedNotice(
          count === 1
            ? '1 spesa automatica in scadenza registrata automaticamente.'
            : `${count} spese automatiche in scadenza registrate automaticamente.`,
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, activeSpace, recurringRules]);

  const handleSelectSpace = (spaceId: string, initialTab: ActiveTab = 'dashboard') => {
    if (!uid) return;
    const target = spaces.find((s) => s.id === spaceId);
    if (target) {
      const summary = computeSpaceNotifications({
        space: target,
        activities: activitiesBySpace[spaceId] ?? [],
        currentUid: uid,
        spaceLastSeenMs: userProfile?.spaceLastSeenMs,
      });
      setEntryUnreadActivities(summary.unreadActivities);
      if (summary.unreadCount > 0 || userProfile?.spaceLastSeenMs?.[spaceId] === undefined) {
        void markSpaceAsRead(uid, spaceId);
      }
    } else {
      setEntryUnreadActivities([]);
    }
    setAutoProcessedNotice('');
    setSelectedSpaceId(spaceId);
    setActiveTab(initialTab);
    void setUserActiveSpace(uid, spaceId);
  };

  const handleBackToSpaces = () => {
    if (uid && activeSpaceId) {
      const pendingUnreadInCurrent = unreadCountsBySpace[activeSpaceId] ?? 0;
      if (pendingUnreadInCurrent > 0) {
        void markSpaceAsRead(uid, activeSpaceId);
      }
    }
    setEntryUnreadActivities([]);
    setAutoProcessedNotice('');
    setSelectedSpaceId(null);
  };

  const handleMarkAllRead = () => {
    if (!uid) return;
    const unreadIds = spaces
      .filter((sp) => (unreadCountsBySpace[sp.id] ?? 0) > 0)
      .map((sp) => sp.id);
    if (unreadIds.length > 0) {
      void markAllSpacesAsRead(uid, unreadIds);
    }
  };

  const handleOpenQuickAdd = () => {
    setEditingExpense(null);
    setEditingRule(null);
    setInitialRuleMode(null);
    setExpensePrefill(null);
    setExpenseModalOpen(true);
  };

  const handleEditExpense = (exp: Expense) => {
    setEditingExpense(exp);
    setEditingRule(null);
    setInitialRuleMode(null);
    setExpensePrefill(null);
    setExpenseModalOpen(true);
  };

  const handleOpenNewRule = (mode: RecurringMode) => {
    setEditingExpense(null);
    setEditingRule(null);
    setInitialRuleMode(mode);
    setExpensePrefill(null);
    setExpenseModalOpen(true);
  };

  const handleEditRule = (rule: RecurringExpenseRule) => {
    setEditingExpense(null);
    setEditingRule(rule);
    setInitialRuleMode(null);
    setExpensePrefill(null);
    setExpenseModalOpen(true);
  };

  const handleConvertShoppingToExpense = (
    checkedNames: string[],
    estimatedTotalCents: number,
  ) => {
    setEditingExpense(null);
    setExpensePrefill({
      title: 'Spesa supermercato',
      amountCents: estimatedTotalCents,
      notes: checkedNames.join(', ').slice(0, 240),
      clearCheckedAfterSave: true,
    });
    setExpenseModalOpen(true);
  };

  const handleExpenseSaved = async () => {
    if (expensePrefill?.clearCheckedAfterSave && activeSpaceId) {
      const checkedIds = shoppingItems.filter((i) => i.checked).map((i) => i.id);
      if (checkedIds.length > 0) {
        await clearCheckedShoppingItems(activeSpaceId, checkedIds);
      }
      setActiveTab('dashboard');
    }
  };

  const clearInviteParam = () => {
    setInitialInviteCode('');
    if (typeof window !== 'undefined' && window.location.search.includes('join=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('join');
      window.history.replaceState({}, '', url.toString());
    }
  };

  // Loading gate
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <SplittyLogo size="lg" />
          <p className="text-sm font-semibold text-slate-700">Caricamento Splitty...</p>
          <p className="text-xs font-medium text-slate-500">
            Good times together, fair splits forever.
          </p>
        </div>
      </div>
    );
  }

  // Unauthenticated or unverified email gate
  if (!user || !user.emailVerified) {
    return (
      <AuthScreen
        unverifiedUser={user && !user.emailVerified ? user : null}
        onVerificationComplete={async () => {
          if (auth.currentUser && auth.currentUser.emailVerified) {
            const profile = await ensureUserProfile(auth.currentUser);
            setUserProfile(profile);
            setUser(auth.currentUser);
          }
        }}
      />
    );
  }

  // Waiting for first spaces query
  if (!spacesLoaded) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500">Sincronizzazione spazi...</div>
      </div>
    );
  }

  // User has no spaces yet -> Onboarding
  if (spaces.length === 0) {
    return (
      <SpaceOnboarding
        user={user}
        initialInviteCode={initialInviteCode}
        onSuccess={(createdId) => {
          clearInviteParam();
          setSelectedSpaceId(createdId);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const pendingShoppingCount = shoppingItems.filter((i) => !i.checked).length;
  const userDisplayName = userProfile?.displayName || user.displayName || 'Utente';
  const userPhotoUrl = userProfile ? userProfile.photoURL : user.photoURL || '';

  return (
    <div className={`min-h-screen bg-[#F6F7F9] ${activeSpace ? 'pb-24 lg:pb-10' : 'pb-12'}`}>
      {/* Top Navigation Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Start Brand OR Back-to-Spaces + Active Space Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            {activeSpace ? (
              <>
                <button
                  type="button"
                  onClick={handleBackToSpaces}
                  aria-label="Torna a tutti i gruppi"
                  className="min-h-[38px] px-2.5 -ml-1.5 rounded-xl hover:bg-slate-100 text-slate-700 hover:text-slate-900 flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Spazi</span>
                  {otherSpacesUnreadCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono tabular-nums inline-flex items-center justify-center">
                      {otherSpacesUnreadCount > 99 ? '99+' : otherSpacesUnreadCount}
                    </span>
                  )}
                </button>
                <span className="text-slate-300 shrink-0" aria-hidden="true">
                  /
                </span>
                <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 font-display truncate">
                  {activeSpace.name}
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
                <SplittyLogo size="sm" />
                <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 font-display">
                  Splitty
                </span>
                <span className="hidden md:inline-block text-xs font-medium text-slate-400 border-l border-slate-200 pl-2.5">
                  Good times together, fair splits forever.
                </span>
              </span>
            )}
          </div>

          {/* Zone 2: Desktop Single-Line Navigation Links (only inside a space) */}
          {activeSpace ? (
            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Riepilogo
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('shopping')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'shopping'
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Lista spesa{pendingShoppingCount > 0 ? ` (${pendingShoppingCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'settings'
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Impostazioni
              </button>
            </nav>
          ) : (
            <div className="hidden lg:block" />
          )}

          {/* Zone 3: Primary Action + User Account */}
          <div className="flex items-center gap-2.5 shrink-0">
            {activeSpace ? (
              <button
                type="button"
                onClick={handleOpenQuickAdd}
                className="hidden lg:inline-flex min-h-[38px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold items-center gap-1.5 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Nuova spesa</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(true)}
                className="hidden sm:inline-flex min-h-[38px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold items-center gap-1.5 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Nuovo spazio</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Modifica profilo e foto"
              aria-label="Modifica profilo"
              className="min-h-[40px] pl-1 pr-2 rounded-full hover:bg-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Avatar name={userDisplayName} photoURL={userPhotoUrl} size="sm" />
              <span className="hidden sm:inline text-xs font-semibold text-slate-700 max-w-[100px] truncate">
                {userDisplayName.split(' ')[0]}
              </span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              aria-label="Esci dall'account"
              title="Esci"
              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7">
        {!activeSpace ? (
          <SpacesStartView
            spaces={spaces}
            activitiesBySpace={activitiesBySpace}
            currentUid={user.uid}
            userDisplayName={userDisplayName}
            userPhotoUrl={userPhotoUrl}
            userStatusText={userProfile?.statusText}
            spaceLastSeenMs={userProfile?.spaceLastSeenMs}
            onSelectSpace={handleSelectSpace}
            onOpenNewSpace={() => setShowNewSpaceModal(true)}
            onOpenProfile={() => setProfileModalOpen(true)}
            onMarkAllRead={handleMarkAllRead}
          />
        ) : (
          <div className="space-y-5">
            {/* Unread Activity Summary Banner upon entering a space */}
            {entryUnreadActivities.length > 0 && (
              <section
                aria-label="Novità recenti nel gruppo"
                className="bg-slate-900 text-white rounded-2xl px-4 py-3.5 sm:px-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="min-w-[28px] h-7 px-1.5 rounded-full bg-red-600 text-white text-xs font-bold font-mono tabular-nums inline-flex items-center justify-center shrink-0 mt-0.5">
                      {entryUnreadActivities.length > 99 ? '99+' : entryUnreadActivities.length}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">
                        {entryUnreadActivities.length === 1
                          ? '1 novità dalla tua ultima visita'
                          : `${entryUnreadActivities.length} novità dalla tua ultima visita`}
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {entryUnreadActivities.slice(0, 3).map((act) => (
                          <li key={act.id} className="text-xs text-slate-200 truncate">
                            <span>{formatActivitySummary(act, user.uid)}</span>
                            <span className="text-slate-400">
                              {' · '}
                              {formatRelativeTimeIt(act.createdAtMs)}
                            </span>
                          </li>
                        ))}
                        {entryUnreadActivities.length > 3 && (
                          <li className="text-[11px] font-medium text-slate-300">
                            + altre {entryUnreadActivities.length - 3} attività recenti
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {entryUnreadActivities.some((a) => a.kind === 'shopping') &&
                      activeTab !== 'shopping' && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('shopping')}
                          className="min-h-[34px] px-3 rounded-lg bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Vedi lista
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => setEntryUnreadActivities([])}
                      aria-label="Chiudi riepilogo novità"
                      className="min-h-[34px] min-w-[34px] rounded-lg text-slate-300 hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeTab === 'dashboard' && (
              <DashboardView
                space={activeSpace}
                currentUid={user.uid}
                expenses={expenses}
                recurringRules={recurringRules}
                autoProcessedNotice={autoProcessedNotice}
                onDismissAutoNotice={() => setAutoProcessedNotice('')}
                onQuickAdd={handleOpenQuickAdd}
                onEditExpense={handleEditExpense}
                onOpenNewRule={handleOpenNewRule}
                onEditRule={handleEditRule}
                onGoToSettings={() => setActiveTab('settings')}
              />
            )}

            {activeTab === 'shopping' && (
              <ShoppingListView
                space={activeSpace}
                currentUid={user.uid}
                items={shoppingItems}
                presets={shoppingPresets}
                bundles={shoppingBundles}
                onConvertToExpense={handleConvertShoppingToExpense}
              />
            )}

            {activeTab === 'settings' && (
              <SpaceSettingsView
                space={activeSpace}
                allSpaces={spaces}
                currentUid={user.uid}
                unreadCountsBySpace={unreadCountsBySpace}
                onSelectSpace={handleSelectSpace}
                onOpenNewSpace={() => setShowNewSpaceModal(true)}
                onOpenProfile={() => setProfileModalOpen(true)}
              />
            )}
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (inside an active space) */}
      {activeSpace && (
        <nav
          aria-label="Navigazione spazio"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className="max-w-md mx-auto h-16 px-1 grid grid-cols-5 items-center">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                activeTab === 'dashboard' ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span className="text-[11px] font-semibold tracking-tight">Saldi</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('shopping')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                activeTab === 'shopping' ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              <ShoppingCart className="w-5 h-5" />
              <span className="text-[11px] font-semibold tracking-tight">
                Lista{pendingShoppingCount > 0 ? ` (${pendingShoppingCount})` : ''}
              </span>
            </button>

            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={handleOpenQuickAdd}
                aria-label="Aggiungi spesa rapida"
                className="w-12 h-12 -mt-3 rounded-2xl bg-slate-900 text-white shadow-md shadow-slate-900/20 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
              >
                <Plus className="w-6 h-6" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                activeTab === 'settings' ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              <Settings className="w-5 h-5" />
              <span className="text-[11px] font-semibold tracking-tight">Spazio</span>
            </button>

            <button
              type="button"
              onClick={handleBackToSpaces}
              className="relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <div className="relative">
                <LayoutGrid className="w-5 h-5" />
                {otherSpacesUnreadCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center ring-2 ring-white">
                    {otherSpacesUnreadCount > 99 ? '99+' : otherSpacesUnreadCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-semibold tracking-tight">Gruppi</span>
            </button>
          </div>
        </nav>
      )}

      {/* Quick Expense Modal */}
      {activeSpace && (
        <QuickExpenseModal
          isOpen={expenseModalOpen}
          space={activeSpace}
          currentUid={user.uid}
          expenses={expenses}
          editingExpense={editingExpense}
          editingRule={editingRule}
          initialRuleMode={initialRuleMode}
          prefillTitle={expensePrefill?.title || ''}
          prefillAmountCents={expensePrefill?.amountCents || 0}
          prefillCategory="groceries"
          prefillNotes={expensePrefill?.notes || ''}
          onSaved={handleExpenseSaved}
          onClose={() => setExpenseModalOpen(false)}
        />
      )}

      {/* Add / Join Additional Space Modal */}
      {showNewSpaceModal && (
        <SpaceOnboarding
          user={user}
          initialInviteCode={initialInviteCode}
          isModal
          onClose={() => {
            clearInviteParam();
            setShowNewSpaceModal(false);
          }}
          onSuccess={(newSpaceId) => {
            clearInviteParam();
            setShowNewSpaceModal(false);
            setEntryUnreadActivities([]);
            setSelectedSpaceId(newSpaceId);
            setActiveTab('dashboard');
          }}
        />
      )}
      {/* WhatsApp-style User Profile Modal */}
      <ProfileModal
        isOpen={profileModalOpen}
        user={user}
        userProfile={userProfile}
        spaces={spaces}
        onClose={() => setProfileModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CassaComuneApp />
    </ErrorBoundary>
  );
}
