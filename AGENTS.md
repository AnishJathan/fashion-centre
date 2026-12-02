# Working in Fashion Centre

Read [README.md](README.md) for setup and the code map. Use Node.js 24 and JDK 17 for Android builds and image quality tests. The root, `cloudflare/` and `mobile/` have separate npm lockfiles. Use `npm ci` in the package you are changing.

- Run `npm test`, `npm run build`, and `npm run check:bundle` for web changes. Run `npm run test:ui` for browser interactions after installing Playwright Chromium.
- Run `npm test --prefix cloudflare` for backend changes. Add database changes as a new forward migration in `cloudflare/migrations/`.
- Run `npm run typecheck` and `npm test` in `mobile/` for mobile changes. Run `npm run verify` when changing dependencies, imports, or bundling. An Expo export does not check native compilation or camera behavior.
- Web and mobile keep their own implementations of the API and commerce contracts. When a shared contract changes, check both clients and any stored data they already read.
- Use the local Cloudflare Worker for manual browsing and the isolated Playwright fixture for browser tests. Tests use synthetic data. Keep provider keys, database credentials, phone numbers, and personal photos outside committed files and client environment variables.
- Write browser test captures with `testInfo.outputPath()`. Historical screenshots and validation reports are reference material. Update current behavior in the root or component guides.

Read the [design guide](docs/design.md) before changing shared layouts or navigation. See the [verification guide](docs/verification.md) for commands, reserved ports, and coverage limits.
