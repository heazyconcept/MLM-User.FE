# Frontend implementation — unpaid merchant sell list

Send this document to the frontend. It covers the admin screen that chooses what unpaid merchants may sell, and the merchant screens that must follow that choice.

## What this feature does

Each merchant type has one current catalogue and one current fee: `REGIONAL`, `NATIONAL`, and `GLOBAL`.

A merchant is **unpaid** when they have paid less than the current fee for their type. The API reports that as `packageBalance.upgradeAmount > 0` on `GET /merchants/me/upgrade-options`.

The admin chooses the **complete list of products unpaid merchants of that type may sell**. That list can include products added after those merchants started. Every product an unpaid merchant should still sell must be on the list, including products they started with.

A merchant who has already paid the current fee is not limited by this list. They keep the full current catalogue.

This applies to Regional, National, and Global. There is no Old Regional catalogue to configure.

```text
Admin saves sell list for a type
        |
        v
Unpaid merchants of that type may sell only products on that list
        |
        |  merchant pays the difference
        v
Merchant keeps the full current catalogue
```

## Who is unpaid

Use the API amount. Do not hardcode fees or decide unpaid status from the merchant’s approval date.

`GET /merchants/me/upgrade-options`

```json
{
  "currentType": "REGIONAL",
  "packageBalance": {
    "configuredFee": 1500000,
    "amountPaid": 671000,
    "upgradeAmount": 829000
  },
  "eligibleUpgrades": []
}
```

| Field | Meaning |
| --- | --- |
| `configuredFee` | Current fee for the merchant’s type, in the merchant’s currency |
| `amountPaid` | Successful merchant registration payments plus earlier catch-up payments |
| `upgradeAmount` | `configuredFee` minus `amountPaid`. `0` means they have paid the current fee |

When `upgradeAmount` is greater than `0`, show pay-the-difference and display that amount.

Pay with the existing upgrade call. `targetType` is the merchant’s current type:

```json
{
  "source": "REGISTRATION_WALLET",
  "targetType": "REGIONAL",
  "callbackUrl": "https://your-app.com/merchant/upgrade/callback"
}
```

Wallet payment applies immediately. Paystack returns `gatewayUrl`. On return, call `POST /merchants/merchant-upgrade/verify` with the payment `reference`.

After success:

- Refresh `GET /merchants/me`, `GET /merchants/inventory`, and `GET /merchants/me/allocations`.
- `type` stays the same.
- `packageBalance.upgradeAmount` becomes `0`.
- Catalogue products that were turned off for sale are turned back on.
- New allocations are the gap between the current catalogue and quantities the merchant already has.

## Admin screen

Add a sell-list control on each merchant-type configuration card: Regional, National, and Global.

Suggested label: **Products unpaid merchants may sell**.

Suggested helper text: **Merchants who still owe the current fee for this type may sell only the products selected here. Merchants who have paid the current fee keep the full catalogue.**

### Load

`GET /admin/merchant-category-config`

Auth: admin bearer token. Permission: merchant categories.

Each row now includes:

```json
{
  "id": "uuid",
  "merchantType": "REGIONAL",
  "deliveryCommissionPct": 4,
  "productCommissionPct": 3.5,
  "registrationFeeUsd": 600,
  "registrationFeeNGN": 1500000,
  "registrationPV": 100,
  "onboardingProductId": null,
  "onboardingQuantity": null,
  "onboardingItems": [
    { "productId": "uuid-bible", "quantity": 40, "productName": "Holy Bible" },
    { "productId": "uuid-books", "quantity": 50, "productName": "Books" },
    { "productId": "uuid-corn", "quantity": 15, "productName": "Corn Vita" }
  ],
  "unpaidSellableProductIds": ["uuid-bible", "uuid-books", "uuid-corn"],
  "unpaidSellableProducts": [
    { "productId": "uuid-bible", "productName": "Holy Bible" },
    { "productId": "uuid-books", "productName": "Books" },
    { "productId": "uuid-corn", "productName": "Corn Vita" }
  ]
}
```

| Field | Type | Use on the screen |
| --- | --- | --- |
| `unpaidSellableProductIds` | `string[] \| null` | Saved product ids. `null` means the admin has not set a list yet. |
| `unpaidSellableProducts` | `{ productId, productName }[] \| null` | Same products, with names for display. `null` when no list is saved. |
| `onboardingItems` | array | Current catalogue for that type. Use this as the default picker source. |

When `unpaidSellableProductIds` is `null`, show an empty or unset state such as **No sell list saved yet**. Do not treat `null` as “sell nothing”.

When the value is `[]`, show that unpaid merchants of that type currently have no products selected for sale.

### Product picker

Load active products from `GET /admin/products?status=ACTIVE`.

The sell list is independent of catalogue quantities. A product can be on the sell list even when it was added to the catalogue after some merchants started.

A merchant can sell a product only when all of these are true:

- The product is in that type’s current catalogue (`onboardingItems`).
- The merchant already has that product assigned.
- The assignment is active for sale.

So the picker should offer the current catalogue products for that type. If a saved id is missing from the current catalogue, still show it from `unpaidSellableProducts`, and mark it as outside the current catalogue.

Saving the sell list does **not** give unpaid merchants new stock. Catalogue quantity increases still go only to merchants who have paid the current fee.

### Save

`PUT /admin/merchant-category-config/:type`

`:type` is `REGIONAL`, `NATIONAL`, or `GLOBAL`.

The body still requires the two commission fields. Send the current values from the GET response when the admin is only changing the sell list.

```json
{
  "deliveryCommissionPct": 4,
  "productCommissionPct": 3.5,
  "unpaidSellableProductIds": ["uuid-bible", "uuid-books", "uuid-corn"]
}
```

| Send | Result |
| --- | --- |
| Omit `unpaidSellableProductIds` | Saved list stays as it is. Use this when saving fees, commissions, or `onboardingItems` only. |
| Send an array, including `[]` | Replaces the saved list with exactly those product ids. |
| Send `null` | Clears the list. The API then leaves selling unchanged by this feature. |

Always send the **full** selected id list. Do not send only the ids that changed.

Each id must be an existing **ACTIVE** product. Duplicate ids are stored once.

You can send `unpaidSellableProductIds` in the same request as `onboardingItems`. After save, refresh `GET /admin/merchant-category-config`.

Success when only the sell list, fees, or commissions change:

```json
{
  "message": "Merchant category config updated"
}
```

When `onboardingItems` is also sent, the existing catalogue fields are still returned: `merchantsUpdated`, `allocationsCreated`, `catalogueDeactivated`, `catalogueReactivated`.

### What the API does after save

For active merchants of that type whose `upgradeAmount` is greater than `0`:

- Products on the saved list stay sellable when the merchant already has that product.
- Products not on the list are turned off for sale.
- Stock quantities and earlier allocations stay in place.
- Merchants who have paid the current fee are left unchanged.

The same apply step also runs when the API starts, if a list is already saved.

## Merchant screens

The merchant app does not receive the admin sell list. `GET /merchants/category-config` is unchanged and does not include `unpaidSellableProductIds`.

Use inventory and checkout responses.

### Inventory

`GET /merchants/inventory`

Keep every returned row. Use `isActive` to decide whether the merchant can sell or request that product.

```json
{
  "items": [
    {
      "merchantProductId": "uuid",
      "productId": "uuid-bible",
      "productName": "Holy Bible",
      "productSku": "BIBLE",
      "stockQuantity": 8,
      "authorizedQuantity": 8,
      "stockStatus": "IN_STOCK",
      "isActive": true,
      "hasOpenAdjustmentDispute": false,
      "pendingRequestedQuantity": null
    },
    {
      "merchantProductId": "uuid",
      "productId": "uuid-pads",
      "productName": "Writing Pads",
      "productSku": "PADS",
      "stockQuantity": 12,
      "authorizedQuantity": 12,
      "stockStatus": "IN_STOCK",
      "isActive": false,
      "hasOpenAdjustmentDispute": false,
      "pendingRequestedQuantity": null
    }
  ]
}
```

When `isActive` is `false`:

- Keep the row visible so historical stock remains visible.
- Disable sell and **Request Stock** for that product.
- Show a short status such as **Not available for sale**.

If the merchant still owes the current fee, also show the pay-the-difference action from `packageBalance`. After they pay, refresh inventory. Products that belong to the current catalogue become active again.

### Checkout and pickup

Pickup discovery and checkout already refuse products whose assignment is inactive. If checkout or a stock request returns an availability error, show the API message and refresh inventory.

Do not compute the unpaid sell list in the merchant app. The backend applies it.

## Errors

| Status | When | Frontend action |
| --- | --- | --- |
| `400` | `unpaidSellableProductIds` is not an array or `null` | Show `unpaidSellableProductIds must be an array or null` |
| `400` | An id is empty or not a string | Show `unpaidSellableProductIds must be an array of product ids` |
| `400` | An id is missing or the product is not ACTIVE | Show the API message, for example `Products not found or not ACTIVE: <id>` |
| `400` | Product is unavailable to that merchant type | Show the API message and refresh inventory or checkout availability |

## TypeScript

```ts
type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL';

interface UnpaidSellableProduct {
  productId: string;
  productName: string;
}

interface MerchantCategoryConfig {
  id: string;
  merchantType: MerchantType;
  deliveryCommissionPct: number;
  productCommissionPct: number;
  registrationFeeUsd: number | null;
  registrationFeeNGN: number | null;
  registrationPV: number | null;
  onboardingProductId: string | null;
  onboardingQuantity: number | null;
  onboardingItems: {
    productId: string;
    quantity: number;
    productName: string;
  }[];
  unpaidSellableProductIds: string[] | null;
  unpaidSellableProducts: UnpaidSellableProduct[] | null;
}

interface UpdateMerchantCategoryConfigBody {
  deliveryCommissionPct: number;
  productCommissionPct: number;
  registrationFeeUsd?: number | null;
  registrationFeeNGN?: number | null;
  registrationPV?: number | null;
  onboardingItems?: { productId: string; quantity: number }[] | null;
  unpaidSellableProductIds?: string[] | null;
}

interface PackageBalance {
  configuredFee: number;
  amountPaid: number;
  upgradeAmount: number;
}

interface MerchantInventoryItem {
  merchantProductId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  stockQuantity: number;
  authorizedQuantity: number;
  isActive: boolean;
}
```

## Frontend checklist

Admin:

- [ ] Show a sell-list picker on the Regional, National, and Global config cards.
- [ ] Load the saved list from `unpaidSellableProductIds` and `unpaidSellableProducts`.
- [ ] Treat `null` as unset, and `[]` as no products selected.
- [ ] Save the full selected id array on `PUT /admin/merchant-category-config/:type`.
- [ ] Include the current `deliveryCommissionPct` and `productCommissionPct` on that PUT.
- [ ] Omit `unpaidSellableProductIds` when the admin is not changing the sell list.
- [ ] Refresh the config after save.

Merchant:

- [ ] Use `packageBalance.upgradeAmount` to know whether the merchant still owes the current fee.
- [ ] Use `GET /merchants/inventory` `isActive` for sell and request-stock actions.
- [ ] Keep inactive rows visible, with sell and request actions disabled.
- [ ] After the merchant pays the difference, refresh inventory and allocations.
- [ ] Do not build a separate Old Regional config card or availability label.
