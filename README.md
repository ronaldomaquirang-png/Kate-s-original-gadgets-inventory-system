# Kate's Original Gadgets Inventory

The application uses Firebase Authentication for email/password sign-in and Cloud Firestore for shared inventory data. The Node.js server verifies Firebase ID tokens and enforces administrator and branch-scoped staff permissions; browser clients do not access Firestore directly. SQLite stores local user profiles and server sessions.

## Firebase setup

1. In Firebase Console, select project `kate-999ff` (or configure another project with `FIREBASE_PROJECT_ID`).
2. Enable **Authentication → Sign-in method → Email/Password** and create a **Cloud Firestore** database.
   The server uses database ID `default` by default (`FIRESTORE_DATABASE_ID` can override it for another database).
3. Configure Firestore rules from this repository. The rules deny all direct client access; the server's Firebase Admin SDK accesses Firestore using its server identity:

   ```powershell
   firebase deploy --project kate-999ff --only firestore:rules
   ```

   Run this with the Firebase CLI installed and signed in. Add the hostname used to open the app to **Authentication → Settings → Authorized domains** (including your production hostname).
4. For local development, install Google Cloud CLI and sign in with an account that has Firebase Authentication user-management access and Firestore read/write access on the project:

   ```powershell
   gcloud auth application-default login
   gcloud auth application-default set-quota-project kate-999ff
   ```

   Never place service-account keys or ADC credential files in the repository. On platforms that support attached service identities, use one in production. Railway does not use an attached Google identity in this setup; its deployment instructions below use a protected Railway secret variable instead.

## Run locally

Requirements: Node.js 24.12 or newer.

1. Install dependencies with `npm install`.
2. Create the first administrator from an interactive terminal:

   ```powershell
   npm.cmd run create-admin
   ```

   The password is entered without being echoed and must be at least 12 characters. If the local SQLite database has an active legacy administrator, or a profile whose Firebase account was deleted, this command links that existing profile to the new Firebase identity without deleting inventory data.
3. Start the server:

   ```powershell
   npm.cmd start
   ```
4. Open `http://127.0.0.1:5501` and sign in with the administrator email and password. Set `PORT` to use a different port.

The SQLite database is created at `data/inventory.sqlite` by default and is excluded from Git. Set `DATABASE_PATH` to choose another location. An administrator can add branches, enter their store addresses, create email/password accounts, assign staff and branch managers to branches, and manage accounts from **User accounts**. Branch managers have the same branch-scoped permissions as staff.

The inventory form lets users enter their own categories, brands, and models; entered categories and brands are saved and suggested for later products, with no preset category or brand list. Each new physical device requires one unique 15-digit IMEI, with a second IMEI optional. Registration requires category, brand, model, color, country of manufacture/assembly, price, and branch; storage and RAM are optional. Product creation and edits are attributed to the signed-in user and timestamped. Staff and branch managers can receive stock but cannot add products from the dashboard. Pre-Owned is the display label for the existing Secondhand condition. Existing quantity-only stock is cleared when inventory is normalized because its identifiers cannot be inferred; historical sales and transfer records remain available. The inventory list shows only products currently in stock at the selected branch. A sold product no longer appears in inventory, while its sales and activity history remain available.

At startup, the server copies the configured SQLite inventory into Firestore only if the Firestore state document does not already exist. Existing Firestore data is never overwritten by startup migration. Existing non-admin SQLite accounts do not contain Firebase identities; recreate those accounts from **User accounts** with their email addresses. The first administrator can also import existing browser records during their first sign-in if Firestore is empty and the records are available in that browser's local storage.

Inventory state is currently stored in one Firestore document and writes are rejected once it approaches Firestore's 1 MiB document limit. This is appropriate for small inventories, not an unlimited or high-volume deployment.

## Railway hosting

This repository includes a Railway deployment configuration. Railway's Free Trial currently provides a one-time $5 usage credit for 30 days and supports a persistent volume up to 500 MB. The free tier after the trial has $1/month in usage credits and services sleep after 5–10 minutes without traffic; Railway-managed PostgreSQL requires its paid Hobby plan. Review the current [Railway pricing](https://railway.com/pricing) before deploying.

1. Create a Railway project from this GitHub repository. Once connected, Railway can automatically deploy commits pushed to the selected branch.
2. Add a volume to the app service and mount it at `/app/data`. The server's default SQLite path is `/app/data/inventory.sqlite`, so profiles and sessions survive redeployments without a `DATABASE_PATH` variable.
3. Add these service variables:
   - `NODE_ENV` = `production`
   - `FIREBASE_PROJECT_ID` = `kate-999ff` (or your Firebase project ID)
   - `FIREBASE_SERVICE_ACCOUNT` = the service-account JSON from your Firebase project
4. Create a Firebase service account with only the permissions the app needs: Firebase Authentication user management and Firestore read/write. Store its JSON only as a Railway secret variable; never commit it or share it in chat. The server uses this variable in hosted environments and continues to use Application Default Credentials locally.
5. Deploy, generate a Railway domain, and add that domain to Firebase Authentication's **Authorized domains**. Create the first admin from an interactive service shell with `npm run create-admin`.

Railway supplies `PORT`; in production the server listens on all interfaces for Railway's HTTPS proxy. The existing Firestore inventory remains in Firebase. The SQLite database is local to the hosted service's volume, so it is not automatically copied from a development computer. If you need the existing local user profiles and sessions, migrate the local SQLite database before using the hosted instance.

Railway services linked to a GitHub repository deploy on commits to the configured branch. See [Railway GitHub autodeploys](https://docs.railway.com/deployments/github-autodeploys) and [Railway volumes](https://docs.railway.com/volumes).

## Other internet hosting

Do not expose the HTTP development server directly to the internet. Place it behind a reverse proxy that terminates HTTPS, bind Node.js to localhost, set `NODE_ENV=production`, and have the proxy preserve the `Host` header and set `X-Forwarded-Proto: https`. The app uses Secure cookies and HSTS in production mode. Back up the SQLite database and Firestore data regularly, and protect backup locations.

## Power and internet interruptions

After a user signs in and loads the app while online, the browser caches the app pages and that user's latest inventory copy. If the connection drops, the same browser can continue viewing and recording inventory, sales, transfers, and receipts. Changes are kept in that browser's local storage and shown as **Pending** until the server validates and saves them. When the connection returns, the app syncs automatically; verified offline changes show **Successful** in the related sales, inventory, transfer, and history records. Offline sales keep the device-recorded time; the device clock should be correct.

Offline access is limited to a browser that has already signed in and loaded the app. Signing in for the first time and user-account management still require internet. Pending changes are not shared across devices. When another user changes the inventory, the app safely merges independent changes and asks for administrator help if both users changed the same data. The app does not silently overwrite conflicting updates. Keep the device and browser data until pending changes have synced. Signing out requires a connection and successful sync.

The offline copy contains business data and the signed-in user's access context. Use offline mode only on a trusted, access-controlled device, and sign out after pending changes sync. This does not provide power to computers or networking equipment: use a UPS or battery-powered device/mobile hotspot as appropriate. For deployments, the app must be served from HTTPS (or localhost during development) for browser offline caching to work.

## Tests

Run the built-in tests with:

```powershell
npm.cmd test
```
