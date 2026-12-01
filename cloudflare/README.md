# Fashion Centre on Cloudflare

The Worker serves the built React storefront and routes every /api request. Web and native share the merchant directory. D1 stores merchant publication state, customer identities, expiring sessions and single-use authentication grants. Basket contents stay on the client. Shopify handles payment, tax, delivery options and final inventory checks separately for each basket.

## Development and deployment

From the repository root, run the following commands with Node.js 24.

```sh
npm ci
npm ci --prefix cloudflare
npm test --prefix cloudflare
npm run dev:api
```

The local Worker serves the built app and API at `http://127.0.0.1:8787`. Wrangler applies migrations to the local D1 database at startup and uses local Cloudflare bindings. Local provider configuration belongs in `cloudflare/.dev.vars`.

For deployment, run `npm run build` from the repository root, then run these commands in `cloudflare/` after confirming the correct team account.

```sh
npx wrangler whoami
npx wrangler d1 migrations apply fashion-centre --remote
npm run deploy
```

Use Wrangler secrets for production. Deploy the Worker before distributing native builds that return via `fashioncentre-app://auth/complete`. Older native builds continue to use `fashioncentre://auth/complete`. Set `EXPO_PUBLIC_API_URL` in `mobile/.env.local` or the native build environment to the public HTTPS origin and restart Expo.

Build and test the release commit before deployment. Record the current version with `npx wrangler deployments status --json`. To test the candidate on its version URL first, run `npx wrangler versions upload --tag <commit-sha>`. Promote the checked version with `npx wrangler versions deploy <version-id>@100% --yes`. Check the storefront, `/privacy`, `/delete-account` and the provider redirects on the configured public origin. A version URL uses a different hostname, so OAuth is exercised on the public origin.

To restore code and assets, run `npx wrangler rollback <previous-version-id> --message "Restore the last verified release" --yes`. Keep the applied D1 migrations and any account deletions. This release adds tables and a nullable user field while preserving the existing API, photo keys and the earlier Worker’s SQL insert formats.

## Provider setup

- Set AUTH_PUBLIC_ORIGIN to the exact HTTPS Worker origin. Register its /api/auth/sign-in/google/callback URL with Google and configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the Worker.
- For Sign in with Apple, register the Worker hostname and `/api/auth/sign-in/apple/callback` return URL under the team's Apple Services ID. Associate that Services ID with the app and create a Sign in with Apple key. Configure `APPLE_SERVICES_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and `APPLE_PRIVATE_KEY` on the Worker. Apply the D1 migrations before deploying. The web and native clients show the Apple option when the Worker reports that these credentials and the public origin are configured. Apple uses the same shopper session and a separate identity from Google and phone sign-in. [Apple setup documentation](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple)
- Set `APPLE_TOKEN_ENCRYPTION_KEY` once as a Worker secret containing 32 random bytes encoded as unpadded base64url. Keep this key across releases so deletion can revoke stored Apple refresh tokens. Older sign-ins without a stored token receive Apple’s manual revocation instructions.
- Create the Shopify app in the team Dev Dashboard. Use its client ID and public origin to generate the CLI configuration with `AUTH_PUBLIC_ORIGIN=... SHOPIFY_CLIENT_ID=... node shopify-config.mjs`. Configure SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET on the Worker. Review and deploy the generated Shopify app configuration using the team's Shopify CLI. Test installation on a development store before applying for multi-merchant distribution.
- A store owner opens **For stores**, authorizes their shop, then publishes the storefront. The public directory includes published stores. The catalogue reads products available through Shopify’s Storefront API. The current first page contains up to 48 products and 100 variants per product. Signed uninstall and shop erasure events remove the store and invalidate its owner sessions.
- WhatsApp authentication needs OTP_SECRET, WHATSAPP_TOKEN, WHATSAPP_PHONE_ID and WHATSAPP_TEMPLATE. WHATSAPP_LANGUAGE is optional. Try-on needs PRUNA_API_KEY, the IMAGES binding and the private PHOTOS R2 binding. Account photos use the private fashion-centre-private-photos bucket. The Worker validates and re-encodes uploads through IMAGES, then serves them through authenticated account routes. Keep public bucket access disabled.

## Verification

The Account screen requests contact details through authenticated `GET /api/auth/me?include=contact`. WhatsApp sign-in supplies the phone number. Google and Apple sign-in can supply a verified email from their signed identity tokens. Existing accounts collect a verified email on their next provider sign-in. Regular session checks return the masked phone summary.

Check /api/integrations/shopify/status for the public directory and /api/merchant/shopify/readiness for provider configuration. An anonymous request to /api/auth/me returns 401. Worker tests run against ephemeral local D1. They verify publication, basket isolation, signed Apple and Google identity exchange, private photo upload, and try-on result ownership. A live installation, authenticated provider round trip and test checkout require provider configuration and a development store.

The marketplace directory includes Mock Shop and Elysian Thread preview collections. Their bundled product and variant snapshots come from the public GraphQL endpoints at mock.shop/api and apparel.mock.shop/api. The preview flag makes both visible on first launch. Their baskets use the local demo checkout.

## Privacy and try-on limits

Profile links to the public privacy policy and provides shopper account and saved photo deletion. Account deletion revokes every shopper session and removes the account and try-on references in one D1 transaction. The Worker retries private photo deletion and Apple token revocation on its hourly schedule if immediate cleanup fails. It retries Apple revocation for up to seven days. Provider copies follow Pruna’s published retention terms.

The Worker reserves each submission before calling Pruna. Defaults are five attempts per shopper and 100 across the service in a rolling 24 hours. Set `TRY_ON_ACCOUNT_LIMIT` and `TRY_ON_TOTAL_LIMIT` to positive integers to change them. Identical photo and garment requests reuse an accepted job for ten minutes. A submission with an unknown outcome blocks matching retries for up to 24 hours. Account deletion anonymizes its recent quota entries, and the hourly job clears expired attempts and prediction references.
