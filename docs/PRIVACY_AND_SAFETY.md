# Privacy and Safety

This document describes the privacy and safety design **as implemented in code**. It is not a privacy policy, not a regulatory compliance statement, and not the result of an independent security audit. **No COPPA, GDPR or other regulatory compliance is claimed.**

## Parent-guided design

- **Adults only.** The product is operated by a parent. Children never interact with the AI directly; they experience a story the parent has reviewed and approved.
- **In-app guidance.** The create form shows a privacy and safety notice in English or Russian (`src/components/PrivacySafetyNotice.tsx`). It states that:
  - content is AI-generated and may contain mistakes
  - parents should use fictional names and avoid addresses, school names, medical information or other identifying details
  - story inputs are sent to an AI service
  - drafts stay in the browser, while saved stories are stored online under the account
  - anyone with an active share link can read the story, and revoking cannot recall content already downloaded or image links already issued
- **Prompt rules.** Both story prompts instruct the model never to reuse real names or identifying details from the parent's text, and never to produce shaming, stereotyped, violent or frightening content (`src/lib/story-ai.server.ts`).

## Data handling and storage boundaries

| Data | Where it lives | Who can access it |
|---|---|---|
| Form inputs, draft, approval state | Browser sessionStorage (per tab) | The owner stamped on the content (`anon` or account ID) |
| Generated pictures before saving | Browser IndexedDB, removed after 7 days | Owner-checked reads only |
| Inputs and story text sent for generation | Lovable AI Gateway (story and scene-planning requests set `store: false`; image generation and edit requests, which include scene text, do not set this option) | Subject to provider terms; see [limitations](#remaining-limitations) |
| Saved stories (approved story JSON, title, language, child age, type) | Supabase Postgres `stories` | The owning account (row-level security) |
| Saved pictures | Supabase Storage `story-images/<owner>/<story>/` | The owning account (storage policies); share recipients only through 15-minute signed URLs |
| Share records | `story_shares`: token hash and encrypted token only | Server functions using the service role; no direct client access |
| AI usage counters | `ai_quota_user`, `ai_quota_global`: user ID, day, kind, count | Server only (service role) |

The raw parent inputs (situation and goal) are kept in the browser; they are not part of the saved story row.

## Authentication and owner-scoped access

- Supabase email/password accounts with email confirmation and password reset (`src/routes/auth.tsx`). Post-login redirects are restricted to same-site paths (`src/lib/safe-redirect.ts`).
- Server functions take identity only from the verified bearer token (`requireSupabaseAuth`), never from request input.
- Row-level security on every application table, with `anon` access revoked (migrations 0000–0007).
  - Stories can only be read, inserted or updated by their owner, and cannot be deleted directly.
  - Completed stories cannot be overwritten.
  - Deletion is a two-step, tombstoned process, verified in the database (`src/lib/cloud-delete.ts`).
- "Not found", "someone else's" and "incomplete" give the same answer, so a non-owner learns nothing about a story's existence.

## Sharing

- **Tokens.** Share links carry a 32-byte random token. The database stores only:
  - the token's **SHA-256 hash**, used for lookup
  - an **AES-256-GCM ciphertext**, bound to the story ID, so the owner can see the link again

  The encryption key exists only on the server.
- **Server-only operations.** Creating, checking, revoking and resolving shares go through database functions that only the server's service role can execute.
- **What recipients get.** An explicit projection: title, language, scene text, illustration metadata, labels and questions. Pictures are available only as **signed URLs that expire after 900 seconds**, for canonical scene files only.
- **Re-check before returning.** The share is resolved again before the response is returned, so a revocation made during the request is honoured.
- **Response protection.** Shared pages and responses are sent with `Cache-Control: no-store, private`, `Referrer-Policy: no-referrer` and `noindex`. The app hides account controls on shared pages.
- **Link origins.** Links are generated only for exact allow-listed origins, so they cannot point at an attacker's host.

Details: [ARCHITECTURE.md → Sharing](ARCHITECTURE.md#sharing).

## Local draft privacy

On shared or family devices, browser-kept content is protected against crossing accounts:
- **Owner stamps.** Every draft and picture is stamped with an owner. Content without a version or owner is dropped unread. Pictures are returned only to their owner, and draft IDs come only from the user's own workspace, never from URLs.
- **Identity changes.** When the signed-in identity changes, access is revoked first by removing the storage keys. Picture cleanup is then queued, scoped to the owner, and reported as done only when it is.
- **Late results.** In-flight work (generation, export, cloud save) is cancelled if the identity or draft changes before it completes (`src/lib/local-lifecycle.ts`).

Covered by mocked tests, mainly `src/test/local-draft-privacy.test.tsx`.

## Diagnostic redaction

- Errors are copied and sanitized before being logged or sent to the platform's error reporting (`src/lib/diagnostic-privacy.ts`, `src/lib/lovable-error-reporting.ts`).
- Share paths, URL-encoded variants and standalone 43-character token strings are redacted.
- Sharing and quota code logs only error codes, never tokens, hashes, IDs or signed URLs.

Covered by `src/test/diagnostic-privacy.test.ts`.

## AI quotas

- Paid generation requires sign-in.
- A per-user and global daily reservation is made **before** any provider call (`reserve_ai_quota`, migration 0007).
- Any error or unexpected answer fails closed: no paid call is made. Reservations are not refunded.

This protects cost and limits abuse. It is a design and code-level control; **independent verification of enforcement in production has not been performed**.

## ExperimentExport

An internal experimentation control, **"Export for experiment"** (`src/components/ExperimentExport.tsx`), is still visible on the Parent Review page for AI-generated drafts. It was kept unchanged under the MVP feature freeze.

- **What it downloads**, locally to the user's device as JSON:
  - story title, language, child age, scene text, captions, questions
  - the scene 1 picture and its metadata, including character descriptions and staging direction
  - the local draft ID
- **How it is protected:** it reads only owner-checked browser storage and sends nothing to any server. It is cancelled if the identity or draft changes during export.
- **What it does not include:** account credentials or raw parent inputs.
- **Limitation:** generated content can still contain identifying information if a parent typed it into the situation despite the guidance. The file is then outside the app's control.

## Portfolio sanitization

Before public release, this edition was prepared as a separate snapshot:
- **Removed:**
  - production-specific origins containing a project identifier
  - internal AI-agent instruction files
  - an obsolete reference to internal tooling
- **Added:** `.env` ignore rules and a placeholder-only `.env.example` that separates browser-exposed values from server-only secrets.
- **Excluded:** Git history, internal scripts (except the pure `isolationStatus` helper), Supabase project configuration and internal planning documents.

Test fixtures use synthetic identifiers and placeholder domains, and the story characters are fictional. The founder's separate history review is described in [BUILDING_WITH_AI.md](BUILDING_WITH_AI.md#git-and-privacy-review).

## Remaining limitations

- No independent security audit or penetration test has been performed.
- Row-level security, grants, storage policies and quota enforcement are written in migrations but are **not verified on a running database as part of this snapshot**.
- The privacy and data-retention practices of the hosting and AI providers need further assessment.
- Dependency and transport hardening remain open for review.
- Partial cloud-save recovery and retry, and extended cross-device and mobile behaviour, are not fully validated.
- Revoking a share cannot recall content already downloaded, or signed image URLs issued within their 15-minute validity.
- Secret scanning found no confirmed confidential credentials, but that does not prove every secret or privacy issue was detected.
