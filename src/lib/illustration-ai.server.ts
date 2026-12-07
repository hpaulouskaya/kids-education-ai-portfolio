// Server-only: Milestone 3.1 experiment — one illustration for scene 1.
import type { Character, IllustrationData } from "./illustration-schema";

export type ScenePlan = { characters: Character[]; direction: string };

const GATEWAY = "https://ai.gateway.lovable.dev/v1";
const TEXT_MODEL = "openai/gpt-6-astra";
const IMAGE_MODEL = "openai/gpt-image-2.5-sunburst";

export const STYLE_GUIDE = `STYLE: Modern, simple, expressive flat 2D children's picture-book illustration. Original contemporary children's book aesthetic.
- Flat 2D artwork with bold, simple shapes and clean, confident outlines.
- Large expressive characters; simple faces (dot or small simple eyes, simple mouth and eyebrows) with clearly readable emotions.
- Slightly funny, charming character expressions and poses.
- Bright, warm, playful colours in mostly flat fills; minimal shading.
- Hair drawn as one or two simple solid shapes, not strands.
- Very limited background: a plain or softly coloured backdrop with at most one or two simple props that the scene needs.
- One clear action per image; strong visual storytelling.
- No text, letters, labels, or watermarks.

AVOID: 3D animation or Pixar-like rendering; glossy or sparkly eyes; realistic or dramatic lighting; highly detailed hair or textures; watercolour or painterly effects; complex backgrounds; excessive decorative objects; photorealism.`;

const MOOD: Record<1 | 2 | 3 | 4, string> = {
  1: "Warm, cosy and safe: relaxed body language, soft smiles, warm colour accents.",
  2: "Happy and brave: open posture, bright eyes, energetic pose, lively colour accents.",
  3: "Quiet or sad: lowered gaze, gentle slumped posture, calmer colour accents — still friendly and colourful, never gloomy.",
  4: "Tense or uncomfortable: worried eyebrows, hesitant or guarded body language, a few contrasting colour accents — never frightening.",
};

export class IllustrationError extends Error {
  constructor(public userMessage: string, detail?: string) {
    super(detail ?? userMessage);
  }
}

function statusError(status: number): IllustrationError {
  if (status === 429) return new IllustrationError("Too many requests right now. Please wait a minute and try again.");
  if (status === 402) return new IllustrationError("AI credits have run out for this workspace. Please add credits and try again.");
  if (status === 403) return new IllustrationError("The AI service declined to draw this scene.");
  return new IllustrationError("The illustration service is unavailable right now. Please try again.");
}

const characterProps = {
  name: { type: "string" },
  approximateAge: { type: "string" },
  hairstyle: { type: "string" },
  hairColor: { type: "string" },
  clothing: { type: "string" },
  distinctiveDetail: { type: "string" },
} as const;

const planSchema = {
  type: "object",
  additionalProperties: false,
  required: ["characters", "direction"],
  properties: {
    characters: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      items: { type: "object", additionalProperties: false, required: Object.keys(characterProps), properties: characterProps },
    },
    direction: { type: "string" },
  },
} as const;

/** Character sheets for all recurring characters (unless given) + a short visual direction for the target scene, using the whole story. */
export async function planScene(
  input: IllustrationData,
  apiKey: string,
): Promise<ScenePlan> {
  const n = input.sceneIndex + 1;
  const story = input.scenes.map((t, i) => `Scene ${i + 1}: ${t}`).join("\n");
  const known = input.characters?.length ? `\nCharacter sheets (reuse exactly, do not change): ${JSON.stringify(input.characters)}` : "";
  const prev = input.previousDirection && n > 1
    ? `\n\nPREVIOUS SCENE STAGING (scene ${n - 1}, already drawn; for comparison only, never copy it):\n${input.previousDirection}\n\nCOMPOSITION MEMORY: compare your CAMERA distance and angle and the characters' arrangement with the previous scene's staging above. Do not repeat them unless the story genuinely needs visual continuity; if you keep them, change the focus or the characters' relative size instead. Keep characters and the setting continuous. Story accuracy and educational meaning come before visual variety; never add actions or objects just to look different. In DIFFERENT FROM PREVIOUS, name the concrete camera or arrangement change, or why it stays the same.`
    : "";
  const res = await fetch(`${GATEWAY}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "X-Lovable-AIG-SDK": "fetch" },
    body: JSON.stringify({
      model: TEXT_MODEL,
      store: false,
      reasoning: { effort: "low" },
      instructions: `You are the art director of a children's picture book. Return two things, in English.
1) characters: the look of EVERY recurring fictional character in the story (the main character first). Use the names and any appearance details from the story; otherwise invent simple, friendly, visually distinctive ones. Short, concrete values (colours, shapes). If character sheets are given, copy them unchanged.
2) direction: a staging plan for the illustration of scene ${n}, written as short labelled lines (one string, one line per label), in this order:
CAMERA: (always) distance (close-up, medium or wide) and angle or position (e.g. eye level, low, slightly above, from behind a character, from across the place), chosen for what this moment needs.
FOREGROUND / MIDGROUND / BACKGROUND: (only when depth helps tell the moment) what sits in each layer.
FOCUS: (always) the one thing the eye should land on.
CHARACTERS: (when anyone is in the picture) who is where, their pose and feeling, one short clothing clue each, and relative size when it matters (who is near and large, who is far and small). Include a supporting character only when the specific story moment visually needs them. Choose each visible character's placement and orientation deliberately (left/right, near/far, facing toward/away from the camera) rather than defaulting to two people side by side facing the viewer. When the main visual evidence or physical action is more important than facial expressions, profile views, back views, partial figures, or hands-only framing are acceptable. Preserve recognizable character details whenever visible. Story accuracy and meaningful continuity always take priority over composition variety.
MUST SHOW: (always) the story-critical objects of this moment AND the visual evidence that makes its educational or emotional meaning understandable — e.g. a shrinking puddle inside its original chalk outline that makes evaporation visible, or a child's facial reaction that shows an important realisation. Include objects from earlier scenes only if the story says they are still there.
SETTING: (always) if the place is the same as before, the 2–3 recognisable features to keep; if it is new, a short description.
DIFFERENT FROM PREVIOUS: (when there is a previous scene) what changes visually from the previous picture and why the story calls for it.
Rules:
- Read the whole story for context, but depict ONLY the moment of scene ${n}.
- SCENE STAGING AND NARRATIVE PROGRESSION: read the previous scene's text to understand how the story has moved on. Pages after the first are drawn using page 1 as a style reference, so do not copy page 1's layout unless the moment needs it.
- Choose the camera for the story's need, not for variety. Examples, not rules: close-up for a feeling or a small discovery; wide for a new place or distance between characters; slightly above for "look how much changed"; low or eye level for a child's point of view; from behind a character for looking at something together. No angle is the default.
- Consecutive scenes in the same place should not repeat the same camera distance and angle unless the story needs quiet continuity; then change the focus or the characters' relative size instead. Do not add layers or composition changes the moment does not need.
- Never invent actions, objects or events to create variety; stage only what the story says.
- Do not show events from later scenes; if the character is hoping, planning or hesitating, show that, not the outcome.
- Never invent events, actions or feelings that contradict the story.
- Preserve the emotional and educational meaning of the moment.
- Name every person in the picture, what they wear (one short clue each) and exactly what each is doing and feeling.
Describe only fictional characters — never real people.`,
      input: [{ role: "user", content: `Title: ${input.title}\nReader age: ${input.childAge}\n${story}${known}${prev}\n\nTarget: scene ${n}. Key moment: ${input.caption}` }],
      text: { format: { type: "json_schema", name: "scene_plan", strict: true, schema: planSchema } },
    }),
  });
  if (!res.ok) {
    console.error("Scene planning failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw statusError(res.status);
  }
  const json = await res.json();
  const text: string | undefined =
    json.output_text ??
    json.output?.flatMap((o: any) => o.content ?? []).find((c: any) => c.type === "output_text")?.text;
  try {
    const plan = JSON.parse(text ?? "") as ScenePlan;
    return { characters: input.characters?.length ? input.characters : plan.characters, direction: plan.direction };
  } catch {
    throw new IllustrationError("Couldn't prepare the illustration. Please try again.");
  }
}

function describeCharacters(chars: Character[]): string {
  return chars
    .map((c, i) => `${i === 0 ? "MAIN CHARACTER" : "CHARACTER"} ${c.name}, about ${c.approximateAge}. Hair: ${c.hairColor}, ${c.hairstyle}. Clothing: ${c.clothing}. Distinctive detail: ${c.distinctiveDetail}.`)
    .join("\n");
}

export function buildImagePrompt(input: IllustrationData, characters: Character[], direction: string): string {
  const idx = input.sceneIndex;
  const main = characters[0]!;
  const reference = input.referenceImage
    ? `
REFERENCE IMAGE: the attached picture is the first page of the same book. Use it ONLY to preserve: each character's appearance (face, hair, colours), clothing and recognizable features, the illustration style, and overall visual consistency. In the reference, ${main.name} is the one wearing ${main.clothing}.
The reference must NOT determine the camera angle, character poses, scene composition or background arrangement. Follow the VISUAL DIRECTION below for all staging and draw a NEW picture of a different moment.
`
    : "";
  return `${STYLE_GUIDE}
${reference}
CHARACTERS (keep each exactly as described; do not mix up who is who):
${describeCharacters(characters)}

VISUAL DIRECTION (depict exactly this):
${direction}

Scene text (for checking only): ${input.scenes[idx]}
Key moment: ${input.caption}

STORY ACCURACY:
- Show only what this moment contains. Do not invent actions, events or emotions that are not in it or that contradict it.
- Do not show later events of the story.
- Include other characters only if the direction mentions them, doing only what it says.

MOOD (show it through facial expression, body language and a few colour accents, not by tinting the whole picture):
${MOOD[input.tone]}

Landscape composition, flat 2D style; follow the staging in VISUAL DIRECTION; keep the main character clearly visible.`;
}

async function readImage(res: Response, label: string): Promise<string> {
  if (!res.ok) {
    console.error(`${label} failed`, res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw statusError(res.status);
  }
  const json = await res.json();
  const b64: string | undefined = json.data?.[0]?.b64_json;
  if (!b64) throw new IllustrationError("The AI returned no picture. Please try again.");
  return `data:image/${json.output_format ?? "png"};base64,${b64}`;
}

export async function generateSceneImage(prompt: string, apiKey: string): Promise<string> {
  const res = await fetch(`${GATEWAY}/images/generations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: "1536x1024", quality: "medium" }),
  });
  return readImage(res, "Image generation");
}

/** Scene 2+: multipart /images/edits with the previous scene as a character/style reference. */
export async function generateSceneImageWithReference(prompt: string, referenceDataUrl: string, apiKey: string): Promise<string> {
  const [head, b64 = ""] = referenceDataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head ?? "")?.[1] ?? "image/jpeg";
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const form = new FormData();
  form.append("model", IMAGE_MODEL);
  form.append("prompt", prompt);
  form.append("size", "1536x1024");
  form.append("quality", "medium");
  form.append("image", new Blob([bytes], { type: mime }), mime === "image/png" ? "scene1.png" : "scene1.jpg");
  const res = await fetch(`${GATEWAY}/images/edits`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  return readImage(res, "Reference image generation");
}
