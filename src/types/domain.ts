import type { Timestamp } from 'firebase/firestore';

// Blueprint validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const VALIDATION_LIMITS = {
  ID_MAX: 128,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  INVITE_CODE_LEN: 6,
  INVITE_CODE_REGEX: /^[A-Z0-9]{6}$/,
  DISPLAY_NAME_MAX: 80,
  STATUS_TEXT_MAX: 80,
  EMAIL_MAX: 160,
  PHOTO_URL_MAX: 8000,
  SPACE_NAME_MAX: 60,
  MAX_MEMBERS: 12,
  MAX_AMOUNT_CENTS: 100_000_000,
  EXPENSE_TITLE_MAX: 100,
  EXPENSE_NOTES_MAX: 240,
  EXPENSE_DATE_REGEX: /^\d{4}-\d{2}-\d{2}$/,
  MONTH_KEY_REGEX: /^\d{4}-\d{2}$/,
  SHOPPING_ITEM_NAME_MAX: 80,
  SHOPPING_ITEM_QTY_MAX: 30,
  ACTIVITY_TITLE_MAX: 120,
} as const;

export type SpaceKind = 'couple' | 'home' | 'trip' | 'adventure';

export type ExpenseCategory =
  | 'groceries'
  | 'home'
  | 'bills'
  | 'dining'
  | 'transport'
  | 'travel'
  | 'other'
  | 'settlement';

export type SplitMode =
  | 'equal'
  | 'proportional'
  | 'full_other'
  | 'custom'
  | 'settlement';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  statusText?: string;
  activeSpaceId: string;
  spaceLastSeenMs?: Record<string, number>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type SpaceActivityKind = 'expense' | 'shopping' | 'member' | 'settings';

export type SpaceActivityAction =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'settled'
  | 'added'
  | 'checked'
  | 'unchecked'
  | 'joined'
  | 'removed'
  | 'role_changed';

export interface SpaceActivity {
  id: string;
  spaceId: string;
  kind: SpaceActivityKind;
  action: SpaceActivityAction;
  title: string;
  amountCents?: number;
  actorUid: string;
  actorName: string;
  createdAtMs: number;
  createdAt: Timestamp;
}

export type SpaceMemberRole = 'admin' | 'member';
export type SpaceAccessLevel = 'founder' | 'admin' | 'member';

export interface SpaceMember {
  displayName: string;
  photoURL: string;
  statusText?: string;
  role?: SpaceMemberRole;
  sharePercent: number;
  joinedAtMs: number;
}

export function getSpaceMemberRole(space: Space, uid: string): SpaceMemberRole {
  if (space.ownerId === uid) return 'admin';
  return space.members[uid]?.role === 'admin' ? 'admin' : 'member';
}

export function getSpaceAccessLevel(space: Space, uid: string): SpaceAccessLevel {
  if (space.ownerId === uid) return 'founder';
  return space.members[uid]?.role === 'admin' ? 'admin' : 'member';
}

export function isSpaceAdmin(space: Space, uid: string): boolean {
  if (!space.memberIds.includes(uid)) return false;
  return getSpaceMemberRole(space, uid) === 'admin';
}

export interface Space {
  id: string;
  name: string;
  kind: SpaceKind;
  inviteCode: string;
  ownerId: string;
  createdBy: string;
  monthlyBudgetCents: number;
  currency: 'EUR';
  memberIds: string[];
  members: Record<string, SpaceMember>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface InviteCodeDoc {
  code: string;
  spaceId: string;
  spaceName: string;
  spaceKind: SpaceKind;
  createdBy: string;
  createdAt: Timestamp;
}

export type RecurringMode = 'auto' | 'semi_auto';
export type RecurringFrequency = 'monthly' | 'weekly';

export interface RecurringExpenseRule {
  id: string;
  spaceId: string;
  title: string;
  amountCents: number;
  category: Exclude<ExpenseCategory, 'settlement'>;
  paidBy: string;
  splitMode: Extract<SplitMode, 'equal' | 'proportional' | 'full_other'>;
  participantIds: string[];
  mode: RecurringMode;
  frequency: RecurringFrequency;
  nextDueDate: string;
  lastRunDate: string;
  active: boolean;
  notes: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Expense {
  id: string;
  spaceId: string;
  title: string;
  amountCents: number;
  category: ExpenseCategory;
  paidBy: string;
  splitMode: SplitMode;
  participantIds: string[];
  sharesCents: Record<string, number>;
  isRecurring: boolean;
  expenseDate: string;
  monthKey: string;
  notes: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type ShoppingItemType =
  | 'dairy'
  | 'cheese'
  | 'deli'
  | 'fish'
  | 'eggs'
  | 'bakery'
  | 'pasta'
  | 'fruit'
  | 'veg'
  | 'drinks'
  | 'snacks'
  | 'home_care'
  | 'other';

export interface ShoppingItem {
  id: string;
  spaceId: string;
  name: string;
  quantity: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
  checked: boolean;
  addedBy: string;
  checkedBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ShoppingPreset {
  id: string;
  spaceId: string;
  name: string;
  quantity: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ShoppingBundleItem {
  name: string;
  quantity: string;
  priceCents: number;
  itemType: ShoppingItemType;
}

export interface ShoppingBundle {
  id: string;
  spaceId: string;
  name: string;
  items: ShoppingBundleItem[];
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DefaultShoppingPresetSeed {
  name: string;
  quantity: string;
  priceCents: number;
  itemType: ShoppingItemType;
}

export const DEFAULT_SHOPPING_PRESETS_BY_KIND: Record<
  SpaceKind,
  DefaultShoppingPresetSeed[]
> = {
  couple: [
    { name: 'Latte', quantity: '1L', priceCents: 160, itemType: 'dairy' },
    { name: 'Parmigiano', quantity: '200g', priceCents: 390, itemType: 'cheese' },
    { name: 'Prosciutto', quantity: '150g', priceCents: 350, itemType: 'deli' },
    { name: 'Pane fresco', quantity: '', priceCents: 200, itemType: 'bakery' },
    { name: 'Uova', quantity: '6 pz', priceCents: 240, itemType: 'eggs' },
    { name: 'Frutta', quantity: '1 kg', priceCents: 250, itemType: 'fruit' },
    { name: 'Verdura', quantity: '', priceCents: 300, itemType: 'veg' },
    { name: 'Bibite / Acqua', quantity: '6x', priceCents: 250, itemType: 'drinks' },
    { name: 'Pasta', quantity: '500g', priceCents: 130, itemType: 'pasta' },
    { name: 'Detersivo', quantity: '', priceCents: 450, itemType: 'home_care' },
  ],
  home: [
    { name: 'Carta igienica', quantity: '1 conf', priceCents: 450, itemType: 'home_care' },
    { name: 'Detersivo piatti', quantity: '', priceCents: 250, itemType: 'home_care' },
    { name: 'Latte', quantity: '2L', priceCents: 300, itemType: 'dairy' },
    { name: 'Mozzarella', quantity: '3x', priceCents: 320, itemType: 'cheese' },
    { name: 'Salumi misti', quantity: '150g', priceCents: 340, itemType: 'deli' },
    { name: 'Pane', quantity: '', priceCents: 200, itemType: 'bakery' },
    { name: 'Uova', quantity: '6 pz', priceCents: 240, itemType: 'eggs' },
    { name: 'Acqua', quantity: '6x', priceCents: 240, itemType: 'drinks' },
    { name: 'Pasta', quantity: '1 kg', priceCents: 190, itemType: 'pasta' },
    { name: 'Verdura mista', quantity: '', priceCents: 350, itemType: 'veg' },
  ],
  trip: [
    { name: 'Acqua e bibite', quantity: '6x', priceCents: 350, itemType: 'drinks' },
    { name: 'Panini', quantity: '', priceCents: 400, itemType: 'bakery' },
    { name: 'Formaggi', quantity: '', priceCents: 450, itemType: 'cheese' },
    { name: 'Salumi', quantity: '', priceCents: 450, itemType: 'deli' },
    { name: 'Frutta fresca', quantity: '', priceCents: 300, itemType: 'fruit' },
    { name: 'Snack e dolci', quantity: '', priceCents: 350, itemType: 'snacks' },
    { name: 'Caffè', quantity: '250g', priceCents: 380, itemType: 'drinks' },
    { name: 'Biscotti', quantity: '1 pacco', priceCents: 240, itemType: 'snacks' },
    { name: 'Pomodorini', quantity: '500g', priceCents: 220, itemType: 'veg' },
    { name: 'Carta casa', quantity: '2 rotoli', priceCents: 280, itemType: 'home_care' },
  ],
  adventure: [
    { name: 'Acqua / Bibite', quantity: '2x', priceCents: 250, itemType: 'drinks' },
    { name: 'Panini', quantity: '', priceCents: 450, itemType: 'bakery' },
    { name: 'Salumi e formaggi', quantity: '', priceCents: 600, itemType: 'deli' },
    { name: 'Frutta', quantity: '', priceCents: 250, itemType: 'fruit' },
    { name: 'Barrette / Snack', quantity: '', priceCents: 300, itemType: 'snacks' },
    { name: 'Fazzoletti', quantity: '', priceCents: 150, itemType: 'home_care' },
    { name: 'Uova sode', quantity: '6 pz', priceCents: 240, itemType: 'eggs' },
    { name: 'Ghiaccio / Bibite', quantity: '', priceCents: 300, itemType: 'drinks' },
    { name: 'Taralli / Patatine', quantity: '2x', priceCents: 280, itemType: 'snacks' },
    { name: 'Pomodori', quantity: '500g', priceCents: 200, itemType: 'veg' },
  ],
};

export interface DefaultShoppingBundleSeed {
  name: string;
  items: ShoppingBundleItem[];
}

export const DEFAULT_SHOPPING_BUNDLES_BY_KIND: Record<
  SpaceKind,
  DefaultShoppingBundleSeed[]
> = {
  couple: [
    {
      name: 'Spesa settimanale completa',
      items: DEFAULT_SHOPPING_PRESETS_BY_KIND.couple,
    },
    {
      name: 'Colazione & Merenda',
      items: [
        { name: 'Latte', quantity: '1L', priceCents: 160, itemType: 'dairy' },
        { name: 'Uova', quantity: '6 pz', priceCents: 240, itemType: 'eggs' },
        { name: 'Pane fresco', quantity: '', priceCents: 200, itemType: 'bakery' },
        { name: 'Yogurt greco', quantity: '2x', priceCents: 250, itemType: 'dairy' },
        { name: 'Biscotti / Fette', quantity: '1 pacco', priceCents: 240, itemType: 'snacks' },
        { name: 'Frutta fresca', quantity: '1 kg', priceCents: 250, itemType: 'fruit' },
      ],
    },
  ],
  home: [
    {
      name: 'Spesa casa condivisa',
      items: DEFAULT_SHOPPING_PRESETS_BY_KIND.home,
    },
    {
      name: 'Pulizia & Casa',
      items: [
        { name: 'Carta igienica', quantity: '1 conf', priceCents: 450, itemType: 'home_care' },
        { name: 'Detersivo piatti', quantity: '', priceCents: 250, itemType: 'home_care' },
        { name: 'Detersivo lavatrice', quantity: '', priceCents: 550, itemType: 'home_care' },
        { name: 'Spugne e panni', quantity: '', priceCents: 220, itemType: 'home_care' },
        { name: 'Sacchi spazzatura', quantity: '1 rotolo', priceCents: 240, itemType: 'home_care' },
      ],
    },
  ],
  trip: [
    {
      name: 'Kit spesa viaggio',
      items: DEFAULT_SHOPPING_PRESETS_BY_KIND.trip,
    },
    {
      name: 'Aperitivo & Cena veloce',
      items: [
        { name: 'Formaggi misti', quantity: '250g', priceCents: 480, itemType: 'cheese' },
        { name: 'Salumi misti', quantity: '200g', priceCents: 450, itemType: 'deli' },
        { name: 'Taralli / Pane', quantity: '', priceCents: 250, itemType: 'bakery' },
        { name: 'Bibite / Birra', quantity: '6x', priceCents: 550, itemType: 'drinks' },
        { name: 'Olive e pomodorini', quantity: '', priceCents: 300, itemType: 'veg' },
      ],
    },
  ],
  adventure: [
    {
      name: 'Zaino gita giornaliera',
      items: DEFAULT_SHOPPING_PRESETS_BY_KIND.adventure,
    },
    {
      name: 'Picnic al sacco',
      items: [
        { name: 'Panini', quantity: '4x', priceCents: 450, itemType: 'bakery' },
        { name: 'Salumi e formaggi', quantity: '', priceCents: 600, itemType: 'deli' },
        { name: 'Acqua fresca', quantity: '2L', priceCents: 200, itemType: 'drinks' },
        { name: 'Frutta di stagione', quantity: '', priceCents: 250, itemType: 'fruit' },
        { name: 'Cioccolato / Barrette', quantity: '', priceCents: 300, itemType: 'snacks' },
      ],
    },
  ],
};

export interface SpaceKindMeta {
  id: SpaceKind;
  label: string;
  subtitle: string;
  defaultBudgetCents: number;
}

export const SPACE_KIND_META: Record<SpaceKind, SpaceKindMeta> = {
  couple: {
    id: 'couple',
    label: 'Coppia',
    subtitle: 'Spese di tutti i giorni e casa in due',
    defaultBudgetCents: 120000,
  },
  home: {
    id: 'home',
    label: 'Coinquilini',
    subtitle: 'Affitto, bollette e spesa settimanale',
    defaultBudgetCents: 150000,
  },
  trip: {
    id: 'trip',
    label: 'Vacanza',
    subtitle: 'Viaggi, alloggi e cene con amici',
    defaultBudgetCents: 200000,
  },
  adventure: {
    id: 'adventure',
    label: 'Avventura',
    subtitle: 'Gite, weekend e uscite giornaliere',
    defaultBudgetCents: 0,
  },
};

export interface CategoryMeta {
  id: ExpenseCategory;
  label: string;
  shortLabel: string;
  accentBg: string;
  accentText: string;
}

export const EXPENSE_CATEGORIES: Record<ExpenseCategory, CategoryMeta> = {
  groceries: {
    id: 'groceries',
    label: 'Supermercato',
    shortLabel: 'Spesa',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-700',
  },
  home: {
    id: 'home',
    label: 'Casa e Affitto',
    shortLabel: 'Casa',
    accentBg: 'bg-blue-50',
    accentText: 'text-blue-700',
  },
  bills: {
    id: 'bills',
    label: 'Bollette',
    shortLabel: 'Bollette',
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-700',
  },
  dining: {
    id: 'dining',
    label: 'Ristoranti e Bar',
    shortLabel: 'Svago',
    accentBg: 'bg-rose-50',
    accentText: 'text-rose-700',
  },
  transport: {
    id: 'transport',
    label: 'Trasporti',
    shortLabel: 'Trasporti',
    accentBg: 'bg-cyan-50',
    accentText: 'text-cyan-700',
  },
  travel: {
    id: 'travel',
    label: 'Viaggi e Alloggi',
    shortLabel: 'Viaggi',
    accentBg: 'bg-indigo-50',
    accentText: 'text-indigo-700',
  },
  other: {
    id: 'other',
    label: 'Altro',
    shortLabel: 'Altro',
    accentBg: 'bg-slate-100',
    accentText: 'text-slate-700',
  },
  settlement: {
    id: 'settlement',
    label: 'Pareggio Conti',
    shortLabel: 'Pareggio',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-700',
  },
};
