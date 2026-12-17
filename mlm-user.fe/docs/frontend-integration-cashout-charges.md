# Frontend Integration: Cashout charge and voucher gate

Date: 2026-10-25

Every bank cashout now shows a payout notice, a 5% charge, and the amount that will reach the bank. Cashout is blocked while the network product voucher is ₦10,000 or more.

Applies to:

- Withdrawals (`POST /withdrawals/request`)
- Legacy cashout (`POST /legacy/cashout/withdraw`)
- Caucus cashout (`POST /caucus/cashout/withdraw`)

Related: [Admin profit reports](./frontend-integration-admin-profit-reports.md)

Admin FE: [MLM-admin.FE/docs/frontend-integration-cashout-charges.md](../../../MLM-admin.FE/docs/frontend-integration-cashout-charges.md)

---

## Policy

`GET /withdrawals/cashout-policy`

Auth: Bearer token, registration paid. No cash-wallet eligibility check. Call it from all three cashout pages.

```json
{
  "feeRate": 0.05,
  "voucherLimitNgn": 10000,
  "voucherBalanceNgn": 4500,
  "canCashout": true,
  "blockReason": null,
  "payoutNotice": "Withdrawals are paid within 24 to 72 hours on working days. We do not pay on weekends."
}
```

| Field | Use |
|-------|-----|
| `payoutNotice` | Show this sentence on the withdrawals page, the Legacy cashout page, and the Caucus cashout page |
| `feeRate` | `0.05`. Preview while the member types |
| `canCashout` | `false` disables submit |
| `blockReason` | Show this when `canCashout` is false. It is null when cashout is allowed |
| `voucherBalanceNgn` | Network product voucher, in naira, including for a USD member |
| `voucherLimitNgn` | `10000`. Cashout is allowed only while the voucher is **under** this |

A missing product voucher is balance `0` and cashout is allowed. The Legacy product voucher does not count.

When blocked, submit returns `400` with message: `Cashout is available when your product voucher is under ₦10,000.`

Admin approval does not run this check again. A request that was allowed stays approvable if the product voucher later reaches ₦10,000, including from the autoship sweep. A new request is still blocked while the voucher is at or above the limit.

---

## Charge preview

The member types the amount that leaves the wallet. The 5% is deducted from that amount. It is not added on top. The bank transfer is made outside the system, for the amount that is left.

A wallet of ₦20,000 can request ₦20,000. The charge is ₦1,000 and the bank receives ₦19,000. Do not require ₦21,000.

While typing, in the withdrawal currency:

- fee = half-up to 2 decimal places of `amount * feeRate`
- net = amount − fee

Use `feeRate` from `GET /withdrawals/cashout-policy`. Do not hard-code a second rate.

USD members use the same 5% in USD. Caucus cashout is always naira.

## Confirm before submit

On every cashout form (network withdrawal, Legacy cashout, and Caucus cashout), do not call the submit endpoint when the member presses the button. Open a confirmation prompt first. The prompt shows three lines, in the withdrawal currency:

| Line | ₦20,000 request |
|------|-----------------|
| You are requesting | ₦20,000 |
| Admin charge (5%) | ₦1,000 |
| Amount that will hit the bank | ₦19,000 |

Confirm submits the typed amount (`20000`), not the bank amount. Cancel closes the prompt and does not create a withdrawal. If the wallet cannot cover the typed amount, the API returns `Insufficient balance` and no withdrawal is created. The office later sends the bank amount. The wallet is debited the typed amount only when an admin approves.

---

## After submit

Cash and Legacy withdrawals return the withdrawal object. New rows always include:

| Field | Meaning |
|-------|---------|
| `amount` | Amount leaving the wallet |
| `feeAmount` | 5% charge |
| `netAmount` | Amount the office sends to the bank |

Caucus `POST /caucus/cashout/withdraw` returns the same split on `data`:

```json
{
  "status": "success",
  "data": {
    "id": "withdrawal-uuid",
    "amountNgn": 100000,
    "feeAmount": 5000,
    "netAmount": 95000,
    "currency": "NGN",
    "status": "PENDING"
  }
}
```

History (`GET /withdrawals`, `GET /withdrawals/:id`, and the admin withdrawal queue) returns `feeAmount` and `netAmount`.

`GET /admin/withdrawals` also returns `summary.pendingByCurrency` for the withdrawal queue and `summary.paidByCurrency` for withdrawal history. Both objects have numeric `NGN` and `USD` fields in the original bank payout currencies. Display the currencies separately.

**Summary buckets (target after backend alignment):** Operations historically treat **Approve** as bank payout completed. **`paidByCurrency`** should sum `APPROVED` and `PAID`; **`pendingByCurrency`** should sum only `PENDING` and `PROCESSING`. Until the API is updated, some environments still put `APPROVED` in `pendingByCurrency` (see [BACKEND_REQUEST_WITHDRAWAL_SUMMARY_APPROVED_AS_PAID.md](../../../MLM-admin.FE/docs/BACKEND_REQUEST_WITHDRAWAL_SUMMARY_APPROVED_AS_PAID.md)).

Both totals use `netAmount` with `amount` as the fallback for older withdrawals. The totals apply the user, wallet type, search, and request date filters across every page. The table's `status` filter also applies to the row count in `total`. Pagination applies to `data`.

`feeAmount: null` is a withdrawal created before this charge. There is no deduction. The bank amount is `amount`. Do not invent a 5% line on those rows.

---

## Admin queue

On each withdrawal row show:

- Wallet amount (`amount`)
- Fee (`feeAmount`, or none when null)
- Bank amount (`netAmount`, or `amount` when `netAmount` is null)

Mark paid is unchanged. It means the transfer was sent. The office sends the bank amount, not the wallet amount.

The wallet is debited the full `amount` on approve. The 5% is company profit and appears on the profit report as `CASHOUT_FEE`.