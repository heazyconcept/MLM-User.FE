export type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL' | 'OLD_REGIONAL';

export type SelectableMerchantType = Exclude<MerchantType, 'OLD_REGIONAL'>;

export const SELECTABLE_MERCHANT_TYPES: readonly SelectableMerchantType[] = [
  'REGIONAL',
  'NATIONAL',
  'GLOBAL',
] as const;

export const MERCHANT_CATALOG_TIERS: readonly MerchantType[] = [
  'OLD_REGIONAL',
  'REGIONAL',
  'NATIONAL',
  'GLOBAL',
] as const;

/** Singular labels for profile, apply, and upgrade UI. */
export const MERCHANT_TYPE_LABELS: Record<MerchantType, string> = {
  OLD_REGIONAL: 'Old Regional Merchant',
  REGIONAL: 'New Regional Merchant',
  NATIONAL: 'National Merchant',
  GLOBAL: 'Global Merchant',
};

/** Plural labels for marketplace product tags. */
/** Short tier names for “Available in X Merchant Stores” copy. */
export const MERCHANT_TYPE_STORE_LABELS: Record<MerchantType, string> = {
  OLD_REGIONAL: 'Old Regional',
  REGIONAL: 'New Regional',
  NATIONAL: 'National',
  GLOBAL: 'Global',
};

export const MERCHANT_CATALOG_TIER_LABELS: Record<MerchantType, string> = {
  OLD_REGIONAL: 'Old Regional Merchants',
  REGIONAL: 'New Regional Merchants',
  NATIONAL: 'National Merchants',
  GLOBAL: 'Global Merchants',
};

export function isMerchantType(value: string | null | undefined): value is MerchantType {
  return (
    value === 'REGIONAL' ||
    value === 'NATIONAL' ||
    value === 'GLOBAL' ||
    value === 'OLD_REGIONAL'
  );
}

export function isSelectableMerchantType(
  value: string | null | undefined,
): value is SelectableMerchantType {
  return value === 'REGIONAL' || value === 'NATIONAL' || value === 'GLOBAL';
}

export function getMerchantTypeLabel(type: MerchantType): string {
  return MERCHANT_TYPE_LABELS[type] ?? type;
}

export function getMerchantCatalogTierLabel(tier: MerchantType): string {
  return MERCHANT_CATALOG_TIER_LABELS[tier] ?? tier;
}

/** Location validation rules: Old Regional matches New Regional (single pickup address). */
export function merchantLocationRulesType(type: MerchantType): MerchantType {
  return type === 'OLD_REGIONAL' ? 'REGIONAL' : type;
}

export function isRegionalMerchantType(type: MerchantType): boolean {
  return type === 'REGIONAL' || type === 'OLD_REGIONAL';
}