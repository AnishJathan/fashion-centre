# Fashion Centre mobile

This Expo / React Native client supports Android and iOS. It includes a custom vision module for pose and image quality checks, so use a native development build. Use Node.js 24, JDK 17 and the Android SDK for Android. Use Xcode on macOS for iOS.

## Run on Android over USB

1. From the repository root, install dependencies and start the local Cloudflare Worker.
   ```sh
   npm ci
   npm ci --prefix cloudflare
   npm run dev:api
   ```
2. Connect and unlock the phone. Enable USB debugging, accept the trust prompt, and confirm that `adb devices` lists the phone as `device`.
3. Set the API origin in `mobile/.env.local`. If the file already exists, update just this setting.
   ```dotenv
   EXPO_PUBLIC_API_URL=http://127.0.0.1:8787
   ```
4. From a separate terminal in the repository root, install and run the mobile client.
   ```sh
   adb reverse tcp:8787 tcp:8787
   cd mobile
   npm ci
   npm run android -- --device
   ```
   Keep Metro, the local Worker, and USB connected. Re-run the port forwarding command after reconnecting if needed.
5. Choose **Continue as guest** on the sign-in screen. **Mock Shop** and **Elysian Thread** appear in the store directory.

For the iOS Simulator, use the same local Worker URL and run `npm run ios` on a Mac with Xcode. A physical iPhone requires signing configuration and a reachable HTTPS API. For live account features on either platform, set `EXPO_PUBLIC_API_URL` to the deployed Worker’s HTTPS origin and restart Metro. Expo bundles this public URL with the app. Keep all secrets on the Worker. [Cloudflare backend setup](../cloudflare/README.md)

The [design guide](../docs/design.md) describes the shared tokens, navigation and discovery controls.

Shopper sign-in offers Google, WhatsApp and Apple when the backend reports it is configured. The country picker searches by name, ISO abbreviation or calling code. Merchants open **For stores** and sign in with Shopify. Google, Apple and Shopify use the system browser and return to the installed app. [Provider setup and callback URLs](../cloudflare/README.md#provider-setup)

## Code map

| Area | Files |
| --- | --- |
| App shell and deep links | [App.tsx](App.tsx), [navigation.ts](src/navigation.ts), [NavBar.tsx](src/NavBar.tsx) |
| Shopping and profile | [ShoppingScreens.tsx](src/ShoppingScreens.tsx), [CommerceHome.tsx](src/CommerceHome.tsx), [PersonalProfile.tsx](src/PersonalProfile.tsx), [SettingsScreens.tsx](src/SettingsScreens.tsx) |
| Data and storage | [state.tsx](src/state.tsx), [core/](src/core/) |
| Sign-in and photo flows | [AccountScreens.tsx](src/AccountScreens.tsx), [photo/](src/photo/), [image validation](src/photo/validation.ts) |
| Native vision | [Android ML Kit and iOS Apple Vision](modules/fashion-vision/) |

The demo keeps shoppers, carts, orders, and preferences on device. Camera readiness analysis runs on device. Account photo upload and provider jobs are separate actions that require a configured backend. Live sign-in, saved-photo delivery, and paid generation require their own device verification.

## Try on a garment

Sign in, open a product, and tap **Try On**. If you need an account photo, choose one from your library or take one with the camera. Review the preview and confirm the upload. The app returns to the same garment. Review the saved photo and confirm generation to send the two images to Pruna. Choosing a gallery photo requires no camera permission. Use a project-owned sample photo for device tests. Each confirmed generation can incur a provider charge.

## Verify

```sh
npm run verify
npm run test:native-quality
```

Use `npm run android -- --device` or `npm run ios` to verify the generated native app on hardware. Check camera permissions, capture and cancellation, zoom, photo orientation, and app backgrounding on the device. See the [feature inventory](PARITY.md) and [original migration notes](../docs/history/NATIVE-MIGRATION.md) for context.

## Build downloads

Open a successful **Verify Fashion Centre** run in GitHub Actions. Its artifacts contain the ARM64 Android preview APK, a zipped Apple Silicon iOS Simulator app, and the web distribution. The native previews bundle JavaScript and use the public Cloudflare API. The web distribution is the desktop and mobile website built by Vite. Serve it on the same origin as the Worker API.

Install the Android preview with `adb install -r app-release.apk` on a compatible device. Android requires matching signing keys for in-place updates. For iOS, extract FashionCentre-simulator.zip and drag FashionCentre.app onto a booted Apple Silicon Simulator.

To build the same Android preview on macOS or Linux, set `JAVA_HOME` to JDK 17, configure the Android SDK and run `npm run build:preview:android` from `mobile/`. The build uses the installed JDK and writes the APK to `android/app/build/outputs/apk/release/app-release.apk`.

For a signed device or store build, run EAS CLI from this directory under the team Expo account. Link the team project with `eas init` on first setup. Use `eas build --profile preview --platform ios` for registered iPhones or `eas build --profile production --platform all` for the Play Store AAB and App Store IPA. Device and store distribution require the team's signing credentials. Keep them in the build service.

## iPhone beta releases

After a successful **Verify Fashion Centre** run on `main`, [GitHub Actions](../.github/workflows/testflight.yml) starts an [Expo workflow](.eas/workflows/testflight.yml) for the verified commit. Expo builds a signed iPhone app, uploads it to the Fashion Centre App Store Connect record, and submits it to Beta App Review for the private **Initial iOS Testing** group. Manage tester membership in App Store Connect. Apple sends the initial invitation and makes later approved builds available through TestFlight.

To enable delivery, configure iOS signing and an App Store Connect submission key for the `testflight` profile in Expo. Store the same key as the project’s secret file variable `ASC_TESTFLIGHT_CREDENTIALS` in the Expo Preview environment. The JSON file contains `issuerId`, `keyId`, and `privateKey` (the PEM contents of the Apple key). Save a team-scoped Expo Developer access token as the GitHub Actions repository secret `FASHION_CENTRE_EXPO_TOKEN`.

Complete Test Information in App Store Connect and initialize the EAS iOS build number with the latest uploaded build number using `eas build:version:set --platform ios`. Apple may require review before an external build is available and permits one build per version in review at a time. Use the Expo workflow run to retry delivery from its failed job if Apple has an earlier build in review.

Preview, TestFlight, and production builds use the same Cloudflare API origin. The current app returns from provider sign-in at `fashioncentre-app://auth/complete` so Android opens the correct app when a preview is also installed. Deploy the matching Worker before distributing the current native build. Older copies continue to use `fashioncentre://auth/complete`.
