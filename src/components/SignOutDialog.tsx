import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type Lang = "en" | "ru";
const COPY: Record<Lang, { title: string; unsaved: string; unknown: string; effect: string; cancel: string; confirm: string; busy: string }> = {
  en: {
    title: "Sign out and remove this story?",
    unsaved: "This story isn't saved to My Stories yet.",
    unknown: "We couldn't check whether this story is saved to My Stories.",
    effect: "Signing out removes the story and its pictures from this device. Stories already in My Stories are not affected.",
    cancel: "Cancel", confirm: "Sign out and remove", busy: "Signing out…",
  },
  ru: {
    title: "Выйти и удалить эту историю?",
    unsaved: "Эта история ещё не сохранена в «Мои истории».",
    unknown: "Не удалось проверить, сохранена ли эта история в «Мои истории».",
    effect: "После выхода история и её картинки будут удалены с этого устройства. Истории, уже сохранённые в «Мои истории», не изменятся.",
    cancel: "Отмена", confirm: "Выйти и удалить", busy: "Выходим…",
  },
};

/** Shown only when signing out would discard generated story or picture work that is not confirmed saved. */
export function SignOutDialog({ open, lang, known, busy, onCancel, onConfirm }: {
  open: boolean; lang: Lang; known: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const c = COPY[lang];
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>{c.title}</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="block font-semibold text-foreground">{known ? c.unsaved : c.unknown}</span>
            <span className="mt-2 block">{c.effect}</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="min-h-11 rounded-xl" autoFocus onClick={onCancel}>{c.cancel}</AlertDialogCancel>
          <Button variant="destructive" className="min-h-11 rounded-xl" disabled={busy} onClick={onConfirm}>
            {busy ? c.busy : c.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const CLEANUP_NOTE: Record<Lang, string> = {
  en: "You're signed out. The story can no longer be opened here, but its pictures couldn't be removed from this device yet. We'll try again the next time this site is opened.",
  ru: "Вы вышли. Историю здесь больше нельзя открыть, но её картинки пока не удалось удалить с этого устройства. Мы попробуем снова при следующем открытии сайта.",
};
