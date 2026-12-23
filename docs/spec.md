# SPATRYX API SPECIFICATION

Source: user-provided endpoint specification (verbatim intent). This file is the source of truth for implementation.

Totals: 284 REST endpoints + 2 Socket.IO namespaces. Public 27, Authenticated shared 67, Buyer 7, Agent 43, Admin 140.

---

## PART 1: PUBLIC ENDPOINTS (no token)

### 1.1 App, Config, and Content
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 1 | GET | `/health` | Uptime check. |
| 2 | GET | `/config/app` | Min/latest app version per platform (force update), maintenance flag/message, support phone/email, feature flags. |
| 3 | GET | `/config/pricing` | Subscription price, per-listing fee, service fees, withdrawal minimum. |
| 4 | GET | `/config/search-filters` | Price slider bounds, bedroom options, sort options. |
| 5 | GET | `/legal/:type` | Terms of Service or Privacy Policy (`terms`, `privacy`). |
| 6 | GET | `/help/faqs` | FAQs incl. Wallet "?" content. |

### 1.2 Reference Data
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 7 | GET | `/locations/states` | 36 states + FCT. |
| 8 | GET | `/locations/states/:stateId/lgas` | LGAs of a state. |
| 9 | GET | `/listings/categories?listingType=` | Property categories per listing type. |
| 10 | GET | `/listings/amenities` | Selectable amenities. |
| 11 | GET | `/listings/form-schema?listingType=` | Dynamic form rules per listing type. |

### 1.3 Property Guide
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 12 | GET | `/articles?q=&category=` | Paginated list (title, excerpt, cover, read time, date). |
| 13 | GET | `/articles/categories` | Chips. |
| 14 | GET | `/articles/:slug` | Full article. |

### 1.4 Authentication
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 15 | POST | `/auth/register` | role (buyer/agent), fullName, phone (E.164 +234), email, password (min 8). Sends 4-digit email OTP, returns registrationToken. |
| 16 | POST | `/auth/verify-otp` | `{ email, code }` -> access/refresh tokens + user. |
| 17 | POST | `/auth/resend-otp` | `{ email }`; 60s cooldown, max 5/hour. |
| 18 | POST | `/auth/change-email` | Uses registrationToken to change the unverified email + resend OTP. |
| 19 | POST | `/auth/login` | identifier (email/phone) + password. 403 EMAIL_NOT_VERIFIED + resend if unverified. |
| 20 | POST | `/auth/google` | Google ID token. Existing -> login; new -> `needsProfile: true`. |
| 21 | POST | `/auth/google/complete` | Role + phone for new Google user; Google-verified email activates the account. |
| 22 | POST | `/auth/forgot-password` | Identifier (email/phone); reset OTP is delivered to the account email. |
| 23 | POST | `/auth/verify-reset-otp` | Validate reset OTP -> short-lived resetToken. |
| 24 | POST | `/auth/reset-password` | resetToken + new password. Revokes all sessions. |
| 25 | POST | `/auth/refresh` | Rotates refresh token. |

### 1.5 Webhooks (public, signature-verified)
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 26 | POST | `/webhooks/paystack` | charge.success/failed, subscription.create/disable/not_renew, invoice.create/payment_failed, transfer.success/failed/reversed, refund.processed. HMAC `x-paystack-signature`. Source of truth. |
| 27 | POST | `/webhooks/sms-delivery` | SMS delivery receipts (optional). |

---

## PART 2: AUTHENTICATED ENDPOINTS (all users)

### 2.1 Session and Account
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 28 | POST | `/auth/logout` | Auth | Revoke refresh token + unregister device. |
| 29 | POST | `/auth/logout-all` | Auth | Sign out all devices. |
| 30 | GET | `/users/me` | Auth | Profile, flags (isVerifiedAgent, isPremium), verification status, counts (myListings, savedProperties). |
| 31 | PATCH | `/users/me` | Auth | Name, email, bio. Email change re-verifies. |
| 32 | POST | `/users/me/avatar` | Auth | Upload/replace avatar. |
| 33 | PATCH | `/users/me/password` | Auth | Requires current password. |
| 34 | DELETE | `/users/me` | Auth | Soft delete + anonymize. Blocked if open escrow or wallet balance. |
| 35 | GET | `/users/me/notification-settings` | Auth | Email/push toggles per category. |
| 36 | PATCH | `/users/me/notification-settings` | Auth | Update toggles. |
| 37 | POST | `/users/me/devices` | Auth | Register FCM/APNs token, platform, app version. |
| 38 | DELETE | `/users/me/devices/:deviceId` | Auth | Unregister. |
| 39 | GET | `/users/me/saved-listings` | Auth | Saved properties. |
| 40 | GET | `/users/me/referral` | Auth | Referral code/link/stats. |
| 41 | GET | `/banks` | Auth | Nigerian banks/codes (Paystack cached). |
| 42 | GET | `/locations/geocode?q=` | Auth | Address/neighborhood autocomplete (Google Places proxy). |

### 2.2 Discovery
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 43 | GET | `/home?listingType=` | Auth | Featured + new listings in one call. |
| 44 | GET | `/listings/featured` | Auth | Featured carousel. |
| 45 | GET | `/listings/new` | Auth | New listings, paginated. |
| 46 | GET | `/listings` | Auth | Search: q, listingType, stateId, lgaId, categoryId, minPrice, maxPrice, beds, baths, furnishing, titleDocument, amenityIds, verifiedOnly, sort. Returns total. |
| 47 | GET | `/listings/map` | Auth | Pins by bbox (north,south,east,west) + filters. Returns id, lat/lng, priceLabel, clusters at low zoom. |
| 48 | GET | `/listings/map/preview/:id` | Auth | Light card for map bottom carousel. |
| 49 | GET | `/listings/:id` | Auth | Full detail incl. isSaved, verificationLevel, agent summary. Records view. |
| 50 | POST | `/listings/:id/save` | Auth | Save. |
| 51 | DELETE | `/listings/:id/save` | Auth | Unsave. |
| 52 | GET | `/listings/:id/share-link` | Auth | Deep/universal link. |
| 53 | GET | `/listings/:id/similar` | Auth | Similar listings. |
| 54 | POST | `/listings/:id/report` | Auth | Report listing (reason + note). |
| 55 | GET | `/agents/:agentId` | Auth | Agent profile. |
| 56 | GET | `/agents/:agentId/listings` | Auth | Agent active listings. |
| 57 | POST | `/articles/:id/bookmark` | Auth | Bookmark article. |
| 58 | DELETE | `/articles/:id/bookmark` | Auth | Remove bookmark. |

### 2.3 Chat
REST:
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 59 | GET | `/conversations?type=property\|support` | Auth | Inbox: last message, time, unread, online status. |
| 60 | POST | `/conversations` | Auth | Get/create property chat from listingId. |
| 61 | GET | `/conversations/:id` | Auth | Details + listing header. |
| 62 | GET | `/conversations/:id/messages?cursor=` | Auth | History. |
| 63 | POST | `/conversations/:id/messages` | Auth | Send message (REST fallback), accepts clientMessageId. |
| 64 | POST | `/conversations/:id/attachments` | Auth | Upload image/file. |
| 65 | PATCH | `/conversations/:id/read` | Auth | Mark read. |
| 66 | GET | `/conversations/unread-count` | Auth | Chat badge. |
| 67 | POST | `/conversations/:id/block` | Auth | Block other user. |
| 68 | DELETE | `/conversations/:id/block` | Auth | Unblock. |
| 69 | POST | `/conversations/:id/report` | Auth | Report conversation. |
| 70 | POST | `/support/conversations` | Auth | Open/get Customer Care thread (optional serviceRequestId/dealId). |

WebSocket namespace `/chat` (JWT handshake):
- Client->server: `conversation:join`, `conversation:leave`, `message:send`, `typing:start`, `typing:stop`, `message:read`
- Server->client: `message:new`, `message:delivered`, `message:read`, `typing`, `presence:update`, `conversation:updated`, `notification:new`

### 2.4 Notifications
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 71 | GET | `/notifications` | Auth | Paginated; type, title, body, createdAt, isRead, data. Grouped Today/This Week. |
| 72 | GET | `/notifications/unread-count` | Auth | Bell badge. |
| 73 | PATCH | `/notifications/:id/read` | Auth | Mark one read. |
| 74 | POST | `/notifications/read-all` | Auth | Mark all read. |
| 75 | DELETE | `/notifications/:id` | Auth | Dismiss. |

Types: new_message, agent_approved, agent_rejected, listing_published, listing_rejected, listing_expiring, price_drop, payment_success, payment_failed, subscription_renewal, subscription_expired, service_status, deliverable_ready, deal_update, withdrawal_status, commission_earned, announcement.

### 2.5 Payments (shared)
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 76 | POST | `/payments/initialize` | Auth | purpose (subscription, listing_fee, service, deal_commission) + targetId; optional paymentMethodId. Returns reference, accessCode, authorizationUrl. |
| 77 | GET | `/payments/verify/:reference` | Auth | Read-only post-SDK verify; activation in webhook. |
| 78 | GET | `/payments?purpose=` | Auth | Payment history. |
| 79 | GET | `/payments/:id` | Auth | Receipt (SPX-...). |
| 80 | GET | `/billing/payment-methods` | Auth | Saved cards (brand, last4, expiry). |
| 81 | POST | `/billing/payment-methods/setup` | Auth | Card tokenisation checkout. |
| 82 | PATCH | `/billing/payment-methods/:id/default` | Auth | Set default card. |
| 83 | DELETE | `/billing/payment-methods/:id` | Auth | Remove card. |

### 2.6 Services Marketplace
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 84 | GET | `/services` | Auth | 6 services with icon, summary, price. |
| 85 | GET | `/services/:id` | Auth | Overview, inclusions, process steps, price. |
| 86 | POST | `/services/:id/requests` | Auth | Book: listingId?, propertyAddress/notes, contactPhone, preferredDate. awaiting_payment + price snapshot. |
| 87 | POST | `/service-requests/:id/pay` | Auth | Paystack payload; escrow after webhook. |
| 88 | GET | `/service-requests?status=` | Auth | My requests. |
| 89 | GET | `/service-requests/:id` | Auth | Tracking timeline, professional, escrow, receipt. |
| 90 | GET | `/service-requests/:id/deliverables` | Auth | Signed download URLs. |
| 91 | POST | `/service-requests/:id/approve` | Auth | Approve; escrow released. |
| 92 | POST | `/service-requests/:id/dispute` | Auth | Reason + evidence; escrow held. |
| 93 | POST | `/service-requests/:id/cancel` | Auth | Before field_work; triggers refund. |
| 94 | POST | `/service-requests/:id/review` | Auth | Rate after completion. |

Status flow: awaiting_payment → paid → consultation → field_work → report_delivered → completed (or disputed, cancelled, refunded).

---

## PART 3: BUYER / TENANT ENDPOINTS
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 95 | GET | `/deals/incoming` | Buyer | Agent-attached deals awaiting confirmation. |
| 96 | GET | `/deals/:id` | Buyer or Agent | Status, agency fee, payment state. |
| 97 | POST | `/deals/:id/confirm` | Buyer | Confirm deal details. |
| 98 | POST | `/deals/:id/decline` | Buyer | Decline with reason. |
| 99 | POST | `/deals/:id/pay` | Buyer | Pay agency fee (Paystack), held in escrow. |
| 100 | POST | `/deals/:id/confirm-handover` | Buyer | Confirm completion -> commission to 7-day hold. |
| 101 | POST | `/deals/:id/dispute` | Buyer | Dispute deal. |

---

## PART 4: AGENT ENDPOINTS

### 4.1 Verification
Step 1: legal name, phone, residential address, optional office address. Step 2: gov_id_front, gov_id_back, utility_bill, selfie, with idType/idNumber. Step 3: review and submit.
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 102 | GET | `/agents/verification` | Agent | Status (not_started, in_progress, pending, approved, rejected), rejection reason, saved data. |
| 103 | PUT | `/agents/verification/personal-details` | Agent | Step 1 (idempotent save). |
| 104 | POST | `/agents/verification/documents` | Agent | Step 2 multipart with type; PDF/JPG/PNG <=10MB; returns signed preview URL. |
| 105 | DELETE | `/agents/verification/documents/:docId` | Agent | Remove/replace document. |
| 106 | POST | `/agents/verification/submit` | Agent | Validate completeness, set pending, notify admins. |
| 107 | POST | `/agents/verification/resubmit` | Agent | Reopen editable fields after rejection/info request. |

### 4.2 Listing Management
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 108 | POST | `/listings` | V-Agent | Create draft from Step 1 fields. Returns id. |
| 109 | PATCH | `/listings/:id` | V-Agent | Update fields; save draft + edits to live. Price change triggers price-drop notifications. |
| 110 | PUT | `/listings/:id/location` | V-Agent | Step 2: state, LGA, neighborhood, private street address, lat/lng. |
| 111 | POST | `/listings/:id/photos` | V-Agent | Step 3 multipart/presigned. Returns photoId + processing status. HEIC->JPG. |
| 112 | DELETE | `/listings/:id/photos/:photoId` | V-Agent | Remove photo. |
| 113 | PATCH | `/listings/:id/photos/reorder` | V-Agent | Reorder. |
| 114 | PUT | `/listings/:id/cover-photo` | V-Agent | Set cover photo. |
| 115 | GET | `/listings/:id/preview` | V-Agent | Step 4 preview + validation array (min 5 photos, required fields). |
| 116 | POST | `/listings/:id/publish` | V-Agent | Subscribed: live or review if within first 3 listings. Not subscribed: consume credit else 402 PAYMENT_REQUIRED with payment payload. |
| 117 | GET | `/users/me/listings?status=active\|sold\|draft` | Agent | My Listings tabs (Active, Sold/Let, Drafts). |
| 118 | PATCH | `/listings/:id/status` | V-Agent | active, inactive, sold, let. |
| 119 | POST | `/listings/:id/renew` | V-Agent | Renew expired listing (credit or subscription). |
| 120 | DELETE | `/listings/:id` | V-Agent | Delete listing/draft. |
| 121 | GET | `/listings/:id/analytics` | V-Agent | Views, saves, chats, shares. Full for subscribers, basic otherwise. |
| 122 | GET | `/users/me/analytics` | V-Agent (Premium) | Analytics across all listings. |

### 4.3 Subscription and Credits
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 123 | GET | `/billing/plans` | Agent | Pay-per-listing (₦200) and Monthly (₦500). |
| 124 | GET | `/billing/subscription` | Agent | Plan, status, currentPeriodEnd, auto-renew, credits remaining. |
| 125 | POST | `/billing/subscription/checkout` | Agent | Start subscription; Paystack payload. |
| 126 | PATCH | `/billing/subscription` | Agent | Toggle auto-renew. |
| 127 | DELETE | `/billing/subscription` | Agent | Cancel at period end. |
| 128 | POST | `/billing/listing-credits/checkout` | Agent | Buy credit; optional listingId to auto-publish after payment. |
| 129 | GET | `/billing/listing-credits` | Agent | Balance + history. |

### 4.4 Deals and Commissions
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 130 | POST | `/deals` | V-Agent | Create deal: listingId, dealType (sale/let), finalPrice, buyerUserId or buyer name/phone. Agency fee from admin rate. |
| 131 | GET | `/deals?status=` | Agent | My deals. |
| 132 | POST | `/deals/:id/cancel` | Agent | Cancel before buyer pays. |
| 133 | POST | `/deals/:id/evidence` | Agent | Upload agreement/receipt for admin review. |

Deal flow: submitted → buyer_confirmed → paid_escrow → handover_confirmed → commission_pending (7 days) → commission_released. Branches: declined, cancelled, disputed, refunded.

### 4.5 Wallet
| # | Method | Endpoint | Access | Description |
|---|--------|----------|--------|-------------|
| 134 | GET | `/wallet` | Agent | availableBalance, pendingBalance, minWithdrawal. |
| 135 | GET | `/wallet/transactions?type=all\|earnings\|payouts` | Agent | Commissions, referral bonuses, withdrawals. |
| 136 | GET | `/wallet/transactions/:id` | Agent | Transaction detail. |
| 137 | POST | `/wallet/pin` | Agent | Set/change withdrawal PIN. |
| 138 | GET | `/wallet/payout-accounts` | Agent | Saved bank accounts. |
| 139 | POST | `/wallet/payout-accounts/resolve` | Agent | Bank code + account number -> account name. |
| 140 | POST | `/wallet/payout-accounts` | Agent | Save; name must match verified legal name. |
| 141 | PATCH | `/wallet/payout-accounts/:id/primary` | Agent | Set primary. |
| 142 | DELETE | `/wallet/payout-accounts/:id` | Agent | Remove. |
| 143 | POST | `/wallet/withdrawals` | V-Agent | amount, payoutAccountId, pin. pending → processing → paid/failed. |
| 144 | GET | `/wallet/withdrawals/:id` | Agent | Withdrawal status. |

---

## PART 5: ADMIN / BACK OFFICE
Separate login/audience, 2FA required, RBAC, every mutating call audit-logged.
Roles: super_admin, verification_officer, support_agent, finance, content_manager, operations.

### A1. Admin Auth and Staff
| # | Method | Endpoint | Roles | Description |
|---|--------|----------|-------|-------------|
| 145 | POST | `/admin/auth/login` | Public | Email+password -> 2FA challenge. |
| 146 | POST | `/admin/auth/verify-2fa` | Public | TOTP/email OTP -> tokens. |
| 147 | POST | `/admin/auth/refresh` | All | Rotate. |
| 148 | POST | `/admin/auth/logout` | All | |
| 149 | GET | `/admin/me` | All | Profile + permissions. |
| 150 | PATCH | `/admin/me/password` | All | |
| 151 | GET | `/admin/staff` | super_admin | List staff. |
| 152 | POST | `/admin/staff` | super_admin | Invite staff. |
| 153 | PATCH | `/admin/staff/:id` | super_admin | Change role/suspend/reactivate. |
| 154 | DELETE | `/admin/staff/:id` | super_admin | Remove. |
| 155 | GET | `/admin/roles` | super_admin | Roles + permissions matrix. |
| 156 | GET | `/admin/audit-logs` | super_admin | Filter by actor/entity/action/date. |

### A2. Dashboard and Reports
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 157 | GET | `/admin/dashboard` | KPIs. |
| 158 | GET | `/admin/reports/revenue?from=&to=&groupBy=` | Subscriptions, listing fees, service fees, commission cut. |
| 159 | GET | `/admin/reports/users-growth` | Signups/activations. |
| 160 | GET | `/admin/reports/listings` | By state/type/status. |
| 161 | GET | `/admin/reports/services` | Volume/turnaround. |
| 162 | GET | `/admin/reports/deals` | Volume/commission. |
| 163 | POST | `/admin/reports/export` | Async CSV export -> job id. |
| 164 | GET | `/admin/reports/export/:jobId` | Download link when ready. |

### A3. Users and Agents
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 165 | GET | `/admin/users?role=&status=&q=` | List users. |
| 166 | GET | `/admin/users/:id` | Profile, listings, payments, devices, activity. |
| 167 | PATCH | `/admin/users/:id/status` | suspend/ban/reactivate + reason. |
| 168 | POST | `/admin/users/:id/force-logout` | Revoke sessions. |
| 169 | POST | `/admin/users/:id/reset-password` | Trigger reset. |
| 170 | GET | `/admin/agents?verification=&premium=` | Agent list. |
| 171 | PATCH | `/admin/agents/:id/badges` | Grant/revoke premium/verified. |

### A4. Agent Verification Review
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 172 | GET | `/admin/agent-verifications?status=pending` | Queue oldest first + SLA timer. |
| 173 | GET | `/admin/agent-verifications/:id` | Details + signed URLs. |
| 174 | POST | `/admin/agent-verifications/:id/claim` | Assign to self. |
| 175 | POST | `/admin/agent-verifications/:id/approve` | Verified + notifications/support message. |
| 176 | POST | `/admin/agent-verifications/:id/reject` | Reason + docs to re-upload. |
| 177 | POST | `/admin/agent-verifications/:id/request-info` | Ask for item without rejecting. |

### A5. Listing Moderation
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 178 | GET | `/admin/listings?status=&q=&agentId=&state=` | All listings. |
| 179 | GET | `/admin/listings/pending-review` | First-3 review queue. |
| 180 | GET | `/admin/listings/:id` | Full detail + edit history. |
| 181 | POST | `/admin/listings/:id/approve` | Approve -> live. |
| 182 | POST | `/admin/listings/:id/reject` | Reject + reason. |
| 183 | POST | `/admin/listings/:id/verify` | Badge + level (verified/fully_verified) + notes. |
| 184 | DELETE | `/admin/listings/:id/verify` | Revoke badge. |
| 185 | PATCH | `/admin/listings/:id/feature` | Feature/unfeature + end date. |
| 186 | PATCH | `/admin/listings/:id/status` | Suspend/restore/expire. |
| 187 | DELETE | `/admin/listings/:id` | Remove. |
| 188 | GET | `/admin/reports/listing-reports` | User-flagged listings. |
| 189 | PATCH | `/admin/reports/listing-reports/:id` | Resolve/dismiss. |
| 190 | GET | `/admin/reports/conversation-reports` | Reported chats. |
| 191 | PATCH | `/admin/reports/conversation-reports/:id` | Resolve/warn/ban. |

### A6. Services Management
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 192 | GET | `/admin/services` | List. |
| 193 | POST | `/admin/services` | Create. |
| 194 | PATCH | `/admin/services/:id` | Edit. |
| 195 | PUT | `/admin/services/:id/price` | Adjust default (kobo), reason, effectiveFrom. Audited. |
| 196 | DELETE | `/admin/services/:id` | Soft delete. |
| 197 | GET | `/admin/service-requests?status=&serviceId=` | All. |
| 198 | GET | `/admin/service-requests/:id` | Detail. |
| 199 | PATCH | `/admin/service-requests/:id/price` | Override while awaiting_payment. |
| 200 | POST | `/admin/service-requests/:id/assign` | Assign provider. |
| 201 | PATCH | `/admin/service-requests/:id/status` | Advance + notify. |
| 202 | POST | `/admin/service-requests/:id/deliverables` | Upload report/plan. |
| 203 | POST | `/admin/service-requests/:id/release-escrow` | Release (or auto after N days). |
| 204 | POST | `/admin/service-requests/:id/refund` | Full/partial via Paystack. |
| 205 | GET | `/admin/disputes?type=service\|deal` | Disputes. |
| 206 | POST | `/admin/disputes/:id/resolve` | release/refund/partial + notes. |
| 207 | GET | `/admin/service-providers` | Providers. |
| 208 | POST | `/admin/service-providers` | Add. |
| 209 | PATCH | `/admin/service-providers/:id` | Edit/deactivate. |

### A7. Plans, Pricing, and Subscriptions
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 210 | GET | `/admin/plans` | List. |
| 211 | PATCH | `/admin/plans/:id` | Price/per-listing/features; applyToExisting; sync Paystack plan. |
| 212 | POST | `/admin/plans` | Add plan. |
| 213 | GET | `/admin/subscriptions?status=` | List. |
| 214 | POST | `/admin/subscriptions/:id/grant` | Comp/extend N days. |
| 215 | POST | `/admin/subscriptions/:id/cancel` | Cancel. |
| 216 | POST | `/admin/listing-credits/grant` | Free credits. |
| 217 | GET | `/admin/promo-codes` | List. |
| 218 | POST | `/admin/promo-codes` | Create. |
| 219 | PATCH | `/admin/promo-codes/:id` | Edit/disable. |

### A8. Payments, Escrow, and Withdrawals
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 220 | GET | `/admin/payments?purpose=&status=&from=&to=` | All. |
| 221 | GET | `/admin/payments/:id` | Detail + raw payload. |
| 222 | POST | `/admin/payments/:id/refund` | Refund. |
| 223 | POST | `/admin/payments/:id/reverify` | Re-check with Paystack. |
| 224 | GET | `/admin/escrow` | Funds held by request/deal. |
| 225 | GET | `/admin/withdrawals?status=` | Queue. |
| 226 | GET | `/admin/withdrawals/:id` | Detail. |
| 227 | POST | `/admin/withdrawals/:id/approve` | Trigger transfer. |
| 228 | POST | `/admin/withdrawals/:id/reject` | Reason; return funds. |
| 229 | POST | `/admin/withdrawals/:id/retry` | Retry failed transfer. |
| 230 | GET | `/admin/wallets/:userId` | Balance + ledger. |
| 231 | POST | `/admin/wallets/:userId/credit` | Manual credit + reason. |
| 232 | POST | `/admin/wallets/:userId/debit` | Manual debit + reason. |
| 233 | GET | `/admin/ledger` | Platform double-entry ledger. |
| 234 | GET | `/admin/settlements/reconciliation` | Compare with Paystack. |

### A9. Deals and Commissions
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 235 | GET | `/admin/deals?status=` | All deals. |
| 236 | GET | `/admin/deals/:id` | Detail + evidence. |
| 237 | POST | `/admin/deals/:id/approve-evidence` | Validate evidence. |
| 238 | POST | `/admin/deals/:id/reject` | Reject suspicious deal. |
| 239 | PATCH | `/admin/commissions/:id` | Adjust amount. |
| 240 | POST | `/admin/commissions/:id/release` | Release early (auto after 7 days). |
| 241 | POST | `/admin/commissions/:id/clawback` | Reverse. |
| 242 | GET | `/admin/settings/commission` | 5% sale, 10% rent, platform cut 10%, hold 7 days, referral bonus. |
| 243 | PUT | `/admin/settings/commission` | Update. |

### A10. Support Chat
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 244 | GET | `/admin/support/conversations?status=&assignee=` | Inbox. |
| 245 | GET | `/admin/support/conversations/:id` | Thread + context. |
| 246 | GET | `/admin/support/conversations/:id/messages` | History. |
| 247 | POST | `/admin/support/conversations/:id/messages` | Reply as Support. |
| 248 | POST | `/admin/support/conversations/:id/assign` | Assign to staff. |
| 249 | PATCH | `/admin/support/conversations/:id/status` | open/pending/resolved. |
| 250 | GET | `/admin/support/canned-responses` | Saved replies. |
| 251 | POST | `/admin/support/canned-responses` | Add. |
| 252 | GET | `/admin/chats/:id` | Read property chat (reported only, audited). |

Admin WS namespace `/admin-chat`, same events + `conversation:assigned`.

### A11. Content
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 253 | GET | `/admin/articles` | List incl. drafts. |
| 254 | POST | `/admin/articles` | Create. |
| 255 | GET | `/admin/articles/:id` | Detail. |
| 256 | PATCH | `/admin/articles/:id` | Edit/publish/unpublish/schedule. |
| 257 | POST | `/admin/articles/:id/cover` | Upload cover. |
| 258 | DELETE | `/admin/articles/:id` | Delete. |
| 259 | GET/POST | `/admin/article-categories` | List/create. |
| 260 | PATCH/DELETE | `/admin/article-categories/:id` | Edit/delete. |
| 261 | GET/POST | `/admin/faqs` | List/create. |
| 262 | PATCH/DELETE | `/admin/faqs/:id` | Edit/delete. |
| 263 | PUT | `/admin/legal-pages/:type` | Update Terms/Privacy (versioned). |
| 264 | GET/POST | `/admin/banners` | Promo banners. |
| 265 | PATCH/DELETE | `/admin/banners/:id` | Edit/delete. |

### A12. Reference Data
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 266 | GET/POST | `/admin/listing-categories` | List/create. |
| 267 | PATCH/DELETE | `/admin/listing-categories/:id` | Edit/delete. |
| 268 | GET/POST | `/admin/amenities` | List/create. |
| 269 | PATCH/DELETE | `/admin/amenities/:id` | Edit/delete. |
| 270 | PATCH | `/admin/locations/states/:id` | Toggle availability. |
| 271 | POST | `/admin/locations/states/:stateId/lgas` | Add LGA. |
| 272 | PATCH | `/admin/locations/lgas/:id` | Edit/toggle. |
| 273 | POST | `/admin/banks/sync` | Refresh from Paystack. |

### A13. Notifications and Announcements
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 274 | POST | `/admin/notifications/broadcast` | Push+in-app to all/agents/buyers/segment; scheduling. |
| 275 | POST | `/admin/notifications/send` | To single user. |
| 276 | GET | `/admin/notifications/history` | Sent broadcasts + stats. |
| 277 | DELETE | `/admin/notifications/scheduled/:id` | Cancel scheduled. |
| 278 | GET | `/admin/notification-templates` | Copy. |
| 279 | PATCH | `/admin/notification-templates/:key` | Edit title/body. |

### A14. System Settings
| # | Method | Endpoint | Description |
|---|--------|----------|-------------|
| 280 | GET/PUT | `/admin/settings/app` | Versions, maintenance. |
| 281 | GET/PUT | `/admin/settings/listings` | reviewFirstNListings (3), min photos (5), max photos, duration (30d), featured pricing. |
| 282 | GET/PUT | `/admin/settings/payments` | Escrow auto-release days, min withdrawal, approval mode, Paystack fee bearer. |
| 283 | GET/PUT | `/admin/settings/verification` | Accepted ID types, SLA hours. |
| 284 | GET/PUT | `/admin/settings/sms` | OTP length, expiry, rate limits, provider. |
