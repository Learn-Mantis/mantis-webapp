# Mantis app (Expo: Android + web)

Flashcards with Anki's scheduling, live 1v1 quiz battles and statistics. Everything
is in Supabase, so phones and the website share the same decks, battles and progress.

- **Web app:** https://learn-mantis.github.io/mantis-webapp/ (install it from the browser's address bar on Windows, or "Add to Home screen" on a phone)
- **Android:** the APK under GitHub Releases

## One-time Supabase setup

In the Supabase SQL editor, run these in order (each is safe to re-run):

1. `supabase/migrations/0006_flashcards.sql`: decks, cards, progress, scheduler, stats
2. `supabase/migrations/0007_flashcards_library.sql`: folders, renames, in-app uploads, analytics

## Adding decks

- **In the app:** Flashcards → + → Import cards → Anki deck (.apkg). The deck is
  yours; turn on "Share with everyone" so friends can add it from Browse decks.
- **From a computer (official decks everyone gets automatically):**

  ```powershell
  npm run import:anki -- "C:\path\to\deck.apkg" --dry-run   # check first
  npm run import:anki -- "C:\path\to\deck.apkg"
  ```

  Needs `SUPABASE_SERVICE_ROLE_KEY` in the root `.env.local`. Re-uploading an
  updated deck keeps everyone's progress.

## Running

```powershell
npm install
npx expo start          # Expo Go on a phone (scan the QR code)
npx expo start --web    # the website
```

`.env.local` needs `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`
(see `.env.example`).

## Publishing the web app

```powershell
npm run deploy:web      # builds and pushes to GitHub Pages (gh-pages branch)
```

To host it elsewhere, `npm run build:web` writes a static site to `dist/` (send
unknown paths to `index.html`; the root `vercel.json` does this on Vercel). Then set
`EXPO_PUBLIC_WEB_URL` before building the APK so challenge links use that address,
and add `<address>/**` under Supabase → Authentication → URL Configuration → Redirect
URLs, which password-reset and Google sign-in links need.

Google sign-in: switch the provider on in Supabase and the button appears by itself.
For the phone, also add `mantis://auth/callback` as a redirect URL.

## Building the APK

```powershell
# bump version and android.versionCode in app.json first
npx expo prebuild -p android --clean
cd android; ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64
```

**On Windows**, the C++ build needs a CMake whose `ninja` handles long paths
(the SDK's default 3.22.1 fails with `ninja: error: mkdir(...)`). Install
CMake 3.31.6 from the Android SDK (`android sdk install cmake/3.31.6`, or Android
Studio → SDK Manager → SDK Tools → CMake) and, after each `prebuild --clean`,
create `android/local.properties`:

```
sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk
cmake.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk\\cmake\\3.31.6
```

Windows long paths must be on (`LongPathsEnabled` = 1).

The APK lands in `android/app/build/outputs/apk/release/app-release.apk`. It is
signed with Expo's standard key, so new versions install over old ones on the
same phone.
