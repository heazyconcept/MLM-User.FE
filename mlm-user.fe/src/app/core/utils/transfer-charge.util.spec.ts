import { describe, expect, it } from 'vitest';
import {
  creditedTransferAmount,
  isChargedTransferSource,
  mapTransferChargeResponse,
} from './transfer-charge.util';

describe('transfer-charge.util', () => {
  it('charges only CASH sources', () => {
    expect(isChargedTransferSource('CASH')).toBe(true);
    expect(isChargedTransferSource('REGISTRATION')).toBe(false);
    expect(isChargedTransferSource('VOUCHER')).toBe(false);
    expect(isChargedTransferSource('LEGACY_VOUCHER')).toBe(false);
  });

  it('maps charged transfer response fields', () => {
    const mapped = mapTransferChargeResponse(
      {
        transferId: 'tr-1',
        amount: 20000,
        feeAmount: 1000,
        netAmount: 19000,
        feeRate: 0.05,
      },
      20000,
    );
    expect(mapped).toEqual({
      transferId: 'tr-1',
      amount: 20000,
      feeAmount: 1000,
      netAmount: 19000,
      feeRate: 0.05,
    });
  });

  it('maps nested snake_case payloads and falls back to the typed amount', () => {
    const mapped = mapTransferChargeResponse(
      {
        data: {
          transfer_id: 'tr-2',
          amount: 5000,
          fee_amount: 0,
          net_amount: 5000,
          fee_rate: 0,
        },
      },
      5000,
    );
    expect(mapped.transferId).toBe('tr-2');
    expect(mapped.netAmount).toBe(5000);
    expect(creditedTransferAmount(mapped, 5000)).toBe(5000);
  });
});
