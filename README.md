# Fashion Centre

Fashion Centre is a multi-store Shopify marketplace. A Cloudflare Worker hosts the React web app and the API shared by web, iOS and Android. Each participating store publishes its own catalogue and handles its own checkout, delivery and payment methods. Shopping preferences and baskets stay on the device.

[Open the marketplace](https://fashion-centre.fashion-centre-cloudflare.workers.dev) · [Cloudflare setup and merchant onboarding](cloudflare/README.md) · [Project status and architecture snapshot](docs/project-status-and-architecture.md)

## Run locally

Use Node.js 24. Run these commands from the repository root.

```sh
npm ci
npm ci --prefix cloudflare
npm run dev:api
```

Wrangler applies the D1 migrations to its local database and serves the built storefront and API at [http://127.0.0.1:8787](http://127.0.0.1:8787/). Mock Shop and Elysian Thread are available on first launch without provider credentials. For web editing with hot reload, run `npm run dev` in another terminal and open [http://127.0.0.1:5173](http://127.0.0.1:5173/). Vite forwards `/api` requests to the Worker.

If port 8787 is occupied, pass another port with `npm run dev:api -- --port 8788` and set `API_PROXY_TARGET=http://127.0.0.1:8788` when starting Vite.

Use the configured HTTPS deployment for real account sign-in, merchant authorization and provider try-on. [Provider setup](cloudflare/README.md#provider-setup)

For iOS and Android setup, including Android USB forwarding, see the [mobile guide](mobile/README.md).

## Find the code

| Area | Start here |
| --- | --- |
| Web | [Bootstrap](src/main.tsx), [app shell](src/App.tsx), [catalogue](src/CatalogueBrowser.tsx), [account](src/AccountScreen.tsx), [commerce](src/commerce.ts), [persistence](src/browserStorage.ts) |
| Mobile | [App entry](mobile/App.tsx), [navigation](mobile/src/navigation.ts), [state and storage](mobile/src/state.tsx), [photo pipeline](mobile/src/photo/), [native vision module](mobile/modules/fashion-vision/) |
| API | [Worker entry](cloudflare/src/index.js), [Shopify marketplace](cloudflare/src/marketplace.js), [account](cloudflare/src/account.js), [provider sign-in](cloudflare/src/oauth.js), [photos and try-on](cloudflare/src/photos.js), [D1 migrations](cloudflare/migrations/) |
| Test and preview tools | [Unit tests](tests/), [browser tests](e2e/), [local scripts](scripts/), [CI workflow](.github/workflows/verify.yml) |

Add tests alongside the area you change. Run the checks in the [verification guide](docs/verification.md). For layout, theming and navigation, start with the [design guide](docs/design.md). [Asset provenance](docs/assets.md) records artwork and font sources. Earlier specifications are in the [historical notes](docs/history/README.md).
