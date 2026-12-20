# docver-web

The web app for [docver](https://github.com/bjerre-io/docver) design-doc sets, at
`design.bjerre.io`. It shows the sets and their documents and has an editor with live
preview and Mermaid. Reviews, acceptance and stages are done here. docver keeps the
documents in Forgejo and the history in Postgres; this app only talks to docver's
JSON API.

- **Read views**, rendered on the server, at any branch, tag or commit. Copy as
  Markdown or formatted (rich text for email and documents; diagrams become PNGs at
  fixed image URLs), or copy a permalink.
- **Editor**: CodeMirror 6 with Markdown (nested languages in fences), completion for
  `[[links]]` and frontmatter, and lint as you type: frontmatter, broken links,
  duplicate headings and Mermaid syntax. The live preview uses the same renderer as the
  read view and stays scroll-synced with the editor. Pasting or dropping an image
  uploads it and inserts its fixed URL.
- **Saving is automatic**, in three layers:
  1. The local buffer (browser storage) gets every change.
  2. A docver draft gets it a second after typing stops (at most 5 s apart).
  3. A git commit is made with Mod-s (with a message), when a round is submitted, or
     by docver's autosave after 10 idle minutes.

  If a draft's file changed on the branch in the meantime, the editor shows a merge
  view. If another tab saved a newer version of the draft, it asks before
  overwriting.
- **Changes**: rounds, reviews (approvals made on an older head are marked stale),
  the gate list from docver, accept (it sends the head you saw), abandon, line
  comments. Diffs can be shown as source or as the rendered old and new documents.
- **Images** at `/a/<sha256>.<ext>`, served from R2: public, immutable, never listed.

## How it runs

SvelteKit 3 on Cloudflare Workers (`@sveltejs/adapter-cloudflare`), configured in
`cloudflare.config.ts` and deployed with `cf deploy`.

- **Sign-in**: the app is the Rauthy OIDC client `docver-web` (authorization code +
  PKCE). It needs the group `docs`; `docs-write` lets you edit, `docs-accept` lets
  you approve, accept and set stages.
- **Session**: an encrypted, HttpOnly cookie (JWE) holds the user's tokens. There is
  no server-side store.
- **Calls to docver** forward the user's access token through a service binding to
  the `api-auth` Worker. A Worker can't `fetch()` a route in its own zone, so a plain
  request to `api.bjerre.io` wouldn't work.
- **Browser calls** from the editor (drafts, uploads, commits) go through
  `/api/v1/...`, which accepts same-origin requests only.
- **Browser-only code** (CodeMirror, Mermaid) never ships in the Worker, which is
  about 250 KB gzipped.

| Binding | What |
| --- | --- |
| `API` | service binding to `api-auth` |
| `IMAGES` | R2 bucket `docver-assets` (read only by this code) |
| `ISSUER`, `OIDC_CLIENT_ID`, `API_BASE`, `PUBLIC_URL`, `*_GROUP` | text, in `cloudflare.config.ts` |
| `OIDC_CLIENT_SECRET` | secret: the Rauthy client's secret |
| `SESSION_KEY` | secret: base64 of 32 random bytes (the cookie's key) |

## Development

You need a docver backend: docver's test harness can run one (Postgres, Forgejo and
docver, with a set called `demo`), and it writes the API's URL and test tokens to a
file:

```sh
# in the docver repo
DOCVER_DEVSERVER=/tmp/docver-dev.json go test ./cmd/docver -run TestDevServer -timeout 3h
```

Then start the app. With `DOCVER_DEV=1` it calls that backend directly and signs you
in with the token (development builds only):

```sh
export DOCVER_DEV=1 API_DIRECT=$(jq -r .api /tmp/docver-dev.json) DEV_TOKEN=$(jq -r .dan /tmp/docver-dev.json)
export SESSION_KEY=$(head -c 32 /dev/urandom | base64) OIDC_CLIENT_SECRET=dev
npm run dev
```

Tests:

```sh
npm test       # the renderer (vitest)
npm run check  # types
DEV_JSON=/tmp/docver-dev.json CHROMIUM=$(which chromium) npm run e2e   # the editor, in Chromium
```

## Deploying

From a machine signed in with `cf auth login`: `npm run deploy` (it builds, then runs `cf deploy`).
The Custom Domain `design.bjerre.io` creates its own DNS record and certificate.
