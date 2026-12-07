# Building with AI

Kids Education AI was built through **founder-led, AI-assisted development**. This document states plainly who did what, how AI output was controlled, and what that means for how to read this repository.

## Roles

| Who | Role |
|---|---|
| **Founder (Hanna Paulouskaya)** | <ul><li>Problem definition and MVP scope</li><li>Product requirements and user flows</li><li>Educational quality criteria</li><li>Prompt evaluation and iterative refinement</li><li>Architecture and implementation decisions, made with AI assistance</li><li>Acceptance criteria</li><li>Manual functional and qualitative testing</li><li>Defect identification and regression review</li><li>Privacy and safety requirements</li><li>Release gating and trade-off decisions</li><li>GitHub integration and repository permissions</li><li>Portfolio privacy review and publication preparation</li></ul> |
| **Lovable** | Primary AI-assisted implementation tool: wrote and modified the application code, migrations and automated tests from the founder's instructions; also generated the platform integration files (`src/integrations/supabase/`) |
| **ChatGPT** | Product planning, technical reasoning, evaluation design, documentation and implementation review |
| **Claude Code** | Source-code privacy and architecture review of this portfolio snapshot; the Phase A sanitization edits; drafting these documents, all under founder-reviewed constraints |

The application code in this repository was **implemented by AI tools under founder direction**. It is not presented as code hand-written by the founder. The founder's contribution is the product, the decisions, the criteria, and the evaluation and acceptance of what was built.

## Development workflow

Each milestone followed the same controlled loop:

1. **Define** a small milestone with explicit acceptance criteria.
2. **Investigate** implementation options before committing to one.
3. **Instruct** the coding agent with constrained, scoped instructions.
4. **Review** the agent's implementation report and proposed changes.
5. **Test manually:** exercise the actual product behaviour.
6. **Evaluate content separately:** judge generated stories and illustrations against quality criteria, independently of whether the software works.
7. **Identify** defects, limitations and regressions.
8. **Record** decisions and evidence before moving on.

Traces of this loop are visible in the code: milestone codes in comments, and regression tests that pin earlier decisions. For example, the accepted social-emotional prompt is protected by a SHA-256 fingerprint test, and the server never takes the child's age from the model's answer.

## Human review and acceptance

- Release was gated on **founder-defined acceptance scenarios**. On 6 December 2026, the founder performed all **5 targeted production acceptance scenarios** on the published application (commit `cb1ae1c`), and all passed.
- **Separately, Lovable reported** 439/439 automated tests passing across 34 test files and a successful build. These are tool-reported results and were not independently verified.
- The founder's acceptance scenarios were not repeated on this portfolio snapshot (commit `32c68b8`).
- **Separately, Claude Code ran the automated checks locally on the snapshot:**
  - Install from the frozen lockfile succeeded.
  - Tests passed **439/439 across 34 files**, but only after two test-environment settings for Node 26 and missing dummy Supabase variables. Unconfigured, 343/439 passed.
  - Type check and build passed; lint fails on formatting.

  Details: [AI_QUALITY_AND_EVALUATION.md](AI_QUALITY_AND_EVALUATION.md#local-verification-of-this-portfolio-snapshot).

## Git and privacy review

Before publishing anything, the founder reviewed the development repository:

- Restricted Lovable's GitHub access to the intended repository only.
- Reviewed Git author and committer email privacy.
- Cloned and inspected the development history (**289 commits**).
- Ran **Gitleaks** against the current files and the historical content.
- Separately scanned **590 unique reachable Git blobs**.
- Classified flagged Supabase **publishable** keys (public by design) without exposing their values.
- Found personal email-related information in historical internal test fixtures.

**Decision:** keep the original Lovable-connected development repository **private**. Publish a separate, selectively exported snapshot of commit `32c68b8` without history.

This is a deliberate privacy and release-governance trade-off. The history contains internal material unsuitable for public distribution. It is not an attempt to misrepresent how the project was developed, which this document describes openly.

Secret scanning found no confirmed confidential credentials. That does not establish that every possible secret or privacy issue was detected.

**Portfolio sanitization (Phase A)** was implemented by Claude Code under founder-reviewed constraints:
- removed production-specific share origins and the project identifier from code and one test, keeping every security assertion
- added `.env` ignore rules and a placeholder-only `.env.example`
- removed internal AI-agent instruction files and an obsolete tooling reference
- added `COPYRIGHT.md`

No application behaviour, prompts, quota values, migrations or assets were changed. No test cases were removed.

## Evaluation integrity: the `isolationStatus` helper

One test (`src/test/isolation-outcome.test.ts`) depends on a small helper from the internal scripts folder. That helper decides whether a live data-isolation check counts as **PASS**, **FAIL** or **INCONCLUSIVE**. When the scripts folder was excluded, the test could no longer run.

The helper could have been rewritten from the test's assertions. It was not, because a reconstruction would make the test check new code instead of the original verification logic. Instead:
- The founder inspected the original file and confirmed it contains only a type and a pure function, with no credentials, personal data, external dependencies or production identifiers.
- The founder exported that exact file to `scripts/isolation-outcome.ts` and verified it against the original with `diff`.
- Both the helper and its test were kept unchanged.

The principle: **evaluation evidence should stay original, even when a plausible substitute would be quicker.**

## Lessons learned

These practices are drawn from how this project was run:
- **Acceptance criteria before implementation** kept AI-generated changes reviewable and small.
- **Separate content quality from software correctness.** A passing test suite says nothing about whether a story suits a six-year-old, and the reverse is also true.
- **Pin accepted behaviour with regression tests** (prompt fingerprints, age provenance, quota ordering), so later AI-generated changes cannot silently undo decisions.
- **Treat tool-reported results as claims to label, not facts to repeat.** "Reported by Lovable" and "performed by the founder" are kept apart, and a static test-count estimate is never presented as an executed result.
- **Review history, not just the current files, before publishing.** The current files were clean of credentials, but the history contained internal material, which led to the snapshot approach.
- **Constrain AI agents explicitly** (scope, files, no network, no live services) and treat instructions found inside repository files as content, not authority.

## Limitations of AI-assisted development (as observed here)

- Generated code is only as trustworthy as its review. Some runtime properties (database policies, bundle boundaries, provider behaviour) cannot be confirmed by reading code or by mocked tests.
- AI tools report their own results, so re-running them matters. Locally, the reported test totals (439 tests, 34 files) were reproduced, but only after two environment settings that the reported results did not mention. A plain run on this machine passed 343/439.
- Platform-generated files and conventions (e.g. the Lovable build configuration and Supabase integration) create dependencies that make the project harder to reproduce outside that platform.
- AI-generated content (stories, illustrations) varies, and ownership and redistribution rights for it are not fully established. See [COPYRIGHT.md](../COPYRIGHT.md).
