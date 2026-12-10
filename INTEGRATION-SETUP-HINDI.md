# NISS Technology CRM — Integration update (existing project)

This is an update to the supplied working CRM. It keeps the existing React app, Firebase project (`spas-79e41`), collections, routes, UI modules and Vercel/GitHub workflow. It does **not** create a new Meta Developer App.

## What this update changes

- Meta Lead Ads webhook uses Graph API `v27.0`, validates `X-Hub-Signature-256`, fetches the lead details server-side, and routes by Page ID. An optional Form ID mapping labels Instagram Lead Ads as `Instagram`.
- Google Ads Lead Form webhook (`googleAdsLeadWebhook`) validates the company-specific `google_key` by SHA-256 mapping, deduplicates by `lead_id`, and saves name, phone, email, form/campaign IDs and click ID.
- WhatsApp Cloud API inbound webhook remains available and now uses the same strict signature validation and company mapping.
- Leads Management and Social Inbox listen to Firestore snapshots, so newly received leads appear without manually refreshing.
- Integrations page shows Google Ads and distinguishes `Configured · test pending` from `Connected`.

## Important scope limits

This update covers **lead forms and inbound WhatsApp messages**. It does not yet implement:
- Meta OAuth "Connect account" button / self-service asset selection for every Owner. The existing server-side mapping helper is used to securely map each Page/Form/Phone ID to a company.
- Messenger or Instagram Direct message inbox/replies.
- WhatsApp replies from inside CRM.
- Google Ads API OAuth, campaign management or offline conversion upload. Google Lead Form webhook is used for lead intake.
- YouTube native lead webhook (website UTM forms remain the approach).

Do not mark any platform live until a real test lead is received in the correct company workspace.

## Before replacing files

1. Make a backup copy of your currently working CRM folder.
2. Extract this ZIP into a separate folder first and compare it, or copy its files over the existing project.
3. Preserve your existing local `.env` / `.env.local` file. This update ZIP intentionally does not contain `.env`.
4. Do not upload `.env`, Page access tokens, Meta App Secret, WhatsApp tokens or Google webhook keys to GitHub.

The uploaded source archive contained a `.env` file. Keep it private and check that no real credentials were committed to a public GitHub repository. Rotate any credential that may have been exposed.

## Step 1 — Install and build frontend

Open PowerShell in the CRM root folder:

```powershell
npm install
npm run build
```

If the build succeeds, commit and push the updated source to the **same private GitHub repository**. The existing GitHub → Vercel integration should deploy the frontend automatically. Confirm the Vercel deployment is Ready before testing.

## Step 2 — Deploy only the webhook functions

Make sure Firebase CLI is logged in and the project is selected:

```powershell
firebase login
firebase use spas-79e41
cd functions
npm install
cd ..
```

Set the secrets (the CLI prompts for the value; never paste the values into chat):

```powershell
firebase functions:secrets:set META_VERIFY_TOKEN
firebase functions:secrets:set META_APP_SECRET
firebase functions:secrets:set WHATSAPP_VERIFY_TOKEN
```

Deploy only these three webhook functions; do not redeploy Firestore or Storage rules for this update:

```powershell
firebase deploy --only functions:metaWebhook,functions:whatsappWebhook,functions:googleAdsLeadWebhook
```

Functions region in this source is `asia-south1`. After deployment, use the exact URLs printed by Firebase. Expected URL pattern:

- `https://asia-south1-spas-79e41.cloudfunctions.net/metaWebhook`
- `https://asia-south1-spas-79e41.cloudfunctions.net/whatsappWebhook`
- `https://asia-south1-spas-79e41.cloudfunctions.net/googleAdsLeadWebhook`

If Firebase prints a different URL, use the printed URL.

## Step 3 — Map existing Meta assets to the right CRM company

Each Owner's Meta Page must map to that Owner's company. Use the existing Meta Developer App and a Page access token with the approved Lead Ads permissions. Do not put the token in React/Vercel environment variables.

The helper writes server-only mapping documents and stores the Page token in the existing private integration document. It requires trusted Firebase Admin credentials on your workstation. For example, after setting up Application Default Credentials:

```powershell
gcloud auth application-default login
```

Set the values in the same PowerShell session (replace the example values locally):

```powershell
$env:COMPANY_ID="YOUR_FIRESTORE_COMPANY_DOCUMENT_ID"
$env:META_PAGE_ID="YOUR_FACEBOOK_PAGE_ID"
$env:META_PAGE_ACCESS_TOKEN="YOUR_PAGE_ACCESS_TOKEN"
$env:META_FORM_ID="YOUR_LEAD_FORM_ID"
$env:META_PLATFORM="Facebook"
node functions/scripts/configure-platform.js
```

For an Instagram Lead Ad form that is delivered through the linked Facebook Page, run the helper again with that Instagram lead form's Form ID and:

```powershell
$env:META_PLATFORM="Instagram"
```

The helper never prints token values. Use a separate mapping run for each Page/Form and each Owner's company. Do not reuse one company's Page token for another company.

## Step 4 — Meta Developer App Webhooks

In the **existing** Meta Developer App:
1. Open Webhooks and select the `Page` object.
2. Set callback URL to the deployed `metaWebhook` URL.
3. Set Verify Token to the exact `META_VERIFY_TOKEN` value stored in Firebase Secret Manager.
4. Subscribe to the `leadgen` field.
5. Ensure the target Facebook Page has installed/subscribed to the app for `leadgen`.
6. Confirm the app has the required permissions/Advanced Access for the intended production use and that business/app review status is approved where required.

The app secret used for webhook signature verification must match the `META_APP_SECRET` Firebase secret.

## Step 5 — Configure Google Ads Lead Form webhook

Generate a unique random key for each company, for example:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

In the same PowerShell session set:

```powershell
$env:COMPANY_ID="YOUR_FIRESTORE_COMPANY_DOCUMENT_ID"
$env:GOOGLE_ADS_WEBHOOK_KEY="PASTE_THE_RANDOM_KEY_LOCALLY"
node functions/scripts/configure-platform.js
```

In Google Ads, open the relevant Lead Form asset and configure:
- Webhook URL: deployed `googleAdsLeadWebhook` URL
- Webhook key: the exact random key generated above

Use Google's Lead Form webhook test function. A successful request should return HTTP 200 and the test lead should appear in that company's CRM. Google retries some server-side failures; the CRM deduplicates using `lead_id`.

For each additional company, generate a different key and run the mapping helper with that company's `COMPANY_ID`.

## Step 6 — Configure WhatsApp Cloud API webhook

In the existing Meta App's WhatsApp configuration:
1. Callback URL: deployed `whatsappWebhook` URL.
2. Verify token: exact `WHATSAPP_VERIFY_TOKEN` stored in Firebase Secret Manager.
3. Subscribe to the `messages` webhook field.
4. Map the company's WhatsApp Phone Number ID:

```powershell
$env:COMPANY_ID="YOUR_FIRESTORE_COMPANY_DOCUMENT_ID"
$env:WHATSAPP_PHONE_NUMBER_ID="YOUR_PHONE_NUMBER_ID"
node functions/scripts/configure-platform.js
```

The inbound WhatsApp message will be saved as a CRM lead. This version does not send a WhatsApp reply from CRM.

## Step 7 — Test and verify

Test one platform at a time:
- Meta Lead Ads Testing Tool → confirm a new lead appears under the correct company.
- Google Ads Lead Form webhook test → confirm `Google Ads` source and lead details.
- WhatsApp test message → confirm `WhatsApp` source and sender number.
- Confirm another Owner cannot see these leads.
- Confirm Integrations status only changes to `Connected` after the test is verified. The helper intentionally records `Configured · test pending`.

## What is needed to finish in the 1–2 hour window

If the existing Meta app permissions are already approved, Page token is available, Firebase billing/deploy access works, and the Google Ads Lead Form asset is accessible, the code deployment and first test can often be completed in roughly 1–2 hours. This is an estimate, not a guarantee. Meta review/approval, Google account access, expired tokens, or missing Firebase IAM/billing permissions can take longer.

The assistant cannot sign into your Meta, Firebase, Google Ads, GitHub or Vercel accounts from this chat or truthfully mark the integrations live without their deployment/test results. Share the **non-secret terminal output or screenshot** if a step errors. Never share passwords, access tokens, app secrets, webhook keys or service-account JSON.
