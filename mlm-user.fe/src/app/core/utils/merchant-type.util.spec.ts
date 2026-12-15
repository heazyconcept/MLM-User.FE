import { describe, it, expect } from 'vitest';
import {
  getMerchantCatalogTierLabel,
  getMerchantTypeLabel,
  isMerchantType,
  isRegionalMerchantType,
  isSelectableMerchantType,
  merchantLocationRulesType,
} from './merchant-type.util';

describe('merchant-type.util', () => {
  it('identifies merchant types', () => {
    expect(isMerchantType('OLD_REGIONAL')).toBe(true);
    expect(isMerchantType('REGIONAL')).toBe(true);
    expect(isMerchantType('UNKNOWN')).toBe(false);
  });

  it('OLD_REGIONAL is not selectable for apply', () => {
    expect(isSelectableMerchantType('REGIONAL')).toBe(true);
    expect(isSelectableMerchantType('OLD_REGIONAL')).toBe(false);
  });

  it('uses doc labels', () => {
    expect(getMerchantTypeLabel('OLD_REGIONAL')).toBe('Old Regional Merchant');
    expect(getMerchantTypeLabel('REGIONAL')).toBe('New Regional Merchant');
    expect(getMerchantCatalogTierLabel('OLD_REGIONAL')).toBe('Old Regional Merchants');
    expect(getMerchantCatalogTierLabel('REGIONAL')).toBe('New Regional Merchants');
  });

  it('maps OLD_REGIONAL to REGIONAL for location rules', () => {
    expect(merchantLocationRulesType('OLD_REGIONAL')).toBe('REGIONAL');
    expect(merchantLocationRulesType('NATIONAL')).toBe('NATIONAL');
  });

  it('isRegionalMerchantType covers old and new regional', () => {
    expect(isRegionalMerchantType('OLD_REGIONAL')).toBe(true);
    expect(isRegionalMerchantType('REGIONAL')).toBe(true);
    expect(isRegionalMerchantType('GLOBAL')).toBe(false);
  });
});