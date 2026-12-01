# Fashion Centre project status and architecture

- **Snapshot** 1 December 2026, 11:46 CET
- **Source reviewed** `main` at `ad3a6f2`
- **Live environment** [Fashion Centre marketplace on Cloudflare](https://fashion-centre.fashion-centre-cloudflare.workers.dev/)

This report records the source and environment at the time of review. For current local development and deployment, use the [Cloudflare guide](../cloudflare/README.md).

Fashion Centre is a marketplace where Shopify merchants publish individual storefronts. Shoppers browse their products, keep a separate basket per merchant, and can use a personal photo to try on a selected garment. Each merchant's Shopify checkout handles its own payment, tax, delivery options, and final inventory checks.

## Project status

**The demo is usable. Production acceptance is pending.** The live website loads both sample stores. The current source passes the application suites and builds for web, Android, and iOS. Live Apple and WhatsApp sign-in and Shopify onboarding are blocked. Google reaches the account screen, with a live sign-in and sign-out round trip still to verify.

| Area | Status | What was verified or remains open |
| --- | --- | --- |
| Web storefront and catalogue | **Working live** | The hosted home page and both demo stores rendered at desktop and mobile widths. The API returned 29 Mock Shop products and 30 Elysian Thread products. Search, filters, detail pages, and navigation also passed browser tests. [Store directory](https://fashion-centre.fashion-centre-cloudflare.workers.dev/api/integrations/shopify/status) |
| Navigation, themes, and profile | **Verified in the current source** | Tests cover store navigation, dark and light modes, account profile, and device-local preferences. The Profile Account panel shows the name, phone, and email available for the signed-in account. A live profile update and sign-out need confirmation after deployment. [Design guide](design.md) |
| Merchant baskets and demo checkout | **Working in the demo** | Cart items are grouped by merchant. Tests exercise independent baskets, local order history, and concurrent basket and checkout changes. The demo records its orders on the device. |
| Google sign-in | **Live handoff working** | The Worker returned a sign-in URL and redirected to Google's account screen. The current mobile client accepts the older Worker response format for installed apps. Signed identity, account reuse, and logout passed with test providers. A real account callback and sign-out are still unverified in this snapshot. [OAuth code](../cloudflare/src/oauth.js) |
| Apple sign-in | **Blocked live** | The current source includes the Apple callback, readiness check, and separate Apple identity. The hosted readiness and Apple start endpoints return HTTP 404. The live Worker needs the current routes, migrations, and the team's Apple Services ID and signing configuration. [Provider setup](../cloudflare/README.md#provider-setup) |
| WhatsApp sign-in | **Blocked live. Local phone sign-in works.** | The hosted code endpoint returns HTTP 503. Spring Boot's `local-auth` profile returned a development code on a migrated test database. Code verification, contact lookup, and session revocation passed. Live delivery needs a configured Meta sender and authentication template. [Historical local API setup](https://github.com/AnishJathan/fashion-centre/blob/ad3a6f202c367b8eaf92a657dd7279dca8354632/backend/README.md#full-local-api) |
| Shopify merchant onboarding and real checkout | **Blocked live** | The hosted readiness endpoint returned `ready: false` and the public directory contained only the two sample stores. Isolated tests cover mocked merchant authorization, publication, independent checkout, and uninstall. Real installation, catalogue access, and merchant charges need a Shopify development store and configured credentials. [Live readiness](https://fashion-centre.fashion-centre-cloudflare.workers.dev/api/merchant/shopify/readiness) |
| Photo upload and Try On studio | **Verified with fixtures** | Browser tests cover picking a file without opening the camera, saving an account photo, revisiting a garment, and submitting generation. Worker tests verify that stored photos and results belong to the signed-in shopper. A live authenticated upload and paid Pruna generation were outside this review. [Photo and generation routes](../cloudflare/src/photos.js) |
| Full-body camera scan | **Physical-device checks pending** | Android uses ML Kit and iOS uses Apple Vision for local pose and photo quality. The code builds and the quality and permission tests pass. Real capture quality, first-use permissions, rotation, and background behavior need testing on physical devices. [Native vision module](../mobile/modules/fashion-vision/) |
| Web and Android build delivery | **Working** | The latest `main` run produced both artifacts. The direct Cloudflare links returned downloadable attachments. The Android APK from the identical PR source launched on the Pixel 9 emulator. [Latest build announcement](https://github.com/AnishJathan/fashion-centre/issues/7#issuecomment-7308603905) |
| iOS Simulator build delivery | **Working from PR #12. Latest main artifact missing.** | The iOS release build launched on an iPhone simulator. PR #12 produced a downloadable iOS Simulator ZIP. The latest `main` iOS job was cancelled before it acquired a macOS runner. GitHub reported runner capacity constraints. [Complete preview set](https://github.com/AnishJathan/fashion-centre/issues/7#issuecomment-7308191217) · [Cancelled job](https://github.com/AnishJathan/fashion-centre/actions/runs/46626572446/job/142570512480) |
| Signed device and store releases | **Pending validation** | EAS profiles exist for preview, TestFlight, and production. This review verified an Android preview APK and an iOS Simulator app. Signed physical-iPhone, TestFlight, Play Store, and App Store releases need their distribution checks. [Build setup](../mobile/README.md#build-downloads) |

### Verification evidence

- PR #12 passed all six GitHub jobs. Its source tree is identical to `main` at `ad3a6f2`. [Passing PR run](https://github.com/AnishJathan/fashion-centre/actions/runs/46622551352)
- The latest `main` run passed web, Java, Cloudflare, mobile, and Android jobs. The cancelled iOS job caused the run to conclude as a failure. Its build announcement includes the available web and Android files. [Latest main run](https://github.com/AnishJathan/fashion-centre/actions/runs/46626572446)
- Local checks on the identical source tree passed 35 web unit tests, 68 browser tests, 302 mobile tests, 13 Cloudflare tests, 123 Java tests, and 28 native image-quality assertions. Both Expo exports, web build and bundle limits, and a MySQL migration check passed. [Verification commands](verification.md)
- The hosted site returned HTTP 401 for anonymous account and photo requests. The absence of the current provider-readiness route shows a difference between the hosted Worker and the source in `main`. The live checks used public endpoints and browser handoffs.

## Application architecture

The web client and the two native apps use a shared HTTPS API. Cloudflare serves the production-shaped marketplace preview. Spring Boot is a separate local and development backend, with its own SQL database and migrations. Web and mobile share design tokens and interaction patterns, with separate navigation and shopping-state implementations. [Repository overview](../README.md) · [Cloudflare deployment guide](../cloudflare/README.md)

```mermaid
flowchart LR
    Web["Web storefront<br/>React and Vite"]
    Mobile["iOS and Android<br/>Expo and React Native"]
    Worker["Cloudflare Worker<br/>Web assets and marketplace API"]
    D1["D1<br/>Accounts, sessions, merchants, and try-on ownership"]
    Media["Cloudflare Images and private R2<br/>Photo processing and storage"]
    Auth["Google, Apple, and Meta WhatsApp"]
    Shopify["Shopify<br/>Merchant authorization, catalogue, and checkout"]
    Pruna["Pruna<br/>Virtual try-on generation"]
    Spring["Local Spring Boot API"]
    MySQL["Local MySQL<br/>Flyway migrations"]

    Web <-->|Website and API| Worker
    Mobile <-->|HTTPS API| Worker
    Worker --> D1
    Worker --> Media
    Worker <-->|Provider authentication| Auth
    Worker <-->|Merchant and catalogue API| Shopify
    Web -->|Merchant checkout| Shopify
    Mobile -->|Merchant checkout| Shopify
    Worker <-->|Generation and status| Pruna
    Spring --> MySQL
    Web -. Local development .-> Spring
    Mobile -. Configured test backend .-> Spring
```

### How the main flows work

- **Accounts and sessions.** The Worker starts provider sign-in, verifies the callback, and creates an expiring server-side session represented by a secure HttpOnly cookie. Installed apps open the system browser and return to `fashioncentre://auth/complete`. An app-held verifier is required to exchange the short-lived grant. Google, Apple, and phone identities have separate account records. Sign-out revokes the session. [Worker auth routes](../cloudflare/src/oauth.js) · [Mobile sign-in client](../mobile/src/core/browserSignIn.ts)
- **Stores and shopping.** Merchants authorize their Shopify store and publish it to the directory. The Worker keeps store metadata in D1 and reads live products from Shopify's Storefront API. It validates that a checkout link contains variants from one store. The client opens that store's Shopify checkout. Baskets, follows, viewing history, preferences, and demo orders stay in the browser or app installation. [Marketplace routes](../cloudflare/src/marketplace.js) · [Web storage](../src/browserStorage.ts) · [Mobile storage](../mobile/src/core/storage.ts)
- **Photos and generation.** Clients run pose and image checks locally, then request consent for upload. Cloudflare Images validates and converts the upload, and the Worker stores the JPEG in private R2. When a shopper starts try-on, the Worker submits the saved photo and selected garment to Pruna. D1 maps a local job ID to its owner and the provider job. Clients poll status and retrieve the result through authenticated routes. [Photo and generation routes](../cloudflare/src/photos.js)
- **Builds and hosting.** GitHub Actions verifies PRs and pushes to `main` and packages three preview artifacts. A workflow posts build links and a dedicated download Worker serves the files as attachments from GitHub release assets. Cloudflare application deployment and D1 migration application are separate steps from GitHub build verification. [Build workflow](../.github/workflows/verify.yml) · [Download Worker](../cloudflare/downloads/worker.js) · [Deployment guide](../cloudflare/README.md#development-and-deployment)

## Technology stack

Versions below come from the source lockfiles at the reviewed commit.

| Layer | Technologies |
| --- | --- |
| Web | React 19.3.1, TypeScript 5.9.3, Vite 7.3.7, CSS, and browser MediaPipe Tasks Vision 1.2.0. IndexedDB stores shopping state, Web Locks serialize changes, and a localStorage mirror supports older records and tab notifications. [Web lockfile](../package-lock.json) |
| iOS and Android | Expo SDK 58, React Native 0.88.1, React Navigation 7.5.1, TypeScript 6.0.3, Metro, Hermes, and AsyncStorage. Expo WebBrowser handles provider sign-in. The native vision module uses Swift and Apple Vision on iOS and Kotlin and ML Kit on Android. [Mobile lockfile](../mobile/package-lock.json) |
| Hosted backend and storage | JavaScript Cloudflare Workers, Workers Static Assets, D1 SQL, private R2 object storage, Cloudflare Images, Wrangler 4.165.0, and `jose` 6.2.18 for identity token handling. [Worker configuration](../cloudflare/wrangler.jsonc) · [Worker lockfile](../cloudflare/package-lock.json) |
| Local API and database | Java 17, Spring Boot 3.5.16, Spring Data JPA and Hibernate, MySQL, Flyway, and H2 for isolated tests. A credential-free demo supports browsing on port 8082. The full local API defaults to port 8081. [Historical backend dependencies](https://github.com/AnishJathan/fashion-centre/blob/ad3a6f202c367b8eaf92a657dd7279dca8354632/backend/pom.xml) · [Historical backend setup](https://github.com/AnishJathan/fashion-centre/blob/ad3a6f202c367b8eaf92a657dd7279dca8354632/backend/README.md) |
| Provider integrations | Google and Apple shopper identity, Meta WhatsApp Business code delivery, Shopify merchant authorization and Storefront API, Shopify-hosted checkout, and Pruna image try-on. Provider credentials belong in Worker secrets or the ignored local backend configuration. [Provider setup](../cloudflare/README.md#provider-setup) |
| Build and QA | Node.js 24, npm, Maven, Playwright 1.64.1, GitHub Actions, Gradle, Xcode and CocoaPods, and Expo EAS for signed distribution. [Verification guide](verification.md) · [EAS profiles](../mobile/eas.json) |

## Remaining release checks

1. Apply the current D1 migrations and deploy the reviewed Worker and web assets. Check the public provider-readiness route after deployment.
2. Complete one live sign-in and sign-out on each supported platform for Google, Apple, and WhatsApp. Apple and WhatsApp configuration must be available for those checks.
3. Install and publish a Shopify development store, check catalogue visibility, and verify one merchant-owned test checkout and uninstall.
4. Verify photo upload, physical camera capture, and an authorized Pruna generation with a test shopper against the hosted backend.
5. Obtain a complete iOS build from `main` and verify signed device and store builds with the team distribution accounts.
