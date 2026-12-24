"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { btn, cx } from "./ui";

export type FormState = { error?: string; ok?: string } | null;
type Action = (prev: FormState, data: FormData) => Promise<FormState>;

/** A form wired to a server action that shows its error / success message. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  messagePosition = "top",
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  messagePosition?: "top" | "bottom";
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  const msg = state?.error ? (
    <p role="alert" className="rounded-lg border border-[#F3C9A6] bg-[#FDF0E7] px-3.5 py-2.5 text-sm text-warn-ink">
      {state.error}
    </p>
  ) : state?.ok ? (
    <p role="status" className="rounded-lg border border-[#BFDDD5] bg-brand-soft px-3.5 py-2.5 text-sm text-[#0B5A4D]">
      {state.ok}
    </p>
  ) : null;
  return (
    <form ref={ref} action={formAction} className={className}>
      {messagePosition === "top" && msg}
      {children}
      {messagePosition === "bottom" && msg}
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  className,
  pendingText,
  name,
  value,
}: {
  children: ReactNode;
  variant?: "primary" | "dark" | "outline" | "ghost" | "danger" | "soft";
  size?: "sm" | "md" | "lg";
  className?: string;
  pendingText?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={btn(variant, size, className)}>
      {pending ? (pendingText ?? "Working…") : children}
    </button>
  );
}

/** Submit button that asks the user to confirm first. */
export function ConfirmButton({
  children,
  message,
  variant = "danger",
  size = "sm",
  className,
  formAction,
}: {
  children: ReactNode;
  message: string;
  variant?: "primary" | "dark" | "outline" | "ghost" | "danger" | "soft";
  size?: "sm" | "md" | "lg";
  className?: string;
  formAction?: (fd: FormData) => void | Promise<void>;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      formAction={formAction}
      disabled={pending}
      className={btn(variant, size, className)}
      onClick={(e) => {
        if (!confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

export function LinkLikeSubmit({ children, className, danger }: { children: ReactNode; className?: string; danger?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={cx("font-semibold hover:underline disabled:opacity-50", danger ? "text-danger" : "text-[var(--accent)]", className)}
    >
      {children}
    </button>
  );
}
