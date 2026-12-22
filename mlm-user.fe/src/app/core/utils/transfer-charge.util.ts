export interface TransferChargeResult {
  transferId: string;
  amount: number;
  feeAmount: number;
  netAmount: number;
  feeRate: number;
}

/** Fixed wallet-transfer charge. Bank cashout still uses GET /withdrawals/cashout-policy. */
export const TRANSFER_FEE_RATE = 0.03;

export function isChargedTransferSource(fromWalletType: string | null | undefined): boolean {
  return fromWalletType === 'CASH';
}

export function mapTransferChargeResponse(
  raw: unknown,
  fallbackAmount: number,
): TransferChargeResult {
  const obj = (raw as Record<string, unknown> | null) ?? {};
  const nested = obj['data'];
  const data =
    nested && typeof nested === 'object' ? (nested as Record<string, unknown>) : obj;

  const amount = readNumber(data['amount'], fallbackAmount);
  const feeAmount = readNumber(data['feeAmount'] ?? data['fee_amount'], 0);
  const netRaw = data['netAmount'] ?? data['net_amount'];
  const parsedNet = netRaw == null ? amount - feeAmount : Number(netRaw);
  const netAmount = Number.isFinite(parsedNet) ? parsedNet : amount;

  return {
    transferId: String(data['transferId'] ?? data['transfer_id'] ?? ''),
    amount,
    feeAmount,
    netAmount,
    feeRate: readNumber(data['feeRate'] ?? data['fee_rate'], 0),
  };
}

export function creditedTransferAmount(
  response: Pick<TransferChargeResult, 'amount' | 'netAmount'> | null | undefined,
  fallbackAmount: number,
): number {
  if (response?.netAmount != null && Number.isFinite(response.netAmount)) {
    return response.netAmount;
  }
  if (response?.amount != null && Number.isFinite(response.amount)) {
    return response.amount;
  }
  return fallbackAmount;
}

function readNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
