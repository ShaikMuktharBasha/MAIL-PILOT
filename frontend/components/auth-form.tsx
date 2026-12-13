"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, CalendarClock, ClipboardList, Inbox } from "lucide-react";
import { Brand } from "./brand";
import { GoogleSignIn } from "./google-sign-in";
import { Button } from "./ui/button";
import { send, type User } from "@/lib/api";
import styles from "./auth-form.module.css";

const schema = z.object({ name: z.string(), email: z.string(), password: z.string() });
const titles: Record<string, string> = {
  login: "Welcome back", register: "Create your workspace", "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
};
const descriptions: Record<string, string> = {
  login: "Sign in to manage your inbox and outreach.",
  register: "Set up your personal email and outreach workspace.",
  "forgot-password": "Enter your email address to request a reset link.",
  "reset-password": "Use at least 12 characters for your new password.",
};
const workspaceTools = [
  { icon: Inbox, title: "Inbox", detail: "Keep recruiter conversations together" },
  { icon: ClipboardList, title: "Outreach review", detail: "Check each draft before sending" },
  { icon: CalendarClock, title: "Follow-ups", detail: "Plan your next message" },
];

export function AuthForm({ mode }: { mode: string }) {
  const registerMode = mode === "register";
  const reset = mode === "reset-password";
  const recover = mode === "forgot-password";
  const router = useRouter();
  const client = useQueryClient();
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("google") === "unconfigured") {
      setFeedback({ error: "Google sign-in needs OAuth credentials on the server. You can sign in with your email address." });
    }
  }, []);
  const { register, handleSubmit, formState: { isSubmitting } } = useForm({
    resolver: zodResolver(schema), defaultValues: { name: "", email: "", password: "" },
  });
  const submit = handleSubmit(async (values) => {
    setFeedback({});
    try {
      if (recover) {
        await send("/auth/recover", { email: values.email });
        setFeedback({ success: "If the account exists, check its inbox for a reset link." });
      } else if (reset) {
        const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
        await send("/auth/reset", { token, password: values.password });
        router.replace("/login");
      } else {
        const user = await send<User>("/auth/" + mode, values);
        client.clear();
        client.setQueryData(["user"], user);
        router.replace(registerMode ? "/workspace/onboarding" : "/workspace/email");
      }
    } catch (error) {
      setFeedback({ error: (error as Error).message });
    }
  });

  return <main className={styles.page}>
    <header className={styles.header}><Link href="/" aria-label="MailPilot home"><Brand /></Link></header>
    <div className={styles.layout}>
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.intro}><h1 id="auth-title">{titles[mode]}</h1><p>{descriptions[mode]}</p></div>
        <form onSubmit={submit}>
          {registerMode && <label>Full name<input autoComplete="name" required {...register("name")} /></label>}
          {!reset && <label>Email address<input type="email" autoComplete="email" required {...register("email")} /></label>}
          {!recover && <label>Password<input type="password" autoComplete={registerMode || reset ? "new-password" : "current-password"} minLength={registerMode || reset ? 12 : 1} required {...register("password")} /></label>}
          {registerMode && <small>Use at least 12 characters.</small>}
          {feedback.error && <p className="feedback error" role="alert">{feedback.error}</p>}
          {feedback.success && <p className="feedback" role="status">{feedback.success}</p>}
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Please wait…" : mode === "login" ? "Sign in" : titles[mode]} <ArrowRight size={16} aria-hidden="true" /></Button>
        </form>
        {mode === "login" && <Link href="/forgot-password">Forgot password?</Link>}
        {(mode === "login" || registerMode) && <div className={styles.google}><GoogleSignIn onSignedIn={(user) => {
          client.clear();
          client.setQueryData(["user"], user);
          router.replace(registerMode && !user.profile.onboarded ? "/workspace/onboarding" : "/workspace/email");
        }} /></div>}
        <div className={styles.accountLink}>{mode === "login" ? <p>New to MailPilot? <Link href="/register">Create an account</Link></p> : <Link href="/login">{registerMode ? "Already have an account? Sign in" : "Back to sign in"}</Link>}</div>
      </section>
      <aside className={styles.panel} aria-labelledby="auth-preview">
        <h2 id="auth-preview">Your outreach <em>workspace.</em></h2>
        <ul>{workspaceTools.map(({ icon: Icon, title, detail }) => (
          <li key={title}>
            <span className={styles.panelIcon}><Icon size={19} aria-hidden="true" /></span>
            <div><strong>{title}</strong><p>{detail}</p></div>
          </li>
        ))}</ul>
      </aside>
    </div>
  </main>;
}
