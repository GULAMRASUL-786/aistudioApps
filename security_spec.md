# LedgerParse Firestore Security Specification

## 1. Data Invariants
1. Every user account document `/users/{userId}` can only be read, created, or updated by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every conversion job `/users/{userId}/conversions/{jobId}` must belong to an existing user account (`exists(/databases/$(database)/documents/users/$(userId))`), never store raw financial documents or transaction lines, and must enforce a mandatory `expiresAt` timestamp within 25 hours of `request.time`.
3. Once a conversion job transitions to terminal state `purged`, it cannot be mutated back to `completed`.
4. Every API key `/users/{userId}/apiKeys/{keyId}` must belong to an existing user account, store only a masked prefix and SHA-256 hash (`keyHash`), start in `active` status, and only transition from `active` to `revoked`.
5. All document IDs (`userId`, `jobId`, `keyId`) are hardened to `^[a-zA-Z0-9_\-]+$` with max length 128 characters.
6. All `createdAt` and `updatedAt` timestamps must match `request.time` (server timestamps).

## 2. Adversarial Payloads Audited
1. Unauthenticated read/write to `/users/{uid}` -> DENIED
2. Unverified email token (`email_verified: false`) attempting write -> DENIED
3. Cross-user read/list/write on `/users/{otherUid}/conversions` -> DENIED
4. Shadow field injection (`isAdmin: true`) on `/users/{uid}` create -> DENIED
5. Oversized string (>200 chars) in `fileName` or `userId` > 128 chars -> DENIED
6. Client-forged `createdAt` timestamp not equal to `request.time` -> DENIED
7. Missing or extended `expiresAt` (>25 hours) on `ConversionJob` create -> DENIED
8. Negative `creditsRemaining` or `creditsRemaining > 100000` -> DENIED
9. Updating `ConversionJob` after `status == 'purged'` -> DENIED
10. Re-activating a `revoked` API key -> DENIED
11. Creating a `ConversionJob` with mismatched `ownerId != request.auth.uid` -> DENIED
12. Blanket query scraping across `conversions` without owner isolation -> DENIED
