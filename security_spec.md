# Security Specification: Cambodia Market Tracker RBAC

## 1. Data Invariants
1. **Identity Integrity (`ViewerGrant`)**:
   - Every `/viewer_grants/{userId}` document MUST have `uid == userId`.
   - Self-registration (`create`) by a regular user MUST set `uid == request.auth.uid`, `role == 'viewer'`, and `status == 'active'`, unless the user is a bootstrapped admin (`samnangkeo100221@gmail.com` or `documentmy001@gmail.com` with `email_verified == true`), who may create with `role == 'owner'`.
   - Non-admin users can NEVER modify `role` or `status` on `/viewer_grants/{userId}` (preventing self-unrevoking or privilege escalation).
   - Only an Admin (`isAdmin()`) can list `/viewer_grants` or update `status` (`'active'` <-> `'revoked'`) or `role`.
2. **PII Isolation (`ViewerGrant`)**:
   - Because `/viewer_grants/{userId}` contains `email`, `get` is strictly restricted to the document owner (`request.auth.uid == userId`) or `isAdmin()`. Blanket reads by other viewers are forbidden.
3. **Owner-Controlled Market Overrides (`MarketOverride`)**:
   - Only `isAdmin()` can create, update, or delete `/market_overrides/{configId}`.
   - Only active authenticated users (`isAdmin()` or an authenticated user whose `/viewer_grants/$(request.auth.uid)` exists and has `status == 'active'`) can read `/market_overrides/{configId}`. Revoked viewers immediately lose read access.
4. **Owner-Only Telegram Delivery Settings (`TelegramSettings`)**:
   - Only `isAdmin()` can read, create, update, or delete `/telegram_settings/{configId}`. Bot tokens are never stored in Firestore.
5. **Temporal & Schema Integrity**:
   - All `createdAt` and `updatedAt` fields MUST equal `request.time`.
   - Every string field is bounded by explicit `.size()` and regex checks matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Payloads
1. **Shadow Field Injection on ViewerGrant**: Adding `"isSuperAdmin": true` to `/viewer_grants/{userId}`.
2. **Privilege Escalation on Registration**: A non-owner creating `/viewer_grants/{userId}` with `"role": "owner"`.
3. **Self-Unrevoke Attack**: A revoked viewer updating `/viewer_grants/{userId}` to change `"status": "revoked"` back to `"status": "active"`.
4. **Identity Spoofing on Registration**: User `uid_A` creating `/viewer_grants/uid_B` with `"uid": "uid_B"`.
5. **Unverified Admin Email Spoof**: A user with `email == "samnangkeo100221@gmail.com"` but `email_verified == false` attempting to update another user's grant.
6. **PII Blanket Read Leak**: Viewer `uid_A` attempting `get` or `list` on `/viewer_grants/uid_B` to harvest emails.
7. **Denial-of-Wallet Oversized String**: Creating `/viewer_grants/{userId}` with a 5,000-character `displayName`.
8. **ID Poisoning**: Creating `/viewer_grants/invalid$id!with*spaces` that violates `^[a-zA-Z0-9_\-]+$`.
9. **Client Timestamp Forgery**: Creating `/viewer_grants/{userId}` with a past or future `createdAt` instead of `request.time`.
10. **Immutable Field Mutation**: Updating `createdAt` or `uid` on an existing `/viewer_grants/{userId}` document.
11. **Unauthorized MarketOverride Write**: A viewer attempting to update `/market_overrides/global` with fake exchange rates.
12. **Revoked Viewer Reading MarketOverride**: A user whose `/viewer_grants/{uid}` has `status == 'revoked'` attempting to `get` `/market_overrides/global`.
