# Before the first upload

Notes for getting Читальня onto the App Store, written down because most
of them are one-way doors or easy to miss at the wrong moment.

## Decided here

- **`com.chytalnia.app`** is the bundle identifier (and the Android
  package). It was `local.chytalnia.app`, the template's placeholder,
  which App Store Connect will not take. **Change it before the first
  upload if you want something else — afterwards it is permanent**, and if
  Apple says it is already registered to someone, pick another and change
  it here.
- **`supportsTablet: false`.** Saying `true` is a promise that the app
  works and looks right on iPad, and Apple asks for iPad screenshots to
  prove it. The screens are laid out for a phone.
- **Splash screen** on the app's own paper white, so the launch is not a
  flash of bare white before the first screen.
- **`buildNumber` / `versionCode` start at 1.** Both go up by one with
  every upload, even one that only fixes a typo; App Store Connect
  refuses a build number it has seen before.

## Still to do, and not by me

- **An icon.** `assets/icon.png` is still Expo's blue placeholder — the
  one with the construction guides drawn on it. Needs a real 1024×1024
  PNG, square, no transparency and no rounded corners (Apple rounds them).
- **An Apple Developer account**, $99 a year. Enrolment can take a day or
  two, and nothing else can happen until it exists.
- **A build that compiles.** The native build fails locally inside Expo's
  own `expo-modules-jsi` under Xcode 26.2 and Swift 6. EAS Build runs on a
  different machine with a different Xcode, so it may well succeed — and
  finding out costs nothing but time.

  `eas.json` is here with three profiles. Start with **`simulator`**:

  ```
  cd mobile
  npx eas-cli login          # an Expo account, free; this one is yours to type
  npx eas-cli build --platform ios --profile simulator
  ```

  That profile asks for **no Apple Developer account at all** — it builds
  an unsigned `.app` for the iOS Simulator. It answers the only question
  worth answering first: does this project compile on a real build
  machine? If it does, the Xcode problem is local and everything after it
  is paperwork. If it fails the same way, that is worth knowing before
  spending $99.

  The result installs with:

  ```
  xcrun simctl install booted <path-to-the-downloaded.app>
  ```

  `preview` and `production` come after, and both need the Apple account:
  `preview` makes a signed build for a real phone, `production` one for
  the store.
- **Store listing**: screenshots, description, keywords, support URL, age
  rating, and the privacy questionnaire. The app collects an address, a
  name and reading history — all declarable. Privacy policy and Impressum
  already exist at `/privacy` and `/impressum`.
- **Export compliance**: HTTPS only, so the standard exemption applies.

## Known rough edge

`expo-doctor` reports two copies of React: this app's, and the Next.js
one in the parent folder, because the app sits inside the web project.
Node resolution finds the nearer one, so it has never bitten, and a build
server never sees the parent folder at all — so this is a local artifact
rather than something a build will inherit.

Do **not** "fix" it with `disableHierarchicalLookup` in a
`metro.config.js`. That was tried: it stops Metro walking up to the
parent, and also stops it walking *down* into a package's own nested
`node_modules`, so `expo-router` can no longer find
`@expo/metro-runtime` and the app will not start. If the duplicate ever
does cause trouble, the real answer is npm workspaces at the repository
root, not a resolver flag.

## Worth knowing

- **Sign in with Apple is not required** — it becomes required the moment
  the app offers Google or Facebook sign-in, which it does not.
- **Account deletion is in the app** (the Акаунт screen), which Apple
  requires of any app that can create an account.
- **A release build talks to `PRODUCTION` in `src/lib/api.ts`**, which is
  `https://dashboard-course-tau.vercel.app`. Checked on 2 December: the
  site answers (`/` and `/impressum` are 200) but **every `/api/mobile/*`
  path is a 404** — the deployment predates the mobile API. A build
  shipped today would install, open, and fail to sign anyone in. Whatever
  is wrong with that deployment has to be fixed before a build leaves the
  machine; it is not an app-side problem, and nothing in the app can
  paper over it.
