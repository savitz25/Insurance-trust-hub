/** Client-side prescription drug basket — structured for future My Health account sync. */

import { pullOverflowRows, pushAccountOverflow } from '@/lib/my-insurance/account-overflow';
import {
  activeAccountPartition,
  isOpaqueAccountId,
  readGuestItem,
  readPartitionedItem,
  removeGuestItem,
  writeGuestItem,
  writePartitionedItem,
} from '@/lib/my-insurance/device-partition';
import { guestRowEligibleForAccountUpload } from '@/lib/my-insurance/local-merge';
import { staleAccountWrite } from '@/lib/my-insurance/plan-owner';

export const PRESCRIPTION_BASKET_STORAGE_KEY = 'ith:prescription-basket:v1';

export const MEDICATION_FORMS = [
  'Tablet',
  'Capsule',
  'Liquid',
  'Injection',
  'Inhaler',
  'Cream',
  'Patch',
  'Other',
] as const;

export type MedicationForm = (typeof MEDICATION_FORMS)[number];

export type PrescriptionItem = {
  id: string;
  name: string;
  strength: string;
  form: MedicationForm;
  dosage: string;
  quantity?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  /** Opaque account id or `guest`. Omitted on older unlabelled device rows. */
  owner?: string;
};

export type PrescriptionBasketDraft = {
  name: string;
  strength: string;
  form: MedicationForm;
  dosage: string;
  quantity: string;
  notes: string;
};

export const EMPTY_DRAFT: PrescriptionBasketDraft = {
  name: '',
  strength: '',
  form: 'Tablet',
  dosage: '',
  quantity: '',
  notes: '',
};

/** Common meds for quick-add (name only — user fills strength/dose). */
export const COMMON_MEDICATIONS = [
  'Lisinopril',
  'Metformin',
  'Atorvastatin',
  'Amlodipine',
  'Levothyroxine',
  'Metoprolol',
  'Omeprazole',
  'Losartan',
  'Gabapentin',
  'Sertraline',
] as const;

export function createPrescriptionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `rx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizeDraft(draft: PrescriptionBasketDraft): Omit<
  PrescriptionItem,
  'id' | 'createdAt' | 'updatedAt'
> | null {
  const name = draft.name.trim();
  const strength = draft.strength.trim();
  const dosage = draft.dosage.trim();
  if (!name || !strength || !dosage) return null;

  return {
    name,
    strength,
    form: draft.form,
    dosage,
    quantity: draft.quantity.trim() || undefined,
    notes: draft.notes.trim() || undefined,
  };
}

export function formatPrescriptionLine(item: PrescriptionItem): string {
  const parts = [
    `${item.name} ${item.strength} (${item.form})`,
    item.dosage,
  ];
  if (item.quantity) parts.push(`Qty/supply: ${item.quantity}`);
  if (item.notes) parts.push(`Notes: ${item.notes}`);
  return parts.join(' — ');
}

export function formatBasketForEmail(items: PrescriptionItem[]): string {
  const header = [
    'My Prescription Drug List',
    `Generated: ${new Date().toLocaleString()}`,
    `Medications: ${items.length}`,
    '',
    '—'.repeat(40),
    '',
  ].join('\n');

  const body = items
    .map((item, i) => {
      const lines = [
        `${i + 1}. ${item.name}`,
        `   Strength: ${item.strength}`,
        `   Form: ${item.form}`,
        `   Dosage: ${item.dosage}`,
      ];
      if (item.quantity) lines.push(`   Quantity / days supply: ${item.quantity}`);
      if (item.notes) lines.push(`   Notes: ${item.notes}`);
      return lines.join('\n');
    })
    .join('\n\n');

  const footer = [
    '',
    '—'.repeat(40),
    'Created with InsuranceTrustHub.',
    'Educational organization tool only — not medical advice.',
    'Always verify medications with your pharmacist or doctor.',
  ].join('\n');

  return header + body + footer;
}

export function loadBasketFromStorage(): PrescriptionItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readPartitionedItem(PRESCRIPTION_BASKET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPrescriptionItem).filter((item) => !staleAccountWrite(item.owner));
  } catch {
    return [];
  }
}

export function saveBasketToStorage(items: PrescriptionItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.some((item) => staleAccountWrite(item.owner))) return;
    let next = items;
    const accountId = activeAccountPartition();
    if (isOpaqueAccountId(accountId)) {
      const extra = pullOverflowRows<PrescriptionItem>(
        accountId,
        'prescriptions',
        Number.POSITIVE_INFINITY,
        (row) => row.id,
        new Set(items.map((row) => row.id)),
      );
      if (extra.length > 0) next = [...items, ...extra];
    }
    writePartitionedItem(PRESCRIPTION_BASKET_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Quota or private mode — fail silently; UI still works for session
  }
}

export function guestPrescriptionsForAccountUpload(accountId: string): PrescriptionItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readGuestItem(PRESCRIPTION_BASKET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isPrescriptionItem)
      .filter((item) => guestRowEligibleForAccountUpload({ owner: item.owner }, accountId));
  } catch {
    return [];
  }
}

export function prescriptionIdentity(item: Pick<PrescriptionItem, 'id' | 'name' | 'strength' | 'form' | 'dosage'>): string {
  return `${item.name}|${item.strength}|${item.form}|${item.dosage}`.toLowerCase();
}

/**
 * Apply on-screen edits on top of the cloud list. Cloud rows stay; user-added
 * rows are kept. Do not replace the cloud list with the on-screen list alone.
 */
export function mergeDirtyPrescriptionsWithCloud(
  cloudItems: PrescriptionItem[],
  userItems: PrescriptionItem[],
  dirty: boolean,
  accountId?: string | null,
): PrescriptionItem[] {
  if (!dirty) return cloudItems;
  return combinePrescriptionLists(cloudItems, userItems, accountId);
}

/** Union cloud/account items with claimed guest items. Cloud rows stay. */
export function combinePrescriptionLists(
  accountItems: PrescriptionItem[],
  guestItems: PrescriptionItem[],
  accountId?: string | null,
): PrescriptionItem[] {
  const byId = new Map<string, PrescriptionItem>();
  const bySig = new Set<string>();
  for (const item of accountItems) {
    byId.set(item.id, item);
    bySig.add(prescriptionIdentity(item));
  }
  const owner = isOpaqueAccountId(accountId) ? accountId : undefined;
  for (const item of guestItems) {
    if (byId.has(item.id) || bySig.has(prescriptionIdentity(item))) continue;
    const labelled = owner ? { ...item, owner } : item;
    byId.set(item.id, labelled);
    bySig.add(prescriptionIdentity(item));
  }
  return [...byId.values()];
}

export function claimImportedGuestPrescriptions(accountId: string): void {
  if (typeof window === 'undefined' || !isOpaqueAccountId(accountId)) return;
  try {
    const raw = readGuestItem(PRESCRIPTION_BASKET_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    const items = parsed.filter(isPrescriptionItem);
    const claimed = items
      .filter((item) => guestRowEligibleForAccountUpload({ owner: item.owner }, accountId))
      .map((item) => ({ ...item, owner: accountId }));
    if (claimed.length === 0) return;
    const combined = combinePrescriptionLists(loadBasketFromStorage(), claimed, accountId);
    writePartitionedItem(PRESCRIPTION_BASKET_STORAGE_KEY, JSON.stringify(combined));
    const confirmed = loadBasketFromStorage();
    const confirmedIds = new Set(confirmed.map((item) => item.id));
    const confirmedSigs = new Set(confirmed.map((item) => prescriptionIdentity(item)));
    const leftover = claimed.filter(
      (item) => !confirmedIds.has(item.id) && !confirmedSigs.has(prescriptionIdentity(item)),
    );
    if (leftover.length > 0) pushAccountOverflow(accountId, { prescriptions: leftover });
    const remain = items.filter(
      (item) => !guestRowEligibleForAccountUpload({ owner: item.owner }, accountId),
    );
    if (remain.length === 0) removeGuestItem(PRESCRIPTION_BASKET_STORAGE_KEY);
    else writeGuestItem(PRESCRIPTION_BASKET_STORAGE_KEY, JSON.stringify(remain));
  } catch {
    /* guest list stays on the device */
  }
}

function isPrescriptionItem(value: unknown): value is PrescriptionItem {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.strength === 'string' &&
    typeof v.form === 'string' &&
    typeof v.dosage === 'string'
  );
}
