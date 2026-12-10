"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { api, send, type User } from "@/lib/api";

type GoogleConfig =
  | { enabled: false }
  | { enabled: true; client_id: string; nonce: string };

type GoogleIdentity = {
  initialize(config: {
    client_id: string;
    nonce: string;
    ux_mode: "popup";
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(element: HTMLElement, options: {
    theme: "outline";
    size: "large";
    text: "continue_with";
    width: number;
  }): void;
};

export function GoogleSignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
  const [config, setConfig] = useState<GoogleConfig>();
  const [scriptReady, setScriptReady] = useState(false);
  const [error, setError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const button = useRef<HTMLDivElement>(null);
  const onSignedInRef = useRef(onSignedIn);

  useEffect(() => {
    onSignedInRef.current = onSignedIn;
  }, [onSignedIn]);

  useEffect(() => {
    const controller = new AbortController();
    api<GoogleConfig>("/auth/google/config", { signal: controller.signal }).then(setConfig).catch(() => {
      if (!controller.signal.aborted) setError("Google sign-in is temporarily unavailable.");
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!scriptReady || !config?.enabled || !button.current) return;
    const google = (window as Window & { google?: { accounts: { id: GoogleIdentity } } }).google?.accounts.id;
    const element = button.current;
    if (!google) {
      setError("Google sign-in could not load. Reload the page to try again.");
      return;
    }
    let active = true;
    google.initialize({
      client_id: config.client_id,
      nonce: config.nonce,
      ux_mode: "popup",
      callback: async ({ credential }) => {
        if (!active) return;
        setError("");
        setSigningIn(true);
        try {
          const user = await send<User>("/auth/google/credential", { credential });
          if (active) onSignedInRef.current(user);
        } catch (error) {
          if (active) setError((error as Error).message);
        } finally {
          if (active) setSigningIn(false);
        }
      },
    });
    google.renderButton(element, {
      theme: "outline",
      size: "large",
      text: "continue_with",
      width: Math.min(element.clientWidth, 400),
    });
    return () => {
      active = false;
      element.replaceChildren();
    };
  }, [config, scriptReady]);

  return <>
    {config?.enabled && <>
      <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => setError("Google sign-in could not load. Reload the page to try again.")} />
      <div ref={button} />
    </>}
    {signingIn && <small role="status">Signing in with Google…</small>}
    {error && <p className="feedback error" role="alert">{error}</p>}
  </>;
}
