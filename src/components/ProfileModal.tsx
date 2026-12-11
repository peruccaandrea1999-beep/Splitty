import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Camera,
  Check,
  ImagePlus,
  Link2,
  Mail,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { updateUserProfileAndSyncSpaces } from '../services/firestoreService';
import { VALIDATION_LIMITS, type Space, type UserProfile } from '../types/domain';
import {
  AVATAR_PRESETS,
  compressAvatarFileToDataUrl,
  WHATSAPP_STATUS_SUGGESTIONS,
} from '../utils/avatarPresets';
import { Avatar } from './Avatar';

interface ProfileModalProps {
  isOpen: boolean;
  user: User;
  userProfile: UserProfile | null;
  spaces: Space[];
  onClose: () => void;
}

export function ProfileModal({
  isOpen,
  user,
  userProfile,
  spaces,
  onClose,
}: ProfileModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialName =
    userProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Utente';
  const initialPhoto = userProfile ? userProfile.photoURL : user.photoURL || '';
  const initialStatus = userProfile?.statusText ?? 'Disponibile';

  const [displayName, setDisplayName] = useState(initialName);
  const [photoURL, setPhotoURL] = useState(initialPhoto);
  const [statusText, setStatusText] = useState(initialStatus);
  const [showPhotoPicker, setShowPhotoPicker] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [processingImage, setProcessingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const nextName =
      userProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Utente';
    const nextPhoto = userProfile ? userProfile.photoURL : user.photoURL || '';
    const nextStatus = userProfile?.statusText ?? 'Disponibile';

    setDisplayName(nextName);
    setPhotoURL(nextPhoto);
    setStatusText(nextStatus);
    setShowPhotoPicker(false);
    setShowUrlInput(false);
    setCustomUrlInput(nextPhoto.startsWith('http') ? nextPhoto : '');
    setErrorMsg('');
    setSavedToast(false);
  }, [isOpen, userProfile, user]);

  if (!isOpen) return null;

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setProcessingImage(true);
    try {
      const compressed = await compressAvatarFileToDataUrl(file);
      setPhotoURL(compressed);
      setShowUrlInput(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Errore durante l'elaborazione della foto.");
    } finally {
      setProcessingImage(false);
    }
  };

  const handleApplyUrl = () => {
    const trimmed = customUrlInput.trim();
    if (!trimmed) {
      setPhotoURL('');
      setShowUrlInput(false);
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setErrorMsg("Inserisci un indirizzo immagine valido che inizi con https://");
      return;
    }
    if (trimmed.length > VALIDATION_LIMITS.PHOTO_URL_MAX) {
      setErrorMsg('Link immagine troppo lungo.');
      return;
    }
    setErrorMsg('');
    setPhotoURL(trimmed);
    setShowUrlInput(false);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      await updateUserProfileAndSyncSpaces({
        uid: user.uid,
        displayName,
        photoURL,
        statusText,
        spaces,
        authUser: user,
      });
      setSavedToast(true);
      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossibile aggiornare il profilo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Profilo utente"
    >
      <div className="w-full sm:max-w-lg bg-[#F6F7F9] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col">
        {/* WhatsApp-style Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-lg font-bold tracking-tight font-display">Profilo</h2>
            <p className="text-xs text-slate-300">
              Aggiorna foto, nome e stato in tutti i tuoi gruppi
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi profilo"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-300 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="overflow-y-auto flex-1">
          {/* Avatar Hero Section (WhatsApp-style centered photo + camera button) */}
          <div className="bg-white px-5 py-6 border-b border-slate-200 flex flex-col items-center">
            <div className="relative">
              <Avatar name={displayName || 'Utente'} photoURL={photoURL} size="2xl" />
              <button
                type="button"
                onClick={() => setShowPhotoPicker((prev) => !prev)}
                aria-label="Cambia immagine profilo"
                className="absolute bottom-0 right-0 w-10 h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg ring-4 ring-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <Camera className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowPhotoPicker((prev) => !prev)}
              className="mt-3 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              {showPhotoPicker ? 'Nascondi opzioni foto' : 'Cambia foto o scegli un avatar'}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelected}
              className="hidden"
            />

            {showPhotoPicker && (
              <div className="w-full mt-4 pt-4 border-t border-slate-100 space-y-4">
                {/* Action Row: Upload Photo / URL / Google / Clear */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={processingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>{processingImage ? 'Ottimizzazione...' : 'Carica foto'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowUrlInput((prev) => !prev)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>Link URL</span>
                  </button>

                  {user.photoURL && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoURL(user.photoURL || '');
                        setShowUrlInput(false);
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Foto Google</span>
                    </button>
                  )}

                  {photoURL && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoURL('');
                        setShowUrlInput(false);
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Solo iniziali</span>
                    </button>
                  )}
                </div>

                {showUrlInput && (
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={customUrlInput}
                      onChange={(e) => setCustomUrlInput(e.target.value)}
                      placeholder="https://esempio.it/mia-foto.jpg"
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={handleApplyUrl}
                      className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Applica
                    </button>
                  </div>
                )}

                {/* Preset Avatars Grid */}
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 mb-2 text-center">
                    Oppure scegli un avatar Splitty
                  </p>
                  <div className="grid grid-cols-6 gap-2 justify-items-center">
                    {AVATAR_PRESETS.map((preset) => {
                      const selected = photoURL === preset.token;
                      const PresetIcon = preset.Icon;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.label}
                          aria-label={preset.label}
                          onClick={() => {
                            setPhotoURL(preset.token);
                            setShowUrlInput(false);
                          }}
                          className={`w-11 h-11 rounded-full ${preset.bgClass} flex items-center justify-center transition-transform cursor-pointer ${
                            selected
                              ? 'ring-2 ring-offset-2 ring-slate-900 scale-105'
                              : 'opacity-90 hover:opacity-100 hover:scale-105'
                          }`}
                        >
                          <PresetIcon className="w-5 h-5" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="mx-5 mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* WhatsApp-Style Editable Fields */}
          <div className="p-4 sm:p-5 space-y-3">
            {/* Field 1: Display Name */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-display-name"
                  className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Il tuo nome</span>
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {displayName.length}/{VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                </span>
              </div>
              <input
                id="profile-display-name"
                type="text"
                required
                maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Come vuoi farti vedere nei gruppi?"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50/50 text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
              <p className="text-[11px] text-slate-500 leading-snug">
                Questo nome sarà visibile ai partecipanti di tutti i tuoi spazi, nei saldi e nella
                lista spesa.
              </p>
            </div>

            {/* Field 2: WhatsApp-style Info / Status */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-status-text"
                  className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Info e stato</span>
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {statusText.length}/{VALIDATION_LIMITS.STATUS_TEXT_MAX}
                </span>
              </div>
              <input
                id="profile-status-text"
                type="text"
                maxLength={VALIDATION_LIMITS.STATUS_TEXT_MAX}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Es. Disponibile, In vacanza..."
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50/50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {WHATSAPP_STATUS_SUGGESTIONS.map((suggestion) => {
                  const active = statusText.trim() === suggestion;
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setStatusText(suggestion)}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      {suggestion}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Field 3: Account Email (Read-only info row like WhatsApp phone) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500">Account collegato</p>
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {userProfile?.email || user.email}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verificata</span>
              </span>
            </div>
          </div>

          {/* Sticky Bottom Actions */}
          <div className="bg-white border-t border-slate-200 px-5 py-3.5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={saving || processingImage}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {savedToast ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Salvato!</span>
                </>
              ) : (
                <span>{saving ? 'Salvataggio...' : 'Salva profilo'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
