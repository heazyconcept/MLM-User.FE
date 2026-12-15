# Backend request: filter merchant orders by buyer username

## Context

Merchants with large assigned-order lists (100+) need to find a buyer by **username** from **Merchant centre → Orders**. The member FE paginates with `limit` / `offset` (default 20), so filtering must be server-side.

**Observed (2025-12-15):** `GET /merchants/orders?username=…` against production returns **400 Bad Request** (DTO validation rejects unknown query param). Member FE uses a temporary client-side fallback until this ships.

## Endpoint

`GET /merchants/orders` (existing; MerchantGuard, orders where `assignedMerchantId = merchant.id`)

## New query parameter

| Param | Type | Required | Behavior |
|-------|------|----------|----------|
| `username` | string | No | Trim whitespace. Strip leading `@` if present. Case-insensitive match on buyer username (`buyerUsername` and/or joined `user.username`). **Partial match** recommended (`ILIKE %term%`). Omitted or empty = no username filter (current behavior). |

Compatible with existing `status`, `fromDate`, `toDate`, `channel`, `limit`, `offset`.

## Response

Unchanged: `{ orders, total, limit, offset }` where `total` reflects the filtered count.

## Acceptance

1. Merchant with 163 assigned orders: `GET /merchants/orders?username=nneka&limit=20&offset=0` returns only matching buyers and correct `total`.
2. `GET /merchants/orders?username=@nnekasor` behaves like `username=nnekasor`.
3. `GET /merchants/orders?status=ASSIGNED_TO_MERCHANT&username=foo` applies both filters.

## Frontend

Member FE sends `username` when the merchant uses **Search by username** on `/merchant/orders` (see `MerchantService.fetchOrders`).