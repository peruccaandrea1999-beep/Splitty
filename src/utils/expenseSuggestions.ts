import type { Expense, ExpenseCategory, SplitMode } from '../types/domain';

export interface ExpenseShortcut {
  title: string;
  amountCents: number;
  category: ExpenseCategory;
  splitMode: SplitMode;
  isRecurring: boolean;
  count: number;
}

const DEFAULT_TITLES_BY_CATEGORY: Record<ExpenseCategory, string[]> = {
  groceries: ['Esselunga', 'Coop', 'Conad', 'Lidl', 'Panetteria', 'Frutta e verdura'],
  home: ['Affitto', 'Condominio', 'Ikea', 'Ferramenta', 'Pulizie casa'],
  bills: ['Luce e Gas', 'Internet Fibra', 'Bolletta Acqua', 'Riscaldamento', 'TARI'],
  dining: ['Cena fuori', 'Pizzeria', 'Aperitivo', 'Colazione al bar', 'Gelato'],
  transport: ['Benzina', 'Autostrada', 'Biglietti treno', 'Parcheggio', 'Taxi / Uber'],
  travel: ['Hotel / Airbnb', 'Volo', 'Noleggio auto', 'Biglietti museo', 'Traghetto'],
  other: ['Farmacia', 'Abbonamento', 'Regalo', 'Tabacchi', 'Lavanderia'],
  settlement: ['Pareggio conti'],
};

const CATEGORY_KEYWORDS: Array<{ category: ExpenseCategory; keywords: string[] }> = [
  {
    category: 'groceries',
    keywords: [
      'esselunga',
      'coop',
      'conad',
      'lidl',
      'carrefour',
      'eurospin',
      'aldi',
      'pam',
      'supermercato',
      'spesa',
      'pane',
      'latte',
      'frutta',
      'verdura',
      'macelleria',
    ],
  },
  {
    category: 'dining',
    keywords: [
      'pizza',
      'pizzeria',
      'cena',
      'pranzo',
      'aperitivo',
      'spritz',
      'bar',
      'caffè',
      'caffe',
      'colazione',
      'gelato',
      'sushi',
      'ristorante',
      'birra',
      'trattoria',
      'deliveroo',
      'glovo',
    ],
  },
  {
    category: 'bills',
    keywords: [
      'enel',
      'eni',
      'luce',
      'gas',
      'bolletta',
      'fibra',
      'internet',
      'tim',
      'vodafone',
      'fastweb',
      'iliad',
      'acqua',
      'tari',
      'rifiuti',
    ],
  },
  {
    category: 'home',
    keywords: [
      'affitto',
      'condominio',
      'ikea',
      'leroy',
      'brico',
      'ferramenta',
      'casa',
      'mobili',
      'detersivo',
      'idraulico',
    ],
  },
  {
    category: 'transport',
    keywords: [
      'benzina',
      'diesel',
      'carburante',
      'eni',
      'q8',
      'autostrada',
      'telepass',
      'casello',
      'treno',
      'trenitalia',
      'italo',
      'metro',
      'bus',
      'parcheggio',
      'taxi',
      'uber',
      'monopattino',
    ],
  },
  {
    category: 'travel',
    keywords: [
      'hotel',
      'airbnb',
      'booking',
      'volo',
      'ryanair',
      'easyjet',
      'aereo',
      'traghetto',
      'noleggio',
      'museo',
      'biglietti',
      'ski',
      'skipass',
      'rifugio',
    ],
  },
];

/**
 * Rileva automaticamente la categoria più probabile in base alle parole
 * digitate dall'utente nel titolo della spesa.
 */
export function detectCategoryFromTitle(rawTitle: string): ExpenseCategory | null {
  const normalized = rawTitle.trim().toLowerCase();
  if (normalized.length < 3) return null;

  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return rule.category;
    }
  }
  return null;
}

/**
 * Estrae le spese più frequenti e recenti dello spazio per permettere un
 * reinserimento completo (importo + titolo + categoria + divisione) in 1 tocco.
 */
export function buildFrequentExpenseShortcuts(
  expenses: Expense[],
  maxCount = 5,
): ExpenseShortcut[] {
  const grouped = new Map<string, ExpenseShortcut & { lastIndex: number }>();

  expenses.forEach((exp, idx) => {
    if (exp.category === 'settlement' || exp.splitMode === 'settlement') return;
    const key = exp.title.trim().toLowerCase();
    if (!key) return;

    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, {
        title: exp.title.trim(),
        amountCents: exp.amountCents,
        category: exp.category,
        splitMode: exp.splitMode === 'custom' ? 'equal' : exp.splitMode,
        isRecurring: exp.isRecurring,
        count: 1,
        lastIndex: idx,
      });
    } else {
      existing.count += 1;
    }
  });

  return Array.from(grouped.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.lastIndex - b.lastIndex;
    })
    .slice(0, maxCount)
    .map(({ lastIndex: _ignored, ...shortcut }) => shortcut);
}

/**
 * Restituisce suggerimenti di titoli per la categoria selezionata (o filtrati
 * dal testo digitato), unendo lo storico reale dello spazio ai preset italiani.
 */
export function getTitleSuggestions(params: {
  category: ExpenseCategory;
  expenses: Expense[];
  queryText: string;
  limit?: number;
}): string[] {
  const { category, expenses, queryText, limit = 6 } = params;
  const q = queryText.trim().toLowerCase();

  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushUnique = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) return;
    if (q && !lower.includes(q)) return;
    if (q && lower === q) return;
    seen.add(lower);
    ordered.push(clean);
  };

  // 1. Prima titoli storici della stessa categoria
  for (const exp of expenses) {
    if (exp.category === 'settlement') continue;
    if (!q && exp.category !== category) continue;
    pushUnique(exp.title);
  }

  // 2. Poi suggerimenti predefiniti italiani per categoria
  for (const title of DEFAULT_TITLES_BY_CATEGORY[category] ?? []) {
    pushUnique(title);
  }

  // 3. Se l'utente sta cercando del testo, cerca anche in tutte le altre categorie
  if (q) {
    for (const [cat, titles] of Object.entries(DEFAULT_TITLES_BY_CATEGORY)) {
      if (cat === category || cat === 'settlement') continue;
      for (const t of titles) {
        pushUnique(t);
      }
    }
  }

  return ordered.slice(0, limit);
}
