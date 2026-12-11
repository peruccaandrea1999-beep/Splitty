import { updateProfile, type User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isSpaceAdmin,
  type Expense,
  type ExpenseCategory,
  type RecurringExpenseRule,
  type RecurringFrequency,
  type RecurringMode,
  type ShoppingBundleItem,
  type ShoppingItem,
  type ShoppingItemType,
  type Space,
  type SpaceActivityAction,
  type SpaceActivityKind,
  type SpaceKind,
  type SpaceMember,
  type SpaceMemberRole,
  type SplitMode,
  type UserProfile,
  VALIDATION_LIMITS,
} from '../types/domain';
import { computeExpenseSharesCents, getTodayDateString } from '../utils/balanceMath';
import { advanceDueDate } from '../utils/recurringSchedule';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function clampText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.slice(0, VALIDATION_LIMITS.ID_MAX);
}

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < VALIDATION_LIMITS.INVITE_CODE_LEN; i += 1) {
    const idx = Math.floor(Math.random() * INVITE_ALPHABET.length);
    code += INVITE_ALPHABET[idx];
  }
  return code;
}

export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  if (!user.emailVerified) {
    return null;
  }
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    const fallbackName = clampText(
      user.displayName || user.email?.split('@')[0] || 'Utente',
      VALIDATION_LIMITS.DISPLAY_NAME_MAX,
    );
    const fallbackPhoto = clampText(user.photoURL || '', VALIDATION_LIMITS.PHOTO_URL_MAX);
    const email = clampText(user.email || `${user.uid}@local.user`, VALIDATION_LIMITS.EMAIL_MAX);

    if (!snap.exists()) {
      const payload = {
        uid: user.uid,
        displayName: fallbackName,
        email,
        photoURL: fallbackPhoto,
        statusText: 'Disponibile',
        activeSpaceId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, payload);
      const created = await getDoc(userRef);
      return created.data() as UserProfile;
    }

    const existing = snap.data() as UserProfile;
    // Non sovrascrivere nome o avatar personalizzati su Splitty con i dati Google Auth
    if (!existing.displayName) {
      await updateDoc(userRef, {
        displayName: fallbackName,
        updatedAt: serverTimestamp(),
      });
    }
    return existing;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfileAndSyncSpaces(params: {
  uid: string;
  displayName: string;
  photoURL: string;
  statusText: string;
  spaces: Space[];
  authUser?: User | null;
}): Promise<void> {
  const { uid, displayName, photoURL, statusText, spaces, authUser } = params;
  const cleanName = clampText(displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) {
    throw new Error('Inserisci un nome visualizzato valido.');
  }
  const cleanStatus = clampText(statusText, VALIDATION_LIMITS.STATUS_TEXT_MAX);
  const cleanPhoto = photoURL.trim();
  if (cleanPhoto.length > VALIDATION_LIMITS.PHOTO_URL_MAX) {
    throw new Error("L'immagine supera il limite consentito. Scegli una foto più leggera.");
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName: cleanName,
      photoURL: cleanPhoto,
      statusText: cleanStatus,
      updatedAt: serverTimestamp(),
    });

    for (const sp of spaces) {
      const currentEntry = sp.members[uid];
      if (!sp.memberIds.includes(uid) || !currentEntry) continue;
      batch.update(doc(db, 'spaces', sp.id), {
        [`members.${uid}`]: {
          displayName: cleanName,
          photoURL: cleanPhoto,
          statusText: cleanStatus,
          ...(currentEntry.role ? { role: currentEntry.role } : {}),
          sharePercent: currentEntry.sharePercent,
          joinedAtMs: currentEntry.joinedAtMs,
        },
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    if (authUser) {
      const authPhotoAllowed =
        cleanPhoto === '' || (cleanPhoto.startsWith('http') && cleanPhoto.length <= 500);
      await updateProfile(authUser, {
        displayName: cleanName,
        ...(authPhotoAllowed ? { photoURL: cleanPhoto || null } : {}),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function setUserActiveSpace(uid: string, spaceId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeSpaceId: clampText(spaceId, VALIDATION_LIMITS.ID_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markSpaceAsRead(
  uid: string,
  spaceId: string,
  seenAtMs: number = Date.now(),
): Promise<void> {
  if (!VALIDATION_LIMITS.ID_REGEX.test(spaceId)) return;
  const path = `users/${uid}`;
  const safeMs = Math.max(1, Math.round(seenAtMs));
  try {
    await updateDoc(doc(db, 'users', uid), {
      [`spaceLastSeenMs.${spaceId}`]: safeMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllSpacesAsRead(
  uid: string,
  spaceIds: string[],
  seenAtMs: number = Date.now(),
): Promise<void> {
  const validIds = spaceIds.filter((id) => VALIDATION_LIMITS.ID_REGEX.test(id)).slice(0, 40);
  if (validIds.length === 0) return;
  const path = `users/${uid}`;
  const safeMs = Math.max(1, Math.round(seenAtMs));
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  for (const id of validIds) {
    patch[`spaceLastSeenMs.${id}`] = safeMs;
  }
  try {
    await updateDoc(doc(db, 'users', uid), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function buildActivityPayload(params: {
  spaceId: string;
  kind: SpaceActivityKind;
  action: SpaceActivityAction;
  title: string;
  amountCents?: number;
  actorUid: string;
  actorName: string;
}) {
  const id = generateId('act');
  const cleanTitle =
    clampText(params.title, VALIDATION_LIMITS.ACTIVITY_TITLE_MAX) || 'Aggiornamento';
  const cleanActor =
    clampText(params.actorName, VALIDATION_LIMITS.DISPLAY_NAME_MAX) || 'Membro';

  const base = {
    id,
    spaceId: params.spaceId,
    kind: params.kind,
    action: params.action,
    title: cleanTitle,
    actorUid: params.actorUid,
    actorName: cleanActor,
    createdAtMs: Math.max(1, Date.now()),
    createdAt: serverTimestamp(),
  };

  if (typeof params.amountCents === 'number' && Number.isFinite(params.amountCents)) {
    return {
      ...base,
      amountCents: Math.max(
        0,
        Math.min(VALIDATION_LIMITS.MAX_AMOUNT_CENTS, Math.round(params.amountCents)),
      ),
    };
  }
  return base;
}

export async function createSpace(params: {
  user: User;
  name: string;
  kind: SpaceKind;
  monthlyBudgetCents: number;
}): Promise<Space> {
  const { user, name, kind, monthlyBudgetCents } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SPACE_NAME_MAX);
  if (!cleanName) {
    throw new Error('Inserisci un nome valido per lo spazio.');
  }

  const spaceId = generateId('spc');
  const inviteCode = generateInviteCode();
  const safeBudget = Math.max(
    0,
    Math.min(VALIDATION_LIMITS.MAX_AMOUNT_CENTS, Math.round(monthlyBudgetCents)),
  );
  const userSnap = await getDoc(doc(db, 'users', user.uid)).catch(() => null);
  const storedProfile = userSnap?.exists() ? (userSnap.data() as UserProfile) : null;

  const displayName = clampText(
    storedProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Utente',
    VALIDATION_LIMITS.DISPLAY_NAME_MAX,
  );
  const photoURL = clampText(
    storedProfile?.photoURL ?? user.photoURL ?? '',
    VALIDATION_LIMITS.PHOTO_URL_MAX,
  );
  const statusText = clampText(
    storedProfile?.statusText || 'Disponibile',
    VALIDATION_LIMITS.STATUS_TEXT_MAX,
  );

  const memberEntry: SpaceMember = {
    displayName,
    photoURL,
    statusText,
    role: 'admin',
    sharePercent: 50,
    joinedAtMs: Date.now(),
  };

  const spacePayload = {
    id: spaceId,
    name: cleanName,
    kind,
    inviteCode,
    ownerId: user.uid,
    createdBy: user.uid,
    monthlyBudgetCents: safeBudget,
    currency: 'EUR' as const,
    memberIds: [user.uid],
    members: {
      [user.uid]: memberEntry,
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const invitePayload = {
    code: inviteCode,
    spaceId,
    spaceName: cleanName,
    spaceKind: kind,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'spaces', spaceId), spacePayload);
    batch.set(doc(db, 'inviteCodes', inviteCode), invitePayload);
    batch.update(doc(db, 'users', user.uid), {
      activeSpaceId: spaceId,
      [`spaceLastSeenMs.${spaceId}`]: Date.now(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const snap = await getDoc(doc(db, 'spaces', spaceId));
    return snap.data() as Space;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `spaces/${spaceId}`);
  }
}

export async function joinSpaceByCode(params: {
  user: User;
  rawCode: string;
}): Promise<string> {
  const { user, rawCode } = params;
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!VALIDATION_LIMITS.INVITE_CODE_REGEX.test(code)) {
    throw new Error('Il codice invito deve avere 6 caratteri alfanumerici.');
  }

  let inviteSnap;
  try {
    inviteSnap = await getDoc(doc(db, 'inviteCodes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `inviteCodes/${code}`);
  }

  if (!inviteSnap.exists()) {
    throw new Error('Codice invito non trovato. Verifica i 6 caratteri con chi ti ha invitato.');
  }

  const inviteData = inviteSnap.data() as { spaceId: string };
  const spaceId = inviteData.spaceId;
  const spaceRef = doc(db, 'spaces', spaceId);

  // If the user is already a member, simply switch activeSpaceId
  const alreadyMemberSnap = await getDoc(spaceRef).catch(() => null);
  if (alreadyMemberSnap && alreadyMemberSnap.exists()) {
    const spaceData = alreadyMemberSnap.data() as Space;
    if (spaceData.memberIds.includes(user.uid)) {
      await setUserActiveSpace(user.uid, spaceId);
      return spaceId;
    }
  }

  const userSnap = await getDoc(doc(db, 'users', user.uid)).catch(() => null);
  const storedProfile = userSnap?.exists() ? (userSnap.data() as UserProfile) : null;

  const displayName = clampText(
    storedProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Utente',
    VALIDATION_LIMITS.DISPLAY_NAME_MAX,
  );
  const photoURL = clampText(
    storedProfile?.photoURL ?? user.photoURL ?? '',
    VALIDATION_LIMITS.PHOTO_URL_MAX,
  );
  const statusText = clampText(
    storedProfile?.statusText || 'Disponibile',
    VALIDATION_LIMITS.STATUS_TEXT_MAX,
  );

  const memberEntry: SpaceMember = {
    displayName,
    photoURL,
    statusText,
    role: 'member',
    sharePercent: 50,
    joinedAtMs: Date.now(),
  };

  try {
    const batch = writeBatch(db);
    batch.update(spaceRef, {
      memberIds: arrayUnion(user.uid),
      [`members.${user.uid}`]: memberEntry,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', user.uid), {
      activeSpaceId: spaceId,
      [`spaceLastSeenMs.${spaceId}`]: Date.now(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    // Log join activity now that user is a verified space member
    const activity = buildActivityPayload({
      spaceId,
      kind: 'member',
      action: 'joined',
      title: `${displayName} è entrato nel gruppo`,
      actorUid: user.uid,
      actorName: displayName,
    });
    await setDoc(doc(db, 'spaces', spaceId, 'activities', activity.id), activity).catch(() => {});

    return spaceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spaces/${spaceId}`);
  }
}

export async function updateSpaceSettings(params: {
  spaceId: string;
  name: string;
  kind: SpaceKind;
  monthlyBudgetCents: number;
  members: Record<string, SpaceMember>;
  actorUid?: string;
  actorName?: string;
}): Promise<void> {
  const { spaceId, name, kind, monthlyBudgetCents, members, actorUid, actorName } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SPACE_NAME_MAX);
  if (!cleanName) {
    throw new Error('Il nome dello spazio non può essere vuoto.');
  }
  const safeBudget = Math.max(
    0,
    Math.min(VALIDATION_LIMITS.MAX_AMOUNT_CENTS, Math.round(monthlyBudgetCents)),
  );

  const sanitizedMembers: Record<string, SpaceMember> = {};
  for (const [uid, entry] of Object.entries(members)) {
    sanitizedMembers[uid] = {
      displayName: clampText(entry.displayName || 'Membro', VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      photoURL: clampText(entry.photoURL || '', VALIDATION_LIMITS.PHOTO_URL_MAX),
      statusText: clampText(entry.statusText || '', VALIDATION_LIMITS.STATUS_TEXT_MAX),
      ...(entry.role ? { role: entry.role } : {}),
      sharePercent: Math.max(0, Math.min(100, Math.round(entry.sharePercent * 100) / 100)),
      joinedAtMs: entry.joinedAtMs > 0 ? Math.round(entry.joinedAtMs) : Date.now(),
    };
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', spaceId), {
      name: cleanName,
      kind,
      monthlyBudgetCents: safeBudget,
      members: sanitizedMembers,
      updatedAt: serverTimestamp(),
    });
    if (actorUid) {
      const activity = buildActivityPayload({
        spaceId,
        kind: 'settings',
        action: 'updated',
        title: `Impostazioni aggiornate per ${cleanName}`,
        actorUid,
        actorName: actorName || sanitizedMembers[actorUid]?.displayName || 'Membro',
      });
      batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spaces/${spaceId}`);
  }
}

export async function leaveSpace(params: { space: Space; uid: string }): Promise<void> {
  const { space, uid } = params;
  if (space.ownerId === uid) {
    throw new Error('Chi ha creato lo spazio non può abbandonarlo finché è proprietario.');
  }
  const nextMemberIds = space.memberIds.filter((id) => id !== uid);
  const nextMembers: Record<string, SpaceMember> = {};
  for (const [key, val] of Object.entries(space.members)) {
    if (key !== uid) {
      nextMembers[key] = val;
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', space.id), {
      memberIds: nextMemberIds,
      members: nextMembers,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid), {
      activeSpaceId: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spaces/${space.id}`);
  }
}

export async function updateSpaceMemberRole(params: {
  space: Space;
  actorUid: string;
  targetUid: string;
  nextRole: SpaceMemberRole;
}): Promise<void> {
  const { space, actorUid, targetUid, nextRole } = params;
  if (!isSpaceAdmin(space, actorUid)) {
    throw new Error('Solo un Admin può modificare i ruoli dei partecipanti.');
  }
  if (targetUid === space.ownerId) {
    throw new Error('Chi ha creato lo spazio rimane sempre Admin.');
  }
  const targetMember = space.members[targetUid];
  if (!space.memberIds.includes(targetUid) || !targetMember) {
    throw new Error('Partecipante non trovato in questo spazio.');
  }

  const nextMembers: Record<string, SpaceMember> = {};
  for (const [uid, entry] of Object.entries(space.members)) {
    nextMembers[uid] = {
      displayName: clampText(entry.displayName || 'Membro', VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      photoURL: clampText(entry.photoURL || '', VALIDATION_LIMITS.PHOTO_URL_MAX),
      statusText: clampText(entry.statusText || '', VALIDATION_LIMITS.STATUS_TEXT_MAX),
      role: uid === space.ownerId ? 'admin' : uid === targetUid ? nextRole : entry.role || 'member',
      sharePercent: Math.max(0, Math.min(100, Math.round(entry.sharePercent * 100) / 100)),
      joinedAtMs: entry.joinedAtMs > 0 ? Math.round(entry.joinedAtMs) : Date.now(),
    };
  }

  const actorName = space.members[actorUid]?.displayName || 'Admin';
  const targetName = targetMember.displayName || 'Membro';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', space.id), {
      members: nextMembers,
      updatedAt: serverTimestamp(),
    });
    const activity = buildActivityPayload({
      spaceId: space.id,
      kind: 'member',
      action: 'role_changed',
      title:
        nextRole === 'admin'
          ? `${targetName} è stato nominato Admin`
          : `${targetName} è ora Membro`,
      actorUid,
      actorName,
    });
    batch.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spaces/${space.id}`);
  }
}

export async function removeSpaceMember(params: {
  space: Space;
  actorUid: string;
  targetUid: string;
}): Promise<void> {
  const { space, actorUid, targetUid } = params;
  if (!isSpaceAdmin(space, actorUid)) {
    throw new Error('Solo un Admin può rimuovere un partecipante.');
  }
  if (targetUid === space.ownerId) {
    throw new Error('Il creatore dello spazio non può essere rimosso.');
  }
  if (targetUid === actorUid) {
    throw new Error('Per uscire dallo spazio usa "Esci da questo spazio".');
  }
  const targetMember = space.members[targetUid];
  if (!space.memberIds.includes(targetUid) || !targetMember) {
    throw new Error('Partecipante già rimosso.');
  }

  const nextMemberIds = space.memberIds.filter((id) => id !== targetUid);
  const nextMembers: Record<string, SpaceMember> = {};
  for (const [key, val] of Object.entries(space.members)) {
    if (key !== targetUid) {
      nextMembers[key] = val;
    }
  }

  const actorName = space.members[actorUid]?.displayName || 'Admin';
  const targetName = targetMember.displayName || 'Membro';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', space.id), {
      memberIds: nextMemberIds,
      members: nextMembers,
      updatedAt: serverTimestamp(),
    });
    const activity = buildActivityPayload({
      spaceId: space.id,
      kind: 'member',
      action: 'removed',
      title: `${targetName} è stato rimosso dallo spazio`,
      actorUid,
      actorName,
    });
    batch.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spaces/${space.id}`);
  }
}

export async function createExpense(params: {
  space: Space;
  createdBy: string;
  title: string;
  amountCents: number;
  category: ExpenseCategory;
  paidBy: string;
  splitMode: SplitMode;
  participantIds: string[];
  isRecurring: boolean;
  expenseDate?: string;
  notes?: string;
  customSharesCents?: Record<string, number>;
}): Promise<string> {
  const {
    space,
    createdBy,
    title,
    amountCents,
    category,
    paidBy,
    splitMode,
    participantIds,
    isRecurring,
    expenseDate,
    notes = '',
    customSharesCents,
  } = params;

  const cleanTitle = clampText(title, VALIDATION_LIMITS.EXPENSE_TITLE_MAX);
  if (!cleanTitle) {
    throw new Error('Inserisci una descrizione per la spesa.');
  }

  const safeAmount = Math.round(amountCents);
  if (safeAmount <= 0 || safeAmount > VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
    throw new Error('Inserisci un importo maggiore di 0,00 €.');
  }

  const validParticipants = participantIds.filter((id) => space.memberIds.includes(id));
  const finalParticipants = validParticipants.length > 0 ? validParticipants : space.memberIds;

  const sharesCents = computeExpenseSharesCents({
    amountCents: safeAmount,
    splitMode,
    paidBy,
    participantIds: finalParticipants,
    members: space.members,
    customSharesCents,
  });

  const dateStr =
    expenseDate && VALIDATION_LIMITS.EXPENSE_DATE_REGEX.test(expenseDate)
      ? expenseDate
      : getTodayDateString();
  const monthKey = dateStr.slice(0, 7);
  const expenseId = generateId('exp');

  const payload = {
    id: expenseId,
    spaceId: space.id,
    title: cleanTitle,
    amountCents: safeAmount,
    category,
    paidBy,
    splitMode,
    participantIds: finalParticipants,
    sharesCents,
    isRecurring: Boolean(isRecurring),
    expenseDate: dateStr,
    monthKey,
    notes: clampText(notes, VALIDATION_LIMITS.EXPENSE_NOTES_MAX),
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `spaces/${space.id}/expenses/${expenseId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'spaces', space.id, 'expenses', expenseId), payload);
    const activity = buildActivityPayload({
      spaceId: space.id,
      kind: 'expense',
      action: splitMode === 'settlement' ? 'settled' : 'created',
      title: cleanTitle,
      amountCents: safeAmount,
      actorUid: createdBy,
      actorName: space.members[createdBy]?.displayName || 'Membro',
    });
    batch.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);
    await batch.commit();
    return expenseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpense(params: {
  space: Space;
  expense: Expense;
  title: string;
  amountCents: number;
  category: ExpenseCategory;
  paidBy: string;
  splitMode: SplitMode;
  participantIds: string[];
  isRecurring: boolean;
  expenseDate: string;
  notes?: string;
  updatedByUid?: string;
}): Promise<void> {
  const {
    space,
    expense,
    title,
    amountCents,
    category,
    paidBy,
    splitMode,
    participantIds,
    isRecurring,
    expenseDate,
    notes = '',
    updatedByUid,
  } = params;

  const cleanTitle = clampText(title, VALIDATION_LIMITS.EXPENSE_TITLE_MAX);
  if (!cleanTitle) {
    throw new Error('Inserisci una descrizione valida.');
  }
  const safeAmount = Math.round(amountCents);
  if (safeAmount <= 0 || safeAmount > VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
    throw new Error('Importo non valido.');
  }

  const validParticipants = participantIds.filter((id) => space.memberIds.includes(id));
  const finalParticipants = validParticipants.length > 0 ? validParticipants : space.memberIds;

  const sharesCents = computeExpenseSharesCents({
    amountCents: safeAmount,
    splitMode,
    paidBy,
    participantIds: finalParticipants,
    members: space.members,
  });

  const dateStr = VALIDATION_LIMITS.EXPENSE_DATE_REGEX.test(expenseDate)
    ? expenseDate
    : expense.expenseDate;
  const monthKey = dateStr.slice(0, 7);

  const path = `spaces/${space.id}/expenses/${expense.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', space.id, 'expenses', expense.id), {
      title: cleanTitle,
      amountCents: safeAmount,
      category,
      paidBy,
      splitMode,
      participantIds: finalParticipants,
      sharesCents,
      isRecurring: Boolean(isRecurring),
      expenseDate: dateStr,
      monthKey,
      notes: clampText(notes, VALIDATION_LIMITS.EXPENSE_NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
    if (updatedByUid) {
      const activity = buildActivityPayload({
        spaceId: space.id,
        kind: 'expense',
        action: 'updated',
        title: cleanTitle,
        amountCents: safeAmount,
        actorUid: updatedByUid,
        actorName: space.members[updatedByUid]?.displayName || 'Membro',
      });
      batch.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpense(
  spaceId: string,
  expenseId: string,
  meta?: {
    title?: string;
    amountCents?: number;
    actorUid?: string;
    actorName?: string;
  },
): Promise<void> {
  const path = `spaces/${spaceId}/expenses/${expenseId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'spaces', spaceId, 'expenses', expenseId));
    if (meta?.actorUid && meta?.title) {
      const activity = buildActivityPayload({
        spaceId,
        kind: 'expense',
        action: 'deleted',
        title: meta.title,
        amountCents: meta.amountCents,
        actorUid: meta.actorUid,
        actorName: meta.actorName || 'Membro',
      });
      batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function settleUpDebt(params: {
  space: Space;
  createdBy: string;
  fromUid: string;
  toUid: string;
  amountCents: number;
}): Promise<string> {
  const { space, createdBy, fromUid, toUid, amountCents } = params;
  const fromName = space.members[fromUid]?.displayName || 'Membro';
  const toName = space.members[toUid]?.displayName || 'Membro';

  return createExpense({
    space,
    createdBy,
    title: clampText(`Pareggio: ${fromName} → ${toName}`, VALIDATION_LIMITS.EXPENSE_TITLE_MAX),
    amountCents,
    category: 'settlement',
    paidBy: fromUid,
    splitMode: 'settlement',
    participantIds: [toUid],
    isRecurring: false,
    expenseDate: getTodayDateString(),
    notes: 'Saldo registrato per pareggiare i conti',
  });
}

export async function addShoppingItem(params: {
  spaceId: string;
  addedBy: string;
  actorName?: string;
  name: string;
  quantity?: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
}): Promise<string> {
  const {
    spaceId,
    addedBy,
    actorName = 'Membro',
    name,
    quantity = '',
    priceCents = 0,
    itemType = 'other',
  } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
  if (!cleanName) {
    throw new Error('Inserisci il nome del prodotto.');
  }

  const safePrice = Math.max(0, Math.min(10_000_000, Math.round(priceCents)));
  const itemId = generateId('itm');
  const path = `spaces/${spaceId}/shopping_items/${itemId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'spaces', spaceId, 'shopping_items', itemId), {
      id: itemId,
      spaceId,
      name: cleanName,
      quantity: clampText(quantity, VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
      priceCents: safePrice,
      itemType,
      checked: false,
      addedBy,
      checkedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const activity = buildActivityPayload({
      spaceId,
      kind: 'shopping',
      action: 'added',
      title: cleanName,
      amountCents: safePrice > 0 ? safePrice : undefined,
      actorUid: addedBy,
      actorName,
    });
    batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    await batch.commit();
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleShoppingItem(params: {
  spaceId: string;
  itemId: string;
  checked: boolean;
  uid: string;
  itemName?: string;
  actorName?: string;
}): Promise<void> {
  const { spaceId, itemId, checked, uid, itemName, actorName } = params;
  const path = `spaces/${spaceId}/shopping_items/${itemId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', spaceId, 'shopping_items', itemId), {
      checked,
      checkedBy: checked ? uid : '',
      updatedAt: serverTimestamp(),
    });
    if (itemName) {
      const activity = buildActivityPayload({
        spaceId,
        kind: 'shopping',
        action: checked ? 'checked' : 'unchecked',
        title: itemName,
        actorUid: uid,
        actorName: actorName || 'Membro',
      });
      batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateShoppingItem(params: {
  spaceId: string;
  item: ShoppingItem;
  name: string;
  quantity: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
  actorUid?: string;
  actorName?: string;
}): Promise<void> {
  const {
    spaceId,
    item,
    name,
    quantity,
    priceCents = 0,
    itemType = 'other',
    actorUid,
    actorName,
  } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
  if (!cleanName) {
    throw new Error('Il nome del prodotto non può essere vuoto.');
  }
  const safePrice = Math.max(0, Math.min(10_000_000, Math.round(priceCents)));
  const path = `spaces/${spaceId}/shopping_items/${item.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'spaces', spaceId, 'shopping_items', item.id), {
      name: cleanName,
      quantity: clampText(quantity, VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
      priceCents: safePrice,
      itemType,
      checked: item.checked,
      checkedBy: item.checkedBy,
      updatedAt: serverTimestamp(),
    });
    if (actorUid) {
      const activity = buildActivityPayload({
        spaceId,
        kind: 'shopping',
        action: 'updated',
        title: cleanName,
        amountCents: safePrice > 0 ? safePrice : undefined,
        actorUid,
        actorName: actorName || 'Membro',
      });
      batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingItem(spaceId: string, itemId: string): Promise<void> {
  const path = `spaces/${spaceId}/shopping_items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'spaces', spaceId, 'shopping_items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearCheckedShoppingItems(
  spaceId: string,
  itemIds: string[],
): Promise<void> {
  if (itemIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of itemIds.slice(0, 100)) {
      batch.delete(doc(db, 'spaces', spaceId, 'shopping_items', id));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `spaces/${spaceId}/shopping_items`);
  }
}

export async function addShoppingPreset(params: {
  spaceId: string;
  createdBy: string;
  name: string;
  quantity?: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
}): Promise<string> {
  const { spaceId, createdBy, name, quantity = '', priceCents = 0, itemType = 'other' } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
  if (!cleanName) {
    throw new Error('Inserisci il nome dell’articolo preimpostato.');
  }
  const safePrice = Math.max(0, Math.min(10_000_000, Math.round(priceCents)));
  const presetId = generateId('prs');
  const path = `spaces/${spaceId}/shopping_presets/${presetId}`;
  try {
    await setDoc(doc(db, 'spaces', spaceId, 'shopping_presets', presetId), {
      id: presetId,
      spaceId,
      name: cleanName,
      quantity: clampText(quantity, VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
      priceCents: safePrice,
      itemType,
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return presetId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShoppingPreset(params: {
  spaceId: string;
  presetId: string;
  name: string;
  quantity: string;
  priceCents?: number;
  itemType?: ShoppingItemType;
}): Promise<void> {
  const { spaceId, presetId, name, quantity, priceCents = 0, itemType = 'other' } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
  if (!cleanName) {
    throw new Error('Il nome non può essere vuoto.');
  }
  const safePrice = Math.max(0, Math.min(10_000_000, Math.round(priceCents)));
  const path = `spaces/${spaceId}/shopping_presets/${presetId}`;
  try {
    await updateDoc(doc(db, 'spaces', spaceId, 'shopping_presets', presetId), {
      name: cleanName,
      quantity: clampText(quantity, VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
      priceCents: safePrice,
      itemType,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingPreset(spaceId: string, presetId: string): Promise<void> {
  const path = `spaces/${spaceId}/shopping_presets/${presetId}`;
  try {
    await deleteDoc(doc(db, 'spaces', spaceId, 'shopping_presets', presetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedShoppingPresets(params: {
  spaceId: string;
  createdBy: string;
  items: Array<{
    name: string;
    quantity: string;
    priceCents?: number;
    itemType?: ShoppingItemType;
  }>;
}): Promise<void> {
  const { spaceId, createdBy, items } = params;
  if (items.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const entry of items.slice(0, 20)) {
      const cleanName = clampText(entry.name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
      if (!cleanName) continue;
      const presetId = generateId('prs');
      batch.set(doc(db, 'spaces', spaceId, 'shopping_presets', presetId), {
        id: presetId,
        spaceId,
        name: cleanName,
        quantity: clampText(entry.quantity || '', VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
        priceCents: Math.max(0, Math.min(10_000_000, Math.round(entry.priceCents ?? 0))),
        itemType: entry.itemType || 'other',
        createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spaces/${spaceId}/shopping_presets`);
  }
}

export async function seedSampleShoppingItems(params: {
  spaceId: string;
  addedBy: string;
  actorName: string;
  items: Array<{
    name: string;
    quantity: string;
    priceCents?: number;
    itemType?: ShoppingItemType;
  }>;
}): Promise<void> {
  const { spaceId, addedBy, actorName, items } = params;
  const sample = items.slice(0, 10);
  if (sample.length === 0) return;

  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const entry of sample) {
      const cleanName = clampText(entry.name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
      if (!cleanName) continue;
      const itemId = generateId('itm');
      batch.set(doc(db, 'spaces', spaceId, 'shopping_items', itemId), {
        id: itemId,
        spaceId,
        name: cleanName,
        quantity: clampText(entry.quantity || '', VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
        priceCents: Math.max(0, Math.min(10_000_000, Math.round(entry.priceCents ?? 0))),
        itemType: entry.itemType || 'other',
        checked: false,
        addedBy,
        checkedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count += 1;
    }

    if (count > 0) {
      const activity = buildActivityPayload({
        spaceId,
        kind: 'shopping',
        action: 'added',
        title: `${count} articoli di esempio in lista`,
        actorUid: addedBy,
        actorName,
      });
      batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spaces/${spaceId}/shopping_items`);
  }
}

function sanitizeBundleItems(items: ShoppingBundleItem[]): ShoppingBundleItem[] {
  const clean: ShoppingBundleItem[] = [];
  for (const entry of items.slice(0, 30)) {
    const cleanName = clampText(entry.name, VALIDATION_LIMITS.SHOPPING_ITEM_NAME_MAX);
    if (!cleanName) continue;
    clean.push({
      name: cleanName,
      quantity: clampText(entry.quantity || '', VALIDATION_LIMITS.SHOPPING_ITEM_QTY_MAX),
      priceCents: Math.max(0, Math.min(10_000_000, Math.round(entry.priceCents ?? 0))),
      itemType: entry.itemType || 'other',
    });
  }
  return clean;
}

export async function addShoppingBundle(params: {
  spaceId: string;
  createdBy: string;
  name: string;
  items: ShoppingBundleItem[];
}): Promise<string> {
  const { spaceId, createdBy, name, items } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SPACE_NAME_MAX);
  if (!cleanName) {
    throw new Error('Inserisci un nome per la lista pre-assemblata.');
  }
  const cleanItems = sanitizeBundleItems(items);
  if (cleanItems.length === 0) {
    throw new Error('Aggiungi almeno un articolo alla lista pre-assemblata.');
  }
  const bundleId = generateId('bnd');
  const path = `spaces/${spaceId}/shopping_bundles/${bundleId}`;
  try {
    await setDoc(doc(db, 'spaces', spaceId, 'shopping_bundles', bundleId), {
      id: bundleId,
      spaceId,
      name: cleanName,
      items: cleanItems,
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return bundleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShoppingBundle(params: {
  spaceId: string;
  bundleId: string;
  name: string;
  items: ShoppingBundleItem[];
}): Promise<void> {
  const { spaceId, bundleId, name, items } = params;
  const cleanName = clampText(name, VALIDATION_LIMITS.SPACE_NAME_MAX);
  if (!cleanName) {
    throw new Error('Il nome della lista non può essere vuoto.');
  }
  const cleanItems = sanitizeBundleItems(items);
  if (cleanItems.length === 0) {
    throw new Error('La lista deve contenere almeno un articolo.');
  }
  const path = `spaces/${spaceId}/shopping_bundles/${bundleId}`;
  try {
    await updateDoc(doc(db, 'spaces', spaceId, 'shopping_bundles', bundleId), {
      name: cleanName,
      items: cleanItems,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingBundle(spaceId: string, bundleId: string): Promise<void> {
  const path = `spaces/${spaceId}/shopping_bundles/${bundleId}`;
  try {
    await deleteDoc(doc(db, 'spaces', spaceId, 'shopping_bundles', bundleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedShoppingBundles(params: {
  spaceId: string;
  createdBy: string;
  bundles: Array<{ name: string; items: ShoppingBundleItem[] }>;
}): Promise<void> {
  const { spaceId, createdBy, bundles } = params;
  if (bundles.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const bundle of bundles.slice(0, 15)) {
      const cleanName = clampText(bundle.name, VALIDATION_LIMITS.SPACE_NAME_MAX);
      const cleanItems = sanitizeBundleItems(bundle.items);
      if (!cleanName || cleanItems.length === 0) continue;
      const bundleId = generateId('bnd');
      batch.set(doc(db, 'spaces', spaceId, 'shopping_bundles', bundleId), {
        id: bundleId,
        spaceId,
        name: cleanName,
        items: cleanItems,
        createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spaces/${spaceId}/shopping_bundles`);
  }
}

export async function applyShoppingBundle(params: {
  spaceId: string;
  addedBy: string;
  actorName: string;
  bundleName: string;
  items: ShoppingBundleItem[];
}): Promise<void> {
  const { spaceId, addedBy, actorName, bundleName, items } = params;
  const cleanItems = sanitizeBundleItems(items);
  if (cleanItems.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const entry of cleanItems) {
      const itemId = generateId('itm');
      batch.set(doc(db, 'spaces', spaceId, 'shopping_items', itemId), {
        id: itemId,
        spaceId,
        name: entry.name,
        quantity: entry.quantity,
        priceCents: entry.priceCents,
        itemType: entry.itemType,
        checked: false,
        addedBy,
        checkedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const activity = buildActivityPayload({
      spaceId,
      kind: 'shopping',
      action: 'added',
      title: `${bundleName} (${cleanItems.length} articoli)`,
      actorUid: addedBy,
      actorName,
    });
    batch.set(doc(db, 'spaces', spaceId, 'activities', activity.id), activity);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spaces/${spaceId}/shopping_items`);
  }
}

export function getInviteShareUrl(inviteCode: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = `?join=${inviteCode}`;
  return url.toString();
}

export function getExpenseCollectionRef(spaceId: string) {
  return collection(db, 'spaces', spaceId, 'expenses');
}

export function getShoppingCollectionRef(spaceId: string) {
  return collection(db, 'spaces', spaceId, 'shopping_items');
}

export async function createRecurringRule(params: {
  space: Space;
  createdBy: string;
  title: string;
  amountCents: number;
  category: Exclude<ExpenseCategory, 'settlement'>;
  paidBy: string;
  splitMode: Extract<SplitMode, 'equal' | 'proportional' | 'full_other'>;
  participantIds: string[];
  mode: RecurringMode;
  frequency: RecurringFrequency;
  nextDueDate: string;
  lastRunDate?: string;
  notes?: string;
}): Promise<string> {
  const {
    space,
    createdBy,
    title,
    amountCents,
    category,
    paidBy,
    splitMode,
    participantIds,
    mode,
    frequency,
    nextDueDate,
    lastRunDate = '',
    notes = '',
  } = params;

  const cleanTitle = clampText(title, VALIDATION_LIMITS.EXPENSE_TITLE_MAX);
  if (!cleanTitle) {
    throw new Error('Inserisci un nome per la spesa ricorrente.');
  }
  const safeAmount = Math.round(amountCents);
  if (safeAmount <= 0 || safeAmount > VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
    throw new Error('Inserisci un importo stimato maggiore di 0,00 €.');
  }
  const validParticipants = participantIds.filter((id) => space.memberIds.includes(id));
  const finalParticipants = validParticipants.length > 0 ? validParticipants : space.memberIds;
  const safeNextDueDate = VALIDATION_LIMITS.EXPENSE_DATE_REGEX.test(nextDueDate)
    ? nextDueDate
    : getTodayDateString();
  const safeLastRun =
    lastRunDate && VALIDATION_LIMITS.EXPENSE_DATE_REGEX.test(lastRunDate) ? lastRunDate : '';

  const ruleId = generateId('rul');
  const path = `spaces/${space.id}/recurring_rules/${ruleId}`;
  try {
    await setDoc(doc(db, 'spaces', space.id, 'recurring_rules', ruleId), {
      id: ruleId,
      spaceId: space.id,
      title: cleanTitle,
      amountCents: safeAmount,
      category,
      paidBy: space.memberIds.includes(paidBy) ? paidBy : createdBy,
      splitMode,
      participantIds: finalParticipants,
      mode,
      frequency,
      nextDueDate: safeNextDueDate,
      lastRunDate: safeLastRun,
      active: true,
      notes: clampText(notes, VALIDATION_LIMITS.EXPENSE_NOTES_MAX),
      createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ruleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRecurringRule(params: {
  space: Space;
  ruleId: string;
  title: string;
  amountCents: number;
  category: Exclude<ExpenseCategory, 'settlement'>;
  paidBy: string;
  splitMode: Extract<SplitMode, 'equal' | 'proportional' | 'full_other'>;
  participantIds: string[];
  mode: RecurringMode;
  frequency: RecurringFrequency;
  nextDueDate: string;
  active: boolean;
  notes?: string;
}): Promise<void> {
  const {
    space,
    ruleId,
    title,
    amountCents,
    category,
    paidBy,
    splitMode,
    participantIds,
    mode,
    frequency,
    nextDueDate,
    active,
    notes = '',
  } = params;

  const cleanTitle = clampText(title, VALIDATION_LIMITS.EXPENSE_TITLE_MAX);
  if (!cleanTitle) {
    throw new Error('Inserisci un nome valido.');
  }
  const safeAmount = Math.round(amountCents);
  if (safeAmount <= 0 || safeAmount > VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
    throw new Error('Inserisci un importo maggiore di 0,00 €.');
  }
  const validParticipants = participantIds.filter((id) => space.memberIds.includes(id));
  const finalParticipants = validParticipants.length > 0 ? validParticipants : space.memberIds;
  const safeNextDueDate = VALIDATION_LIMITS.EXPENSE_DATE_REGEX.test(nextDueDate)
    ? nextDueDate
    : getTodayDateString();

  const path = `spaces/${space.id}/recurring_rules/${ruleId}`;
  try {
    await updateDoc(doc(db, 'spaces', space.id, 'recurring_rules', ruleId), {
      title: cleanTitle,
      amountCents: safeAmount,
      category,
      paidBy: space.memberIds.includes(paidBy) ? paidBy : space.memberIds[0],
      splitMode,
      participantIds: finalParticipants,
      mode,
      frequency,
      nextDueDate: safeNextDueDate,
      active,
      notes: clampText(notes, VALIDATION_LIMITS.EXPENSE_NOTES_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleRecurringRuleActive(
  spaceId: string,
  ruleId: string,
  active: boolean,
): Promise<void> {
  const path = `spaces/${spaceId}/recurring_rules/${ruleId}`;
  try {
    await updateDoc(doc(db, 'spaces', spaceId, 'recurring_rules', ruleId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRecurringRule(spaceId: string, ruleId: string): Promise<void> {
  const path = `spaces/${spaceId}/recurring_rules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'spaces', spaceId, 'recurring_rules', ruleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Conferma e registra in 1 tocco una spesa semiautomatica (o anticipa manualmente
 * una regola), permettendo di aggiornare al volo importo e chi ha pagato.
 */
export async function confirmRecurringRuleOccurrence(params: {
  space: Space;
  rule: RecurringExpenseRule;
  actorUid: string;
  overrideAmountCents?: number;
  overridePaidBy?: string;
}): Promise<string> {
  const { space, rule, actorUid, overrideAmountCents, overridePaidBy } = params;
  const effectiveAmount = Math.round(overrideAmountCents ?? rule.amountCents);
  if (effectiveAmount <= 0 || effectiveAmount > VALIDATION_LIMITS.MAX_AMOUNT_CENTS) {
    throw new Error('Inserisci un importo valido maggiore di 0,00 €.');
  }

  const effectivePaidBy =
    overridePaidBy && space.memberIds.includes(overridePaidBy)
      ? overridePaidBy
      : space.memberIds.includes(rule.paidBy)
        ? rule.paidBy
        : actorUid;

  const validParticipants = rule.participantIds.filter((id) => space.memberIds.includes(id));
  const finalParticipants = validParticipants.length > 0 ? validParticipants : space.memberIds;

  const sharesCents = computeExpenseSharesCents({
    amountCents: effectiveAmount,
    splitMode: rule.splitMode,
    paidBy: effectivePaidBy,
    participantIds: finalParticipants,
    members: space.members,
  });

  const todayStr = getTodayDateString();
  const expenseDate = rule.nextDueDate <= todayStr ? rule.nextDueDate : todayStr;
  const monthKey = expenseDate.slice(0, 7);
  const nextDue = advanceDueDate(rule.nextDueDate, rule.frequency);
  const expenseId = generateId('exp');

  const ruleRef = doc(db, 'spaces', space.id, 'recurring_rules', rule.id);
  const expRef = doc(db, 'spaces', space.id, 'expenses', expenseId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ruleRef);
      if (!snap.exists()) {
        throw new Error('Regola non trovata o già eliminata.');
      }
      tx.set(expRef, {
        id: expenseId,
        spaceId: space.id,
        title: rule.title,
        amountCents: effectiveAmount,
        category: rule.category,
        paidBy: effectivePaidBy,
        splitMode: rule.splitMode,
        participantIds: finalParticipants,
        sharesCents,
        isRecurring: true,
        expenseDate,
        monthKey,
        notes: rule.notes || (rule.mode === 'semi_auto' ? 'Confermata da semiautomatica' : 'Registrata da automatica'),
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(ruleRef, {
        amountCents: effectiveAmount,
        paidBy: effectivePaidBy,
        lastRunDate: expenseDate,
        nextDueDate: nextDue,
        updatedAt: serverTimestamp(),
      });

      const activity = buildActivityPayload({
        spaceId: space.id,
        kind: 'expense',
        action: 'created',
        title: `${rule.title} (${rule.mode === 'semi_auto' ? 'Semiauto' : 'Auto'})`,
        amountCents: effectiveAmount,
        actorUid,
        actorName: space.members[actorUid]?.displayName || 'Membro',
      });
      tx.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);
    });
    return expenseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spaces/${space.id}/recurring_rules/${rule.id}`);
  }
}

export async function skipRecurringRuleOccurrence(params: {
  spaceId: string;
  rule: RecurringExpenseRule;
}): Promise<void> {
  const { spaceId, rule } = params;
  const nextDue = advanceDueDate(rule.nextDueDate, rule.frequency);
  const path = `spaces/${spaceId}/recurring_rules/${rule.id}`;
  try {
    await updateDoc(doc(db, 'spaces', spaceId, 'recurring_rules', rule.id), {
      nextDueDate: nextDue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Processa in modo transazionale e idempotente le spese AUTOMATICHE scadute
 * (`mode === 'auto' && active && nextDueDate <= oggi`).
 * Usa un ID deterministico `exp_auto_${ruleId}_${dueDate}` così anche se più
 * dispositivi aprono lo spazio nello stesso istante non si creano mai duplicati.
 */
export async function processDueAutoRules(params: {
  space: Space;
  rules: RecurringExpenseRule[];
  actorUid: string;
}): Promise<number> {
  const { space, rules, actorUid } = params;
  const todayStr = getTodayDateString();
  const dueAutoRules = rules.filter(
    (r) => r.active && r.mode === 'auto' && r.nextDueDate <= todayStr,
  );
  if (dueAutoRules.length === 0) return 0;

  let createdCount = 0;

  for (const rule of dueAutoRules) {
    let cursorDue = rule.nextDueDate;
    let safetyLoops = 0;

    while (cursorDue <= todayStr && safetyLoops < 3) {
      safetyLoops += 1;
      const targetDue = cursorDue;
      const nextDue = advanceDueDate(targetDue, rule.frequency);
      const deterministicExpId = `exp_auto_${rule.id}_${targetDue}`
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, VALIDATION_LIMITS.ID_MAX);

      const ruleRef = doc(db, 'spaces', space.id, 'recurring_rules', rule.id);
      const expRef = doc(db, 'spaces', space.id, 'expenses', deterministicExpId);

      try {
        const ran = await runTransaction(db, async (tx) => {
          const ruleSnap = await tx.get(ruleRef);
          if (!ruleSnap.exists()) return false;
          const latestRule = ruleSnap.data() as RecurringExpenseRule;
          if (!latestRule.active || latestRule.mode !== 'auto') return false;
          if (latestRule.nextDueDate !== targetDue) return false;

          const existingExp = await tx.get(expRef);
          if (existingExp.exists()) {
            // Già registrata da un altro dispositivo: allinea solo la prossima scadenza
            tx.update(ruleRef, {
              lastRunDate: targetDue,
              nextDueDate: nextDue,
              updatedAt: serverTimestamp(),
            });
            return false;
          }

          const effectivePaidBy = space.memberIds.includes(latestRule.paidBy)
            ? latestRule.paidBy
            : actorUid;
          const validParticipants = latestRule.participantIds.filter((id) =>
            space.memberIds.includes(id),
          );
          const finalParticipants =
            validParticipants.length > 0 ? validParticipants : space.memberIds;

          const sharesCents = computeExpenseSharesCents({
            amountCents: latestRule.amountCents,
            splitMode: latestRule.splitMode,
            paidBy: effectivePaidBy,
            participantIds: finalParticipants,
            members: space.members,
          });

          tx.set(expRef, {
            id: deterministicExpId,
            spaceId: space.id,
            title: latestRule.title,
            amountCents: latestRule.amountCents,
            category: latestRule.category,
            paidBy: effectivePaidBy,
            splitMode: latestRule.splitMode,
            participantIds: finalParticipants,
            sharesCents,
            isRecurring: true,
            expenseDate: targetDue,
            monthKey: targetDue.slice(0, 7),
            notes: latestRule.notes || 'Registrata automaticamente da Splitty',
            createdBy: actorUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          tx.update(ruleRef, {
            lastRunDate: targetDue,
            nextDueDate: nextDue,
            updatedAt: serverTimestamp(),
          });

          const activity = buildActivityPayload({
            spaceId: space.id,
            kind: 'expense',
            action: 'created',
            title: `${latestRule.title} (Automatica)`,
            amountCents: latestRule.amountCents,
            actorUid,
            actorName: space.members[actorUid]?.displayName || 'Splitty',
          });
          tx.set(doc(db, 'spaces', space.id, 'activities', activity.id), activity);

          return true;
        });

        if (ran) {
          createdCount += 1;
        }
        cursorDue = nextDue;
      } catch {
        break;
      }
    }
  }

  return createdCount;
}
