import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { createShare, getShareStatus, revokeShare } from "@/lib/share.functions";
import type {
  CreateShareResult,
  RevokeShareResult,
  ShareStatusResult,
} from "@/lib/share-schema";

type Language = "en" | "ru";
type Action = "create" | "revoke" | null;
type Problem = "create" | "revoke" | "uncertainCreate" | "uncertainRevoke" | "status" | "auth" | "not_configured" | null;

export type ShareActions = {
  status: (storyId: string) => Promise<ShareStatusResult>;
  create: (storyId: string) => Promise<CreateShareResult>;
  revoke: (storyId: string) => Promise<RevokeShareResult>;
};

type Props = {
  userId: string;
  storyId: string;
  language?: "en" | "ru";
  /** Injectable for isolated UI tests; production always uses the authenticated server functions. */
  actions?: ShareActions;
};

const copy = {
  en: {
    loading: "Checking sharing…",
    shareTitle: "Share this story",
    shareBody: "Share this story with another parent using a private link.",
    share: "Share story",
    creating: "Turning on sharing…",
    sharedTitle: "Sharing is on",
    sharedBody: "Anyone with this link can read this story. You can stop sharing at any time.",
    copy: "Copy link",
    copied: "Link copied",
    stop: "Stop sharing",
    revoking: "Stopping sharing…",
    unavailableLink: "We couldn’t retrieve the link. You can stop sharing and create a new link.",
    unavailableOrigin: "Sharing is on, but a link can’t be made from this web address. Open the story from its usual web address.",
    statusError: "We couldn’t check sharing. Please try again.",
    createError: "We couldn’t turn on sharing. Please try again.",
    revokeError: "We couldn’t stop sharing. The link may still be active. Please try again.",
    uncertainCreate: "We couldn’t confirm sharing. Check the current status and try again if needed.",
    uncertainRevoke: "We couldn’t confirm that sharing stopped. The link may still be active. Please try again.",
    notConfigured: "Sharing isn’t configured right now. Your saved story is unchanged. Please try again later.",
    auth: "Your session may have expired. Sign in again, then return to this story.",
    signIn: "Sign in",
    retry: "Try again",
    manual: "Copy the link manually.",
    confirmTitle: "Stop sharing this story?",
    confirmBody: "The current link will no longer open this story. Your saved story will remain in My Stories.",
    confirmWarning: "Previously downloaded content or already-issued picture links may remain accessible.",
    cancel: "Cancel",
  },
  ru: {
    loading: "Проверяем доступ по ссылке…",
    shareTitle: "Поделиться историей",
    shareBody: "Поделитесь этой историей с другим родителем с помощью приватной ссылки.",
    share: "Поделиться",
    creating: "Открываем доступ…",
    sharedTitle: "Доступ по ссылке открыт",
    sharedBody: "Любой, у кого есть эта ссылка, может прочитать историю. Вы можете закрыть доступ в любое время.",
    copy: "Копировать ссылку",
    copied: "Ссылка скопирована",
    stop: "Закрыть доступ",
    revoking: "Закрываем доступ…",
    unavailableLink: "Не удалось получить ссылку. Вы можете закрыть доступ и создать новую ссылку.",
    unavailableOrigin: "Доступ открыт, но ссылку нельзя создать с этого адреса. Откройте историю по обычному адресу сайта.",
    statusError: "Не удалось проверить доступ по ссылке. Попробуйте ещё раз.",
    createError: "Не удалось открыть доступ. Попробуйте ещё раз.",
    revokeError: "Не удалось закрыть доступ. Ссылка может быть ещё активна. Попробуйте ещё раз.",
    uncertainCreate: "Не удалось подтвердить открытие доступа. Проверьте текущий статус и при необходимости попробуйте ещё раз.",
    uncertainRevoke: "Не удалось подтвердить закрытие доступа. Ссылка может быть ещё активна. Попробуйте ещё раз.",
    notConfigured: "Сейчас доступ по ссылке не настроен. Сохранённая история не изменилась. Попробуйте позже.",
    auth: "Возможно, сеанс закончился. Войдите снова, а затем вернитесь к этой истории.",
    signIn: "Войти",
    retry: "Попробовать снова",
    manual: "Скопируйте ссылку вручную.",
    confirmTitle: "Закрыть доступ к истории?",
    confirmBody: "По текущей ссылке больше нельзя будет открыть историю. Сохранённая история останется в вашей библиотеке.",
    confirmWarning: "Ранее загруженный контент и уже выданные ссылки на иллюстрации могут оставаться доступными.",
    cancel: "Отмена",
  },
} as const;

function isAuthError(error: unknown) {
  if (typeof Response !== "undefined" && error instanceof Response) return error.status === 401 || error.status === 403;
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
}

/** Production wrapper: the browser never handles token crypto, authorization or database rows. */
export function ShareStoryCard(props: Props) {
  const statusFn = useServerFn(getShareStatus);
  const createFn = useServerFn(createShare);
  const revokeFn = useServerFn(revokeShare);
  const serverActions: ShareActions = {
    status: (storyId) => statusFn({ data: { storyId } }),
    create: (storyId) => createFn({ data: { storyId } }),
    revoke: (storyId) => revokeFn({ data: { storyId } }),
  };
  return <ShareStoryCardController key={`${props.userId}:${props.storyId}`} {...props} actions={props.actions ?? serverActions} />;
}

/** Keyed by account and story. No link is written to browser storage or logged. */
export function ShareStoryCardController({ userId, storyId, language = "en", actions }: Props & { actions: ShareActions }) {
  const t = copy[language];
  const [status, setStatus] = useState<ShareStatusResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState<Action>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const actionFlight = useRef(false);
  const generation = useRef(0);
  const live = useRef(false);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const current = (g: number) => live.current && generation.current === g;
  const clearLink = () => { setCopied(false); setManualUrl(null); };
  const applyStatus = (r: ShareStatusResult, g: number) => {
    if (!current(g)) return;
    setStatus(r);
    setProblem(null);
    if (r.status !== "shared") clearLink();
    if (r.status === "unavailable") setConfirming(false);
  };

  useEffect(() => {
    const g = ++generation.current;
    live.current = true;
    setStatus(null);
    setAction(null);
    setProblem(null);
    setConfirming(false);
    clearLink();
    actionFlight.current = false;
    actionsRef.current.status(storyId).then((r) => applyStatus(r, g), (e: unknown) => {
      if (!current(g)) return;
      setStatus({ status: "error" });
      setProblem(isAuthError(e) ? "auth" : "status");
    });
    return () => { live.current = false; generation.current += 1; };
  }, [userId, storyId, attempt]);

  async function refreshAfterUncertainty(kind: "create" | "revoke", g: number) {
    try {
      const r = await actionsRef.current.status(storyId);
      if (!current(g)) return;
      applyStatus(r, g);
      if (r.status === "error") setProblem(kind === "create" ? "uncertainCreate" : "uncertainRevoke");
      else if (kind === "create" && r.status === "not_shared") setProblem("create");
      else if (kind === "revoke" && r.status === "shared") setProblem("uncertainRevoke");
    } catch (e) {
      if (!current(g)) return;
      setProblem(isAuthError(e) ? "auth" : kind === "create" ? "uncertainCreate" : "uncertainRevoke");
    }
  }

  async function share() {
    if (actionFlight.current || status?.status !== "not_shared") return;
    const g = generation.current;
    actionFlight.current = true;
    setAction("create");
    setProblem(null);
    clearLink();
    try {
      const r = await actionsRef.current.create(storyId);
      if (!current(g)) return;
      if (r.status === "created" || r.status === "existing") applyStatus({ status: "shared", url: r.url, linkProblem: r.linkProblem }, g);
      else if (r.status === "not_configured") setProblem("not_configured");
      else if (r.status === "unavailable") applyStatus(r, g);
      else setProblem("create");
    } catch (e) {
      if (!current(g)) return;
      if (isAuthError(e)) setProblem("auth");
      else await refreshAfterUncertainty("create", g);
    } finally {
      if (current(g)) setAction(null);
      if (generation.current === g) actionFlight.current = false;
    }
  }

  async function stopSharing() {
    if (actionFlight.current || status?.status !== "shared") return;
    const g = generation.current;
    actionFlight.current = true;
    setAction("revoke");
    setProblem(null);
    try {
      const r = await actionsRef.current.revoke(storyId);
      if (!current(g)) return;
      if (r.status === "revoked" || r.status === "not_shared") {
        applyStatus({ status: "not_shared" }, g);
        setConfirming(false);
      } else if (r.status === "unavailable") applyStatus({ status: "unavailable" }, g);
      else setProblem("revoke");
    } catch (e) {
      if (!current(g)) return;
      if (isAuthError(e)) setProblem("auth");
      else await refreshAfterUncertainty("revoke", g);
    } finally {
      if (current(g)) setAction(null);
      if (generation.current === g) actionFlight.current = false;
    }
  }

  async function copyLink(url: string) {
    if (actionFlight.current) return;
    const g = generation.current;
    setCopied(false);
    setManualUrl(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
      if (current(g)) setCopied(true);
    } catch {
      if (current(g)) setManualUrl(url);
    }
  }

  if (!status || status.status === "unavailable") {
    return !status ? <div className="mt-4 rounded-2xl bg-muted p-3 text-sm text-muted-foreground" role="status">{t.loading}</div> : null;
  }

  const problemText = problem === "auth" ? t.auth
    : problem === "status" ? t.statusError
      : problem === "create" ? t.createError
        : problem === "revoke" ? t.revokeError
          : problem === "not_configured" ? t.notConfigured
            : problem === "uncertainCreate" ? t.uncertainCreate
              : problem === "uncertainRevoke" ? t.uncertainRevoke : null;

  if (status.status === "error") {
    return (
      <section className="mt-4 rounded-2xl bg-muted p-4 text-sm" aria-label={t.shareTitle}>
        <p role="alert">{problemText ?? t.statusError}</p>
        {problem === "auth" ? (
          <Button asChild size="sm" variant="outline" className="mt-3 rounded-xl">
            <Link to="/auth" search={{ redirect: `/story/${storyId}` }}>{t.signIn}</Link>
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="mt-3 rounded-xl" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</Button>
        )}
      </section>
    );
  }

  return (
    <section className="mt-4 rounded-2xl bg-muted p-4 text-sm" aria-label={status.status === "shared" ? t.sharedTitle : t.shareTitle}>
      {status.status === "not_shared" ? (
        <>
          <h2 className="font-semibold">{t.shareTitle}</h2>
          <p className="mt-1 text-muted-foreground">{t.shareBody}</p>
          {problemText && <p className="mt-3" role="alert">{problemText}</p>}
          {problem === "auth" && (
            <Button asChild size="sm" variant="outline" className="mt-3 rounded-xl">
              <Link to="/auth" search={{ redirect: `/story/${storyId}` }}>{t.signIn}</Link>
            </Button>
          )}
          <Button size="sm" className="mt-3 rounded-xl" disabled={action !== null || problem === "auth"} onClick={share}>
            {action === "create" ? t.creating : t.share}
          </Button>
        </>
      ) : (
        <>
          <h2 className="font-semibold">{t.sharedTitle}</h2>
          <p className="mt-1 text-muted-foreground">
            {status.url ? t.sharedBody : status.linkProblem === "origin_unavailable" ? t.unavailableOrigin : t.unavailableLink}
          </p>
          {problemText && <p className="mt-3" role="alert">{problemText}</p>}
          {problem === "auth" && (
            <Button asChild size="sm" variant="outline" className="mt-3 rounded-xl">
              <Link to="/auth" search={{ redirect: `/story/${storyId}` }}>{t.signIn}</Link>
            </Button>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {status.url && (
              <Button size="sm" variant="outline" className="rounded-xl" disabled={action !== null} onClick={() => copyLink(status.url!)}>
                {t.copy}
              </Button>
            )}
            <Button size="sm" variant="outline" className="rounded-xl" disabled={action !== null} onClick={() => { setProblem(null); setConfirming(true); }}>
              {t.stop}
            </Button>
          </div>
          <p className="mt-2 text-muted-foreground" role="status" aria-live="polite">{copied ? t.copied : ""}</p>
          {manualUrl && (
            <label className="mt-3 block">
              <span className="mb-1 block" role="alert">{t.manual}</span>
              <input
                className="min-h-11 w-full rounded-xl border bg-background px-3 py-2 font-mono text-xs"
                value={manualUrl}
                readOnly
                aria-label={t.copy}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
              />
            </label>
          )}
        </>
      )}

      <AlertDialog open={confirming} onOpenChange={(open) => { if (!action) { setConfirming(open); setProblem(null); } }}>
        <AlertDialogContent onEscapeKeyDown={(e) => action && e.preventDefault()} lang={language}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block">{t.confirmBody}</span>
              <span className="mt-2 block">{t.confirmWarning}</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {problemText && <p role="alert" className="rounded-xl bg-muted p-3 text-sm">{problemText}</p>}
          {problem === "auth" && (
            <Button asChild variant="outline" className="min-h-11 rounded-xl">
              <Link to="/auth" search={{ redirect: `/story/${storyId}` }}>{t.signIn}</Link>
            </Button>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={action !== null} className="min-h-11 rounded-xl">{t.cancel}</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11 rounded-xl" disabled={action !== null} onClick={stopSharing}>
              {action === "revoke" ? t.revoking : problem === "revoke" ? t.retry : t.stop}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
