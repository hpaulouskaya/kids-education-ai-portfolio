# Product Case Study: Kids Education AI

**Founder:** Hanna Paulouskaya · **Year:** 2026 · **Status:** MVP published, under feature freeze · [Live product](https://kids-education-ai.lovable.app/)

## Problem and hypothesis

Parents often want to talk with young children about a specific situation (a conflict with a friend, a frustrating failure, a new experience) or explain a real-world topic in a way a 5- to 8-year-old can follow. Generic books rarely match the exact situation, the child's age or the family's language.

**Hypothesis:** stories personalized to the child's situation, age and language may make educational and social-emotional concepts more relatable, and give parent and child a better starting point for conversation.

The hypothesis has **not been independently validated**. This project built and released a working MVP to explore it. It did not measure learning outcomes.

## Audience and MVP scope

**Audience:** parents of children ages 5–8. The parent operates the product; the child experiences the result together with the parent.

**MVP scope:**
- **Two educational modes:** *Feelings & Everyday Life* (social-emotional) and *Explore & Discover* (explanatory).
- **Content:** personalized six-scene stories in English or Russian, with AI-generated illustrations and discussion questions.
- **Parent control:** parents review and approve before saving or sharing.
- **Accounts and storage:** parent sign-in, cloud saving, cross-device reading and a private story library.
- **Sharing:** read-only links the parent can revoke.
- **Demo:** a static, fully illustrated Golden Example, *Poppy's Patchwork Kite*, available without registration or paid AI generation.

## Product principles

- **Parent-guided, not autonomous.** There is no child-facing AI conversation; an adult is always the user.
- **Age-appropriate educational content**, with the stated age carried through the whole pipeline.
- **Narrative quality and emotional realism** rather than disguised lectures.
- **Consistent illustrations and characters** across scenes.
- **Parental control** over everything generated.
- **Privacy-conscious data handling** by default.
- **Controlled AI resource consumption.**
- **A small, functional MVP with explicit release gates.**

## Key decisions and trade-offs

| Decision | Trade-off accepted | Where it shows |
|---|---|---|
| The parent writes the input and approves the output; children never interact with the AI | Less "magical" for children; more effort for parents | Review → Approve flow (`src/routes/review.tsx`); [Privacy & Safety](PRIVACY_AND_SAFETY.md) |
| Story generation and illustration generation are separate steps, with pictures drawn per scene | More requests and more waiting; but parents see and judge the text first, and can redraw individual scenes | `src/lib/illustration.functions.ts` |
| Character sheets plus a scene 1 reference image for later scenes | Extra planning call per picture; reference images constrain style | [Architecture](ARCHITECTURE.md#illustration-consistency) |
| Sign-in required for paid AI generation, with daily per-user and global quotas that fail closed | Some legitimate attempts are refused when limits are hit or the quota service errors | `src/lib/ai-guard.server.ts`, migration 0007 |
| Drafts stay in the browser until the parent explicitly saves | Unsaved work can be lost; cross-device access only after saving | `src/lib/story-store.ts`, `src/lib/cloud-save.ts` |
| A static Golden Example instead of a free trial generation | A demo cannot be personalized; but it costs nothing and needs no account | `src/data/goldenExampleStory.ts` |
| Read-only, revocable share links | Revoking cannot recall content already downloaded or image links already issued; this is disclosed to parents in the app | `src/components/PrivacySafetyNotice.tsx` |
| MVP feature freeze before release | Known rough edges, such as the internal experiment-export control, ship unchanged | [Privacy & Safety](PRIVACY_AND_SAFETY.md#experimentexport) |
| Publish a sanitized snapshot rather than the development history | The public repository has no commit history | [Building with AI](BUILDING_WITH_AI.md#git-and-privacy-review) |

## Iterative development approach

Each milestone followed the same loop:

1. Define a small milestone and its acceptance criteria.
2. Investigate implementation options.
3. Give the AI coding agent constrained implementation instructions.
4. Review its implementation report and proposed changes.
5. Manually test product behaviour.
6. Evaluate generated content **separately** from software correctness.
7. Identify defects, limitations and regressions.
8. Record decisions and evidence before moving on.

Milestone codes (e.g. `M5.6B.3`, `M5.7A.3`) still appear in source comments as traces of this process.

## Why the founder kept iterating

The AI could produce **structurally valid** stories from the start. The reason to keep iterating was that valid output was not yet **good enough to read to a child**. Each round started from a qualitative observation, turned it into an explicit requirement, and only then changed the prompt or pipeline:

| What the founder observed | Product decision |
|---|---|
| Conflicts resolved too fast; motivations were thin | Narrative depth became a release-quality requirement. The prompt was restructured rather than outputs simply being regenerated. |
| Adults rated stories well that children struggled to follow | Child comprehension, not adult approval, became the reference for language and discussion questions |
| A "positive" story offered unrealistic help | Advice must be realistic; several outcomes are acceptable, with no single moral answer |
| Pictures could look good yet lose the characters or misstate the scene | Appeal, continuity and fidelity to the scene are judged separately, and illustration was built up in stages (1 scene → 2 scenes → 6 scenes) |

Details of each experiment: [AI Quality & Evaluation → Development experiments](AI_QUALITY_AND_EVALUATION.md#development-experiments-selected).

Informal child feedback informed these decisions. It was not formal user research and is not evidence of learning outcomes.

## Why two educational modes

The second mode began with a real parent question: how do you explain proteins, fats and carbohydrates to a young child? The founder recognised that explaining facts needs a different story strategy, and a different way of judging quality, than working through feelings.

| | *Feelings & Everyday Life* | *Explore & Discover* |
|---|---|---|
| Story engine | Conflicting wishes, feelings, choices, consequences | Curiosity, active exploration, observable evidence, applying what was learned |
| Main quality risk | Unrealistic advice, rushed resolution, moralising | Factual errors, lecturing, oversimplified "good/bad" framing |
| Prompt | `SYSTEM` | `DISCOVER_SYSTEM` (selected by story type, `src/lib/story-ai.server.ts`) |

The mode was shaped by a **manually developed** nutrition adventure. It was revised to clarify the role of fats and to avoid simplistic good-food/bad-food framing. Informal feedback suggested the adventure format was appealing, but whether children retained the terminology remained uncertain.

The two modes share the six-scene format, parent review, illustrations and the reading experience. Only the generation strategy differs.

## Parent-centered design

Concrete examples in the product:
- **On the create form** (`PrivacySafetyNotice.tsx`): a privacy and safety notice in the selected language. It asks parents to use fictional names, avoid identifying details, and always review stories before reading them with a child.
- **Sign-in prompts** are shown as informational notes, not errors. The parent's answers, draft and pictures are kept across sign-in (`src/lib/ai-access.ts`, `AiAccessNotice.tsx`).
- **Explicit sign-out** warns only when generated work has not been confirmed as saved.
- **Opening the Golden Example** asks first if it would replace unsaved generated work.

## Quality and privacy considerations

- **Educational quality** was evaluated against founder-defined criteria: age fit, coherence, emotional realism, accuracy, relevance, language, illustration consistency, text–image alignment and question usefulness. See [AI Quality & Evaluation](AI_QUALITY_AND_EVALUATION.md).
- **Privacy and safety** requirements shaped the architecture:
  - owner-scoped browser storage
  - row-level security
  - server-only sharing operations
  - hashed and encrypted share tokens
  - expiring image URLs
  - diagnostic redaction

  See [Privacy & Safety](PRIVACY_AND_SAFETY.md).

## Release acceptance (historical)

As of **6 December 2026**, the application was published at commit `cb1ae1c`.
- **Performed by the founder:** all **5 targeted production acceptance scenarios** passed.
- **Reported by Lovable:** **439/439** automated tests passing across 34 test files, and a successful build. These were not independently verified.
- Targeted portfolio release acceptance was completed. **Extended validation remains incomplete.**

This repository is a snapshot of commit `32c68b8`. The acceptance scenarios were not repeated on it.

Locally, on this snapshot (separately from the results above), the frozen-lockfile install, type check and production build succeeded. The mocked test suite passed 439/439 across 34 files in a configured test environment, and lint fails on formatting. See [AI Quality & Evaluation](AI_QUALITY_AND_EVALUATION.md#local-verification-of-this-portfolio-snapshot).

## Outcomes supported by the evidence

- A working, published MVP covering the full scope listed above, in two languages.
- A release process with defined acceptance scenarios that passed before publication.
- A codebase with explicit safeguards for paid AI usage, data ownership and sharing, backed by a mocked automated test suite (results as reported above).
- A privacy-reviewed public portfolio edition, prepared with documented sanitization.

**Not claimed:** user adoption, engagement metrics, measured learning outcomes, or educational effectiveness. Limited, informal child feedback informed iteration but is not evidence of impact.

## Remaining limitations

- AI-generated stories and illustrations remain variable.
- The qualitative evaluation was limited and does not establish educational effectiveness.
- Extended cross-device, mobile and recovery validation is incomplete. Partial cloud-save recovery and retry, and network-level verification of reopening saved stories, need further work.
- Dependency and transport hardening, and the privacy practices of the hosting and AI providers, need further assessment.
- No independent security audit; no regulatory compliance claimed.
