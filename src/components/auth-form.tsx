"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { inviteUser, signUp } from "@/app/actions";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Kind = "signin" | "signup" | "forgot" | "reset" | "invite";

const headings: Record<Kind, [string, string]> = {
  signin: ["Sign in", "Welcome back to Finance."],
  signup: ["Create your account", "Complete your invitation to join Finance."],
  forgot: ["Forgot your password?", "We'll send you a link to reset it."],
  reset: ["Reset your password", "Choose a new password for your account."],
  invite: ["Invite a user", "Send an invitation to join Finance."],
};

export function AuthForm({ kind, token = "", invalid = false }: { kind: Kind; token?: string; invalid?: boolean }) {
  const router = useRouter();
  const [signupState, signupAction, signupPending] = useActionState(signUp, {});
  const [inviteState, inviteAction, invitePending] = useActionState(inviteUser, {});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const state = kind === "signup" ? signupState : inviteState;
  const isAction = kind === "signup" || kind === "invite";
  const disabled = pending || signupPending || invitePending;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    if (kind === "reset" && password !== form.get("confirmation")) {
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    try {
      if (kind === "signin") {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) setError(result.error.status === 401
          ? "Invalid email or password."
          : "Unable to sign in. Please try again.");
        else {
          router.push("/");
          router.refresh();
        }
      } else if (kind === "forgot") {
        const result = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
        if (result.error) setError("Unable to request a reset. Please try again.");
        else setMessage("If an account exists for that email, a reset link has been sent.");
      } else if (kind === "reset") {
        const result = await authClient.resetPassword({ token, newPassword: password });
        if (result.error) setError(result.error.status === 400
          ? "This reset link is invalid or expired, or the password is not valid."
          : "Unable to reset your password. Please try again.");
        else setMessage("Your password has been reset. You can now sign in.");
      }
    } catch (err) {
      console.error("Authentication request failed:", err);
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-2xl">{headings[kind][0]}</CardTitle>
        <CardDescription>{headings[kind][1]}</CardDescription>
      </CardHeader>
      <CardContent>
        {(invalid || ((kind === "signup" || kind === "reset") && !token)) ? (
          <p role="alert" className="text-sm text-destructive">This link is invalid or has expired. Request a new one.</p>
        ) : (
          <form action={isAction ? (kind === "signup" ? signupAction : inviteAction) : undefined} onSubmit={isAction ? undefined : submit} className="space-y-4">
            {kind === "signup" && <>
              <input type="hidden" name="token" value={token} />
              <div className="space-y-2"><Label htmlFor="name">Name</Label><Input id="name" name="name" autoComplete="name" maxLength={100} required /></div>
            </>}
            {(kind === "signin" || kind === "forgot" || kind === "invite") &&
              <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="email" maxLength={254} required /></div>}
            {(kind === "signin" || kind === "signup" || kind === "reset") &&
              <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete={kind === "signin" ? "current-password" : "new-password"} minLength={kind === "signin" ? undefined : 12} maxLength={128} required />{kind !== "signin" && <p className="text-xs text-muted-foreground">Use at least 12 characters.</p>}</div>}
            {(kind === "signup" || kind === "reset") &&
              <div className="space-y-2"><Label htmlFor="confirmation">Confirm password</Label><Input id="confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>}
            {(error || (isAction && state.error)) && <p role="alert" className="text-sm text-destructive">{error || state.error}</p>}
            {(message || (isAction && state.success)) && <p role="status" className="text-sm">{message || state.success}</p>}
            <Button className="w-full" disabled={disabled} type="submit">{disabled ? "Please wait..." : headings[kind][0]}</Button>
          </form>
        )}
        <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
          {kind === "signin" ? <><Link className="underline" href="/forgot-password">Forgot password?</Link><span>Signup is by invitation.</span></> : <Link className="underline" href={kind === "invite" ? "/" : "/sign-in"}>{kind === "invite" ? "Back to Finance" : "Back to sign in"}</Link>}
        </div>
      </CardContent>
    </Card>
  );
}
