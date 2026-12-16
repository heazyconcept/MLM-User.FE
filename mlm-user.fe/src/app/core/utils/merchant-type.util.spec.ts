import { describe, it, expect } from 'vitest';
import {
  getMerchantCatalogTierLabel,
  getMerchantTypeLabel,
  isMerchantType,
  isRegionalMerchantType,
  isSelectableMerchantType,
  merchantLocationRulesType,
  normalizeMerchantType,
} from './merchant-type.util';

describe('merchant-type.util', () => {
  it('recognizes the three merchant tiers', () => {
    expect(isMerchantType('REGIONAL')).toBe(true);
    expect(isMerchantType('NATIONAL')).toBe(true);
    expect(isMerchantType('GLOBAL')).toBe(true);
    expect(isMerchantType('OLD_REGIONAL')).toBe(false);
  });

  it('normalizes legacy OLD_REGIONAL to REGIONAL', () => {
    expect(normalizeMerchantType('OLD_REGIONAL')).toBe('REGIONAL');
    expect(isSelectableMerchantType('OLD_REGIONAL')).toBe(false);
  });

  it('uses Regional Merchant labels', () => {
    expect(getMerchantTypeLabel('REGIONAL')).toBe('Regional Merchant');
    expect(getMerchantCatalogTierLabel('REGIONAL')).toBe('Regional Merchants');
  });

  it('treats only REGIONAL as regional merchant type', () => {
    expect(merchantLocationRulesType('REGIONAL')).toBe('REGIONAL');
    expect(isRegionalMerchantType('REGIONAL')).toBe(true);
    expect(isRegionalMerchantType('NATIONAL')).toBe(false);
  });
});