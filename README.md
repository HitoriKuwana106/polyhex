# PolyHex

PolyHex is a static, client-side workspace for challenges, habits, notes, journals, and tracking. It has no build step or server-side database.

## Run locally

Open `index.html` through a local static web server. A secure origin (`localhost` or HTTPS) is required for browser storage features and service-worker installation. The app can also open directly as a file, but some browser capabilities will be unavailable.

## Deploy to Vercel

1. Import this repository into Vercel and set the project root to the repository root.
2. Select the **Other** framework preset.
3. Leave the install and build commands empty, and set the output directory to `.`.
4. Deploy. Vercel serves `index.html` and the referenced `js/`, `styles/`, `assets/`, and `vendor/` files as static files.

`vercel.json` configures the service worker to revalidate so a deployment can activate promptly. The app uses hash-based navigation; no server rewrite or runtime function is required.

## Data and production notes

- Challenge and workspace data are stored in the user's browser by default. Depending on browser support and setup, the app can use a chosen folder, origin-private storage, or a local browser store.
- Vercel does not sync data between users, browsers, or devices. Moving to a different domain creates a different browser storage origin. Users should keep their own exports/backups and avoid clearing browser site data before preserving anything important.
- Serve the app over HTTPS in production. Test create/edit, refresh, offline behavior, and storage permissions on the deployed domain before relying on it.
- The service worker caches the app shell for offline use. Browser storage limits and service-worker behavior vary by browser.
