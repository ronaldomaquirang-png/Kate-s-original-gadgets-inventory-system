# Kate's Original Gadgets Inventory

The application uses a Node.js server and SQLite database for shared inventory data, account authentication, and branch-scoped staff access.

## Run locally

Requirements: Node.js 22.13 or newer.

1. Stop any other development server using port 5500.
2. Create the first administrator from an interactive terminal:

   ```powershell
   npm.cmd run create-admin
   ```

   The password is entered without being echoed and must be at least 12 characters.
3. Start the server:

   ```powershell
   npm.cmd start
   ```
4. Open `http://127.0.0.1:5500` and sign in.

The SQLite database is created at `data/inventory.sqlite` by default and is excluded from Git. Set `DATABASE_PATH` to choose another location. An administrator can add branches, enter their store addresses, create accounts, assign staff to branches, and disable accounts from **User accounts**.

The first administrator can import existing browser records during their first sign-in if the shared database is empty and the records are available in that browser's local storage.

## Internet hosting

Do not expose the HTTP development server directly to the internet. Place it behind a reverse proxy that terminates HTTPS, bind Node.js to localhost, set `NODE_ENV=production`, and have the proxy preserve the `Host` header and set `X-Forwarded-Proto: https`. The app uses Secure cookies and HSTS in production mode. Back up the SQLite database regularly and protect the backup location.

## Tests

Run the built-in tests with:

```powershell
npm.cmd test
```
