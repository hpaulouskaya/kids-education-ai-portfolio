// Mock story data. Replace with an AI API response later — keep the Story shape.
export type StoryScene = {
  id: number;
  text: string;
  illustration: { emoji: string; caption: string; tone: 1 | 2 | 3 | 4 };
  /** Optional educational labels shown as chips under the picture (never drawn into images). */
  labels?: string[];
};

export type Story = {
  title: string;
  childAge: number;
  language?: "en" | "ru";
  scenes: StoryScene[];
  discussionQuestions: string[];
};

export const mockStory: Story = {
  title: "Mia and the Rainbow Lunchbox",
  childAge: 6,
  scenes: [
    {
      id: 1,
      text: "Mia was six, and she loved Grandma's dumplings. Every morning, Grandma packed them in Mia's rainbow lunchbox with a little note that said, \"Made with love.\"",
      illustration: { emoji: "🥟", caption: "Grandma's kitchen in the morning", tone: 1 },
    },
    {
      id: 2,
      text: "At lunchtime, Mia opened her box. Two classmates leaned over. \"Eww, what's that? It smells weird!\" they giggled. Mia's cheeks felt hot, and she quickly closed the lid.",
      illustration: { emoji: "😳", caption: "The school lunch table", tone: 4 },
    },
    {
      id: 3,
      text: "Mia didn't eat. Her tummy felt tight, like a balloon squeezed too hard. She wondered if she should ask Grandma for a sandwich instead, just like everyone else.",
      illustration: { emoji: "🎈", caption: "Mia feeling small and quiet", tone: 3 },
    },
    {
      id: 4,
      text: "That evening, Mia told Grandma what happened. Grandma hugged her. \"Feeling sad is okay. But being different isn't wrong — our food tells the story of our family.\"",
      illustration: { emoji: "🤗", caption: "A warm hug at home", tone: 1 },
    },
    {
      id: 5,
      text: "The next day, Mia took a deep breath. When the kids giggled again, she said calmly, \"These are my grandma's dumplings. They're my favorite. Want to know how she makes them?\"",
      illustration: { emoji: "💪", caption: "Mia standing tall", tone: 2 },
    },
    {
      id: 6,
      text: "The kids stopped laughing. One of them asked to try a bite — and smiled! Mia felt proud. She learned that speaking kindly and bravely can turn teasing into curiosity.",
      illustration: { emoji: "🌈", caption: "New friends sharing lunch", tone: 2 },
    },
  ],
  discussionQuestions: [
    "How do you think Mia felt when her classmates laughed at her lunch?",
    "What helped Mia feel brave the next day?",
    "What could you say if someone teased you about something you love?",
  ],
};
