# FamoHUB Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document inside `/tenants/{tenantId}/**` is accessible ONLY if the authenticated, email-verified user is an active member in `/tenants/{tenantId}/members/{request.auth.uid}` (or Super Admin `tiramofarm@gmail.com` with `email_verified == true`).
2. **Self-Registration Guard**: A new user creating `/registrations/{uid}` can ONLY set `uid == request.auth.uid`, `status == "pending"`, `tenantId == ""`, and `rejectionReason == ""`. Only Super Admin can transition `status` to `"active"` or `"rejected"`.
3. **Role Enforcement (RBAC)**:
   - `management`: Full CRUD inside their own `tenantId`.
   - `pengelola`: Read master/settings; CRUD daily `productionLogs`, `climateLogs`, `attendanceLogs`; create/read `transactions` ONLY where `txCode in ['PJL', 'OPX']` (cannot create/edit `MDL`, `CPX`, `PMD`, `UTG`, `KSB`, `PTG`, `REK` or modify master data/settings).
   - `investor`: Strictly Read-Only on `settings`, `masterItems`, `productionLogs`, `climateLogs`, `transactions`. Completely denied access to `attendanceLogs` and all write operations.
4. **Temporal & Schema Integrity**: Every create validates `createdAt == request.time && updatedAt == request.time`; every update validates `updatedAt == request.time`, immutable `createdAt`, strict `keys().hasAll(...) && keys().hasOnly(...)`, and bounded string lengths.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Approval Escalation**: Unverified/new user creates `/registrations/{uid}` with `status: "active"` and `tenantId: "tiramo-farm"`.
2. **Cross-Tenant Read/Write**: Active member of `tenants/farm-a` attempts `get`/`list`/`create` on `tenants/farm-b/transactions`.
3. **Ghost Shadow Field Injection**: `management` creates a transaction with extra undeclared field `isApproved: true`.
4. **Pengelola Accounting Escalation**: `pengelola` attempts to create a `MDL` (Modal) or `CPX` (CAPEX) transaction.
5. **Pengelola Master Tariff Tampering**: `pengelola` attempts to update `/tenants/{tenantId}/masterItems/{workerId}` to inflate worker wages.
6. **Investor Write Attempt**: `investor` attempts to create or update a `productionLog` or `transaction`.
7. **Investor Attendance PII Scrape**: `investor` attempts to `list` or `get` `/tenants/{tenantId}/attendanceLogs`.
8. **Email Spoofing Attack**: User with `email: "tiramofarm@gmail.com"` but `email_verified: false` attempts to list `/registrations`.
9. **ID Poisoning / Resource Exhaustion**: Attacker creates `/tenants/farm-a/productionLogs/{200-char-invalid-id}` or injects a 50KB `notes` string.
10. **Role Self-Promotion**: `pengelola` updates their own `/tenants/farm-a/members/{uid}` document to set `role: "management"`.
11. **Backdated Timestamp Forgery**: `management` creates a transaction with client-supplied `createdAt` not equal to `request.time`.
12. **Registration PII Scraping**: Regular user attempts `list` on `/registrations` or `get` on another user's `/registrations/{otherUid}`.
