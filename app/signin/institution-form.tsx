"use client";

import { AuthenticationDetails, CognitoUser, CognitoUserPool, type CognitoUserSession, type IAuthenticationCallback } from "amazon-cognito-identity-js";
import { LockKeyhole } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import styles from "./signin.module.css";

export default function InstitutionForm({ poolId, clientId }: { poolId: string; clientId: string }) {
  const user = useRef<CognitoUser | null>(null);
  const [newPassword, setNewPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function finish(session: CognitoUserSession) {
    try {
      const response = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: session.getIdToken().getJwtToken() }),
      });
      if (!response.ok) throw Error();
      location.assign("/?mode=institution");
    } catch {
      setMessage("Institution access could not be verified. Contact your administrator if this continues.");
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    if (!password) return;
    setBusy(true);
    setMessage("");
    const recover = () => {
      setMessage("This account needs an additional sign-in step. Use the account recovery link below.");
      setBusy(false);
    };
    const callback: IAuthenticationCallback = {
      onSuccess: session => { void finish(session); },
      onFailure: () => {
        setMessage(newPassword ? "Choose a stronger password and try again." : "Sign-in failed. Check your email and password.");
        setBusy(false);
      },
      newPasswordRequired: () => { setNewPassword(true); setBusy(false); },
      mfaRequired: recover, totpRequired: recover, selectMFAType: recover, mfaSetup: recover,
    };
    if (newPassword && user.current) {
      user.current.completeNewPasswordChallenge(password, {}, callback);
      return;
    }
    const email = String(fields.get("email") ?? "").trim();
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
      clear: () => values.clear(),
    };
    try {
      const pool = new CognitoUserPool({ UserPoolId: poolId, ClientId: clientId, Storage: storage });
      user.current = new CognitoUser({ Username: email, Pool: pool, Storage: storage });
      user.current.authenticateUser(new AuthenticationDetails({ Username: email, Password: password }), callback);
    } catch {
      recover();
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} aria-label="Institution sign-in">
      <h2>Institution sign-in</h2>
      {!newPassword && <label>Email<input name="email" type="email" autoComplete="username" required /></label>}
      <label>{newPassword ? "New password" : "Password"}
        <input key={String(newPassword)} name="password" type="password" autoComplete={newPassword ? "new-password" : "current-password"} required />
      </label>
      {message && <p className={styles.error} role="alert">{message}</p>}
      <button className={styles.secondary} disabled={busy || !poolId || !clientId} type="submit">
        <LockKeyhole size={18} aria-hidden="true" />{busy ? "Signing in…" : newPassword ? "Set password and sign in" : "Sign in"}
      </button>
      <a className={styles.recovery} href="/api/auth/login">Account recovery or additional verification</a>
    </form>
  );
}
