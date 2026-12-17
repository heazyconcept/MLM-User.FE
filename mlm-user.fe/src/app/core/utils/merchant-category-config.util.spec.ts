import { describe, expect, it } from 'vitest';
import {
  resolveRegistrationFeeNgn,
  resolveRegistrationFeeUsd,
  resolveRegistrationPv,
} from './merchant-category-config.util';

describe('merchant-category-config.util', () => {
  it('resolveRegistrationPv uses tier defaults when null', () => {
    expect(resolveRegistrationPv('REGIONAL', null)).toBe(100);
    expect(resolveRegistrationPv('NATIONAL', undefined)).toBe(320);
    expect(resolveRegistrationPv('GLOBAL', null)).toBe(1200);
  });

  it('resolveRegistrationPv keeps explicit values', () => {
    expect(resolveRegistrationPv('REGIONAL', 150)).toBe(150);
  });

  it('resolveRegistrationFeeUsd uses tier defaults when null', () => {
    expect(resolveRegistrationFeeUsd('REGIONAL', null)).toBe(600);
    expect(resolveRegistrationFeeUsd('NATIONAL', null)).toBe(3000);
    expect(resolveRegistrationFeeUsd('GLOBAL', null)).toBe(10000);
  });

  it('resolveRegistrationFeeNgn uses tier defaults when null', () => {
    expect(resolveRegistrationFeeNgn('REGIONAL', null)).toBe(600_000);
    expect(resolveRegistrationFeeNgn('GLOBAL', null)).toBe(10_000_000);
  });
});