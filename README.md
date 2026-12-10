# Integration update notice

For the latest webhook implementation and deployment steps, read **[INTEGRATION-SETUP-HINDI.md](./INTEGRATION-SETUP-HINDI.md)**. It supersedes the older webhook notes below for Meta Graph API version, Google Ads Lead Form webhook, strict webhook signature validation, and real-time lead display.

This update intentionally does not implement Messenger/Instagram DM replies or WhatsApp replies, and it does not add Meta OAuth self-service account connection. It uses trusted server-side per-company asset mappings.

# NISS Technology CRM — React + Firebase

Pure JavaScript React (JSX), Vite, Firebase Authentication, Cloud Firestore, Firebase Storage and Firebase Cloud Functions. No TypeScript.

## Important delivery status
This archive is a runnable CRM implementation foundation with company-scoped CRUD for Leads, Appointments, Customers, Services, Staff, Billing records, Inventory and Marketing campaigns; Gallery uploads; Dashboard summaries; CSV lead import/export; Reports; Social Inbox as a filtered view of the exact same Leads collection; Super Admin owner provisioning callable; and Meta/WhatsApp webhook endpoints.

**Do not interpret this as proof that your external platforms are connected.** Meta/WhatsApp require real Business accounts, permissions, app review where applicable, access tokens, webhook setup and company mapping. YouTube does not offer a general-purpose native lead webhook. Website forms can be connected to a secure endpoint separately. Integration status is not shown as connected merely because code exists.

Billing currently stores invoice line summary fields and payment status; it is not a payment gateway, tax-compliance engine, accounting ledger or PDF invoice system. Staff records are CRM directory records; this build does not automatically create Firebase Auth credentials for each staff member. Customer history and appointment/customer relations are stored as entered fields, not a fully normalized ERP ledger. These are explicit next-phase items, not claimed as tested capabilities.

## 1. Windows 11 setup
1. Extract `NISS_Technology_CRM_Full_Project.zip` to a normal folder, e.g. `C:\NISS\NISS-Technology-CRM`.
2. Open that folder in VS Code.
3. Copy `.env.example` to `.env.local`.
4. Fill `.env.local` from your private Firebase Web App settings. The archive intentionally does not contain your uploaded `.env` secrets.
5. Open VS Code Terminal in the project folder and run:
   ```bash
   npm install
   npm run dev
   ```
6. Open the Local URL Vite prints (normally `http://localhost:5174`).
7. Production compile check:
   ```bash
   npm run build
   ```

`npm start` is also supported and runs Vite on port 5174.

## 2. Firebase connection
Firebase Project ID expected: `spas-79e41`.
- Enable Email/Password in Firebase Authentication.
- Ensure Firestore database exists.
- Ensure Firebase Storage is enabled.
- In Firebase Console > Project settings > Your apps, copy the web config values into `.env.local`.
- Do not put Admin SDK service-account JSON or platform secrets in any `VITE_` variable.
- Existing user profiles are expected at `users/{uid}` with `status: "active"`, `role` and (except Super Admin) `companyId`.

## 3. Super Admin first-time provisioning
Public registration is intentionally disabled. Create the first Super Admin Auth user in Firebase Console > Authentication > Add user. Then use a trusted local administrator environment with Firebase Admin SDK credentials:
```bash
cd functions
npm install
set GCLOUD_PROJECT=spas-79e41
set SUPER_ADMIN_UID=PASTE_AUTH_UID
set SUPER_ADMIN_EMAIL=admin@example.com
node scripts/bootstrap-superadmin.js
```
PowerShell equivalent uses `$env:NAME="value"`.
Never expose a service account key in the frontend, ZIP shared publicly, or GitHub.

## 4. Create Owner
Sign in using the Super Admin tab. Use Create Owner. The callable `createOwnerAccount` creates an Authentication user, a company workspace and a `users/{uid}` owner profile. The Functions region is currently set to `asia-south1` based on the region previously used in the project context. Verify the Firebase project's deployed Functions region before deployment. If it differs, update `setGlobalOptions` in `functions/index.js` and the `getFunctions(..., region)` call in `src/pages/SuperAdmin.jsx` together.

## 5. Deploy Firestore, Storage and Functions
Install Firebase CLI and authenticate:
```bash
npm install -g firebase-tools
firebase login
firebase use spas-79e41
```
Install function dependencies:
```bash
cd functions
npm install
cd ..
```
Set secrets (never paste them into source files):
```bash
firebase functions:secrets:set META_VERIFY_TOKEN
firebase functions:secrets:set META_APP_SECRET
firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN
```
Deploy rules and functions:
```bash
firebase deploy --only firestore:rules,firestore:indexes,storage
firebase deploy --only functions
```
Cloud Functions deployment may require the Firebase project to be on the Blaze plan and a billing account. If the project is Spark-only, do not expect Functions/webhooks/owner creation to deploy. Do not change billing plan without explicit approval.

## 6. Social Media webhooks
The backend exposes:
- `metaWebhook` — Meta GET verification and POST Lead Ads event receiver; retrieves lead fields through Graph API using server secret.
- `whatsappWebhook` — WhatsApp Cloud API GET verification and POST incoming message receiver.
- `health` — function health endpoint.

After deployment, configure each platform's callback URL to the HTTPS function URL shown by Firebase. Subscribe the Meta app/page to `leadgen`; configure WhatsApp webhook subscriptions for messages. Store credentials using Functions secrets. Store each company's Meta Page access token in the server-only document `companies/{companyId}/private/integrations/meta` as a document containing `pageAccessToken`, using trusted Admin SDK only. The included `functions/scripts/configure-platform.js` helper can create the page/phone mappings and save the Page token from environment variables on a trusted admin workstation. Add server-side mapping documents using trusted Admin SDK:
- `webhookMappings/{FACEBOOK_PAGE_ID}` => `{ "companyId": "COMPANY_DOCUMENT_ID" }`
- `webhookMappings/{WHATSAPP_PHONE_NUMBER_ID}` => `{ "companyId": "COMPANY_DOCUMENT_ID" }`

The webhook mapping collection and private integration documents are inaccessible to browser clients. For example, from PowerShell set `COMPANY_ID`, `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, and/or `WHATSAPP_PHONE_NUMBER_ID`, then run `node scripts/configure-platform.js` inside `functions/` after Admin SDK credentials are configured. The current webhook implementation normalizes Meta/WhatsApp inbound events and uses a deterministic document ID for idempotent social event storage. Meta webhook signature is checked when `META_APP_SECRET` is configured and signature header is supplied; production setup should require signature verification and platform-specific app review/permissions.

Instagram Lead Ads events are delivered through the Meta leadgen integration for linked eligible Pages/accounts; configure and test the required Instagram professional account/Page linkage and permissions in Meta Business. The same central lead collection is used.
YouTube is tracked through tagged website forms/campaign parameters; it is not represented as a native webhook integration.

## 7. Data model
- `users/{uid}` — trusted role/company profile (client cannot mutate).
- `companies/{companyId}` — workspace root.
- `companies/{companyId}/leads/{leadId}` — central lead records. Leads and Social Inbox query the same collection; no parallel social inbox collection.
- `companies/{companyId}/{appointments|customers|services|staff|bills|inventory|campaigns}/{recordId}` — company-scoped module records.
- `companies/{companyId}/gallery/*` — Firebase Storage images.
- `webhookMappings/{externalId}` — server-only platform-to-company routing.

Manual lead source is `Manually Saved`; CSV import source is `Imported`; platform sources use Facebook, Instagram, YouTube or WhatsApp. Webhook deduplication applies to events carrying stable external event IDs.

## 8. Security and deployment notes
Firestore rules isolate company data by `users/{uid}.companyId`, prevent client-side user-role changes, and reserve company deletion / record deletion for owners/admins. Super Admin privileges are read from a trusted user profile. Review and test all rules in Firebase Emulator Suite before production rollout. Storage write permissions are owner/admin only in this baseline. Never deploy rules to the live database until you have backed up and reviewed existing data and current rules.

## 9. Vercel
1. Push this folder to a private GitHub repository (ensure `.env.local` is ignored).
2. Import repository into Vercel.
3. Framework: Vite; Build command: `npm run build`; Output directory: `dist`.
4. Add the same `VITE_FIREBASE_*` web config values in Vercel Project Settings > Environment Variables.
5. Deploy. `vercel.json` provides SPA route fallback.
6. Keep Admin SDK credentials and Meta/WhatsApp secrets only in Firebase Functions Secret Manager, never Vercel frontend environment variables.

## 10. Verification
Run:
```bash
npm install
npm run build
```
This verifies frontend dependency installation and production compilation only. It does not prove Firebase Auth credentials, Firestore rules, Storage, callable Functions, external API permissions, Meta/WhatsApp webhooks or production hosting are live. Those require the target Firebase project and external platform credentials and must be tested after deployment.

## Existing archive preservation
The original source archive was inspected and the prior Leads/Auth/Firebase implementation was used as the starting point. The original `.env` was deliberately excluded from this distributable ZIP to protect its values; keep your private original copy securely and transfer its config into `.env.local` on your machine.
