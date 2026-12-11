# Security Specification — CassaComune

## 1. Data Invariants
1. **Owner-Isolated PII (`users`)**: User documents contain `email` and can only be read (`get`), created, or updated by `request.auth.uid == userId`. Listing `/users` is strictly forbidden.
2. **Space Membership Master Gate (`spaces`)**: Only authenticated users whose UID is in `spaces/{spaceId}.memberIds` (bounded to `1..12` members) can read or list that space.
3. **Subcollection Derivation (`expenses`, `shopping_items`)**: Access to `/spaces/{spaceId}/expenses/{expenseId}` and `/spaces/{spaceId}/shopping_items/{itemId}` is derived directly from parent `spaces/{spaceId}.memberIds` via `get()`. Membership removal immediately revokes all subcollection access.
4. **Atomic Invite Indexing (`inviteCodes`)**: Joining via 6-char code uses `allow get` on `/inviteCodes/{code}` (`allow list: if false` to prevent code scraping). Creating a space and its invite code requires atomic batch creation verified with `existsAfter()`.
5. **Verified Identity & Server Timestamps**: All writes require `request.auth.token.email_verified == true`, exact key allowlisting (`hasAll` + `hasOnly`), immutable ownership/creation fields (`createdBy`, `ownerId`, `createdAt`), and `request.time` server timestamp enforcement.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Email Spoof**: User with `email_verified: false` tries to create a space or expense.
2. **Cross-User PII Read**: Authenticated User B tries `get(/users/userA)` or `list(/users)`.
3. **Ghost Field Shadow Write**: Member creates an expense with extra field `isAdminApproved: true`.
4. **Invite Code Enumeration**: User tries `list(/inviteCodes)` to scrape all active space invite codes.
5. **Non-Member Space Read/List**: User C tries `get(/spaces/spaceA)` or `list(/spaces)` without `where('memberIds', 'array-contains', userC)`.
6. **Non-Member Expense Injection**: User C tries to create `/spaces/spaceA/expenses/exp1` while not in `spaceA.memberIds`.
7. **Unauthorized Owner Hijack**: Member B updates `/spaces/spaceA` trying to change `ownerId` or `createdBy` to `userB`.
8. **Silent Member Injection**: User C tries to update `/spaces/spaceA` adding `userD` (another UID) into `memberIds`.
9. **ID Poisoning (1MB String)**: Member tries to create `/spaces/spaceA/expenses/<200-char-junk>` or with invalid characters (`../hack`).
10. **Negative or Zero Amount Poisoning**: Member creates an expense with `amountCents: -500` or `amountCents: 0`.
11. **Backdated Client Timestamp Forgery**: Member submits `createdAt: Timestamp(2020-01-01)` instead of server timestamp `request.time`.
12. **Payer Spoofing Outside Space**: Member sets `paidBy: "outsiderUid"` on an expense inside `spaceA`.
