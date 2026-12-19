/**
 * The store being worked in, for plain helpers that aren't React components
 * (receipts, reports). Kept in sync by StoreProvider; pages remount when the
 * store changes, so reading it during a page's life is always current.
 */
let current: string | null = null;
let currentName = '';

export function setCurrentStoreId(id: string | null, name = '') {
  current = id;
  currentName = name;
}

/** Name of the store being worked in (for report titles). */
export const currentStoreName = () => currentName;

export function currentStoreId(): string {
  if (!current) throw new Error('No store selected');
  return current;
}
