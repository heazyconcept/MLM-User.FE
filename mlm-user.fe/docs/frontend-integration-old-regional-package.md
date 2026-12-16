# Frontend integration — Regional fee catch-up

**Feature:** There is one Regional catalogue. The admin does not configure an Old Regional package. The API compares what each Regional merchant has paid with the current Regional fee. If they paid less, their dashboard shows the difference. After they pay it, they receive the current Regional product list.

Do not render an Old Regional configuration card, a “Set Up Configuration” action, or an `OLD_REGIONAL` availability label.

## Admin catalogue

`GET /admin/merchant-category-config` and `GET /merchants/category-config` return `REGIONAL`, `NATIONAL`, and `GLOBAL` only.

`PUT /admin/merchant-category-config/OLD_REGIONAL` is rejected. Keep editing the existing Regional row. Its fee is the configured amount. Its `onboardingItems` are the products and quantities a Regional merchant receives after their payment matches that fee.

Saving a larger Regional product list creates allocations only for active Regional merchants who have already paid the current fee. Merchants who paid less keep what they already have until they pay the difference.

Admin FE: see [MLM-admin.FE/docs/frontend-integration-regional-fee-catch-up.md](../../../MLM-admin.FE/docs/frontend-integration-regional-fee-catch-up.md).

## Merchant dashboard

`GET /merchants/me/upgrade-options` includes `packageBalance` for a Regional merchant.

```json
{
  "currentType": "REGIONAL",
  "packageBalance": {
    "configuredFee": 1500000,
    "amountPaid": 671000,
    "upgradeAmount": 829000
  }
}
```

`eligibleUpgrades` still lists National and Global. Each `upgradeAmount` is that tier’s fee minus `amountPaid`.

| Field | Meaning |
| --- | --- |
| `configuredFee` | Current Regional fee in the merchant’s currency |
| `amountPaid` | Registration payment plus any earlier catch-up payment |
| `upgradeAmount` | `configuredFee` minus `amountPaid`. `0` when they have paid the current fee |

`packageBalance` is `null` for National and Global merchants. Do not ask those merchants to pay a new fee.

When `upgradeAmount` is greater than 0, show pay the difference and display that amount. Do not hardcode it. The `829000` figure above is only an example of the subtraction.

Pay with the existing upgrade call. `targetType` is `REGIONAL` even though the merchant is already Regional:

```json
{
  "source": "REGISTRATION_WALLET",
  "targetType": "REGIONAL",
  "callbackUrl": "https://your-app.com/merchant/upgrade/callback"
}
```

Wallet payment applies immediately. Paystack returns `gatewayUrl`; on return, call `POST /merchants/merchant-upgrade/verify` with the payment `reference`.

After success, refresh `GET /merchants/me` and `GET /merchants/me/allocations`. `type` stays `REGIONAL`. New allocations are the gap between the current Regional catalogue and the quantities that merchant already has. `packageBalance.upgradeAmount` becomes `0`.

National and Global options in `eligibleUpgrades` are priced from the tier fee minus what this Regional merchant has actually paid, so the unpaid Regional gap is not left behind.

Full upgrade shapes: [frontend-integration-merchant-category-upgrade.md](./frontend-integration-merchant-category-upgrade.md).

## Marketplace

`availableMerchantTypes` stays `REGIONAL`, `NATIONAL`, and `GLOBAL`. Label `REGIONAL` as Regional Merchant. There is no Old Regional label.

## TypeScript

```ts
type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL';

interface RegionalPackageBalance {
  configuredFee: number;
  amountPaid: number;
  upgradeAmount: number;
}

interface MerchantUpgradeOptionsResponse {
  currentType: MerchantType;
  packageBalance: RegionalPackageBalance | null;
  eligibleUpgrades: Array<{
    merchantType: MerchantType;
    upgradeAmount: number;
    registrationPV: number;
    deliveryCommissionPct: number;
    productCommissionPct: number;
  }>;
}
```