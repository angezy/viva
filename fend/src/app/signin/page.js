"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from "next/image";
import { loginRequest, fetchSession } from "../lib/apiClient";
import { toast } from "../lib/notifications";
import { signInReturnPath } from "../lib/signInReturnPath";

const googleSignInMessages = {
  google_cancelled: "Google sign-in was cancelled or declined.",
  google_invalid_state: "Google sign-in expired. Please try again.",
  google_admin_not_allowed: "Administrator accounts must use the admin sign-in page.",
  google_link_required: "To connect Google to your Viva account, sign in with your Viva password. If you’ve never set a Viva password, reset it first and start Google sign-in again.",
  google_unavailable: "Google sign-in is currently unavailable.",
  google_signin_failed: "We could not sign you in with Google. Please try again.",
};

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [linkGoogle, setLinkGoogle] = useState(false);
  const [returnPath, setReturnPath] = useState(null);
  const router = useRouter();

  useEffect(() => {
    try {
      const s = localStorage.getItem('signinEmail')
      if (s) queueMicrotask(() => setEmail(s))
    } catch {}

    const query = new URLSearchParams(window.location.search);
    const googleError = query.get("error");
    queueMicrotask(() => {
      setReturnPath(signInReturnPath(query.get("next")));
      if (!googleError) return;
      setLinkGoogle(googleError === "google_link_required");
      setError(Object.hasOwn(googleSignInMessages, googleError) ? googleSignInMessages[googleError] : googleSignInMessages.google_signin_failed);
    });
  }, [])

  function handleGoogleSignIn() {
    setError('');
    const url = new URL("/api/auth/google", window.location.origin);
    if (returnPath) url.searchParams.set("next", returnPath);
    // The OAuth endpoint redirects the browser to Google.
    window.location.assign(url.href);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('')
    setLoading(true)
    try {
      await loginRequest(email, password, "user", { linkGoogle });
      try { localStorage.setItem('signinEmail', email) } catch {}
      const session = await fetchSession();
      window.dispatchEvent(new CustomEvent("weluxo:session-updated", { detail: session?.user || null }));
      toast.success('Logged in!', { description: 'Redirecting to your panel...', duration: 700 });
      const destination = returnPath || "/account";
      setTimeout(() => router.push(destination), 700);
    } catch (err) {
      setError(err.message || 'Unable to sign in')
      toast.error('Unable to sign in', { description: err.message || 'Something went wrong' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ padding: 28 }}>
      <div style={{ padding: 28 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Welcome back</h1>
        <p style={{ marginTop: 8, marginBottom: 20, color: '#475569' }}>Sign in to access your customer account</p>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading}
          style={{
            display: 'flex',
            marginInline: 'auto',
            padding: 0,
            borderRadius: 4,
            border: 0,
            background: 'transparent',
            cursor: loading ? 'default' : 'pointer',
          }}
        >
          <Image src="/google-sign-in.png" width={180} height={40} alt="Sign in with Google" unoptimized />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0', color: '#94a3b8', fontSize: 12 }}>
          <span style={{ height: 1, flex: 1, background: '#e2e8f0' }} />
          or sign in with email
          <span style={{ height: 1, flex: 1, background: '#e2e8f0' }} />
        </div>

        {error && (
          <div id="signin-error" role="alert" style={{ color: '#b91c1c', background: '#fff1f2', padding: 10, borderRadius: 8, border: '1px solid #fecaca', marginBottom: 12 }}>
            {error}
          </div>
        )}
        <form onSubmit={handleSubmit} aria-describedby={error ? 'signin-error' : undefined}>
          <div style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #e2e8f0', width: '100%' }}
                disabled={loading}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, color: '#334155' }}>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #e2e8f0', width: '100%' }}
                disabled={loading}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -4 }}>
              <Link href={returnPath ? { pathname: "/forgot-password", query: { next: returnPath } } : "/forgot-password"} style={{ color: 'var(--color-primary)', fontSize: 13, fontWeight: 700, textDecoration: 'none' }}>
                Forgot password?
              </Link>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <button
                type="submit"
                disabled={loading}
                style={{
                  background: 'var(--color-primary)',
                  color: 'white',
                  padding: '10px 16px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: loading ? 'default' : 'pointer',
                  minWidth: 120,
                }}
              >
                {loading ? 'Signing in...' : linkGoogle ? 'Connect Google and sign in' : 'Sign in'}
              </button>

              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" disabled={loading} onClick={() => {
                  if (linkGoogle) setLinkGoogle(false);
                  else { setEmail(''); setPassword(''); }
                  setError('');
                }} style={{ background: 'transparent', border: 'none', color: '#475569', cursor: 'pointer' }}>
                  {linkGoogle ? 'Use email only' : 'Clear'}
                </button>
                <button type="button" onClick={() => router.push('/signup')} style={{ background: 'transparent', border: 'none', color: 'var(--color-primary)', cursor: 'pointer' }}>
                  Create account
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
