# AI Quality and Evaluation

The project treats two questions separately:
1. **Is the software correct?** Checked by automated tests and functional acceptance.
2. **Is the generated content good for a child?** Checked by founder-led qualitative evaluation.

Passing one says nothing about the other.

## Educational quality criteria

The founder evaluated generated stories and illustrations against these criteria:

| Criterion | What it covers |
|---|---|
| Age appropriateness | Vocabulary, sentence length and emotional complexity suited to the stated age (5–8) |
| Narrative coherence | Cause and effect between scenes; one clear thread; continuity of names and places |
| Emotional realism | Believable motivations and gradual growth; honest conflict; no sudden transformations |
| Educational accuracy and clarity | True, simplified facts (Explore & Discover); learning shown through events, not lectures |
| Relevance | Fit to the parent's situation or topic and learning goal |
| Language quality | Natural English and idiomatic Russian, not translated English |
| Illustration consistency | Same characters, clothing and style across six scenes |
| Text–image alignment | Each picture shows the moment its scene describes, without inventing events |
| Discussion questions | Short, concrete, understandable at the stated age, with no single "right" answer |

## Prompt design

There are two system prompts in `src/lib/story-ai.server.ts`, selected by story type through `systemFor()`:

- **`SYSTEM`** (*Feelings & Everyday Life*):
  - Story first, never a stated moral.
  - Preserve the real conflict.
  - Believable small steps of growth.
  - Several acceptable kinds of ending, not automatic reconciliation.
  - Helpers support without solving.
  - A private narrative plan.
  - Short "texture examples" with fictional characters.
- **`DISCOVER_SYSTEM`** (*Explore & Discover*):
  - The child's curiosity drives the story.
  - The protagonist actively discovers.
  - Factual accuracy: well-established facts only, no invented facts or medical advice.
  - One narrative thread.
  - A visual-storytelling section so the six scenes give six distinct, meaningful pictures.

Both prompts share these rules:
- **Age rules** that differ for 5–6 and 7–8.
- **Safety rules:**
  - no shame, stereotypes, violence or frightening content
  - never reuse real names or identifying details from the parent's text
- **Language rules** for English and Russian.
- **Format limits:** 6 scenes, at most 950 characters each, 3 questions.
- A silent **quality self-check** before answering.

`userMessageFor()` builds the user message from validated fields only: language, child age, situation or topic, and learning goal.

The prompts were refined iteratively, in founder-led cycles of generating, reviewing against the criteria above, and adjusting. Limited, informal feedback from children informed that iteration. This was **not** formal user research and is not evidence of learning outcomes.

## Structured output and validation

Model output passes through three layers before a parent sees it:
1. **Schema in the request.** The story call requires a strict `json_schema`: exactly 6 scenes; emoji, caption and tone 1–4 per scene; 2–4 questions. The illustration planning call uses a strict schema for character sheets and staging direction.
2. **Validation on the server.** The output is parsed as JSON and checked with `generatedStorySchema` (`src/lib/story-schema.ts`): length limits per field and exactly 6 scenes. Refusals, empty output, unreadable JSON and invalid shapes each produce a specific user-facing error (`src/lib/ai-guard.server.ts`).
3. **Values from the server, not the model.** Scene IDs are renumbered 1–6. `childAge` and `language` come from the **validated input**, never from the model's answer.

Inputs are validated before any quota reservation or paid call:
- `storyInputSchema`: age is a whole number from 5 to 8, with no fallback.
- `parseIllustrationInput`: checks list lengths before running Zod, because Zod 3 walks every element of an oversized list before enforcing its maximum (GHSA-mrhx-c7xc-m3w5).

## Illustration consistency mechanisms

Each illustration is generated in several stages (`src/lib/illustration-ai.server.ts`):

1. **Plan the scene.** `planScene` reads the whole story and returns character sheets for every recurring character plus a staging direction for the target scene: camera, focus, characters, must-show evidence, setting, and what differs from the previous scene. Character sheets from earlier scenes are passed in and reused unchanged.
2. **Build the image prompt.** `buildImagePrompt` combines a fixed flat-2D style guide, the character descriptions, the direction, the scene text (for checking only), story-accuracy rules ("do not show later events") and mood guidance based on tone.
3. **Generate the image.** Scene 1 is generated from scratch. Scenes 2–6 use the image-edit endpoint with the scene 1 picture as a **reference for character and style only**, not for composition.
4. **Composition memory.** The previous scene's direction is supplied so consecutive pictures don't repeat the same framing unless the story calls for it.

These mechanisms reduce inconsistency but do not remove it. Output still varies (see [Limitations](#evaluation-limitations)).

## Automated regression safeguards

The 34 test files in `src/test/` are fully mocked: they make no network calls and use no real AI provider or database. They include safeguards for AI quality and safety-relevant behaviour:

| Safeguard | Test |
|---|---|
| The *Feelings & Everyday Life* prompt stays byte-identical (SHA-256 fingerprint); *Explore & Discover* keeps its required sections | `discover-visual.test.ts` |
| The selected age travels from the form to the AI request (the real outgoing request body is inspected) and into the returned story; a missing age is rejected rather than filled in | `age-propagation.test.tsx` |
| Output schema bounds; oversized-list prechecks | `story-schema.test.ts`, `array-bounds.test.ts` |
| Story-type behaviour and labels | `story-types.test.ts` |
| Character-sheet reuse, composition memory, multi-scene illustration flows | `composition-memory.test.tsx`, `two-scene-illustration.test.tsx`, `six-scene-illustration.test.tsx`, `illustration-staging.test.ts` |
| Quota reservation runs before provider calls and fails closed; sign-in and limit messages in the UI | `ai-guard.test.ts`, `ai-access.test.tsx`, `quota-exhaustion-ui.test.tsx` |
| Golden Example content fingerprint and picture sizes | `golden-example.test.ts`, `example-story.test.tsx` |
| Sharing, local privacy, persistence and redaction | see [PRIVACY_AND_SAFETY.md](PRIVACY_AND_SAFETY.md) |

These tests protect **behaviour that has already been decided**: for example, that an accepted prompt is not changed by accident and that age is never taken from the model. They do **not** measure whether stories are good.

## Qualitative evaluation vs. functional testing

| | Functional testing | Qualitative evaluation |
|---|---|---|
| Question | Does the software do what the acceptance criteria specify? | Is the generated content appropriate, coherent and useful? |
| Method | Automated mocked tests; founder-performed manual acceptance scenarios | Founder review of generated stories and illustrations against the criteria above; limited informal child feedback |
| Output | Pass/fail | Defects, prompt refinements, accept/reject decisions |
| Limits | Mocks do not prove live provider or database behaviour | Small, informal, not independent; no measured outcomes |

## Development experiments (selected)

These are real iterations taken from the project's development records. **"Observed evidence"** means founder observations and informal read-aloud feedback, not measured results. The **interventions** are prompt and pipeline changes implemented with the AI coding agent; they can be read in the source.

### 1. Narrative depth

| | |
|---|---|
| **Observed problem** | Generated stories passed the six-scene format but resolved conflicts too quickly. In the initial mock story the teasing stopped almost immediately, leaving little room to notice feelings, weigh choices or discuss consequences. Later generated stories stayed shallow despite prompt tweaks. |
| **Quality requirement** | Narrative depth is a product requirement, not a formatting detail: clear motivations, conflicting wishes, changing options and believable consequences. |
| **Intervention** | 1. The project developed a **manually authored reference story** (not a generated output) about children with conflicting play preferences and revised it several times. The founder rejected an ending that implicitly rewarded agreement over other valid choices. 2. When a newly **generated** story still felt shallow next to the reference, the project ran a structural prompt experiment instead of regenerating again. It added a private narrative plan, competing wishes, causal progression, meaningful choices and consequences, a flexible six-scene guide, short reference excerpts with explicit anti-copy instructions, and a larger scene-length allowance. See the `NARRATIVE PLAN`, `NARRATIVE DEVELOPMENT` and `TEXTURE EXAMPLES` sections of `SYSTEM` in `src/lib/story-ai.server.ts`. |
| **Observed evidence** | An informal read-aloud suggested more engagement with the richer **reference** story. Comprehension and learning transfer were not established. |
| **Remaining limitation** | The prompt change is implemented, but there is no evidence that generated stories now reach consistent narrative depth. |

### 2. Age-appropriate comprehension

| | |
|---|---|
| **Observed problem** | Informal read-alouds showed a gap between adult judgement and child comprehension. Problems included: <ul><li>figurative language that obscured the literal events</li><li>unfamiliar words that interrupted the story</li><li>repeated arithmetic examples that buried the event behind the emotional lesson</li><li>discussion questions that an adult had to rephrase before the child could answer</li></ul> |
| **Quality requirement** | A child of the stated age must follow the story and answer the questions without adult translation. |
| **Intervention** | The prompts now require concrete language, picturable events and useful adult support. Discussion questions follow a fixed order: a concrete story moment, then an alternative choice, then a link to real life. For ages 5–6 each question needs only one reasoning step. See the `AGE-APPROPRIATE LANGUAGE` and `DISCUSSION QUESTIONS` sections in `src/lib/story-ai.server.ts`. |
| **Observed evidence** | The read-aloud observations above motivated the change. No comprehension evaluation after the change is reported. |
| **Remaining limitation** | Age adaptation is not systematic, and no comprehension improvement was measured. |

### 3. Emotional realism

| | |
|---|---|
| **Observed problem** | A generated story about peer teasing was initially judged favourably, but a nearby adult stayed passive while the teasing continued and the child got little practical help. The founder challenged that assessment, and informal child feedback reinforced the concern. A separate experiment showed that a child might reasonably choose to play with other peers rather than compromise. |
| **Quality requirement** | Advice in a story must be realistic and usable, not merely positive. Adult support must fit the situation while preserving the child's agency, and more than one outcome can be valid. |
| **Intervention** | The quality criteria and prompt were revised. See `SUPPORT WHEN IT FITS`, `MANY REASONABLE ENDINGS` and `AVOID FORMULAS` in `SYSTEM`. |
| **Observed evidence** | The founder's challenge to the initial assessment, reinforced by informal child feedback, and the play-partner experiment above. No systematic re-evaluation after the change is reported. |
| **Remaining limitation** | Generated stories still vary. Whether a given story's support and outcome are appropriate remains a parent-review decision. |

### 4. Illustration consistency

| | |
|---|---|
| **Observed problem** | The first experiments showed that visual appeal, character continuity across scenes, and faithfulness to the scene's action are **separate** quality dimensions; a picture can succeed on one and fail another. |
| **Quality requirement** | The founder required recognisable characters, clear actions, readable emotions, simple shapes and little clutter for mobile reading. |
| **Intervention** | Built in stages: a one-scene experiment (style and readability), then a two-scene experiment (continuity), then the full six-scene experience. The two-scene experiment supported using the complete scene 1 picture as the reference for scenes 2–6. Today's pipeline (`src/lib/illustration-ai.server.ts`) adds: <ul><li>**character sheets** from `planScene`, reused unchanged across scenes</li><li>a per-scene **staging direction** (camera, focus, must-show evidence, setting)</li><li>**composition memory**, which compares framing with the previous scene's direction</li><li>an image prompt that uses the reference only for appearance and style, not composition</li></ul> |
| **Observed evidence** | Founder-reviewed examples showed recognisable characters and varied framing. |
| **Remaining limitation** | Minor inconsistencies remain. Consistency was not measured statistically and is not guaranteed. |

### What these experiments show about evaluation

A schema-valid response is not necessarily a good educational story. The project kept separate checks for:
- schema and software correctness
- qualitative narrative evaluation
- illustration continuity and fidelity to the scene
- parent approval
- manual functional acceptance
- automated regression tests
- release readiness

The 439 passing tests are evidence about software regressions in the documented environment. They say nothing about educational effectiveness, consistent narrative quality or reliable image generation.

## Historical production acceptance

As of **6 December 2026**, for the **published application at commit `cb1ae1c`**:

- **Performed by the founder:** all **5 of 5** targeted production acceptance scenarios passed.
- **Reported by Lovable:** **439/439** automated tests passing across **34** test files, and a successful build. These results were **not independently verified**.
- Targeted portfolio release acceptance was completed. Extended validation is still incomplete.

This repository is a snapshot of commit **`32c68b8`**, and the two commits are not claimed to contain identical source code. The founder's acceptance scenarios were not repeated on this snapshot. The automated checks were run locally and are reported separately below.

## Local verification of this portfolio snapshot

**Environment:** run on macOS with **Node 26.11.1** and **Bun 1.4.5** (executed through `npx`). Compatibility with other Node or Bun versions has not been verified.

| Check | Command | Result |
|---|---|---|
| Install | `bun install --frozen-lockfile` | Succeeded; lockfile unchanged |
| Tests, unconfigured | `bun run test` | 343/439 passed; 5 of 34 files failed |
| Tests, web storage adjusted | `NODE_OPTIONS=--no-experimental-webstorage bun run test` | 430/439 passed; 1 file failed |
| Tests, fully configured | as above, plus the dummy Supabase values below | **439/439 passed across 34 test files** |
| Type check | `bunx tsc --noEmit` | Passed, 0 errors |
| Production build | `bun run build` | Succeeded (one bundler warning about an ignored `inlineDynamicImports` option) |
| Client bundle inspection | targeted search of `.output/public` | No server-only secret names or values; no privileged Supabase client, AI gateway endpoint, prompt text, quota or sharing database calls, or share-token cryptography in client code |
| Lint | `bun run lint` | **Fails**: 1,730 problems (1,719 errors, 11 warnings); 1,700 are Prettier formatting errors, plus 19 `no-explicit-any` |

**Why the unconfigured runs failed.** Neither cause was a test assertion about application behaviour:
1. On Node 26, Node's own built-in `localStorage`/`sessionStorage` objects override the ones the test environment provides. Without a storage file they are unavailable, so tests that clear storage crash. `--no-experimental-webstorage` turns the Node feature off.
2. One test file (`story-reader-illustrations.test.tsx`) builds the real Supabase client through `src/lib/use-session.ts` without mocking it, and the client refuses to start without `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.

**Reproducible test command.** The two Supabase values are **test-only dummies**: a local placeholder address and a fake key. They are not credentials and must never be replaced with real ones:

```bash
NODE_OPTIONS=--no-experimental-webstorage \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_PUBLISHABLE_KEY=dummy-local-placeholder \
bun run test
```

**Scope and limits of this verification:**
- No live production integration tests were run, and nothing connected to production Supabase or the AI gateway.
- No stories or illustrations were generated.
- Passing mocked tests does not show that row-level security, quotas or sharing are enforced in production.
- The only code change made after these checks was a one-line formatting fix (see [Portfolio test changes](#portfolio-test-changes)). Every check was re-run after it, and the results above are the final ones.
- A final redacted Gitleaks scan of the snapshot's source files, excluding generated dependency and build folders, found no leaks.

## Portfolio test changes

Changes made while preparing this edition (see [BUILDING_WITH_AI.md](BUILDING_WITH_AI.md#git-and-privacy-review)):

| File | Change | Reason |
|---|---|---|
| `src/test/share-owner.test.ts` | In "only exact allow-listed origins are trusted", the production origin was replaced with a synthetic origin supplied through configuration. All six assertions are kept, including rejection of lookalike origins. | Production project identifiers removed from the public edition |
| `src/test/quota-exhaustion-ui.test.tsx` | Comment only: a reference to an excluded internal script now says live checks were internal and are not included | Obsolete internal reference |
| `src/test/isolation-outcome.test.ts` | **Unchanged.** Its helper `scripts/isolation-outcome.ts` was exported from the original repository by the founder and verified by diff | Keeps the original verification logic rather than a reconstruction |

No test cases were removed or added.

Related application change: `src/lib/share-origin.server.ts` lost its production origins in Phase A, and in Phase C.1 its now single-entry list was put on one line. That fixed the only lint error introduced during portfolio preparation, and did not change behaviour.

## Evaluation limitations

- Generated stories and illustrations vary from run to run; a prompt that worked in review can still produce weaker output.
- The qualitative evaluation was founder-led and limited. Informal child feedback is not formal research and does not establish educational effectiveness.
- No independent educational or child-development review has been performed.
- Automated tests are mocked. They do not prove behaviour against the live AI gateway, database or storage.
- Internal live tests for quota, row-level-security isolation and sharing belong to the private development repository and are not part of this edition. Their results are not reported here.
