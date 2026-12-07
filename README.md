# Kids Education AI

**Personalized, illustrated educational stories for children ages 5–8. Parents guide and approve every story. Available in English and Russian.**

### ▶ [Live Product Demo](https://kids-education-ai.lovable.app/)

No account is needed to see a complete result. On the home page, choose **"Explore an Example Story"** to open *Poppy's Patchwork Kite*. It is a fully illustrated six-scene story bundled with the app, so it makes no AI call, needs no sign-in and uses no quota.

A parent describes a real situation or a topic their child is curious about. The app writes a six-scene story with illustrations and discussion questions. The parent reviews and approves it before reading it with the child, saving it or sharing it.

> **Portfolio edition.** This repository is a selectively exported, sanitized snapshot made for professional review. It is publicly viewable but **not open source**. See [COPYRIGHT.md](COPYRIGHT.md).

---

## What it does

- **Two educational modes:** *Feelings & Everyday Life* (social-emotional situations) and *Explore & Discover* (age-appropriate explanations of real-world topics).
- **Personalized six-scene stories** for a stated age (5–8) and language (EN/RU), with three discussion questions.
- **AI-generated illustrations** that keep characters and style consistent from scene to scene.
- **Parent review and approval** before reading, cloud saving or sharing.
- **Parent accounts** (email and password), a **private story library** and **cross-device reading** of saved stories.
- **Read-only sharing** through revocable links, with time-limited image access.
- **Cost controls:** per-user and global daily AI quotas, reserved before any paid AI call.

## Key AI challenges & lessons learned

- **Valid is not good.** Early stories met the six-scene format but resolved conflicts too quickly, with thin motivations. Rather than regenerating outputs, the founder treated narrative depth as a product requirement and restructured the prompt around motivations, competing wishes, meaningful choices and consequences.
- **Adults misjudge child comprehension.** Informal read-alouds showed figurative language, unfamiliar words and multi-step questions confusing children even when adults rated the story well. The prompts now require concrete language and simpler, staged discussion questions.
- **Positive is not the same as helpful.** A story with a passive adult was rated favorably at first; the founder challenged that rating. The quality criteria now require realistic support and accept several plausible endings.
- **Illustration quality has several dimensions.** Attractiveness, character continuity and fidelity to the scene are separate checks, addressed through character sheets, a scene 1 reference image and scene-specific staging.
- **439 passing tests prove the software, not the story.**

Details: [AI Quality & Evaluation](docs/AI_QUALITY_AND_EVALUATION.md#development-experiments-selected)

## Architecture at a glance

- **React 19 + TanStack Start** (file-based routing, server functions, SSR), with Tailwind and shadcn/ui.
- **Server-side AI generation** through the Lovable AI Gateway. Model output must match a strict JSON schema and is then validated again with Zod.
- **Multi-stage illustration pipeline:** scene planning → character sheets and staging direction → image generation. For scenes 2–6, scene 1 is used as a reference image.
- **Supabase** Auth, Postgres and Storage. Data is restricted to its owner by row-level security. Sharing and quota operations go through database functions that only the server can call.
- **Sharing security:** share tokens are looked up by hash, stored encrypted (AES-256-GCM), and give access to images only through signed URLs that expire after 15 minutes.
- **Browser privacy:** drafts and pictures kept in the browser are stamped with an owner, and diagnostics are redacted before reporting.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Founder contributions and AI-assisted development

The product was conceived, specified, evaluated and release-gated by founder **Hanna Paulouskaya** (2026). The founder led:
- problem definition, MVP scope, requirements and user flows
- educational quality criteria and prompt evaluation
- architecture and implementation decisions, made with AI assistance
- acceptance criteria, and manual functional and qualitative testing
- defect and regression review
- privacy and safety requirements, and release gating
- preparing this portfolio for publication

**The code was implemented with AI assistance:**
- **Lovable** was the primary implementation tool.
- **ChatGPT** supported planning, technical reasoning, evaluation design, documentation and implementation review.
- **Claude Code** supported the source-code privacy review and the sanitization of this portfolio edition.

The code is not presented as hand-written by the founder. See [docs/BUILDING_WITH_AI.md](docs/BUILDING_WITH_AI.md).

## Release evidence

### Historical production acceptance (as of 6 December 2026)

These results refer to the **published application at commit `cb1ae1c`**. This snapshot was exported from commit **`32c68b8`**. The two commits are not claimed to contain identical source code.

| Evidence | Source |
|---|---|
| Application published | Founder |
| 5 of 5 targeted production acceptance scenarios passed | Performed by the founder |
| 439/439 automated tests passing across 34 test files | Reported by Lovable; not independently verified |
| Successful build | Reported by Lovable |
| Targeted portfolio release acceptance completed; extended validation still incomplete | Founder |

### Local verification of this portfolio snapshot

Run locally on macOS with Node 26.11.1 and Bun 1.4.5 (executed through `npx`). These results are separate from the historical results above.

| Check | Result |
|---|---|
| `bun install --frozen-lockfile` | Succeeded; lockfile unchanged |
| Tests, unconfigured environment | 343/439 passed (failures caused by the environment; see below) |
| Tests, with Node's built-in web storage disabled | 430/439 passed |
| Tests, fully configured test environment | **439/439 passed across 34 test files** |
| `bunx tsc --noEmit` | Passed, 0 errors |
| `bun run build` | Succeeded |
| Targeted client-bundle inspection | No server-only credentials or privileged server code found |
| `bun run lint` | **Fails**: known limitation, mostly Prettier formatting (see [Known limitations](#known-limitations)) |

No live production integration tests were run, and the app was not connected to production Supabase or the AI gateway. Details: [AI Quality & Evaluation](docs/AI_QUALITY_AND_EVALUATION.md#local-verification-of-this-portfolio-snapshot).

## Repository structure

```
src/
  routes/            pages: create (/), review, reader, auth, my-stories, shared story (/s/$token)
  lib/               AI generation, validation, quota guard, sharing, persistence, privacy helpers
  components/        app components (+ ui/ shadcn primitives)
  integrations/      Supabase clients and auth middleware (platform-generated)
  data/ assets/      Golden Example story and its six illustrations
  test/              34 Vitest test files (mocked; no network)
drizzle/migrations/  SQL migrations: tables, RLS, storage policies, sharing and quota functions
scripts/             isolationStatus helper used by one test
docs/                architecture, AI quality, case study, privacy, AI-assisted development
```

## Running locally

Requires [Bun](https://bun.sh). Verified only with **Node 26.11.1 and Bun 1.4.5**; other versions have not been tested.

```bash
bun install --frozen-lockfile

# Tests: the exact configuration that passed 439/439 locally.
# The two Supabase values are TEST-ONLY dummies: a local placeholder address and a fake key.
# The tests are mocked, and these values only satisfy a client that some tests build but never use for network calls.
# Never use real credentials here.
NODE_OPTIONS=--no-experimental-webstorage \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_PUBLISHABLE_KEY=dummy-local-placeholder \
bun run test

bunx tsc --noEmit
bun run build
bun run lint        # currently fails (formatting); see Known limitations
bun run dev         # needs the configuration below
```

Why the test settings are needed:
- On Node 26, Node's own built-in browser-storage objects override the ones the test environment provides; `--no-experimental-webstorage` turns them off.
- One test file builds the Supabase client without mocking it, and the client refuses to start without these two variables.

To run the full app you need:
- your own Supabase project, with the SQL in `drizzle/migrations/` applied in order (it relies on Supabase's `auth` and `storage` schemas and its roles)
- a **private** Storage bucket named `story-images`, created manually (no migration creates it)
- a Lovable AI Gateway key

Copy [`.env.example`](.env.example) to `.env`. It separates browser-exposed values from server-only secrets.

## Production vs. portfolio edition

- This is a snapshot of commit `32c68b8` with **no Git history**. The original development repository stays private (see [docs/BUILDING_WITH_AI.md](docs/BUILDING_WITH_AI.md#git-and-privacy-review)).
- Excluded:
  - internal live-integration, isolation and quota scripts (except the pure `isolationStatus` helper)
  - Supabase project configuration
  - internal roadmap and planning documents
  - internal AI-agent instruction files
- Production-specific share-link origins were removed. Deployment origins are configured only through `SHARE_PUBLIC_ORIGIN`.
- Added: `.env` ignore rules, `.env.example`, `COPYRIGHT.md` and these docs.
- Test changes: one test's origin assertions now use a synthetic origin, and one comment was edited. No test cases were removed.

## Known limitations

- AI-generated stories and illustrations vary, and parents must review them.
- Limited, informal qualitative evaluation does not establish educational effectiveness.
- Extended cross-device, mobile and recovery validation is incomplete. Partial cloud-save recovery, retry, and network-level reopening of saved stories need more validation.
- Dependency and transport hardening, and the privacy practices of the hosting and AI providers, still need review.
- No independent security audit has been performed, and no regulatory compliance is claimed.
- An internal **"Export for experiment"** control is still visible on the review page (see [Privacy & Safety](docs/PRIVACY_AND_SAFETY.md#experimentexport)).
- `bun run lint` fails with 1,730 problems (1,719 errors, 11 warnings), almost all Prettier formatting (1,700 errors). The rest are 19 `no-explicit-any` errors and 11 warnings, 10 of them React-related. They were left unchanged under the feature freeze.
- Tests need the environment settings shown in [Running locally](#running-locally); verified only with Node 26.11.1 and Bun 1.4.5.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [AI Quality & Evaluation](docs/AI_QUALITY_AND_EVALUATION.md)
- [Product Case Study](docs/PRODUCT_CASE_STUDY.md)
- [Privacy & Safety](docs/PRIVACY_AND_SAFETY.md)
- [Building with AI](docs/BUILDING_WITH_AI.md)

## Copyright

© 2026 Hanna Paulouskaya. This repository is public for professional and technical review. It grants no general license to reuse, modify or redistribute. Third-party licenses still apply, and no exclusive ownership is claimed over AI-generated material. See [COPYRIGHT.md](COPYRIGHT.md).
