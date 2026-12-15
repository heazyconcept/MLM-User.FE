# Frontend integration: Merchant Orders username search

Member route: **`/merchant/orders`** (Merchant centre → Orders).

## Problem

Merchants with many assigned orders (e.g. 100+) only see **20 orders per page**. Finding a buyer by username by paging through the list is impractical. Search must be **server-side** on the existing list endpoint.

## API

**`GET /merchants/orders`** — unchanged path and response shape.

Optional query parameter:

| Param | When sent | Notes |
|-------|-----------|--------|
| `username` | User taps **Search** with non-empty input | Trim; strip leading `@`; member FE sends normalized value |

Works with existing `status`, `fromDate`, `toDate`, `channel`, `limit`, `offset`.

Contract details: [MERCHANTS_API.md](./MERCHANTS_API.md) (§ GET /merchants/orders).

If the API does not yet accept `username` (production may return **400 Bad Request** on `?username=`), share [BACKEND_REQUEST_MERCHANT_ORDERS_USERNAME_SEARCH.md](./BACKEND_REQUEST_MERCHANT_ORDERS_USERNAME_SEARCH.md) with the backend team.

**Interim behaviour:** on **400** with a `username` query, `MerchantService.fetchOrders` loads assigned orders without that param (paginated, up to **1,000** rows), filters by buyer username in the browser, and paginates locally. The orders page shows a short amber notice while this fallback is active.

## Member FE implementation

| Area | File |
|------|------|
| Query param on fetch | `src/app/services/merchant.service.ts` — `MerchantOrdersQueryParams.username`, `fetchOrders()` |
| UI + URL state | `src/app/pages/merchant/merchant-orders/merchant-orders.component.ts` / `.html` |

### UX

- **Search by username** input + **Search** button (mobile-friendly row next to status filter).
- **`?username=`** query param synced on search / clear (works with `?status=`).
- Hint: “Showing orders for …” when a filter is active.
- Empty state distinguishes **no orders** vs **no matches** for the username.
- **Clear search** resets param and reloads the full list.

### Display fields on list rows (unchanged)

Buyer line uses `buyerUsername ?? user.username ?? user.email` — search is **username only**, not phone.

## Manual QA

1. Log in as an active merchant with many assigned orders.
2. Open `/merchant/orders` — confirm list and total count load.
3. Enter a partial username from a known order → **Search** — list and total shrink to matches.
4. Combine **status** dropdown + username search.
5. **Clear search** — full list returns.
6. Reload with `?username=someuser` in the URL — same filtered results.
7. Unknown username — “No matching orders” empty state.

## Tests

`merchant-fetch-orders.spec.ts` asserts `username` is sent (with `@` stripped).