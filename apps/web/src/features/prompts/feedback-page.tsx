"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, MessageSquareHeart, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { Button } from "@myhoodora/ui/button";
import { cn } from "@myhoodora/ui/utils";
import type { Prompt, PromptAnswer } from "@myhoodora/api-contract/prompts";
import { ProblemState } from "@/components/shared/connection-states";
import { fieldInputClass } from "@/components/shared/field";
import { EmptyState } from "@/components/shared/states";
import { useAuth } from "@/context/AuthContext";
import { ApiError, errorMessage } from "@/lib/api/client";
import { answerPrompt, getPrompt, promptShown } from "@/lib/api/prompts";
import { ROUTES } from "@/lib/routes";

const STAR_WORDS = ["Very poor", "Poor", "Okay", "Good", "Excellent"];
const back = (
  <Link href={ROUTES.newsFeed} className="inline-flex h-10 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted">
    Back to your feed
  </Link>
);

/** `/feedback/<id>`: where a "We'd love your feedback" notification goes. The app has its own screen for it. */
export function FeedbackPage({ id }: { id: string }) {
  const { user } = useAuth();
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [problem, setProblem] = useState<ApiError | Error | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!user) return;
    setProblem(null);
    getPrompt(user, id).then(
      (p) => {
        setPrompt(p);
        promptShown(user, id);
      },
      (err: Error) => setProblem(err),
    );
  }, [user, id]);
  useEffect(load, [load]);

  if (thanks) return <EmptyState icon={CheckCircle2} title="Thank you" description={thanks} action={back} />;
  if (problem) {
    const status = problem instanceof ApiError ? problem.status : 0;
    if (status === 409) return <EmptyState icon={CheckCircle2} title="You've already answered this" description="Thank you. Your answer is with the team." action={back} />;
    if (status === 404 || status === 400) return <EmptyState icon={MessageSquareHeart} title="This question has closed" description="Thanks for coming to answer it. There'll be others." action={back} />;
    return <ProblemState title="Couldn't load the question" message={errorMessage(problem)} kind={null} onRetry={load} />;
  }
  if (!prompt) return <div className="h-64 animate-pulse rounded-2xl bg-muted" aria-label="Loading" />;
  return (
    <AnswerForm
      p={prompt}
      onSend={async (answer) => {
        if (user) setThanks((await answerPrompt(user, id, answer)).thanks);
      }}
    />
  );
}

function AnswerForm({ p, onSend }: { p: Prompt; onSend: (a: PromptAnswer) => Promise<void> }) {
  const [value, setValue] = useState<number>();
  const [optionId, setOptionId] = useState<string>();
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const chosen = p.kind === "open" || (p.kind === "poll" ? optionId !== undefined : value !== undefined);
  const commentNeeded = p.kind === "open" || p.commentMode === "required";
  const showComment = p.kind === "open" || (p.commentMode !== "off" && chosen);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await onSend({ ...(value !== undefined && { value }), ...(optionId && { optionId }), ...(comment.trim() && showComment && { comment: comment.trim() }), ...(p.contextKey && { contextKey: p.contextKey }), ...(p.subjectId && { subjectId: p.subjectId }) });
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  };
  const pick = (on: boolean) => cn("rounded-xl border-2 font-semibold transition-colors", on ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted");

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-8">
      <header className="text-center">
        {p.emoji && (
          <span className="text-4xl" aria-hidden>
            {p.emoji}
          </span>
        )}
        <h1 className="mt-2 text-xl font-bold text-balance">{p.question}</h1>
        {p.detail && <p className="mt-1 text-muted-foreground">{p.detail}</p>}
      </header>

      <div className="mx-auto mt-6 max-w-md space-y-5">
        {p.kind === "stars" && (
          <div role="radiogroup" aria-label={p.question} className="text-center">
            <div className="flex justify-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${STAR_WORDS[n - 1]}`} onClick={() => setValue(n)} className="rounded-full p-2 hover:bg-muted">
                  <Star className={cn("size-8", value && n <= value ? "fill-[#f5b301] text-[#f5b301]" : "text-muted-foreground")} strokeWidth={1.6} aria-hidden />
                </button>
              ))}
            </div>
            <p className="mt-1 h-5 text-sm font-semibold text-muted-foreground">{value ? STAR_WORDS[value - 1] : ""}</p>
          </div>
        )}
        {p.kind === "thumbs" && (
          <div role="radiogroup" aria-label={p.question} className="grid grid-cols-2 gap-3">
            {(
              [
                [1, ThumbsUp, "Yes"],
                [0, ThumbsDown, "Not really"],
              ] as const
            ).map(([v, Icon, label]) => (
              <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => setValue(v)} className={cn("flex flex-col items-center gap-2 py-5", pick(value === v))}>
                <Icon className="size-6" aria-hidden /> {label}
              </button>
            ))}
          </div>
        )}
        {p.kind === "nps" && (
          <div>
            <div role="radiogroup" aria-label={p.question} className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
              {Array.from({ length: 11 }, (_, n) => (
                <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => setValue(n)} className={cn("h-11 tabular-nums", pick(value === n))}>
                  {n}
                </button>
              ))}
            </div>
            <p className="mt-2 flex justify-between text-xs text-muted-foreground">
              <span>0: not likely</span>
              <span>10: very likely</span>
            </p>
          </div>
        )}
        {p.kind === "poll" && (
          <div role="radiogroup" aria-label={p.question} className="space-y-2">
            {p.options.map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={optionId === o.id} onClick={() => setOptionId(o.id)} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left", pick(optionId === o.id))}>
                {o.emoji && <span aria-hidden>{o.emoji}</span>}
                {o.label}
              </button>
            ))}
          </div>
        )}
        {showComment && (
          <label className="block space-y-1.5">
            <span className="text-sm font-semibold">{p.commentLabel || (p.kind === "open" ? "Your answer" : commentNeeded ? "Tell us a little more" : "Tell us more (optional)")}</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={4} maxLength={1000} className={fieldInputClass} />
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button className="w-full" disabled={!chosen || (commentNeeded && !comment.trim())} loading={sending} onClick={() => void send()}>
          Send
        </Button>
      </div>
    </section>
  );
}
