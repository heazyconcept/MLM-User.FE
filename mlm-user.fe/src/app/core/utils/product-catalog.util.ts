import type { MerchantCatalogTier, Product } from '../../services/product.service';

export type ShopPurchaseContext = {
  activeMerchantTier?: MerchantCatalogTier | null;
};

const TIER_ORDER: MerchantCatalogTier[] = ['REGIONAL', 'NATIONAL', 'GLOBAL'];

const TIER_DISPLAY: Record<MerchantCatalogTier, string> = {
  REGIONAL: 'Regional',
  NATIONAL: 'National',
  GLOBAL: 'Global',
};

export function getMerchantCatalogTiers(
  types: readonly MerchantCatalogTier[] | undefined,
): MerchantCatalogTier[] {
  return TIER_ORDER.filter((tier) => (types ?? []).includes(tier));
}

export function getMerchantTierTagLabel(tier: MerchantCatalogTier): string {
  return TIER_DISPLAY[tier];
}

export function productMatchesMerchantTierFilter(
  product: Pick<Product, 'availableMerchantTypes'>,
  tier: MerchantCatalogTier | 'all',
): boolean {
  if (tier === 'all') {
    return true;
  }
  return (product.availableMerchantTypes ?? []).includes(tier);
}

function formatTierListForStores(tiers: readonly MerchantCatalogTier[]): string {
  const labels = tiers.map((tier) => TIER_DISPLAY[tier]);
  if (labels.length === 1) {
    return labels[0];
  }
  if (labels.length === 2) {
    return `${labels[0]} and ${labels[1]}`;
  }
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function formatCatalogPrice(amount: number, currency: 'NGN' | 'USD'): string {
  const sym = currency === 'USD' ? '$' : '₦';
  return `${sym}${amount.toLocaleString('en-US')}`;
}

export function formatAvailableFrom(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  try {
    const date = new Date(dateStr);
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return '';
  }
}

export function formatNextActiveFrom(dateStr: string | null | undefined): string {
  return formatAvailableFrom(dateStr);
}

export function getNextActiveFrom(product: Product): string | null {
  const next = product.nextPriceEffectiveFrom?.trim();
  if (next) return next;
  if (product.priceStatus === 'scheduled' && product.availableFrom) {
    return product.availableFrom;
  }
  return null;
}

export function getNextActiveLabel(product: Product): string | null {
  const from = getNextActiveFrom(product);
  if (!from) return null;
  const formatted = formatNextActiveFrom(from);
  return formatted ? `Available from ${formatted}` : null;
}

export function formatAvailableMerchantTypesLabel(
  types: readonly MerchantCatalogTier[] | undefined,
): string {
  const normalized = getMerchantCatalogTiers(types);
  if (normalized.length === 0) {
    return 'Not available in Merchant Stores.';
  }
  if (normalized.length === 3) {
    return 'Available in all Merchant Stores (Regional, National and Global).';
  }
  if (
    normalized.length === 2 &&
    normalized[0] === 'NATIONAL' &&
    normalized[1] === 'GLOBAL'
  ) {
    return 'Available only in National and Global Merchant Stores.';
  }
  if (normalized.length === 1 && normalized[0] === 'GLOBAL') {
    return 'Available only in Global Merchant Stores.';
  }
  return `Available only in ${formatTierListForStores(normalized)} Merchant Stores.`;
}

export function canPurchaseProduct(
  product: Product,
  shop?: ShopPurchaseContext,
): boolean {
  if (!product.purchasable) return false;
  const tier = shop?.activeMerchantTier;
  if (!tier) return true;
  const allowed = product.availableMerchantTypes ?? [];
  if (allowed.length === 0) return false;
  return allowed.includes(tier);
}

export function getMerchantTierPurchaseBlockMessage(product: Product): string {
  if ((product.availableMerchantTypes ?? []).length === 0) {
    return 'This product is unavailable through merchants.';
  }
  return 'Your merchant tier cannot sell this product.';
}

export function getUnavailableCartMessage(product: Product): string {
  const nextActive = getNextActiveLabel(product);
  if (nextActive) {
    return `This product is not available for purchase yet. ${nextActive}.`;
  }
  if (product.priceStatus === 'scheduled') {
    return 'This product is not available for purchase yet.';
  }
  return 'This product is not available for purchase.';
}