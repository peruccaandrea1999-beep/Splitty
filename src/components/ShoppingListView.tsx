import { useMemo, useState, type FormEvent } from 'react';
import {
  BookmarkPlus,
  Check,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  addShoppingBundle,
  addShoppingItem,
  addShoppingPreset,
  applyShoppingBundle,
  clearCheckedShoppingItems,
  deleteShoppingBundle,
  deleteShoppingItem,
  deleteShoppingPreset,
  seedSampleShoppingItems,
  seedShoppingBundles,
  seedShoppingPresets,
  toggleShoppingItem,
  updateShoppingBundle,
  updateShoppingItem,
  updateShoppingPreset,
} from '../services/firestoreService';
import {
  DEFAULT_SHOPPING_BUNDLES_BY_KIND,
  DEFAULT_SHOPPING_PRESETS_BY_KIND,
  type ShoppingBundle,
  type ShoppingBundleItem,
  type ShoppingItem,
  type ShoppingItemType,
  type ShoppingPreset,
  type Space,
  VALIDATION_LIMITS,
} from '../types/domain';
import { formatCents, parseEuroInputToCents } from '../utils/balanceMath';
import {
  detectShoppingItemType,
  SHOPPING_ITEM_TYPE_MAP,
  SHOPPING_ITEM_TYPES,
  ShoppingItemTypeIcon,
} from './ShoppingItemTypeIcon';

interface ShoppingListViewProps {
  space: Space;
  currentUid: string;
  items: ShoppingItem[];
  presets: ShoppingPreset[];
  bundles: ShoppingBundle[];
  onConvertToExpense: (checkedItemNames: string[], estimatedTotalCents: number) => void;
}

interface PresetDisplayItem {
  id: string;
  name: string;
  quantity: string;
  priceCents: number;
  itemType: ShoppingItemType;
  isDefaultVirtual: boolean;
}

interface BundleDisplayItem {
  id: string;
  name: string;
  items: ShoppingBundleItem[];
  isDefaultVirtual: boolean;
}

type MobileSectionTab = 'list' | 'rapidi' | 'bundles';
type CatalogSubTab = 'rapidi' | 'bundles';

function centsToPriceStr(cents?: number): string {
  if (!cents || cents <= 0) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

function ItemTypePicker({
  value,
  onChange,
}: {
  value: ShoppingItemType;
  onChange: (next: ShoppingItemType) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
      {SHOPPING_ITEM_TYPES.map((meta) => {
        const active = value === meta.id;
        return (
          <button
            key={meta.id}
            type="button"
            onClick={() => onChange(meta.id)}
            title={meta.label}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              active
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ShoppingItemTypeIcon type={meta.id} className="w-3.5 h-3.5 shrink-0" />
            <span>{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ShoppingListView({
  space,
  currentUid,
  items,
  presets,
  bundles,
  onConvertToExpense,
}: ShoppingListViewProps) {
  // Responsive tabs (mobile 3-tab, desktop side-by-side with right-panel switcher)
  const [mobileTab, setMobileTab] = useState<MobileSectionTab>('list');
  const [catalogTab, setCatalogTab] = useState<CatalogSubTab>('rapidi');

  // Quick manual add state
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [priceInput, setPriceInput] = useState('');
  const [itemType, setItemType] = useState<ShoppingItemType>('other');
  const [typeManuallyPicked, setTypeManuallyPicked] = useState(false);
  const [showAddDetails, setShowAddDetails] = useState(false);
  const [alsoSaveAsPreset, setAlsoSaveAsPreset] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Active item inline edit state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editItemQty, setEditItemQty] = useState('');
  const [editItemPrice, setEditItemPrice] = useState('');
  const [editItemType, setEditItemType] = useState<ShoppingItemType>('other');

  // Preset ("Rapidi") management state
  const [showNewPresetForm, setShowNewPresetForm] = useState(false);
  const [managingPresets, setManagingPresets] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetQty, setNewPresetQty] = useState('');
  const [newPresetPrice, setNewPresetPrice] = useState('');
  const [newPresetType, setNewPresetType] = useState<ShoppingItemType>('other');
  const [newPresetTypeLocked, setNewPresetTypeLocked] = useState(false);

  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editPresetName, setEditPresetName] = useState('');
  const [editPresetQty, setEditPresetQty] = useState('');
  const [editPresetPrice, setEditPresetPrice] = useState('');
  const [editPresetType, setEditPresetType] = useState<ShoppingItemType>('other');
  const [presetBusy, setPresetBusy] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);

  // Pre-assembled bundles ("Liste pre-assemblate") state
  const [bundleBuilderMode, setBundleBuilderMode] = useState<
    null | { mode: 'create' } | { mode: 'edit'; bundle: BundleDisplayItem }
  >(null);
  const [bundleNameDraft, setBundleNameDraft] = useState('');
  const [bundleItemsDraft, setBundleItemsDraft] = useState<ShoppingBundleItem[]>([]);
  const [bundleItemName, setBundleItemName] = useState('');
  const [bundleItemQty, setBundleItemQty] = useState('');
  const [bundleItemPrice, setBundleItemPrice] = useState('');
  const [bundleItemType, setBundleItemType] = useState<ShoppingItemType>('other');
  const [bundleItemTypeLocked, setBundleItemTypeLocked] = useState(false);
  const [bundleBusy, setBundleBusy] = useState(false);
  const [applyingBundleId, setApplyingBundleId] = useState<string | null>(null);

  const pendingItems = items.filter((item) => !item.checked);
  const checkedItems = items.filter((item) => item.checked);

  const estimatedTotalAllCents = useMemo(
    () => items.reduce((acc, item) => acc + Math.max(0, item.priceCents ?? 0), 0),
    [items],
  );

  const estimatedCheckedCents = useMemo(
    () => checkedItems.reduce((acc, item) => acc + Math.max(0, item.priceCents ?? 0), 0),
    [checkedItems],
  );

  const pendingNamesLower = useMemo(
    () => new Set(pendingItems.map((i) => i.name.trim().toLowerCase())),
    [pendingItems],
  );

  const effectivePresets: PresetDisplayItem[] = useMemo(() => {
    if (presets.length > 0) {
      return presets.map((p) => ({
        id: p.id,
        name: p.name,
        quantity: p.quantity,
        priceCents: p.priceCents ?? 0,
        itemType: p.itemType ?? detectShoppingItemType(p.name),
        isDefaultVirtual: false,
      }));
    }
    return (DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || []).map((d, idx) => ({
      id: `default_${idx}`,
      name: d.name,
      quantity: d.quantity,
      priceCents: d.priceCents,
      itemType: d.itemType,
      isDefaultVirtual: true,
    }));
  }, [presets, space.kind]);

  const effectiveBundles: BundleDisplayItem[] = useMemo(() => {
    if (bundles.length > 0) {
      return bundles.map((b) => ({
        id: b.id,
        name: b.name,
        items: b.items || [],
        isDefaultVirtual: false,
      }));
    }
    return (DEFAULT_SHOPPING_BUNDLES_BY_KIND[space.kind] || []).map((b, idx) => ({
      id: `default_bundle_${idx}`,
      name: b.name,
      items: b.items,
      isDefaultVirtual: true,
    }));
  }, [bundles, space.kind]);

  const actorName = space.members[currentUid]?.displayName || 'Membro';

  // Handlers: Manual Add
  const handleManualNameChange = (next: string) => {
    setName(next);
    if (!typeManuallyPicked) {
      setItemType(detectShoppingItemType(next));
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const priceCents = priceInput.trim() ? parseEuroInputToCents(priceInput) : 0;
      await addShoppingItem({
        spaceId: space.id,
        addedBy: currentUid,
        actorName,
        name,
        quantity,
        priceCents,
        itemType,
      });

      if (alsoSaveAsPreset) {
        const cleanLower = name.trim().toLowerCase();
        const existsInPresets = effectivePresets.some(
          (p) => p.name.trim().toLowerCase() === cleanLower,
        );
        if (!existsInPresets) {
          if (presets.length === 0) {
            const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
            await seedShoppingPresets({
              spaceId: space.id,
              createdBy: currentUid,
              items: [
                ...defaults,
                {
                  name: name.trim(),
                  quantity: quantity.trim(),
                  priceCents,
                  itemType,
                },
              ],
            });
          } else {
            await addShoppingPreset({
              spaceId: space.id,
              createdBy: currentUid,
              name,
              quantity,
              priceCents,
              itemType,
            });
          }
        }
      }

      setName('');
      setQuantity('');
      setPriceInput('');
      setItemType('other');
      setTypeManuallyPicked(false);
      setAlsoSaveAsPreset(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante l’aggiunta.');
    } finally {
      setSubmitting(false);
    }
  };

  // Handlers: Presets ("Rapidi")
  const handleNewPresetNameChange = (next: string) => {
    setNewPresetName(next);
    if (!newPresetTypeLocked) {
      setNewPresetType(detectShoppingItemType(next));
    }
  };

  const handleOneTapPreset = async (preset: PresetDisplayItem) => {
    setErrorMsg('');
    if (pendingNamesLower.has(preset.name.trim().toLowerCase())) {
      return;
    }
    try {
      await addShoppingItem({
        spaceId: space.id,
        addedBy: currentUid,
        actorName,
        name: preset.name,
        quantity: preset.quantity,
        priceCents: preset.priceCents,
        itemType: preset.itemType,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante l’aggiunta rapida.');
    }
  };

  const handleAddPreset = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPresetName.trim()) return;
    setErrorMsg('');
    setPresetBusy(true);
    try {
      const priceCents = newPresetPrice.trim() ? parseEuroInputToCents(newPresetPrice) : 0;
      if (presets.length === 0) {
        const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
        await seedShoppingPresets({
          spaceId: space.id,
          createdBy: currentUid,
          items: [
            ...defaults,
            {
              name: newPresetName.trim(),
              quantity: newPresetQty.trim(),
              priceCents,
              itemType: newPresetType,
            },
          ],
        });
      } else {
        await addShoppingPreset({
          spaceId: space.id,
          createdBy: currentUid,
          name: newPresetName,
          quantity: newPresetQty,
          priceCents,
          itemType: newPresetType,
        });
      }
      setNewPresetName('');
      setNewPresetQty('');
      setNewPresetPrice('');
      setNewPresetType('other');
      setNewPresetTypeLocked(false);
      setShowNewPresetForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel salvataggio del rapido.');
    } finally {
      setPresetBusy(false);
    }
  };

  const handleStartEditPreset = (preset: PresetDisplayItem) => {
    setEditingPresetId(preset.id);
    setEditPresetName(preset.name);
    setEditPresetQty(preset.quantity);
    setEditPresetPrice(centsToPriceStr(preset.priceCents));
    setEditPresetType(preset.itemType);
  };

  const handleSaveEditPreset = async (preset: PresetDisplayItem) => {
    if (!editPresetName.trim()) return;
    setErrorMsg('');
    setPresetBusy(true);
    try {
      const priceCents = editPresetPrice.trim() ? parseEuroInputToCents(editPresetPrice) : 0;
      if (preset.isDefaultVirtual) {
        const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
        const idx = Number(preset.id.replace('default_', ''));
        const updatedList = defaults.map((entry, i) =>
          i === idx
            ? {
                name: editPresetName.trim(),
                quantity: editPresetQty.trim(),
                priceCents,
                itemType: editPresetType,
              }
            : entry,
        );
        await seedShoppingPresets({
          spaceId: space.id,
          createdBy: currentUid,
          items: updatedList,
        });
      } else {
        await updateShoppingPreset({
          spaceId: space.id,
          presetId: preset.id,
          name: editPresetName,
          quantity: editPresetQty,
          priceCents,
          itemType: editPresetType,
        });
      }
      setEditingPresetId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nella modifica del rapido.');
    } finally {
      setPresetBusy(false);
    }
  };

  const handleDeletePreset = async (preset: PresetDisplayItem) => {
    setErrorMsg('');
    setPresetBusy(true);
    try {
      if (preset.isDefaultVirtual) {
        const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
        const idx = Number(preset.id.replace('default_', ''));
        const filtered = defaults.filter((_, i) => i !== idx);
        await seedShoppingPresets({
          spaceId: space.id,
          createdBy: currentUid,
          items: filtered,
        });
      } else {
        await deleteShoppingPreset(space.id, preset.id);
      }
      if (editingPresetId === preset.id) {
        setEditingPresetId(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nella rimozione.');
    } finally {
      setPresetBusy(false);
    }
  };

  const handleRestoreDefaultPresets = async () => {
    setErrorMsg('');
    setPresetBusy(true);
    try {
      const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
      const existingNames = new Set(presets.map((p) => p.name.trim().toLowerCase()));
      const missing = defaults.filter((d) => !existingNames.has(d.name.trim().toLowerCase()));
      if (missing.length > 0) {
        await seedShoppingPresets({
          spaceId: space.id,
          createdBy: currentUid,
          items: missing,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel ripristino.');
    } finally {
      setPresetBusy(false);
    }
  };

  // Handlers: Active List Items
  const handleToggle = async (item: ShoppingItem) => {
    try {
      await toggleShoppingItem({
        spaceId: space.id,
        itemId: item.id,
        checked: !item.checked,
        uid: currentUid,
        itemName: item.name,
        actorName,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante l’aggiornamento.');
    }
  };

  const handleStartEditItem = (item: ShoppingItem) => {
    setEditingItemId(item.id);
    setEditItemName(item.name);
    setEditItemQty(item.quantity);
    setEditItemPrice(centsToPriceStr(item.priceCents));
    setEditItemType(item.itemType ?? detectShoppingItemType(item.name));
  };

  const handleSaveEditItem = async (item: ShoppingItem) => {
    if (!editItemName.trim()) return;
    setErrorMsg('');
    try {
      const priceCents = editItemPrice.trim() ? parseEuroInputToCents(editItemPrice) : 0;
      await updateShoppingItem({
        spaceId: space.id,
        item,
        name: editItemName,
        quantity: editItemQty,
        priceCents,
        itemType: editItemType,
        actorUid: currentUid,
        actorName,
      });
      setEditingItemId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nella modifica.');
    }
  };

  const handleDelete = async (itemId: string) => {
    try {
      await deleteShoppingItem(space.id, itemId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante la rimozione.');
    }
  };

  const handleClearChecked = async () => {
    try {
      await clearCheckedShoppingItems(
        space.id,
        checkedItems.map((i) => i.id),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore durante la pulizia.');
    }
  };

  const handleLoadSampleItems = async () => {
    setErrorMsg('');
    setSeedingSample(true);
    try {
      const defaults = DEFAULT_SHOPPING_PRESETS_BY_KIND[space.kind] || [];
      const source =
        effectivePresets.length >= 10 ? effectivePresets : [...effectivePresets, ...defaults];
      const uniqueItems: Array<{
        name: string;
        quantity: string;
        priceCents: number;
        itemType: ShoppingItemType;
      }> = [];
      const seen = new Set<string>(pendingNamesLower);
      for (const entry of source) {
        const key = entry.name.trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        uniqueItems.push({
          name: entry.name,
          quantity: entry.quantity,
          priceCents: entry.priceCents ?? 0,
          itemType: entry.itemType ?? detectShoppingItemType(entry.name),
        });
        if (uniqueItems.length >= 10) break;
      }

      if (uniqueItems.length > 0) {
        await seedSampleShoppingItems({
          spaceId: space.id,
          addedBy: currentUid,
          actorName,
          items: uniqueItems,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel caricamento esempio.');
    } finally {
      setSeedingSample(false);
    }
  };

  // Handlers: Pre-assembled Bundles ("Liste pre-assemblate")
  const openCreateBundle = (prefillFromCurrentList = false) => {
    setErrorMsg('');
    setCatalogTab('bundles');
    setMobileTab('bundles');
    setBundleBuilderMode({ mode: 'create' });
    setBundleNameDraft(prefillFromCurrentList ? 'La mia lista pronta' : '');
    setBundleItemsDraft(
      prefillFromCurrentList
        ? pendingItems.slice(0, 30).map((it) => ({
            name: it.name,
            quantity: it.quantity,
            priceCents: it.priceCents ?? 0,
            itemType: it.itemType ?? detectShoppingItemType(it.name),
          }))
        : [],
    );
    setBundleItemName('');
    setBundleItemQty('');
    setBundleItemPrice('');
    setBundleItemType('other');
    setBundleItemTypeLocked(false);
  };

  const openEditBundle = (bundle: BundleDisplayItem) => {
    setErrorMsg('');
    setBundleBuilderMode({ mode: 'edit', bundle });
    setBundleNameDraft(bundle.name);
    setBundleItemsDraft([...bundle.items]);
    setBundleItemName('');
    setBundleItemQty('');
    setBundleItemPrice('');
    setBundleItemType('other');
    setBundleItemTypeLocked(false);
  };

  const handleBundleItemNameChange = (next: string) => {
    setBundleItemName(next);
    if (!bundleItemTypeLocked) {
      setBundleItemType(detectShoppingItemType(next));
    }
  };

  const handleAddDraftItemToBundle = () => {
    if (!bundleItemName.trim()) return;
    if (bundleItemsDraft.length >= 30) {
      setErrorMsg('Una lista pre-assemblata può contenere fino a 30 articoli.');
      return;
    }
    const priceCents = bundleItemPrice.trim() ? parseEuroInputToCents(bundleItemPrice) : 0;
    setBundleItemsDraft((prev) => [
      ...prev,
      {
        name: bundleItemName.trim(),
        quantity: bundleItemQty.trim(),
        priceCents,
        itemType: bundleItemType,
      },
    ]);
    setBundleItemName('');
    setBundleItemQty('');
    setBundleItemPrice('');
    setBundleItemType('other');
    setBundleItemTypeLocked(false);
  };

  const handleImportToBundle = (source: 'current' | 'rapidi') => {
    const incoming =
      source === 'current'
        ? pendingItems.map((it) => ({
            name: it.name,
            quantity: it.quantity,
            priceCents: it.priceCents ?? 0,
            itemType: it.itemType ?? detectShoppingItemType(it.name),
          }))
        : effectivePresets.map((p) => ({
            name: p.name,
            quantity: p.quantity,
            priceCents: p.priceCents,
            itemType: p.itemType,
          }));

    setBundleItemsDraft((prev) => {
      const seen = new Set(prev.map((i) => i.name.trim().toLowerCase()));
      const merged = [...prev];
      for (const item of incoming) {
        const key = item.name.trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
        if (merged.length >= 30) break;
      }
      return merged;
    });
  };

  const handleSaveBundle = async (e: FormEvent) => {
    e.preventDefault();
    if (!bundleBuilderMode) return;
    if (!bundleNameDraft.trim()) {
      setErrorMsg('Inserisci un nome per la lista pre-assemblata.');
      return;
    }
    if (bundleItemsDraft.length === 0) {
      setErrorMsg('Aggiungi almeno un articolo alla lista pre-assemblata.');
      return;
    }

    setErrorMsg('');
    setBundleBusy(true);
    try {
      if (bundleBuilderMode.mode === 'create') {
        if (bundles.length === 0) {
          const defaults = DEFAULT_SHOPPING_BUNDLES_BY_KIND[space.kind] || [];
          await seedShoppingBundles({
            spaceId: space.id,
            createdBy: currentUid,
            bundles: [
              ...defaults,
              { name: bundleNameDraft.trim(), items: bundleItemsDraft },
            ],
          });
        } else {
          await addShoppingBundle({
            spaceId: space.id,
            createdBy: currentUid,
            name: bundleNameDraft,
            items: bundleItemsDraft,
          });
        }
      } else {
        const target = bundleBuilderMode.bundle;
        if (target.isDefaultVirtual) {
          const defaults = DEFAULT_SHOPPING_BUNDLES_BY_KIND[space.kind] || [];
          const idx = Number(target.id.replace('default_bundle_', ''));
          const updated = defaults.map((entry, i) =>
            i === idx ? { name: bundleNameDraft.trim(), items: bundleItemsDraft } : entry,
          );
          await seedShoppingBundles({
            spaceId: space.id,
            createdBy: currentUid,
            bundles: updated,
          });
        } else {
          await updateShoppingBundle({
            spaceId: space.id,
            bundleId: target.id,
            name: bundleNameDraft,
            items: bundleItemsDraft,
          });
        }
      }
      setBundleBuilderMode(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nel salvataggio della lista.');
    } finally {
      setBundleBusy(false);
    }
  };

  const handleDeleteBundle = async (bundle: BundleDisplayItem) => {
    setErrorMsg('');
    setBundleBusy(true);
    try {
      if (bundle.isDefaultVirtual) {
        const defaults = DEFAULT_SHOPPING_BUNDLES_BY_KIND[space.kind] || [];
        const idx = Number(bundle.id.replace('default_bundle_', ''));
        const filtered = defaults.filter((_, i) => i !== idx);
        await seedShoppingBundles({
          spaceId: space.id,
          createdBy: currentUid,
          bundles: filtered,
        });
      } else {
        await deleteShoppingBundle(space.id, bundle.id);
      }
      if (
        bundleBuilderMode?.mode === 'edit' &&
        bundleBuilderMode.bundle.id === bundle.id
      ) {
        setBundleBuilderMode(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nella rimozione della lista.');
    } finally {
      setBundleBusy(false);
    }
  };

  const handleApplyBundle = async (bundle: BundleDisplayItem) => {
    const missingItems = bundle.items.filter(
      (entry) => !pendingNamesLower.has(entry.name.trim().toLowerCase()),
    );
    if (missingItems.length === 0) return;
    setErrorMsg('');
    setApplyingBundleId(bundle.id);
    try {
      await applyShoppingBundle({
        spaceId: space.id,
        addedBy: currentUid,
        actorName,
        bundleName: bundle.name,
        items: missingItems,
      });
      setMobileTab('list');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore nell’applicazione della lista.');
    } finally {
      setApplyingBundleId(null);
    }
  };

  // Determine which catalog panel is active across mobile and desktop
  const showRapidiContent = catalogTab === 'rapidi';
  const showBundlesContent = catalogTab === 'bundles';

  return (
    <div className="space-y-4">
      {/* Mobile Section Segmented Switcher */}
      <div className="lg:hidden grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-2xl">
        <button
          type="button"
          onClick={() => setMobileTab('list')}
          className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
            mobileTab === 'list'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ListChecks className="w-4 h-4 shrink-0" />
          <span>Lista{pendingItems.length > 0 ? ` (${pendingItems.length})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileTab('rapidi');
            setCatalogTab('rapidi');
          }}
          className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
            mobileTab === 'rapidi'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Zap className="w-4 h-4 shrink-0" />
          <span>Rapidi ({effectivePresets.length})</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileTab('bundles');
            setCatalogTab('bundles');
          }}
          className={`min-h-[42px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
            mobileTab === 'bundles'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>Pronte ({effectiveBundles.length})</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label="Chiudi avviso"
            className="text-rose-500 hover:text-rose-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Responsive 12-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* LEFT COLUMN (lg:col-span-7): Quick Add + Active Shopping List */}
        <div
          className={`lg:col-span-7 space-y-5 ${
            mobileTab === 'list' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Summary & Quick-Add Card */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                  Lista della spesa
                </h1>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  <span>{pendingItems.length} da comprare</span>
                  <span aria-hidden="true"> · </span>
                  <span>{checkedItems.length} nel carrello</span>
                  {estimatedTotalAllCents > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono font-semibold text-slate-700">
                        Stimato {formatCents(estimatedTotalAllCents)}
                      </span>
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {pendingItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openCreateBundle(true)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-4 h-4 text-slate-500" />
                    <span>Salva come lista</span>
                  </button>
                )}
                {checkedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onConvertToExpense(
                        checkedItems.map((i) => i.name),
                        estimatedCheckedCents,
                      )
                    }
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Receipt className="w-4 h-4" />
                    <span>
                      Trasforma in spesa ({checkedItems.length}
                      {estimatedCheckedCents > 0 ? ` · ~${formatCents(estimatedCheckedCents)}` : ''})
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Streamlined Quick-Add Form */}
            <form onSubmit={handleAdd} className="space-y-2.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDetails((prev) => !prev)}
                  title="Dettagli: tipologia, quantità e salva nei rapidi"
                  aria-label="Scegli tipologia articolo e dettagli"
                  className={`min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    SHOPPING_ITEM_TYPE_MAP[itemType].bgClass
                  } ${SHOPPING_ITEM_TYPE_MAP[itemType].textClass} border-slate-200`}
                >
                  <ShoppingItemTypeIcon type={itemType} className="w-5 h-5" />
                </button>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX}
                  value={name}
                  onChange={(e) => handleManualNameChange(e.target.value)}
                  placeholder="Scrivi articolo (es. Parmigiano, Pane, Latte...)"
                  className="flex-1 min-w-0 min-h-[48px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={submitting || !name.trim()}
                  aria-label="Aggiungi alla lista"
                  className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800 disabled:opacity-45 transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-5 h-5" />
                  <span className="hidden sm:inline text-sm">Aggiungi</span>
                </button>
              </div>

              {(showAddDetails || name.trim().length > 0) && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      placeholder="Quantità (es. 200g, 1L)"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="Prezzo stimato € (es. 2,50)"
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono tabular-nums text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <ItemTypePicker
                    value={itemType}
                    onChange={(t) => {
                      setItemType(t);
                      setTypeManuallyPicked(true);
                    }}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setAlsoSaveAsPreset((p) => !p)}
                      aria-pressed={alsoSaveAsPreset}
                      className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        alsoSaveAsPreset
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Salva anche nei rapidi</span>
                    </button>
                  </div>
                </div>
              )}
            </form>
          </section>

          {/* Active Checklist Card */}
          <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
            {items.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                  <ShoppingBag className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-900">La lista è vuota</p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Aggiungi articoli qui sopra, usa i rapidi o applica una lista pre-assemblata in
                  un tocco.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={seedingSample}
                    onClick={handleLoadSampleItems}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {seedingSample ? 'Caricamento...' : 'Carica 10 articoli di esempio'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTab('bundles');
                      setCatalogTab('bundles');
                    }}
                    className="lg:hidden min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Layers className="w-4 h-4" />
                    <span>Scegli lista pronta</span>
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 tabular-nums">
                    Da comprare ({pendingItems.length})
                  </span>
                  {pendingItems.length === 0 && (
                    <button
                      type="button"
                      disabled={seedingSample}
                      onClick={handleLoadSampleItems}
                      className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{seedingSample ? 'Caricamento...' : 'Carica 10 articoli esempio'}</span>
                    </button>
                  )}
                </div>

                {pendingItems.length === 0 ? (
                  <div className="py-8 px-6 text-center text-xs text-slate-500">
                    Tutto preso! Trasforma gli articoli nel carrello in una spesa o aggiungine di
                    nuovi.
                  </div>
                ) : (
                  pendingItems.map((item) => {
                    const adderName =
                      item.addedBy === currentUid
                        ? 'Tu'
                        : space.members[item.addedBy]?.displayName.split(' ')[0] || 'Membro';
                    const resolvedType = item.itemType ?? detectShoppingItemType(item.name);
                    const typeMeta = SHOPPING_ITEM_TYPE_MAP[resolvedType];
                    const isEditing = editingItemId === item.id;

                    if (isEditing) {
                      return (
                        <div
                          key={item.id}
                          className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 space-y-2.5"
                        >
                          <div className="grid grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX}
                              value={editItemName}
                              onChange={(e) => setEditItemName(e.target.value)}
                              className="col-span-6 sm:col-span-5 min-h-[40px] px-3 rounded-xl border border-blue-600 bg-white text-sm text-slate-900 focus:outline-none"
                            />
                            <input
                              type="text"
                              maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX}
                              value={editItemQty}
                              onChange={(e) => setEditItemQty(e.target.value)}
                              placeholder="Qtà"
                              className="col-span-3 min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editItemPrice}
                              onChange={(e) => setEditItemPrice(e.target.value)}
                              placeholder="€"
                              className="col-span-3 sm:col-span-2 min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-900 focus:outline-none"
                            />
                            <div className="col-span-12 sm:col-span-2 flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSaveEditItem(item)}
                                aria-label="Salva articolo"
                                className="min-h-[40px] min-w-[40px] rounded-xl bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-700 cursor-pointer"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingItemId(null)}
                                aria-label="Annulla"
                                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <ItemTypePicker value={editItemType} onChange={setEditItemType} />
                        </div>
                      );
                    }

                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-4 sm:px-5 min-h-[60px] border-b border-slate-100 last:border-b-0 hover:bg-slate-50/70 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggle(item)}
                          className="flex-1 min-w-0 flex items-center gap-3 py-2.5 text-left cursor-pointer"
                        >
                          <span className="w-6 h-6 rounded-lg border-2 border-slate-300 flex items-center justify-center shrink-0 bg-white" />
                          <span
                            className={`w-8 h-8 rounded-xl ${typeMeta.bgClass} ${typeMeta.textClass} flex items-center justify-center shrink-0`}
                          >
                            <ShoppingItemTypeIcon type={resolvedType} className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {item.name}
                            </p>
                            <p className="text-xs text-slate-400 mt-0.5 truncate">
                              {typeMeta.label}
                              {item.quantity ? ` · ${item.quantity}` : ''}
                              {' · '}
                              {adderName}
                            </p>
                          </div>
                          {(item.priceCents ?? 0) > 0 && (
                            <span className="text-xs font-mono font-semibold tabular-nums text-slate-700 shrink-0 pl-2">
                              {formatCents(item.priceCents!)}
                            </span>
                          )}
                        </button>
                        <div className="flex items-center shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditItem(item)}
                            aria-label={`Modifica ${item.name}`}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            aria-label={`Elimina ${item.name}`}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}

                {checkedItems.length > 0 && (
                  <>
                    <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-y border-slate-100 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500 tabular-nums">
                        Nel carrello ({checkedItems.length}
                        {estimatedCheckedCents > 0
                          ? ` · ~${formatCents(estimatedCheckedCents)}`
                          : ''}
                        )
                      </span>
                      <button
                        type="button"
                        onClick={handleClearChecked}
                        className="text-xs font-semibold text-slate-600 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        Svuota completati
                      </button>
                    </div>
                    {checkedItems.map((item) => {
                      const resolvedType = item.itemType ?? detectShoppingItemType(item.name);
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-4 sm:px-5 min-h-[54px] border-b border-slate-100 last:border-b-0 bg-slate-50/40"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggle(item)}
                            className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left cursor-pointer"
                          >
                            <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <Check className="w-4 h-4" />
                            </span>
                            <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                              <ShoppingItemTypeIcon type={resolvedType} className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-slate-400 line-through truncate">
                                {item.name}
                              </p>
                              {item.quantity && (
                                <p className="text-xs text-slate-400">{item.quantity}</p>
                              )}
                            </div>
                            {(item.priceCents ?? 0) > 0 && (
                              <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                                {formatCents(item.priceCents!)}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            aria-label={`Elimina ${item.name}`}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (lg:col-span-5): Rapidi + Liste Pre-Assemblate */}
        <aside
          className={`lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 ${
            mobileTab === 'rapidi' || mobileTab === 'bundles' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Desktop Segmented Switcher */}
          <div className="hidden lg:grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setCatalogTab('rapidi');
                setMobileTab('rapidi');
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                catalogTab === 'rapidi'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>Articoli rapidi ({effectivePresets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCatalogTab('bundles');
                setMobileTab('bundles');
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                catalogTab === 'bundles'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Pre-assemblate ({effectiveBundles.length})</span>
            </button>
          </div>

          {/* PANEL 1: ARTICOLI RAPIDI */}
          {showRapidiContent && !showBundlesContent && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Articoli rapidi</h2>
                  <p className="text-xs text-slate-500">
                    Tocca per aggiungere subito alla lista
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewPresetForm((prev) => !prev);
                      setManagingPresets(false);
                    }}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      showNewPresetForm
                        ? 'bg-slate-900 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nuovo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManagingPresets((prev) => !prev);
                      setShowNewPresetForm(false);
                      setEditingPresetId(null);
                    }}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      managingPresets
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{managingPresets ? 'Fine' : 'Modifica'}</span>
                  </button>
                </div>
              </div>

              {/* Dedicated Quick Form to Add a New Rapid Preset */}
              {showNewPresetForm && (
                <form
                  onSubmit={handleAddPreset}
                  className="p-3.5 rounded-2xl border border-blue-200 bg-blue-50/40 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-900">
                      Nuovo articolo nei rapidi
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowNewPresetForm(false)}
                      aria-label="Chiudi"
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      required
                      maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX}
                      value={newPresetName}
                      onChange={(e) => handleNewPresetNameChange(e.target.value)}
                      placeholder="Nome (es. Mozzarella, Salmone)"
                      className="col-span-12 sm:col-span-6 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <input
                      type="text"
                      maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX}
                      value={newPresetQty}
                      onChange={(e) => setNewPresetQty(e.target.value)}
                      placeholder="Qtà (200g)"
                      className="col-span-6 sm:col-span-3 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newPresetPrice}
                      onChange={(e) => setNewPresetPrice(e.target.value)}
                      placeholder="Prezzo €"
                      className="col-span-6 sm:col-span-3 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <ItemTypePicker
                    value={newPresetType}
                    onChange={(t) => {
                      setNewPresetType(t);
                      setNewPresetTypeLocked(true);
                    }}
                  />
                  <button
                    type="submit"
                    disabled={presetBusy || !newPresetName.trim()}
                    className="w-full min-h-[40px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    {presetBusy ? 'Salvataggio...' : 'Salva nei rapidi'}
                  </button>
                </form>
              )}

              {/* Presets Display vs Manage Mode */}
              {!managingPresets ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {effectivePresets.map((preset) => {
                    const alreadyInList = pendingNamesLower.has(preset.name.trim().toLowerCase());
                    const typeMeta = SHOPPING_ITEM_TYPE_MAP[preset.itemType];
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleOneTapPreset(preset)}
                        className={`min-h-[50px] px-3 py-2 rounded-2xl border text-left flex items-center gap-2.5 transition-all cursor-pointer active:scale-[0.98] ${
                          alreadyInList
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            alreadyInList
                              ? 'bg-emerald-600 text-white'
                              : `${typeMeta.bgClass} ${typeMeta.textClass}`
                          }`}
                        >
                          {alreadyInList ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <ShoppingItemTypeIcon type={preset.itemType} className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{preset.name}</p>
                          {(preset.quantity || preset.priceCents > 0) && (
                            <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                              {preset.quantity ? preset.quantity : ''}
                              {preset.quantity && preset.priceCents > 0 ? ' · ' : ''}
                              {preset.priceCents > 0 ? formatCents(preset.priceCents) : ''}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {presets.length > 0 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={presetBusy}
                        onClick={handleRestoreDefaultPresets}
                        className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Ripristina predefiniti</span>
                      </button>
                    </div>
                  )}

                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden bg-white">
                    {effectivePresets.map((preset) => {
                      const isEditing = editingPresetId === preset.id;
                      const typeMeta = SHOPPING_ITEM_TYPE_MAP[preset.itemType];

                      return (
                        <div key={preset.id} className="px-3.5 py-2.5 bg-white">
                          {isEditing ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-12 gap-2 items-center">
                                <input
                                  type="text"
                                  maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX}
                                  value={editPresetName}
                                  onChange={(e) => setEditPresetName(e.target.value)}
                                  placeholder="Nome"
                                  className="col-span-6 min-h-[40px] px-2.5 rounded-lg border border-blue-600 text-xs text-slate-900 focus:outline-none"
                                />
                                <input
                                  type="text"
                                  maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX}
                                  value={editPresetQty}
                                  onChange={(e) => setEditPresetQty(e.target.value)}
                                  placeholder="Qtà"
                                  className="col-span-3 min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none"
                                />
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={editPresetPrice}
                                  onChange={(e) => setEditPresetPrice(e.target.value)}
                                  placeholder="€"
                                  className="col-span-3 min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs font-mono tabular-nums text-slate-900 focus:outline-none"
                                />
                              </div>
                              <ItemTypePicker
                                value={editPresetType}
                                onChange={setEditPresetType}
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={presetBusy}
                                  onClick={() => handleSaveEditPreset(preset)}
                                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 hover:bg-emerald-700 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Salva</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingPresetId(null)}
                                  className="min-h-[36px] px-3 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                                >
                                  Annulla
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex items-center gap-2.5">
                                <span
                                  className={`w-8 h-8 rounded-xl ${typeMeta.bgClass} ${typeMeta.textClass} flex items-center justify-center shrink-0`}
                                >
                                  <ShoppingItemTypeIcon
                                    type={preset.itemType}
                                    className="w-4 h-4"
                                  />
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-900 truncate">
                                    {preset.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                                    {typeMeta.label}
                                    {preset.quantity ? ` · ${preset.quantity}` : ''}
                                    {preset.priceCents > 0
                                      ? ` · ${formatCents(preset.priceCents)}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={presetBusy}
                                  onClick={() => handleStartEditPreset(preset)}
                                  aria-label={`Modifica ${preset.name}`}
                                  className="min-h-[36px] min-w-[36px] rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={presetBusy}
                                  onClick={() => handleDeletePreset(preset)}
                                  aria-label={`Rimuovi ${preset.name}`}
                                  className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PANEL 2: LISTE PRE-ASSEMBLATE */}
          {showBundlesContent && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Liste pre-assemblate</h2>
                  <p className="text-xs text-slate-500">
                    Kit riutilizzabili da caricare in un tocco
                  </p>
                </div>
                {!bundleBuilderMode && (
                  <button
                    type="button"
                    onClick={() => openCreateBundle(false)}
                    className="min-h-[36px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Crea lista</span>
                  </button>
                )}
              </div>

              {/* Bundle Builder / Editor Form */}
              {bundleBuilderMode && (
                <form
                  onSubmit={handleSaveBundle}
                  className="p-4 rounded-2xl border border-slate-300 bg-slate-50/70 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-900">
                      {bundleBuilderMode.mode === 'create'
                        ? 'Nuova lista pre-assemblata'
                        : 'Modifica lista pre-assemblata'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setBundleBuilderMode(null)}
                      aria-label="Annulla"
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={VALIDATION_LIMITS.SPACE_NAME_MAX}
                    value={bundleNameDraft}
                    onChange={(e) => setBundleNameDraft(e.target.value)}
                    placeholder="Nome lista (es. Grigliata, Spesa weekend...)"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />

                  {/* Quick Import Helpers */}
                  <div className="flex flex-wrap gap-1.5">
                    {pendingItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleImportToBundle('current')}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        + Importa da lista attuale ({pendingItems.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleImportToBundle('rapidi')}
                      className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      + Importa articoli rapidi
                    </button>
                  </div>

                  {/* Add Item Inside Bundle */}
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="grid grid-cols-12 gap-1.5">
                      <input
                        type="text"
                        maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX}
                        value={bundleItemName}
                        onChange={(e) => handleBundleItemNameChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddDraftItemToBundle();
                          }
                        }}
                        placeholder="Articolo da aggiungere"
                        className="col-span-6 min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                      <input
                        type="text"
                        maxLength={VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX}
                        value={bundleItemQty}
                        onChange={(e) => setBundleItemQty(e.target.value)}
                        placeholder="Qtà"
                        className="col-span-3 min-h-[38px] px-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={bundleItemPrice}
                        onChange={(e) => setBundleItemPrice(e.target.value)}
                        placeholder="€"
                        className="col-span-3 min-h-[38px] px-2 rounded-lg border border-slate-200 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <ItemTypePicker
                      value={bundleItemType}
                      onChange={(t) => {
                        setBundleItemType(t);
                        setBundleItemTypeLocked(true);
                      }}
                    />
                    <button
                      type="button"
                      disabled={!bundleItemName.trim()}
                      onClick={handleAddDraftItemToBundle}
                      className="w-full min-h-[36px] rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      + Aggiungi articolo alla lista pronta
                    </button>
                  </div>

                  {/* Draft Bundle Items */}
                  {bundleItemsDraft.length > 0 && (
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {bundleItemsDraft.map((item, idx) => {
                        const typeMeta = SHOPPING_ITEM_TYPE_MAP[item.itemType];
                        return (
                          <div
                            key={`${item.name}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-lg ${typeMeta.bgClass} ${typeMeta.textClass} flex items-center justify-center shrink-0`}
                              >
                                <ShoppingItemTypeIcon type={item.itemType} className="w-3.5 h-3.5" />
                              </span>
                              <span className="text-xs font-medium text-slate-800 truncate">
                                {item.name}
                              </span>
                              {(item.quantity || item.priceCents > 0) && (
                                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                                  {item.quantity}
                                  {item.quantity && item.priceCents > 0 ? ' · ' : ''}
                                  {item.priceCents > 0 ? formatCents(item.priceCents) : ''}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setBundleItemsDraft((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Rimuovi ${item.name}`}
                              className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={
                        bundleBusy || !bundleNameDraft.trim() || bundleItemsDraft.length === 0
                      }
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-45 transition-colors cursor-pointer"
                    >
                      {bundleBusy
                        ? 'Salvataggio...'
                        : `Salva lista (${bundleItemsDraft.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBundleBuilderMode(null)}
                      className="min-h-[42px] px-4 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      Annulla
                    </button>
                  </div>
                </form>
              )}

              {/* Saved / Starter Bundles List */}
              <div className="space-y-3">
                {effectiveBundles.map((bundle) => {
                  const totalBundleCents = bundle.items.reduce(
                    (acc, it) => acc + Math.max(0, it.priceCents ?? 0),
                    0,
                  );
                  const missingCount = bundle.items.filter(
                    (it) => !pendingNamesLower.has(it.name.trim().toLowerCase()),
                  ).length;
                  const isApplying = applyingBundleId === bundle.id;
                  const previewItems = bundle.items.slice(0, 4);
                  const remainingCount = Math.max(0, bundle.items.length - previewItems.length);

                  return (
                    <div
                      key={bundle.id}
                      className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-slate-50/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            {bundle.name}
                          </h3>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            {bundle.items.length}{' '}
                            {bundle.items.length === 1 ? 'articolo' : 'articoli'}
                            {totalBundleCents > 0 ? ` · ~${formatCents(totalBundleCents)}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={bundleBusy}
                            onClick={() => openEditBundle(bundle)}
                            aria-label={`Modifica ${bundle.name}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={bundleBusy}
                            onClick={() => handleDeleteBundle(bundle)}
                            aria-label={`Elimina ${bundle.name}`}
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                        {previewItems.map((it, idx) => (
                          <span
                            key={`${it.name}-${idx}`}
                            className="inline-flex items-center gap-1"
                          >
                            <ShoppingItemTypeIcon
                              type={it.itemType}
                              className={`w-3.5 h-3.5 ${SHOPPING_ITEM_TYPE_MAP[it.itemType].textClass}`}
                            />
                            <span>{it.name}</span>
                            {idx < previewItems.length - 1 && (
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                            )}
                          </span>
                        ))}
                        {remainingCount > 0 && (
                          <span className="text-slate-400">+{remainingCount} altri</span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isApplying || missingCount === 0}
                        onClick={() => handleApplyBundle(bundle)}
                        className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          missingCount === 0
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                            : 'bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50'
                        }`}
                      >
                        {missingCount === 0 ? (
                          <>
                            <Check className="w-4 h-4" />
                            <span>Tutti gli articoli sono già in lista</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4" />
                            <span>
                              {isApplying
                                ? 'Aggiunta in corso...'
                                : `Aggiungi alla lista (+${missingCount})`}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
