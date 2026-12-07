// Client-safe typed access codes and bilingual messages for paid AI generation.
export type AiAccessCode = "auth_required" | "limit_reached" | "unavailable";
export type AiKind = "story" | "illustration";
type Lang = "en" | "ru";

/** Sign-in prompt on Parent Review (pictures and Regenerate): the draft and its pictures stay in this browser. */
const REVIEW_SIGN_IN: Record<Lang, string> = {
  en: "Sign in or create an account to continue. Your story and pictures will be kept.",
  ru: "Войдите или создайте аккаунт, чтобы продолжить. Ваша история и картинки сохранятся.",
};

const COPY: Record<AiKind, Record<AiAccessCode, Record<Lang, string>>> = {
  story: {
    auth_required: { en: "Sign in or create an account to continue. Your answers will be saved.", ru: "Войдите или создайте аккаунт, чтобы продолжить. Ваши ответы сохранятся." },
    limit_reached: { en: "You've reached today's limit for new stories. Please try again tomorrow.", ru: "На сегодня лимит новых историй исчерпан. Попробуйте завтра." },
    unavailable: { en: "Story creation is temporarily unavailable. Please try again later.", ru: "Создание историй временно недоступно. Попробуйте позже." },
  },
  illustration: {
    auth_required: { en: REVIEW_SIGN_IN.en, ru: REVIEW_SIGN_IN.ru },
    limit_reached: { en: "You've reached today's limit for new pictures. Please try again tomorrow.", ru: "На сегодня лимит новых картинок исчерпан. Попробуйте завтра." },
    unavailable: { en: "Picture creation is temporarily unavailable. Please try again later.", ru: "Создание картинок временно недоступно. Попробуйте позже." },
  },
};

export function aiAccessMessage(kind: AiKind, code: AiAccessCode, lang: string | undefined): string {
  return COPY[kind][code][lang === "ru" ? "ru" : "en"];
}

/** Where the parent was when sign-in was needed: the create form keeps answers, Review keeps the draft and pictures. */
export type AiAccessPlace = "form" | "review";
export function signInMessage(place: AiAccessPlace, lang: string | undefined): string {
  return place === "review" ? REVIEW_SIGN_IN[lang === "ru" ? "ru" : "en"] : aiAccessMessage("story", "auth_required", lang);
}

export const SIGN_IN_LABEL: Record<Lang, string> = { en: "Sign in / Sign up", ru: "Войти / Зарегистрироваться" };

/** Auth middleware rejects before the handler runs; the client sees a thrown "Unauthorized…" error. */
export function isAuthRejection(e: unknown): boolean {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return /unauthorized/i.test(m);
}
