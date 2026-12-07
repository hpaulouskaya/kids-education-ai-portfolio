import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type Lang = "en" | "ru";
const COPY: Record<Lang, { title: string; unsaved: string; effect: string; cancel: string; confirm: string }> = {
  en: {
    title: "Open the example and replace your story?",
    unsaved: "Your current story isn't saved to My Stories.",
    effect: "Opening the example story replaces it. Your story and its pictures will no longer be available in this tab.",
    cancel: "Keep my story", confirm: "Open the example",
  },
  ru: {
    title: "Открыть пример и заменить вашу историю?",
    unsaved: "Ваша текущая история не сохранена в «Мои истории».",
    effect: "Пример заменит её. Ваша история и её картинки больше не будут доступны в этой вкладке.",
    cancel: "Оставить мою историю", confirm: "Открыть пример",
  },
};

/** Shown only when opening the built-in example would replace generated work that is not confirmed saved. */
export function ExampleReplaceDialog({ open, lang, onCancel, onConfirm }: { open: boolean; lang: Lang; onCancel: () => void; onConfirm: () => void }) {
  const c = COPY[lang];
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{c.title}</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="block font-semibold text-foreground">{c.unsaved}</span>
            <span className="mt-2 block">{c.effect}</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11 rounded-xl" autoFocus onClick={onCancel}>{c.cancel}</AlertDialogCancel>
          <Button variant="destructive" className="min-h-11 rounded-xl" onClick={onConfirm}>{c.confirm}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
