import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, supabase } from '../lib/supabase';
import { failure, success } from '../lib/alerts';
import { BRAND } from '../lib/format';
import { LogoMark } from '../components/Logo';
import './signin.css';

/**
 * Choose a new password. Shown after opening a reset link, or after the
 * store owner set a temporary password for this account.
 */
export default function SetPasswordPage() {
  const { profile, recovering, doneRecovering, refreshProfile, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return failure('Choose a longer password', 'Use at least 8 characters.');
    if (password !== again) return failure("Passwords don't match", 'Type the same new password in both boxes.');
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      if (profile?.must_change_password) {
        const { error: e2 } = await supabase.rpc('password_changed');
        if (e2) throw e2;
        await refreshProfile();
      }
      doneRecovering();
      success('Password saved', 'Use your new password next time you sign in.', 2000);
    } catch (err) {
      const msg = errorMessage(err);
      failure('Could not save', /same.*password|different from the old/i.test(msg) ? 'Choose a password different from your old one.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="signin enter">
      <div className="signin-bg" aria-hidden>
        <span className="signin-glow g1" />
        <span className="signin-glow g2" />
        <span className="signin-glow g3" />
      </div>
      <main className="signin-main">
        <header className="signin-brand">
          <LogoMark size={54} className="signin-logo" />
          <div>
            <div className="signin-name">
              {BRAND.first}
              <em>{BRAND.second}</em>
            </div>
            <span className="signin-tag">Account security</span>
          </div>
        </header>

        <form className="signin-card" onSubmit={save}>
          <div className="signin-head">
            <span className="otp-icon">
              <KeyRound size={22} />
            </span>
            <h1>Choose a new password</h1>
            <p>
              {recovering
                ? 'You opened a password reset link. Choose your new password to continue.'
                : 'The store owner gave you a temporary password. Choose your own now, so only you know it.'}
            </p>
          </div>

          <label className="sf">
            <span>New password</span>
            <div className="sf-box">
              <Lock size={17} />
              <input
                type={show ? 'text' : 'password'}
                required
                autoFocus
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
              <button type="button" className="sf-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          <label className="sf">
            <span>Type it again</span>
            <div className="sf-box">
              <Lock size={17} />
              <input type={show ? 'text' : 'password'} required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Same password" />
            </div>
          </label>

          <button className="signin-cta" disabled={busy || password.length < 8 || !again}>
            {busy ? <Loader2 size={18} className="spin" /> : null}
            <span>Save new password</span>
            {!busy && <ArrowRight size={18} />}
          </button>
        </form>

        <footer className="signin-foot">
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </footer>
      </main>
    </div>
  );
}
