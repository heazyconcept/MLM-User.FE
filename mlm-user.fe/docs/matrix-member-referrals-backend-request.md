# Matrix Chart Referral Drill Down

Draft for the backend team

## Requested behavior

Members report that the Matrix Chart only lets them see Level 1 referrals. Extend visibility through Level 13 so they can find indirect referrals. When a member clicks an occupied chart node, open that selected member’s referral list. Show the selected member’s Level 1 by default and allow the viewer to browse deeper levels within their own matrix.

For example, if Ada clicks Bisi and Bisi is on Ada’s Level 2, the first list shows the members immediately below Bisi in the matrix. They are on Bisi’s Level 1 and Ada’s Level 3. Changing the list to Level 2 shows the next layer below Bisi, on Ada’s Level 4.

## Current frontend behavior

The Entry Matrix chart already requests a tree rooted at the clicked member via `GET /referrals/me/matrix?username=<username>`. The separate level list calls `GET /referrals/me/matrix-level` with `level`, `page`, `limit`, and optional `search`. That request currently carries no selected member identifier. Please confirm whether the production depth limit comes from the chart response, the level-list response, or both.

## Proposed API change

Extend `GET /referrals/me/matrix-level` with an optional `rootUserId`. Use the signed-in member as the root when the parameter is omitted. Use the selected chart member’s stable user ID when it is supplied. Confirm that the chart response provides that ID for each occupied node and that members through Level 13 can be reached through the chart or its level navigation.

```http
GET /referrals/me/matrix-level?rootUserId=<bisi-user-id>&level=1&page=1&limit=20
```

- Interpret `level` as the exact matrix placement depth relative to the requested root. Include placements regardless of sponsorship. If the response identifies direct sponsorship, define whose sponsorship it refers to and keep it distinct from placement depth.
- Resolve the signed-in member from the session. Authorize the selected root inside that member’s matrix before returning rows or counts. Apply the same visibility scope to chart requests that specify a username.
- Proposed visibility limit is Level 13 measured from the signed-in member. For a selected member at Level 2, the deepest available relative level is 11. Return the maximum relative depth so the frontend can show the available levels. A selected member at Level 13 can open the list and gets an empty result.
- Keep the existing list response and pagination conventions. Add the selected root ID and maximum relative depth. Apply optional search and stable ordering before pagination. Return an empty list and zero total for a valid level with no matching members. Share the final contract with the frontend team.

## Acceptance criteria

1. A signed-in member can browse their own exact Levels 1 through 13. An indirect member on Level 13 appears when it has a placement there.
2. Clicking an occupied node opens the clicked member’s list at relative Level 1. Siblings in the viewer’s matrix and branches under other members are excluded.
3. Changing levels, searching, and paging keep the selected member as the root. Results and totals reflect that member’s branch and the selected level.
4. Clicking an empty chart slot leaves the list closed. An occupied node with no visible descendants opens an empty list.
5. A member outside the viewer’s authorized matrix cannot be used as a root, and a valid selected root cannot expose placements beyond the viewer’s Level 13.

## Decision to confirm

This draft interprets “that user’s list” as the selected member’s matrix placements, starting with their immediate matrix children. Confirm whether the business instead wants the selected member’s personally sponsored referrals. The two lists can differ when the matrix includes spillover.
