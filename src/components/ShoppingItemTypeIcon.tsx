import {
  Apple,
  Carrot,
  Cookie,
  Croissant,
  CupSoda,
  Egg,
  Fish,
  Ham,
  Milk,
  Package,
  SprayCan,
  Wheat,
} from 'lucide-react';
import type { ShoppingItemType } from '../types/domain';

export interface ShoppingItemTypeMeta {
  id: ShoppingItemType;
  label: string;
  bgClass: string;
  textClass: string;
}

export const SHOPPING_ITEM_TYPES: ShoppingItemTypeMeta[] = [
  { id: 'dairy', label: 'Latticini', bgClass: 'bg-sky-50', textClass: 'text-sky-700' },
  { id: 'cheese', label: 'Formaggi', bgClass: 'bg-amber-50', textClass: 'text-amber-700' },
  { id: 'deli', label: 'Salumi', bgClass: 'bg-rose-50', textClass: 'text-rose-700' },
  { id: 'fish', label: 'Pesce', bgClass: 'bg-cyan-50', textClass: 'text-cyan-700' },
  { id: 'eggs', label: 'Uova', bgClass: 'bg-yellow-50', textClass: 'text-yellow-700' },
  { id: 'bakery', label: 'Pane', bgClass: 'bg-orange-50', textClass: 'text-orange-700' },
  { id: 'pasta', label: 'Dispensa', bgClass: 'bg-amber-50', textClass: 'text-amber-800' },
  { id: 'fruit', label: 'Frutta', bgClass: 'bg-red-50', textClass: 'text-red-600' },
  { id: 'veg', label: 'Verdura', bgClass: 'bg-emerald-50', textClass: 'text-emerald-700' },
  { id: 'drinks', label: 'Bibite', bgClass: 'bg-blue-50', textClass: 'text-blue-700' },
  { id: 'snacks', label: 'Dolci', bgClass: 'bg-pink-50', textClass: 'text-pink-700' },
  { id: 'home_care', label: 'Casa', bgClass: 'bg-indigo-50', textClass: 'text-indigo-700' },
  { id: 'other', label: 'Prodotti', bgClass: 'bg-slate-100', textClass: 'text-slate-600' },
];

export const SHOPPING_ITEM_TYPE_MAP: Record<ShoppingItemType, ShoppingItemTypeMeta> =
  Object.fromEntries(SHOPPING_ITEM_TYPES.map((t) => [t.id, t])) as Record<
    ShoppingItemType,
    ShoppingItemTypeMeta
  >;

const TYPE_KEYWORDS: Array<{ type: ShoppingItemType; words: string[] }> = [
  {
    type: 'cheese',
    words: [
      'formag', 'parmigiano', 'grana', 'mozzarella', 'ricotta', 'pecorino',
      'stracchino', 'gorgonzola', 'provola', 'scamorza', 'brie', 'feta', 'philadelphia',
    ],
  },
  {
    type: 'deli',
    words: [
      'salum', 'prosciutto', 'salame', 'bresaola', 'mortadella', 'speck',
      'pancetta', 'affettat', 'carne', 'pollo', 'manzo', 'tacchino', 'salsiccia', 'hamburger',
    ],
  },
  {
    type: 'dairy',
    words: ['latte', 'yogurt', 'burro', 'panna', 'kefir'],
  },
  {
    type: 'eggs',
    words: ['uova', 'uovo'],
  },
  {
    type: 'bakery',
    words: [
      'pane', 'panin', 'focaccia', 'brioche', 'cornett', 'grissini', 'fette', 'pizza', 'crackers',
    ],
  },
  {
    type: 'fish',
    words: ['pesce', 'salmone', 'tonno', 'gamber', 'merluzzo', 'orata', 'branzino', 'cozze'],
  },
  {
    type: 'drinks',
    words: [
      'bibit', 'acqua', 'succo', 'succhi', 'coca', 'birra', 'vino', 'caffè',
      'caffe', 'tè', 'the', 'tisana', 'aranciata', 'spremuta', 'spritz',
    ],
  },
  {
    type: 'fruit',
    words: [
      'frutta', 'mele', 'mela', 'banan', 'arance', 'arancia', 'fragol', 'pere', 'pera',
      'uva', 'limon', 'pesche', 'kiwi', 'anguria', 'melone', 'avocado',
    ],
  },
  {
    type: 'veg',
    words: [
      'verdur', 'insalata', 'pomodor', 'zucchin', 'carot', 'patat', 'cipoll',
      'aglio', 'spinaci', 'broccoli', 'peperon', 'melanzan', 'rucola', 'funghi',
    ],
  },
  {
    type: 'pasta',
    words: ['pasta', 'riso', 'olio', 'farina', 'sugo', 'passata', 'sale', 'zucchero', 'legumi'],
  },
  {
    type: 'snacks',
    words: ['dolc', 'biscott', 'cioccolat', 'patatin', 'snack', 'gelato', 'barrett', 'torta', 'marmellata'],
  },
  {
    type: 'home_care',
    words: [
      'detersiv', 'carta', 'igienic', 'sapone', 'shampoo', 'dentifric',
      'spazzatura', 'sacchi', 'fazzoletti', 'tovaglioli', 'candeggina', 'spugna',
    ],
  },
];

export function detectShoppingItemType(name: string): ShoppingItemType {
  const lower = name.trim().toLowerCase();
  if (!lower) return 'other';
  for (const rule of TYPE_KEYWORDS) {
    if (rule.words.some((w) => lower.includes(w))) {
      return rule.type;
    }
  }
  return 'other';
}

function CheeseWedgeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 10L15 4l6 6v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8z" />
      <path d="M3 10h18" />
      <circle cx="9" cy="15" r="1.2" fill="currentColor" />
      <circle cx="15" cy="14" r="1" fill="currentColor" />
      <circle cx="13" cy="17.5" r="0.9" fill="currentColor" />
    </svg>
  );
}

interface ShoppingItemTypeIconProps {
  type?: ShoppingItemType;
  className?: string;
}

export function ShoppingItemTypeIcon({
  type = 'other',
  className = 'w-4 h-4',
}: ShoppingItemTypeIconProps) {
  switch (type) {
    case 'dairy':
      return <Milk className={className} />;
    case 'cheese':
      return <CheeseWedgeIcon className={className} />;
    case 'deli':
      return <Ham className={className} />;
    case 'fish':
      return <Fish className={className} />;
    case 'eggs':
      return <Egg className={className} />;
    case 'bakery':
      return <Croissant className={className} />;
    case 'pasta':
      return <Wheat className={className} />;
    case 'fruit':
      return <Apple className={className} />;
    case 'veg':
      return <Carrot className={className} />;
    case 'drinks':
      return <CupSoda className={className} />;
    case 'snacks':
      return <Cookie className={className} />;
    case 'home_care':
      return <SprayCan className={className} />;
    case 'other':
    default:
      return <Package className={className} />;
  }
}
