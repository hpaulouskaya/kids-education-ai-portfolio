// Built-in example story ("Golden Example"): a founder-approved, AI-generated story copied verbatim, with six
// permanent pictures kept in the repository. It is fixed demo content and has no link to any saved story or account.
import type { Story } from "./mockStory";
import scene1 from "@/assets/example/example-scene-1.webp";
import scene2 from "@/assets/example/example-scene-2.webp";
import scene3 from "@/assets/example/example-scene-3.webp";
import scene4 from "@/assets/example/example-scene-4.webp";
import scene5 from "@/assets/example/example-scene-5.webp";
import scene6 from "@/assets/example/example-scene-6.webp";

export const goldenExampleStory: Story = {
  title: "Poppy’s Patchwork Kite",
  childAge: 6,
  language: "en",
  scenes: [
    {
      id: 1,
      text: "Poppy’s kite had purple squares, orange stripes, and one big green spot. She had made it at the kitchen table. Now she wanted to see every color in the sky.\nAt the park, a fish kite floated above the trees.\n“Mine’s going up there!” said Poppy.\nDad reached for her kite. “Shall I hold it while you get the string ready?”\n“I want to do it myself.”\nPoppy tucked the kite under one arm. The tail tickled her knee as she walked onto the grass.",
      illustration: { emoji: "🪁", caption: "Poppy carries her colorful kite", tone: 2 },
    },
    {
      id: 2,
      text: "Poppy lifted the kite and ran. It bounced behind her, tipped sideways, and fell.\nShe picked it up and ran faster.\nUp it went—then down, green spot first.\nA boy nearby turned to look. Poppy felt embarrassed. His fish kite was still flying.\n“Come ON!” she shouted at her kite.\nShe tried once more. It spun and landed beside her shoes.\nPoppy dropped the string handle onto the grass.\n“I hate this. I want to go home.”",
      illustration: { emoji: "😣", caption: "The kite lands by Poppy’s shoes", tone: 4 },
    },
    {
      id: 3,
      text: "Dad sat beside her on the grass.\n“You wanted it to fly so much,” he said.\nPoppy nodded. She was too upset to pick it up again.\n“Want some water?”\nShe took a drink. Dad waited while she rested. Poppy breathed in slowly, then blew out. She did it again.\nNearby, the fish kite dipped. Its long tail swung behind it, and it rose again.\nPoppy looked at her own kite’s short tail.\n“Dad? Does the tail help?”",
      illustration: { emoji: "💧", caption: "Poppy rests beside Dad", tone: 3 },
    },
    {
      id: 4,
      text: "“It can help stop the spinning,” Dad said. “We could try a longer one.”\nHe opened their kite bag. Inside were scissors, tape, and leftover strips of cloth.\nPoppy touched a yellow strip. She still wanted to go home a little. What if everyone saw it fall again?\n“Just one more try,” she said.\nDad held the kite flat while Poppy tied on the yellow strip.\nThis time, she let him keep holding it while she picked up the string handle.",
      illustration: { emoji: "🎗️", caption: "Poppy adds a yellow tail", tone: 1 },
    },
    {
      id: 5,
      text: "Poppy stepped back, letting out some string.\n“Ready!” she called.\nDad lifted the kite. A breeze pulled at it, and he let go.\nThe kite rose above Poppy’s head. Its new tail waved. It did not spin!\nThen the breeze stopped. The kite sank into the grass.\n“Oh, no.” Poppy frowned.\nDad stayed beside the kite. “Hold it again?”\nPoppy looked at the yellow tail. “Yes. It went straighter that time.”\nShe waited. When the leaves began to rustle, she called, “Now!”",
      illustration: { emoji: "🌬️", caption: "Dad lifts the kite again", tone: 2 },
    },
    {
      id: 6,
      text: "The kite lifted. Poppy stood still and held the string.\nPurple, orange, green—and a yellow tail trailing behind.\n“It’s flying!” she called.\nIt was nowhere near the fish kite. It wobbled, too. But Poppy watched her green spot bob across the blue sky and grinned.\nWhen the wind faded, the kite came down again.\nThis time, Poppy walked over and picked it up.\n“One more?” Dad asked.\nPoppy handed him the kite and took the string.\n“One more. You hold, and I’ll watch the leaves.”",
      illustration: { emoji: "🪁", caption: "Poppy watches her kite fly", tone: 2 },
    },
  ],
  discussionQuestions: [
    "What made Poppy want to try again after the kite sank into the grass?",
    "What else could Poppy have done when she felt upset?",
    "What helps you when something you want to do keeps going wrong?",
  ],
};

/** Permanent picture for each scene of the example, by scene id. */
export const exampleSceneImages: Readonly<Record<number, string>> = { 1: scene1, 2: scene2, 3: scene3, 4: scene4, 5: scene5, 6: scene6 };

/** The built-in picture for a scene, only when the story on screen really is this example (an older example kept in a tab gets none). */
export function exampleImageFor(story: Pick<Story, "title">, sceneId: number): string | null {
  return story.title === goldenExampleStory.title ? (exampleSceneImages[sceneId] ?? null) : null;
}
