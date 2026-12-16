export type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL';

/** @deprecated Use MerchantType */
export type SelectableMerchantType = MerchantType;

export const SELECTABLE_MERCHANT_TYPES: readonly MerchantType[] = [
  'REGIONAL',
  'NATIONAL',
  'GLOBAL',
] as const;

export const MERCHANT_CATALOG_TIERS: readonly MerchantType[] = [
  'REGIONAL',
  'NATIONAL',
  'GLOBAL',
] as const;

/** Singular labels for profile, apply, and upgrade UI. */
export const MERCHANT_TYPE_LABELS: Record<MerchantType, string> = {
  REGIONAL: 'Regional Merchant',
  NATIONAL: 'National Merchant',
  GLOBAL: 'Global Merchant',
};

/** Short tier names for “Available in X Merchant Stores” copy. */
export const MERCHANT_TYPE_STORE_LABELS: Record<MerchantType, string> = {
  REGIONAL: 'Regional',
  NATIONAL: 'National',
  GLOBAL: 'Global',
};

export const MERCHANT_CATALOG_TIER_LABELS: Record<MerchantType, string> = {
  REGIONAL: 'Regional Merchants',
  NATIONAL: 'National Merchants',
  GLOBAL: 'Global Merchants',
};

/** Legacy API value during backend migration. */
export const LEGACY_MERCHANT_TYPE_OLD_REGIONAL = 'OLD_REGIONAL';

export function normalizeMerchantType(
  value: string | null | undefined,
): MerchantType | null {
  if (!value) return null;
  if (value === LEGACY_MERCHANT_TYPE_OLD_REGIONAL) return 'REGIONAL';
  return isMerchantType(value) ? value : null;
}

export function isMerchantType(value: string | null | undefined): value is MerchantType {
  return value === 'REGIONAL' || value === 'NATIONAL' || value === 'GLOBAL';
}

export function isSelectableMerchantType(
  value: string | null | undefined,
): value is MerchantType {
  return isMerchantType(value);
}

export function getMerchantTypeLabel(type: MerchantType): string {
  return MERCHANT_TYPE_LABELS[type] ?? type;
}

export function getMerchantCatalogTierLabel(tier: MerchantType): string {
  return MERCHANT_CATALOG_TIER_LABELS[tier] ?? tier;
}

export function merchantLocationRulesType(type: MerchantType): MerchantType {
  return type;
}

export function isRegionalMerchantType(type: MerchantType): boolean {
  return type === 'REGIONAL';
}

export function normalizeMerchantCatalogTier(
  value: string | null | undefined,
): MerchantType | null {
  return normalizeMerchantType(value);
}