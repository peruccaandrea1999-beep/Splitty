import type { LucideIcon } from 'lucide-react';
import {
  Coffee,
  Crown,
  Flame,
  Heart,
  Home,
  Leaf,
  Music,
  Pizza,
  Plane,
  Smile,
  Sparkles,
  Sun,
} from 'lucide-react';
import { VALIDATION_LIMITS } from '../types/domain';

export interface AvatarPreset {
  id: string;
  token: string;
  label: string;
  bgClass: string;
  Icon: LucideIcon;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'smile',
    token: 'avatar:smile',
    label: 'Sorridente',
    bgClass: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
    Icon: Smile,
  },
  {
    id: 'sun',
    token: 'avatar:sun',
    label: 'Solare',
    bgClass: 'bg-gradient-to-br from-amber-400 to-orange-500 text-white',
    Icon: Sun,
  },
  {
    id: 'plane',
    token: 'avatar:plane',
    label: 'Viaggiatore',
    bgClass: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white',
    Icon: Plane,
  },
  {
    id: 'pizza',
    token: 'avatar:pizza',
    label: 'Buongustaio',
    bgClass: 'bg-gradient-to-br from-rose-500 to-red-600 text-white',
    Icon: Pizza,
  },
  {
    id: 'coffee',
    token: 'avatar:coffee',
    label: 'Caffè',
    bgClass: 'bg-gradient-to-br from-amber-700 to-stone-800 text-amber-100',
    Icon: Coffee,
  },
  {
    id: 'home',
    token: 'avatar:home',
    label: 'Casa',
    bgClass: 'bg-gradient-to-br from-slate-700 to-slate-900 text-white',
    Icon: Home,
  },
  {
    id: 'heart',
    token: 'avatar:heart',
    label: 'Cuore',
    bgClass: 'bg-gradient-to-br from-pink-500 to-rose-600 text-white',
    Icon: Heart,
  },
  {
    id: 'leaf',
    token: 'avatar:leaf',
    label: 'Green',
    bgClass: 'bg-gradient-to-br from-lime-500 to-emerald-600 text-white',
    Icon: Leaf,
  },
  {
    id: 'music',
    token: 'avatar:music',
    label: 'Musica',
    bgClass: 'bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white',
    Icon: Music,
  },
  {
    id: 'sparkles',
    token: 'avatar:sparkles',
    label: 'Sparkle',
    bgClass: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white',
    Icon: Sparkles,
  },
  {
    id: 'flame',
    token: 'avatar:flame',
    label: 'Energia',
    bgClass: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white',
    Icon: Flame,
  },
  {
    id: 'crown',
    token: 'avatar:crown',
    label: 'VIP',
    bgClass: 'bg-gradient-to-br from-yellow-400 to-amber-600 text-slate-950',
    Icon: Crown,
  },
];

export const WHATSAPP_STATUS_SUGGESTIONS = [
  'Disponibile',
  'Al supermercato',
  'In vacanza',
  'A cena fuori',
  'Sempre in pari',
  'Occupato',
];

export function getAvatarPreset(photoURL?: string): AvatarPreset | null {
  if (!photoURL || !photoURL.startsWith('avatar:')) return null;
  return AVATAR_PRESETS.find((p) => p.token === photoURL) ?? null;
}

/**
 * Ritaglia al centro in formato quadrato e comprime qualsiasi immagine scelta
 * dal dispositivo in un avatar compatto compatibile con Firestore (<= 7500 caratteri).
 */
export async function compressAvatarFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seleziona un file immagine valido (JPG, PNG o WebP).');
  }

  const maxChars = Math.min(7500, VALIDATION_LIMITS.PHOTO_URL_MAX - 100);
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Impossibile leggere l'immagine selezionata."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, Math.floor((srcW - side) / 2));
    const sy = Math.max(0, Math.floor((srcH - side) / 2));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Il browser non supporta il ridimensionamento immagine.');
    }

    const attempts: Array<{ size: number; mime: string; quality: number }> = [
      { size: 96, mime: 'image/webp', quality: 0.8 },
      { size: 96, mime: 'image/webp', quality: 0.64 },
      { size: 84, mime: 'image/webp', quality: 0.52 },
      { size: 96, mime: 'image/jpeg', quality: 0.72 },
      { size: 80, mime: 'image/jpeg', quality: 0.56 },
      { size: 68, mime: 'image/jpeg', quality: 0.48 },
    ];

    for (const attempt of attempts) {
      canvas.width = attempt.size;
      canvas.height = attempt.size;
      ctx.clearRect(0, 0, attempt.size, attempt.size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, attempt.size, attempt.size);
      const dataUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      if (dataUrl.length <= maxChars) {
        return dataUrl;
      }
    }

    throw new Error("Immagine troppo complessa: scegline una più leggera o un avatar.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
