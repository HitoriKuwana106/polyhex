# PolyHex

PolyHex is a static, client-side workspace for challenges, habits, notes, journals, and tracking. It has no build step or server-side database.

## Run locally

Open `index.html` through a local static web server. A secure origin (`localhost` or HTTPS) is required for browser storage features and service-worker installation. The app can also open directly as a file, but some browser capabilities will be unavailable.

## Android app (Capacitor)

The same static shell runs inside a Capacitor WebView. Only the runtime files are copied, so the app never ships `node_modules`, `tools/` or your own note folders.

```bash
npm install          # Capacitor core, CLI, Android platform, local notifications
npm run build        # copies index.html, js/, styles/, assets/, vendor/ into www/
npm run cap:sync     # build + cap sync android
npm run android      # build + sync + open the project in Android Studio
npm run apk:debug    # build + sync + gradle assembleDebug
```

`capacitor.config.json` sets the app id `com.polyhex.app`, the name `PolyHex` and the web directory `www/`. The app opens on `https://localhost` inside the WebView, which keeps localStorage, IndexedDB and the existing folder/private-storage fallback on one stable origin.

- The service worker is skipped in the native build (`js/main.js`); a WebView cannot run one.
- Reminders use Capacitor Local Notifications when the native plugin is present and fall back to the browser Notification API otherwise (`js/core/native.js`, `js/features/push.js`).
- After changing any `js/`, `styles/` or `assets/` file, run `npm run cap:sync` before building the APK.
- The generated `www/` directory is ignored by Git; `android/` is the real project and can be opened in Android Studio.
- The Gradle wrapper here is 8.11.1, which needs **JDK 17–21**. A newer JDK (the Android Studio bundled JBR is Java 25, and `~/.jdks` holds 26) hangs the build with no output. In Android Studio pick **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK → Download JDK 21**; for the command line set `JAVA_HOME` to a JDK 21 before `npm run apk:debug`.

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

## Body model (Male / Female)

The welcome screen asks for a name and a body model, and the profile dialog can change it later. The choice only affects the 3D hologram on Analysis; every other page is identical.

- Male body: `assets/models/male body.fbx`
- Female body: `assets/models/Female_Base.fbx`

Both meshes share the same shader, platform, camera and accent colour, so the theme applies to either. If the female file is renamed or missing, the hologram probes a few alternative names and then draws a generated female form instead of falling back to the male mesh.

## Cloudflare push (background reminders)

`cloudflare/` is a standalone Worker that sends encrypted Web Push notifications while the site is closed. See `cloudflare/README.md` for the full deploy steps.

1. `cd cloudflare && npm install && npx wrangler kv namespace create PUSH_SUBS`, then put the returned id in `wrangler.toml`.
2. Generate a VAPID key pair (`npx web-push generate-vapid-keys`) and run `npx wrangler secret put VAPID_PUBLIC_KEY` and `npx wrangler secret put VAPID_PRIVATE_KEY`.
3. Deploy with `npx wrangler deploy`, then open PolyHex → Settings → Cloudflare push, paste the Worker URL and the public key, press Save, then Turn on push.

The private key lives only as a Worker secret; nothing secret is stored in this folder. A cron trigger wakes the Worker every 15 minutes and sends any reminder that has come due.
