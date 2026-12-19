# Frontend integration — Merchant fee catch-up

**Feature:** Each merchant type has one catalogue. The API compares what that merchant has paid with the current fee for their type. If they paid less, their dashboard shows the difference. After they pay it, they receive that type’s current product list. This applies to Regional, National, and Global.

Do not render an Old Regional configuration card, a “Set Up Configuration” action, or an `OLD_REGIONAL` availability label.

## Admin catalogue

`GET /admin/merchant-category-config` and `GET /merchants/category-config` return `REGIONAL`, `NATIONAL`, and `GLOBAL` only.

`PUT /admin/merchant-category-config/OLD_REGIONAL` is rejected. Keep editing the existing Regional row. Its fee is the configured amount. Its `onboardingItems` are the products and quantities a Regional merchant receives after their payment matches that fee.

Saving a larger product list creates allocations only for active merchants of that type who have already paid its current fee. Merchants who paid less keep the package from their approval. Catalogue products and extra quantities already given to them are taken back, and products that were not in that package are removed from what they can sell. Paying the difference restores the current list for their type.

Admin FE: see [MLM-admin.FE/docs/frontend-integration-regional-fee-catch-up.md](../../../MLM-admin.FE/docs/frontend-integration-regional-fee-catch-up.md).

## Merchant dashboard

`GET /merchants/me/upgrade-options` includes `packageBalance` for every merchant type.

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

`eligibleUpgrades` lists higher tiers (e.g. National and Global for a Regional merchant). Each `upgradeAmount` is that tier’s fee minus `amountPaid`.

| Field | Meaning |
| --- | --- |
| `configuredFee` | Current fee for the merchant’s type, in the merchant’s currency |
| `amountPaid` | Registration payment plus any earlier catch-up payment |
| `upgradeAmount` | `configuredFee` minus `amountPaid`. `0` when they have paid the current fee |

When `upgradeAmount` is greater than 0, show pay the difference and display that amount. Do not hardcode it. The `829000` figure above is only an example of the subtraction.

Pay with the existing upgrade call. `targetType` is the merchant’s current type:

```json
{
  "source": "REGISTRATION_WALLET",
  "targetType": "REGIONAL",
  "callbackUrl": "https://your-app.com/merchant/upgrade/callback"
}
```

Wallet payment applies immediately. Paystack returns `gatewayUrl`; on return, call `POST /merchants/merchant-upgrade/verify` with the payment `reference`.

After success, refresh `GET /merchants/me` and `GET /merchants/me/allocations`. `type` stays the same. New allocations are the gap between the current catalogue for that type and the quantities that merchant already has. `packageBalance.upgradeAmount` becomes `0`.

Higher-tier options in `eligibleUpgrades` are priced from the target tier fee minus what the merchant has actually paid, so any unpaid fee gap for their current type is not left behind.

Full upgrade shapes: [frontend-integration-merchant-category-upgrade.md](./frontend-integration-merchant-category-upgrade.md).

After catch-up payment, inventory `isActive` is restored per admin sell list rules — see [frontend-integration-unpaid-merchant-sell-list.md](./frontend-integration-unpaid-merchant-sell-list.md).

## Marketplace

`availableMerchantTypes` stays `REGIONAL`, `NATIONAL`, and `GLOBAL`. Label `REGIONAL` as Regional Merchant. There is no Old Regional label.

## TypeScript

```ts
type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL';

/** Present on upgrade-options for any tier; name kept for API compatibility. */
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