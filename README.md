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

   Do not place service-account keys or ADC credential files in the repository. In production, run the server with an attached service identity that has the equivalent permissions; avoid downloadable keys.

## Run locally

Requirements: Node.js 22.13 or newer.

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
4. Open `http://127.0.0.1:5500` and sign in with the administrator email and password.

The SQLite database is created at `data/inventory.sqlite` by default and is excluded from Git. Set `DATABASE_PATH` to choose another location. An administrator can add branches, enter their store addresses, create email/password accounts, assign staff to branches, and disable accounts from **User accounts**.

At startup, the server copies the configured SQLite inventory into Firestore only if the Firestore state document does not already exist. Existing Firestore data is never overwritten by startup migration. Existing non-admin SQLite accounts do not contain Firebase identities; recreate those accounts from **User accounts** with their email addresses. The first administrator can also import existing browser records during their first sign-in if Firestore is empty and the records are available in that browser's local storage.

Inventory state is currently stored in one Firestore document and writes are rejected once it approaches Firestore's 1 MiB document limit. This is appropriate for small inventories, not an unlimited or high-volume deployment.

## Internet hosting

Do not expose the HTTP development server directly to the internet. Place it behind a reverse proxy that terminates HTTPS, bind Node.js to localhost, set `NODE_ENV=production`, and have the proxy preserve the `Host` header and set `X-Forwarded-Proto: https`. The app uses Secure cookies and HSTS in production mode. Back up the SQLite database and Firestore data regularly, and protect backup locations.

## Tests

Run the built-in tests with:

```powershell
npm.cmd test
```
