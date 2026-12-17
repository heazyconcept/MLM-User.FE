import type { MerchantType } from './merchant-type.util';

const DEFAULT_REGISTRATION_PV: Record<MerchantType, number> = {
  REGIONAL: 100,
  NATIONAL: 320,
  GLOBAL: 1200,
};

const DEFAULT_REGISTRATION_FEE_USD: Record<MerchantType, number> = {
  REGIONAL: 600,
  NATIONAL: 3000,
  GLOBAL: 10000,
};

/** NGN equivalents at 1 USD = ₦1,000 (matches category-upgrade docs). */
const DEFAULT_REGISTRATION_FEE_NGN: Record<MerchantType, number> = {
  REGIONAL: 600_000,
  NATIONAL: 3_000_000,
  GLOBAL: 10_000_000,
};

export function resolveRegistrationPv(
  merchantType: MerchantType,
  raw: number | null | undefined,
): number {
  if (raw != null && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return DEFAULT_REGISTRATION_PV[merchantType];
}

export function resolveRegistrationFeeUsd(
  merchantType: MerchantType,
  raw: number | null | undefined,
): number {
  if (raw != null && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return DEFAULT_REGISTRATION_FEE_USD[merchantType];
}

export function resolveRegistrationFeeNgn(
  merchantType: MerchantType,
  raw: number | null | undefined,
): number {
  if (raw != null && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return DEFAULT_REGISTRATION_FEE_NGN[merchantType];
}