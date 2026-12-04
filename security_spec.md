# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Owner-Only Mutations**: Only the verified portfolio owner (`shehan200518@gmail.com` with `email_verified == true`) or an existing record in `/admins/{uid}` may create, update, or delete `/portfolio/main` and `/media_assets/{assetId}` documents.
2. **Public Portfolio Reads (`get` only)**: Visitors opening `/` or `/showreel` can read `/portfolio/main`, `/media_assets/{assetId}`, and `/media_assets/{assetId}/chunks/{chunkId}` via direct `get` without signing in. Collection-wide `list` scraping is disabled (`allow list: if false`).
3. **Strict Path & Schema Validation**: Document IDs (`portfolioId == 'main'`, `assetId` matching `^(logo|music|work_[0-7]|reel_[0-7])$`, `chunkId` matching `^[0-9]{1,2}$`) and every field type and string `.size()` cap (including bounded `worksJson`/`reelsJson` `<= 20000` and `kind` in `['image', 'video', 'audio']`) are validated inside `isValidPortfolioState`, `isValidMediaAsset`, and `isValidMediaChunk`.
4. **Temporal & Ownership Immutability**: `ownerUid` matches `request.auth.uid` on creation and cannot be changed on update; `createdAt == request.time` on creation and stays immutable; `updatedAt == request.time` on every write.
5. **Master Gate for Chunks**: Creating or updating a chunk at `/media_assets/{assetId}/chunks/{chunkId}` requires the parent `/media_assets/{assetId}` document to exist via `get()`, verifies `index < parent.data.chunkCount`, and binds `ownerUid` to the authenticated admin.

## 2. Dirty Dozen Adversarial Payloads (Must All Be Denied)
1. **Unauthenticated Portfolio Write**: Anonymous user writes `/portfolio/main` -> `PERMISSION_DENIED`.
2. **Non-Admin Signed-In Write**: Signed-in Google user (`attacker@gmail.com`) attempts `/portfolio/main` write -> `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: Token has `email: "shehan200518@gmail.com"` with `email_verified: false` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: Admin writes `/portfolio/main` with extra `isSuperAdmin: true` key -> `PERMISSION_DENIED` (`hasOnly` check).
5. **Poisoned Document ID**: Admin tries to create `/media_assets/../../evil` or 200-char ID -> `PERMISSION_DENIED` (`isValidAssetId`).
6. **Oversized String Exhaustion**: Admin writes `fields.l1` exceeding max length (`> 80` chars) or `worksJson` (`> 20000` chars) -> `PERMISSION_DENIED`.
7. **Forged Timestamp**: Admin passes manual client `Date` for `updatedAt` instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Update mutates `createdAt` or `ownerUid` -> `PERMISSION_DENIED`.
9. **Self-Assigned Admin Escalation**: Non-admin signed-in user tries `setDoc('/admins/' + uid, { role: 'admin' })` -> `PERMISSION_DENIED`.
10. **Collection Scraping (`list`)**: Unauthenticated or signed-in non-admin attempts `getDocs(collection(db, 'admins'))` or `collection(db, 'media_assets')` -> `PERMISSION_DENIED`.
11. **Orphan Chunk Creation**: Write `/media_assets/work_0/chunks/0` when parent `/media_assets/work_0` does not exist -> `PERMISSION_DENIED` (`exists`/`get` Master Gate).
12. **Chunk Index Out of Bounds**: Write `/media_assets/work_0/chunks/99` when parent `chunkCount == 2` -> `PERMISSION_DENIED`.
