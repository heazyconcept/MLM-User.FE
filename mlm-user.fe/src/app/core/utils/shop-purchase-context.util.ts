import type { ShopPurchaseContext } from './product-catalog.util';
import { isMerchantType, type MerchantType } from './merchant-type.util';

/** Active merchant marketplace purchase gating uses profile.type as catalog tier. */
export function resolveShopPurchaseContext(
  isActiveMerchant: boolean,
  profileType: MerchantType | string | null | undefined,
): ShopPurchaseContext {
  const type = profileType ?? undefined;
  if (!isActiveMerchant || !isMerchantType(type)) {
    return {};
  }
  return { activeMerchantTier: type };
}