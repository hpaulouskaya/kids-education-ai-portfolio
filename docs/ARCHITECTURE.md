# Architecture

This document describes the architecture **as implemented in this snapshot's source code**. Where the code expresses an intent that only a running system can confirm (database grants, bucket privacy, bundle boundaries), that is called out in [What requires runtime verification](#what-requires-runtime-verification).

## Stack

| Layer | Technology | Where |
|---|---|---|
| UI | React 19, Tailwind 4, shadcn/ui | `src/components/`, `src/styles.css` |
| Routing / SSR / server functions | TanStack Start + TanStack Router (file-based) | `src/routes/`, `src/router.tsx`, `src/start.ts`, `src/server.ts` |
| Auth, database, file storage | Supabase (Auth, Postgres, Storage) | `src/integrations/supabase/`, `drizzle/migrations/` |
| AI text and images | Lovable AI Gateway (Responses API, image generation and edit endpoints) | `src/lib/story-ai.server.ts`, `src/lib/illustration-ai.server.ts` |
| Validation | Zod | `src/lib/*-schema.ts` |
| Tests | Vitest, Testing Library, jsdom, fake-indexeddb | `src/test/`, `vitest.config.ts` |
| Build | Vite, via `@lovable.dev/vite-tanstack-config` | `vite.config.ts` |

## Overall application and data architecture

```mermaid
flowchart LR
  subgraph Browser
    R["Routes<br/>/ · /review · /story · /auth<br/>/my-stories · /story/$storyId · /s/$token"]
    SS[("sessionStorage<br/>draft, inputs, approval<br/>(owner-stamped)")]
    IDB[("IndexedDB<br/>generated pictures<br/>(owner-stamped, 7-day TTL)")]
    GE["Golden Example<br/>bundled story + 6 images"]
  end

  subgraph Server["TanStack Start server functions"]
    AUTH["requireSupabaseAuth<br/>(verifies bearer JWT)"]
    AIG["ai-guard.server.ts<br/>quota → provider calls"]
    SH["share.functions.ts<br/>owner ops + public getSharedStory"]
  end

  subgraph Supabase
    SA["Auth"]
    DB[("Postgres + RLS<br/>stories · story_shares · deleted_stories<br/>ai_quota_user · ai_quota_global")]
    ST[("Storage bucket<br/>story-images/&lt;owner&gt;/&lt;story&gt;/scene-N.webp")]
  end

  GW["Lovable AI Gateway"]

  R --- SS & IDB & GE
  R -- "sign in / session" --> SA
  R -- "generate story / illustration<br/>(bearer token)" --> AUTH --> AIG
  AIG -- "reserve_ai_quota (service role)" --> DB
  AIG -- "text + image requests" --> GW
  R -- "save / list / read / delete<br/>(user session, RLS)" --> DB & ST
  R -- "create / status / revoke share" --> AUTH --> SH
  R -- "/s/$token: token only" --> SH
  SH -- "share_* RPCs, story read,<br/>signed URLs (service role)" --> DB & ST
```

Two trust paths are deliberately separate:
- **Under the user's own session.** Saving, listing, reading and deleting stories go straight from the browser to Supabase. Row-level security and storage policies restrict them to the owner.
- **Through the server only.** Quota reservation and all sharing operations need privileges a browser must not hold. They run in server functions using the service-role client (`src/integrations/supabase/client.server.ts`), and the database functions involved are granted only to `service_role`.

## Routes

| Route | Access | Purpose |
|---|---|---|
| `/` (`src/routes/index.tsx`) | Public | Create form (story type, age, language, situation/topic, goal) and the Golden Example entry |
| `/review` (`review.tsx`) | Public page; AI actions need sign-in | Parent Review: read the draft, generate pictures, regenerate, approve |
| `/story` (`story.tsx`) | Public page | Local reader for the approved draft, plus cloud-save card |
| `/auth`, `/reset-password` | Public | Email/password sign-in, sign-up and reset; the post-login redirect is restricted by `safeRedirect` (`src/lib/safe-redirect.ts`) |
| `/_authenticated/my-stories`, `/_authenticated/story/$storyId` | Signed in | Private library and cloud reader. Guarded client-side (`ssr: false`, `beforeLoad` in `_authenticated/route.tsx`); the data itself is protected by RLS |
| `/s/$token` (`s.$token.tsx`) | Public, read-only | Shared story. Sent with `no-store`, `no-referrer` and `noindex`; the token is resolved only in the browser through a server function, never during SSR |

## Authentication

- Supabase email/password authentication (`src/routes/auth.tsx`).
- `attachSupabaseAuth` (`src/integrations/supabase/auth-attacher.ts`) is registered as global function middleware in `src/start.ts`. It adds the session's access token to every server-function call.
- `requireSupabaseAuth` (`src/integrations/supabase/auth-middleware.ts`) verifies the token with `getClaims` and passes `context.userId`. **Server functions take identity only from this context, never from input.** For example, `shareInputSchema` accepts only `storyId`, and unknown keys are stripped.
- `src/start.ts` also installs CSRF middleware for server functions and a sanitizing error middleware.

## Local persistence (before saving)

- Drafts, form inputs and approval state live in **sessionStorage** (`src/lib/story-store.ts`). Generated pictures live in **IndexedDB** (`src/lib/illustration-store.ts`), keyed by draft and scene and removed after 7 days.
- Every record is stamped with an **owner**: `anon` or the account ID (format version 2). Unversioned or ownerless content is dropped without being read. Pictures are read only through the owner-checked `loadIllustration`.
- Anonymous work is claimed by the account at first sign-in.
- **Lifecycle tickets** (`src/lib/local-lifecycle.ts`) stop late results from landing in the wrong place. Async work (story, picture, export, cloud save) takes a ticket and re-checks it before every write, request and screen update. Any identity change, workspace discard or new draft invalidates outstanding tickets.

## Cloud persistence

Defined in `drizzle/migrations/0000–0004`, used by `src/lib/cloud-*.ts`.

- **`stories`**: owner-only RLS for select, insert and update. A trigger blocks changes to `owner_id` or `id`, and blocks overwriting a story once `saved_at` is set.
- **Saving** (`saveApprovedStory`, `src/lib/cloud-save.ts`) happens only after parent approval:
  1. Insert the row; an existing row is never overwritten.
  2. Upload each picture as WebP to `story-images/<owner>/<story>/scene-N.webp`.
  3. Set `saved_at`.
  4. Read back to confirm.

  A guard callback runs before every request, so a save stops if the session changes partway through. A story counts as complete only when `saved_at` is set.
- **Reading** (`cloud-read.ts`, `cloud-library.ts`) lists only completed stories. "Missing", "someone else's" and "incomplete" all give the same answer.
- **Deletion** (`cloud-delete.ts`, migration 0003):
  1. `begin_story_deletion` writes a durable tombstone in `deleted_stories`.
  2. The picture files are removed.
  3. `finish_story_deletion` counts the remaining objects in the database and deletes the row only when none remain.

  Authenticated users cannot `DELETE` from `stories` directly. Tombstoned stories cannot be saved again or written to.
- **Storage policies** allow file access only inside the user's own `<owner>/<story>/` folder, for a story they own (`owns_story_folder`, `can_write_story_folder`).

## AI generation and validation pipeline

```mermaid
flowchart TD
  subgraph Story["Story: generateStory (src/lib/story.functions.ts)"]
    S1["requireSupabaseAuth → context.userId"] --> S2["storyInputSchema<br/>age 5–8 · en/ru · situation ≤1000 · goal ≤300 · social/discover"]
    S2 --> S3{"reserve_ai_quota(user, 'story')"}
    S3 -- "user_limit / global_limit / error" --> SX["typed denial<br/>limit_reached / unavailable"]
    S3 -- ok --> S4["generateStoryText<br/>systemFor(type) + userMessageFor(input)<br/>strict json_schema, streamed, store:false"]
    S4 --> S5["JSON.parse → generatedStorySchema<br/>exactly 6 scenes · 2–4 questions · length limits"]
    S5 -- invalid --> SY["user-facing error"]
    S5 -- valid --> S6["server renumbers scene ids 1–6,<br/>stamps childAge + language from validated input"]
    S6 --> S7["draft in sessionStorage → Parent Review"]
  end

  subgraph Ill["Illustration: generateSceneIllustration (src/lib/illustration.functions.ts)"]
    I1["requireSupabaseAuth"] --> I2["parseIllustrationInput<br/>list-length precheck → schema<br/>scenes 2–6 require scene 1 reference"]
    I2 --> I3{"reserve_ai_quota(user, 'illustration')<br/>one reservation covers both paid calls"}
    I3 -- denied --> IX["typed denial"]
    I3 -- ok --> I4["planScene: text model<br/>character sheets + staging direction<br/>(compares with previous scene's direction)"]
    I4 --> I5["buildImagePrompt<br/>style guide · characters · direction · mood by tone"]
    I5 --> I6{"sceneIndex"}
    I6 -- "scene 1" --> I7["images/generations"]
    I6 -- "scenes 2–6" --> I8["images/edits with scene 1 as reference"]
    I7 & I8 --> I9["data URL + characters + direction → IndexedDB (owner-stamped)"]
  end
```

Notes on ordering, from the source:
- Input validation and the list-length precheck run before any quota reservation or paid call (`illustration.functions.ts`).
- Provider modules are imported only after a successful reservation (`ai-guard.server.ts`).
- Failures map to user-facing messages, with typed codes for authentication, limits and unavailability (`src/lib/ai-access.ts`). Provider status codes 402, 403 and 429 get specific messages.

Prompt design and quality mechanisms are covered in [AI_QUALITY_AND_EVALUATION.md](AI_QUALITY_AND_EVALUATION.md).

## Illustration consistency

- **Character sheets.** The planning step returns name, age, hairstyle, hair colour, clothing and a distinctive detail for each recurring character. These are stored with the picture and passed back unchanged for later scenes.
- **Reference image.** Scenes 2–6 send the scene 1 picture to the image-edit endpoint as a reference for style and characters. The prompt explicitly tells the model *not* to copy its composition.
- **Composition memory.** The previous scene's staging direction is sent along so the planner can vary camera distance, angle and arrangement unless the story needs continuity.
- **Mood.** The scene's tone (1–4) adds expression and body-language guidance without tinting the whole picture.

## Sharing

Implemented in `src/lib/share-*.ts`, `src/lib/share.functions.ts` and migrations 0005–0006.

- **Token.** 32 random bytes, encoded as base64url (43 characters).
  - The database stores only its **SHA-256 hash**, used for lookup, and an **AES-256-GCM ciphertext** of the token, so the owner can see their link again.
  - The ciphertext is bound to the story ID through additional authenticated data, so it cannot be moved to another story.
  - The key (`SHARE_TOKEN_KEY`) exists only on the server.
- **Owner operations** (`share_status`, `share_create`, `share_revoke`) are `SECURITY DEFINER` functions granted only to `service_role`. They are called with the verified session's user ID.
  - Only completed, non-deleted stories can be shared, with one active share per story.
  - A revoked share cannot be reactivated.
  - Responses are `no-store` and never include the hash, ciphertext or IDs.
- **Recipient** (`getSharedStoryForToken`):
  1. Check the token format before any privileged call.
  2. Hash the token and call `share_resolve`, which returns the story ID and owner ID. The token is never decrypted.
  3. Load the story by that identity and validate its stored shape.
  4. Build an explicit projection of the fields to return.
  5. Sign URLs, valid for **900 s**, only for canonical `scene-1…6.webp` files within the story's scene count.
  6. Resolve again. If the share was revoked or changed in the meantime, discard everything.

  Storage failures return an error, never a silent "no pictures".
- **Link origin.** Links are built only for an exact match on an allow-list (`src/lib/share-origin.server.ts`). In this edition the list holds `http://localhost:8080` plus whatever `SHARE_PUBLIC_ORIGIN` adds.

## AI quotas

Defined in migration 0007 and used by `src/lib/ai-guard.server.ts`.

- `reserve_ai_quota(user, kind)` atomically checks and increments per-user and global daily counters (UTC day). It always locks rows in the same order (global, then user). The limits are defined in the migration, separately for stories and illustrations.
- The quota tables and the function are inaccessible to `anon` and `authenticated`. Only `service_role` can execute the function.
- **Fail-closed:** any RPC error, exception or unexpected return value counts as "unavailable", and the paid call never happens. A reservation is consumed when the attempt starts and is not refunded.

## Error handling and diagnostics

- `src/server.ts` and `src/start.ts` turn unhandled SSR and server errors into a generic HTML error page (`src/lib/error-page.ts`).
- `sanitizeDiagnostic` and `redactShareSecrets` (`src/lib/diagnostic-privacy.ts`) copy errors before logging or reporting. The copy redacts `/s/<token>` paths, URL-encoded variants and standalone 43-character token strings, avoids custom getters and stops at cycles.
- Server code logs only error codes for sharing and quota failures, never tokens, hashes, IDs or signed URLs.

## Golden Example

`src/data/goldenExampleStory.ts` and `src/assets/example/` hold a fixed story (*Poppy's Patchwork Kite*) and its six WebP images.
- It is identified only by draft source `example` and opened from the home page without sign-in, AI or quota.
- Review and the reader show the bundled pictures (`exampleImageFor`) and offer no regenerate, export or save.
- If opening it would replace generated work that isn't confirmed saved, the app asks first.
- Covered by `src/test/example-story.test.tsx` and `src/test/golden-example.test.ts` (content fingerprint and picture sizes).

## Not used / platform-generated

- `src/integrations/supabase/*` was generated by the Lovable platform and is kept unchanged.
- `cron-auth.ts` is not imported by any application code.
- `drizzle/schema.ts` is intentionally empty; the schema is defined in the SQL migrations.

## What requires runtime verification

The code and migrations express these controls, but this snapshot has not been run against a database or deployed. The following are **not verified here**:
- That the migrations apply cleanly, and that RLS, grants and storage policies behave as written.
- That the `story-images` bucket exists and is private. No migration creates it.
- That signed-URL expiry, CSRF protection and response headers behave as intended once deployed.
- That `*.server.ts` modules and server secrets stay out of the client bundle.
Locally, the mocked test suite (439/439 in the configured test environment), type check and production build pass, and the client bundle was inspected for server-only material; lint fails on formatting. See [AI_QUALITY_AND_EVALUATION.md](AI_QUALITY_AND_EVALUATION.md#local-verification-of-this-portfolio-snapshot). These local checks do not cover the runtime items listed above.
