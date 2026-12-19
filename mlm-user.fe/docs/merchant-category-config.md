# Merchant category config (admin & frontend)

Configures **per–merchant-type** settings: commissions, registration (merchant) fee, **instant registration PV**, and **onboarding products** — the list of products (and quantities) transferred to a merchant when they are approved, and fanned out to existing ACTIVE merchants of that type when the list grows.

Admin UI: [MLM-admin.FE](../../../MLM-admin.FE) category config screens. Fee catch-up when catalogue/fees change: [frontend-integration-regional-fee-catch-up.md](./frontend-integration-regional-fee-catch-up.md). Unpaid merchant sell list: [frontend-integration-unpaid-merchant-sell-list.md](./frontend-integration-unpaid-merchant-sell-list.md).

---

## Overview

- **Merchant types:** `REGIONAL`, `NATIONAL`, `GLOBAL`. There is no Old Regional catalogue to configure. Merchants who paid less than the current fee for their type pay the difference on their dashboard (`packageBalance`). See [frontend-integration-regional-fee-catch-up.md](./frontend-integration-regional-fee-catch-up.md).
- **Admin** can read and update config per type.
- **Frontend** (e.g. merchant application flow) can read config to show registration fee and onboarding product list; the same config is returned by the admin GET and by the public/merchant-facing config endpoint.
- **`productCommissionPct`** and **`deliveryCommissionPct`** drive merchant product purchase and delivery earnings — see [frontend-integration-merchant-product-earnings.md](./frontend-integration-merchant-product-earnings.md).

When a merchant is **approved**, the backend:

1. Credits **instant registration PV** to the merchant user (tier-specific; see `registrationPV`).
2. Creates one **allocation** per onboarding item (e.g. 40 Bibles, 50 books, 30 writing pads).

The merchant then **accepts each allocation** to receive stock. **Accept allocation** is used **after the merchant has physically received** the stock; the frontend can label the action e.g. “I have received this stock” or “Accept”.

**Default instant registration PV (when `registrationPV` is null in DB):**

| Merchant type | PV |
| --- | --- |
| `REGIONAL` | 100 |
| `NATIONAL` | 320 |
| `GLOBAL` | 1,200 |

PV is credited on **admin approval** only — not when the merchant fee is paid.

**Registration fee defaults (when `registrationFeeUsd` is null):** Regional $600, National $3,000, Global $10,000 (NGN equivalents at 1 USD = ₦1,000 when applicable). See [frontend-integration-merchant-category-upgrade.md](./frontend-integration-merchant-category-upgrade.md).

**PUT fee fields:** API examples use `registrationFeeUsd`. Production may also accept `registrationFeeNGN` on admin PUT — confirm with backend; admin FE may send NGN for local ops.

---

## Admin endpoints

**Auth:** Admin only (`Authorization: Bearer <token>`, role `ADMIN`).

### Get all configs

- **`GET /admin/merchant-category-config`**

**Response:** `200 OK` — array of configs, one per merchant type.

```json
[
  {
    "id": "uuid",
    "merchantType": "REGIONAL",
    "deliveryCommissionPct": 4,
    "productCommissionPct": 3.5,
    "registrationFeeUsd": 600,
    "registrationPV": 100,
    "onboardingProductId": null,
    "onboardingQuantity": null,
    "onboardingItems": [
      { "productId": "uuid-bible", "quantity": 40, "productName": "Holy Bible" },
      { "productId": "uuid-books", "quantity": 50, "productName": "Books" },
      { "productId": "uuid-pads", "quantity": 30, "productName": "Writing Pads" }
    ]
  }
]
```

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Config row id. |
| `merchantType` | `REGIONAL` \| `NATIONAL` \| `GLOBAL` | Merchant tier. |
| `deliveryCommissionPct` | number | Delivery commission % (e.g. 4, 6, 10). |
| `productCommissionPct` | number | Product commission % on approval (e.g. 3, 4, 8). |
| `registrationFeeUsd` | number \| null | Merchant/registration fee in **USD**. `null` = use system default for that type. |
| `registrationPV` | number \| null | **Instant registration PV** credited on admin approval. `null` = tier default. Public `GET /merchants/category-config` returns the **resolved** value. |
| `onboardingProductId` | string \| null | Deprecated; prefer `onboardingItems`. |
| `onboardingQuantity` | number \| null | Deprecated; prefer `onboardingItems`. |
| `onboardingItems` | array | **Preferred.** `{ productId, quantity, productName? }`. `productName` read-only from catalog. |

### Update config for one type

- **`PUT /admin/merchant-category-config/:type`**

**:type** — `REGIONAL`, `NATIONAL`, or `GLOBAL`. `OLD_REGIONAL` is rejected.

**Response:** `200 OK`

```json
{
  "message": "Merchant category config updated",
  "merchantsUpdated": 3,
  "allocationsCreated": 3
}
```

`merchantsUpdated` and `allocationsCreated` are included when `onboardingItems` (or legacy single-product fields) is sent. They are `0` when the list is unchanged, products were only removed, or there are no ACTIVE merchants of that type. Omitted when the request only updates commissions/fees/PV (no onboarding list).

Request body, validation, and backward compatibility: same as API reference in admin `merchant-category-config.md` pointer or backend OpenAPI.

---

## Merchant / public config

- **`GET /merchants/category-config`** — response `{ "configs": [ ... ] }` with the same fields as admin GET; **`registrationPV`** and fees are **resolved** when null in DB.

---

## Behaviour summary

| Action | Result |
| --- | --- |
| Admin updates `onboardingItems` | Stored per type. Replaces previous list. **Delta fanned out** to **ACTIVE** merchants of that type: new products (full qty) and quantity increases become PENDING allocations (`source: CATEGORY`). Merchants who have not paid the current fee for that type are skipped; catalogue takeback rules apply per [frontend-integration-regional-fee-catch-up.md](./frontend-integration-regional-fee-catch-up.md). Applies to Regional, National, and Global. Admin dispatches; merchant confirms receipt. Same list / removals / decreases do **not** create allocations. **PENDING** merchant applications are skipped (full current list on approval). |
| Admin updates `registrationFeeUsd` / fee | Stored per type; `null` uses default. |
| Admin updates `registrationPV` | Stored per type; `null` uses 100 / 320 / 1,200. |
| Merchant approved | Instant registration PV credited, then one allocation per `onboardingItems` entry. |
| Frontend display | Resolved fee, `registrationPV`, and `onboardingItems` on apply/upgrade UI. |

---

## TypeScript (frontend)

```ts
type MerchantType = 'REGIONAL' | 'NATIONAL' | 'GLOBAL';

interface OnboardingItem {
  productId: string;
  quantity: number;
  productName?: string;
}

interface MerchantCategoryConfig {
  id: string;
  merchantType: MerchantType;
  deliveryCommissionPct: number;
  productCommissionPct: number;
  registrationFeeUsd: number | null;
  registrationPV: number | null;
  onboardingProductId: string | null;
  onboardingQuantity: number | null;
  onboardingItems: OnboardingItem[];
}
```

Member FE helpers: `resolveRegistrationPv` / `resolveRegistrationFeeUsd` in `core/utils/merchant-category-config.util.ts`.