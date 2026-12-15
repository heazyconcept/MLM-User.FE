# Frontend integration — Old Regional package

**Feature:** Regional merchants are split into two catalogues. An existing merchant who paid less than the current New Regional fee stays on **Old Regional** until they pay the difference. Fees, product lists, and quantities come from merchant category config. Do not hardcode the balance, the unit counts, or product names.

## Labels

| API value | Label |
| --- | --- |
| `OLD_REGIONAL` | Old Regional Merchant |
| `REGIONAL` | New Regional Merchant |
| `NATIONAL` | National Merchant |
| `GLOBAL` | Global Merchant |

`REGIONAL` remains the value for the current package. National and Global are unchanged.

## Who sees what

- **Application and unpaid profile type picker:** `REGIONAL`, `NATIONAL`, `GLOBAL` only. `POST /merchants/apply` and `PATCH /merchants/me` reject `OLD_REGIONAL`.
- **Merchant dashboard:** when `GET /merchants/me` returns `type: OLD_REGIONAL`, keep that merchant on the old package and show a way to pay the difference.
- **Admin catalogue:** four configs, including `OLD_REGIONAL`.
- **Marketplace:** `availableMerchantTypes` may include `OLD_REGIONAL`. A product that is only on the new catalogue lists `REGIONAL` and does not list `OLD_REGIONAL`.

`GET /merchants/category-config` and `GET /admin/merchant-category-config` can both return `OLD_REGIONAL`. Use that row for the admin catalogue and for comparing packages. Do not offer it as a type a new merchant can apply for.

## Merchant dashboard — pay the difference

`GET /merchants/me/upgrade-options` (active merchants only).

When `currentType` is `OLD_REGIONAL`, `eligibleUpgrades` includes `REGIONAL`. That option is the balance: the New Regional fee minus the Old Regional fee, in the merchant’s registration currency. Display `upgradeAmount` from this response. Higher tiers (`NATIONAL`, `GLOBAL`) may also be present; each amount is that tier’s fee minus the Old Regional fee.

```json
{
  "currentType": "OLD_REGIONAL",
  "eligibleUpgrades": [
    {
      "merchantType": "REGIONAL",
      "upgradeAmount": 829000,
      "registrationPV": 100,
      "deliveryCommissionPct": 4,
      "productCommissionPct": 3
    }
  ]
}
```

The `829000` figure above is an example of what the API returns when the stored fees differ by that amount. If an admin changes either fee, the next response changes. Copy:

- Show “Pay the difference to become a New Regional Merchant” and the API `upgradeAmount`.
- Do not recompute the balance in the client.

Pay with the existing upgrade calls:

| Method | Path |
| --- | --- |
| `POST` | `/merchants/merchant-upgrade/initiate` |
| `POST` | `/merchants/merchant-upgrade/verify` |

Request body for the balance payment:

```json
{
  "source": "REGISTRATION_WALLET",
  "targetType": "REGIONAL",
  "callbackUrl": "https://your-app.com/merchant/upgrade/callback"
}
```

`source` is `REGISTRATION_WALLET`, `CASH_WALLET`, or `PAYSTACK`. Wallet payment applies immediately. Paystack returns `gatewayUrl`; on return, call verify with the payment `reference`.

After success, refresh:

- `GET /merchants/me` — `type` is `REGIONAL`
- `GET /merchants/me/allocations` — new supply is the gap between the new catalogue and what that merchant already has allocated

Registration PV does not increase when both catalogues keep the same `registrationPV`. Upline registration commission runs on the fee difference only.

Full request and error shapes: [frontend-integration-merchant-category-upgrade.md](./frontend-integration-merchant-category-upgrade.md).

## Admin catalogue

`GET /admin/merchant-category-config` returns one row per type, including `OLD_REGIONAL`.

`PUT /admin/merchant-category-config/OLD_REGIONAL` and `PUT /admin/merchant-category-config/REGIONAL` save that catalogue only.

- Label `OLD_REGIONAL` **Old Regional Merchant** and `REGIONAL` **New Regional Merchant**.
- The balance merchants pay is the difference of the two rows’ fees (`registrationFeeNGN` for NGN, `registrationFeeUsd` for USD). Save both fees before expecting a balance.
- `onboardingItems` is the assigned products and quantities. Removing a product from Old Regional, or setting a lower quantity there, is how that package stays smaller. The API does not have a special case for any product name.
- Saving the **New Regional** list creates allocations only for active `REGIONAL` merchants. It does not change Old Regional merchants.
- Saving the **Old Regional** list creates allocations only for active `OLD_REGIONAL` merchants.

Existing Regional merchants are not moved when a catalogue is saved. After both fees are set and the Old Regional product list is non-empty, the backend classification command assigns `OLD_REGIONAL` to Regional merchants whose original registration payment is below the current New Regional fee. Merchants who already paid the current fee stay `REGIONAL`. National and Global merchants are not classified.

## Marketplace

Read `availableMerchantTypes` on `GET /products`, `GET /public/products`, and the product detail routes. Render the tiers under the purchase buttons.

| API value | Label |
| --- | --- |
| `OLD_REGIONAL` | Old Regional Merchants |
| `REGIONAL` | New Regional Merchants |
| `NATIONAL` | National Merchants |
| `GLOBAL` | Global Merchants |

A product withheld from the old catalogue omits `OLD_REGIONAL` even when `REGIONAL` is present. For a merchant account, disable purchase when `GET /merchants/me` → `type` is not in `availableMerchantTypes`. The same rule is enforced on checkout.

Old Regional and New Regional both use `regionalMerchantPv` when a merchant fulfills an order. There is no separate Old Regional PV field.

## TypeScript

```ts
type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL' | 'OLD_REGIONAL';

type SelectableMerchantType = Exclude<MerchantType, 'OLD_REGIONAL'>;

const MERCHANT_TYPE_LABELS: Record<MerchantType, string> = {
  OLD_REGIONAL: 'Old Regional Merchant',
  REGIONAL: 'New Regional Merchant',
  NATIONAL: 'National Merchant',
  GLOBAL: 'Global Merchant',
};
```

Use `SelectableMerchantType` on apply and on profile type changes. Use `MerchantType` for `GET /merchants/me`, upgrade options, category config, and `availableMerchantTypes`.