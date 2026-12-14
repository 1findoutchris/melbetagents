"use client";

import { useRef, useState, type FormEvent } from "react";
import { fmt, type Dictionary } from "@/i18n";
import { IconAlert, IconCheck } from "./Icons";

type Lookup =
  | { status: "verified"; username: string; displayName: string | null; country: string | null }
  | { status: "revoked"; username: string }
  | { status: "notFound"; username: string };

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "result"; result: Lookup }
  | { kind: "error"; error: keyof Dictionary["verify"]["errors"] };

const USERNAME = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

function clean(value: string) {
  return value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
}

function countryName(code: string | null, locale: string) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function VerifyForm({ t, locale }: { t: Dictionary["verify"]; locale: string }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const resultRef = useRef<HTMLDivElement>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (state.kind === "loading") return;
    const username = clean(value);
    if (!USERNAME.test(username)) {
      setState({ kind: "error", error: "invalid" });
      return;
    }
    setState({ kind: "loading" });
    let next: State;
    try {
      const response = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const body = await response.json();
      if (body.ok) next = { kind: "result", result: body };
      else next = { kind: "error", error: body.error in t.errors ? body.error : "unavailable" };
    } catch {
      next = { kind: "error", error: "network" };
    }
    setState(next);
    requestAnimationFrame(() => resultRef.current?.focus());
  }

  const invalid = state.kind === "error" && state.error === "invalid";

  return (
    <div className="verify">
      <form className="form-card verify__form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="verify-username">
            {t.label}
          </label>
          <div className="verify__row">
            <input
              id="verify-username"
              className="input"
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={200}
              placeholder={t.placeholder}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (state.kind !== "loading") setState({ kind: "idle" });
              }}
              aria-invalid={invalid || undefined}
              aria-describedby="verify-hint"
              required
            />
            <button type="submit" className="btn btn--primary" disabled={state.kind === "loading"}>
              {state.kind === "loading" ? t.checking : t.submit}
            </button>
          </div>
          <p id="verify-hint" className="field__hint">
            {t.hint}
          </p>
        </div>
      </form>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="verify__output">
        {state.kind === "error" && (
          <div className="alert" role="alert">
            <IconAlert size={20} />
            <span>{t.errors[state.error]}</span>
          </div>
        )}
        {state.kind === "result" && <Result t={t} result={state.result} locale={locale} />}
      </div>
    </div>
  );
}

function Result({ t, result, locale }: { t: Dictionary["verify"]; result: Lookup; locale: string }) {
  const handle = `@${result.username}`;
  if (result.status === "verified") {
    const country = countryName(result.country, locale);
    return (
      <div className="verify-result verify-result--ok">
        <div className="verify-result__icon">
          <IconCheck size={30} strokeWidth={2.6} />
        </div>
        <div>
          <p className="verify-result__title">{t.verifiedTitle}</p>
          <p className="verify-result__body">{fmt(t.verifiedBody, { username: handle })}</p>
          {(result.displayName || country) && (
            <dl className="verify-result__meta">
              {result.displayName && (
                <div>
                  <dt>{t.verifiedName}</dt>
                  <dd>{result.displayName}</dd>
                </div>
              )}
              {country && (
                <div>
                  <dt>{t.verifiedCountry}</dt>
                  <dd>{country}</dd>
                </div>
              )}
            </dl>
          )}
          <p className="verify-result__tip">{t.verifiedTip}</p>
        </div>
      </div>
    );
  }
  const revoked = result.status === "revoked";
  return (
    <div className="verify-result verify-result--bad">
      <div className="verify-result__icon">
        <IconAlert size={30} strokeWidth={2.4} />
      </div>
      <div>
        <p className="verify-result__title">{revoked ? t.revokedTitle : t.notAgentTitle}</p>
        <p className="verify-result__body">{fmt(revoked ? t.revokedBody : t.notAgentBody, { username: handle })}</p>
        <p className="verify-result__tip">{t.reportTip}</p>
      </div>
    </div>
  );
}
