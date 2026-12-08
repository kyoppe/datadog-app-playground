# Runtime Context

Datadog Apps are embedded inside the Datadog UI. Treat this app as browser code in a sandboxed iframe, with Datadog-managed backend execution.

## Sandboxed iframe

- The app always runs inside a sandboxed iframe that the Datadog UI owns. It never runs in the Datadog page itself.
- Datadog sets the `sandbox` attributes of the iframe and can change them at any time. Do not depend on a specific browser capability, such as popups, top-level navigation, or browser storage. If the app uses one, make sure the app continues to work when the browser blocks it.
- Do not assume app code can control, read, or directly navigate the parent Datadog page.
- External URLs can open popups or top-level navigation only through browser-supported, user-initiated flows.

## App URL and asset paths

- Make no assumptions about the URL that the app loads under. Datadog can change the origin, the page path, and the query string of the app at any time.
- Do not hardcode the origin of the app. Do not read `window.location` or `document.baseURI` to find the app identity, version, or environment.
- The files of the app are always at the root of the app's origin, at every page path. Refer to a file with a path from the root, such as `/foo/bar/baz.css`, in `index.html` and in code. A file at `public/foo/bar/baz.css` has the path `/foo/bar/baz.css`.
- Do not use paths that resolve against the page path, such as `'foo/bar/baz.css'` or `'./foo/bar/baz.css'` in `fetch()` or in `src` attributes. They fail when the page path changes.
- For files in `src/`, import them through Vite: `import logoUrl from './logo.png'` in code, or `url('./logo.png')` in CSS. Vite resolves these relative paths against the module or CSS file, not the page, so they are correct.
- Keep `base: '/'` in `vite.config.ts`. A relative `base` makes the built files resolve against the page path, and the app does not load after a reload on a deep path. If an app has `base: './'`, change it to `base: '/'`.
- Prefer hash-based routing for in-app routes, with links such as `href="#/details"`. The host copies only the query string and the fragment of the app into the Datadog URL, so only those routes can be shared and restored from a Datadog link. A router that uses the History API works, but its routes are not in the Datadog URL.

## Frontend helper library

Datadog provides `@datadog/apps-frontend`, a library of React tools to make embedded frontend development easier.
The scaffold mounts `DatadogAppProvider` from `@datadog/apps-frontend/embedding/react` at the React root;
every `@datadog/apps-frontend` hook must be called below it. `useDatadogAppInput` from `@datadog/apps-frontend/inputs/react` reads typed inputs the host provides, with schemas such as `datadogTheme` in `@datadog/apps-frontend/inputs/schema`.
For DRUIDS apps, `DruidsEnvironmentWithThemeInput` from `@datadog/apps-frontend/druids/react` is a drop-in `DruidsEnvironment` that follows the live Datadog theme; the scaffold mounts it at the React root.
URL-backed deep links are installed by the same provider: when embedded, the app's query string and fragment stay mirrored in the host page URL, so the app's routes can be shared and restored from the parent link.
Check out this library for features, tools, utils and more

## Storage and cookies

- Browser storage is scoped to the app's origin and is not shared with the parent Datadog UI. The origin can change at any time, so data in browser storage can be lost. Use browser storage only for data the app can recreate.
- Storage can differ between standalone local development and embedded runtime because modern browsers partition storage by top-level site and iframe origin.
- Third-party cookies are unreliable for durable app state.
- For durable server-side state, use backend functions and a Datadog-supported durable storage mechanism.

## Backend call transport

Frontend code imports backend functions like normal ES modules, but those imports are rewritten by the Datadog Vite plugin. The function body does not run in the browser.

- In local dev (`npm run dev`), each backend call runs in its own fresh Node process, the way production does.
- `npm run dev:verify` routes the same calls through the real cloud path instead, as a pre-publish parity check.
- In deployed apps, backend calls go through the Datadog iframe/runtime bridge.
- Do not build app logic that depends on which of these transports handles a given call — the contract (async function in, structured-cloneable result out) is the same across all three.

For backend implementation details, read `backend-functions.md`.
