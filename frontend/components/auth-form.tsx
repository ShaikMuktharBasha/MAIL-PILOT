"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight } from "lucide-react";
import { Brand } from "./brand";
import { GoogleSignIn } from "./google-sign-in";
import { Button } from "./ui/button";
import { send, type User } from "@/lib/api";

const schema = z.object({ name: z.string(), email: z.string(), password: z.string() });
const titles: Record<string, string> = {
  login: "Welcome back", register: "Create your workspace", "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
};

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

  return <main className="auth-page">
    <Link href="/"><Brand /></Link>
    <div className="auth-card">
      <h1>{titles[mode]}</h1>
      <p>{registerMode ? "Set up your personal email and outreach workspace." : recover ? "We’ll send a reset link if the address has a password." : "Sign in to your MailPilot workspace."}</p>
      <form onSubmit={handleSubmit(async (values) => {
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
            router.replace(registerMode ? "/workspace/onboarding" : "/workspace");
          }
        } catch (error) {
          setFeedback({ error: (error as Error).message });
        }
      })}>
        {registerMode && <label>Full name<input autoComplete="name" required {...register("name")} /></label>}
        {!reset && <label>Email address<input type="email" autoComplete="email" required {...register("email")} /></label>}
        {!recover && <label>Password<input type="password" autoComplete={registerMode || reset ? "new-password" : "current-password"} minLength={registerMode || reset ? 12 : 1} required {...register("password")} /></label>}
        {registerMode && <small>Use at least 12 characters.</small>}
        {feedback.error && <p className="feedback error" role="alert">{feedback.error}</p>}
        {feedback.success && <p className="feedback" role="status">{feedback.success}</p>}
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Please wait…" : titles[mode]} <ArrowRight size={16} /></Button>
      </form>
      {mode === "login" && <Link href="/forgot-password">Forgot password?</Link>}
      {(mode === "login" || registerMode) && <GoogleSignIn onSignedIn={(user) => {
        client.clear();
        client.setQueryData(["user"], user);
        router.replace(user.profile.onboarded ? "/workspace" : "/workspace/onboarding");
      }} />}
      {mode === "login" ? <p>New to MailPilot? <Link href="/register">Create an account</Link></p> : <Link href="/login">Back to sign in</Link>}
    </div>
  </main>;
}
