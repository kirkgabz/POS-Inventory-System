import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Link2, Loader2, Lock, Mail, Store, User, UserRound, Users, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, isSupabaseConfigured, rememberMe, supabase } from '../lib/supabase';
import { failure, info, success } from '../lib/alerts';
import { BRAND, STORE_NAME } from '../lib/format';
import { LogoMark } from '../components/Logo';
import StoreIntro from '../components/StoreIntro';
import InstallButton from '../components/InstallButton';
import { checkInvite, inviteReasonText, parseInvite, type InviteCheck } from '../lib/invites';
import './signin.css';

type Mode = 'signin' | 'signup';
const INTRO_KEY = 'jen-intro-seen';
const urlInvite = () => {
  try {
    return new URLSearchParams(window.location.search).get('invite') ?? '';
  } catch {
    return '';
  }
};

/** Play the intro once per browser session (never for reduced-motion users; `?intro` forces it). */
function shouldPlayIntro() {
  try {
    if (new URLSearchParams(window.location.search).has('intro')) return true;
    if (urlInvite()) return false; // opened an invitation link → straight to the form
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return sessionStorage.getItem(INTRO_KEY) !== '1';
  } catch {
    return true;
  }
}

export default function AuthPage() {
  const { signIn, signUp } = useAuth();
  const [intro, setIntro] = useState(shouldPlayIntro);
  const [mode, setMode] = useState<Mode>(() => (urlInvite() ? 'signup' : 'signin'));
  const [role, setRole] = useState<'staff' | 'admin'>('staff');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [invite, setInvite] = useState(urlInvite);
  const [inviteCheck, setInviteCheck] = useState<{ state: 'idle' | 'checking' | 'done'; result?: InviteCheck }>({ state: 'idle' });
  const [remember, setRemember] = useState(rememberMe.get());
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  // Check the invitation as it is pasted / typed (debounced)
  useEffect(() => {
    const code = parseInvite(invite);
    if (code.length < 8) return setInviteCheck({ state: 'idle' });
    setInviteCheck({ state: 'checking' });
    const t = setTimeout(async () => {
      const result = await checkInvite(code);
      setInviteCheck({ state: 'done', result });
      if (result.valid) {
        if (result.email) setEmail(result.email);
        if (result.invited_name) setFullName((n) => n || result.invited_name!);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [invite]);

  const inviteOk = inviteCheck.state === 'done' && !!inviteCheck.result?.valid;

  const endIntro = () => {
    try {
      sessionStorage.setItem(INTRO_KEY, '1');
    } catch {
      /* ignore */
    }
    setIntro(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      failure('Supabase is not configured', 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        rememberMe.set(remember);
        await signIn(email.trim(), password);
        success('Welcome back!', undefined, 1200);
      } else {
        if (role === 'staff' && !inviteOk) throw new Error('Paste the invitation link from your store owner first.');
        if (password.length < 8) throw new Error('Use at least 8 characters for your password.');
        const { needsConfirmation } = await signUp({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          role,
          adminCode,
          inviteCode: parseInvite(invite),
        });
        try {
          window.history.replaceState(null, '', window.location.pathname);
        } catch {
          /* ignore */
        }
        if (needsConfirmation) {
          // only when "Confirm email" is still on in Supabase
          await info('Check your email', `We sent a confirmation link to <b>${email}</b>. Open it, then sign in.`);
          setMode('signin');
        } else {
          success('Account created', role === 'staff' ? 'Welcome to the team!' : 'Your store is ready.');
        }
      }
    } catch (err) {
      failure(mode === 'signin' ? 'Sign in failed' : 'Sign up failed', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {intro && <StoreIntro onDone={endIntro} />}

      <div className={`signin ${intro ? 'waiting' : 'enter'}`}>
        {/* soft pastel aurora — same palette as the intro */}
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
              <span className="signin-tag">Point of sale · Inventory</span>
            </div>
          </header>

          {forgot ? (
            <ForgotPassword
              initialEmail={email}
              onBack={(addr) => {
                setForgot(false);
                setMode('signin');
                if (addr) setEmail(addr);
              }}
            />
          ) : (
          <form className="signin-card" onSubmit={submit} noValidate={false}>
            <div className="signin-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'on' : ''} onClick={() => setMode('signin')}>
                Sign in
              </button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>
                Create account
              </button>
              <i className={mode === 'signup' ? 'right' : ''} />
            </div>

            <div className="signin-head" key={mode}>
              <h1>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h1>
              <p>
                {mode === 'signin'
                  ? 'Sign in to open the register.'
                  : role === 'staff'
                    ? 'New staff join with an invitation link from the store owner.'
                    : 'Set up the store as its owner.'}
              </p>
            </div>

            {mode === 'signup' && (
              <>
                <div className="signin-roles">
                  <button type="button" className={role === 'staff' ? 'on' : ''} onClick={() => setRole('staff')}>
                    <UserRound size={18} />
                    <strong>Staff</strong>
                    <span>Invitation link</span>
                  </button>
                  <button type="button" className={role === 'admin' ? 'on' : ''} onClick={() => setRole('admin')}>
                    <Store size={18} />
                    <strong>Store owner</strong>
                    <span>Owner key</span>
                  </button>
                </div>

                {role === 'staff' && (
                  <label className="sf">
                    <span>Invitation link</span>
                    <div className={`sf-box ${inviteOk ? 'ok' : inviteCheck.state === 'done' ? 'bad' : ''}`}>
                      <Link2 size={17} />
                      <input
                        required
                        value={invite}
                        onChange={(e) => setInvite(e.target.value)}
                        onPaste={(e) => {
                          e.preventDefault();
                          setInvite(parseInvite(e.clipboardData.getData('text')));
                        }}
                        placeholder="Paste the link your store owner sent you"
                        className="mono"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <span className="sf-status">
                        {inviteCheck.state === 'checking' && <Loader2 size={17} className="spin" />}
                        {inviteOk && <CheckCircle2 size={18} />}
                        {inviteCheck.state === 'done' && !inviteOk && <XCircle size={18} />}
                      </span>
                    </div>
                    {inviteOk ? (
                      <small className="sf-good">
                        Valid invitation{inviteCheck.result?.owner ? ` from ${inviteCheck.result.owner}` : ''}
                        {inviteCheck.result?.email ? ` · for ${inviteCheck.result.email}` : ''}
                      </small>
                    ) : inviteCheck.state === 'done' ? (
                      <small className="sf-bad">{inviteReasonText[inviteCheck.result?.reason ?? 'not_found']}</small>
                    ) : (
                      <small>Don't have one? Ask the store owner to send you an invitation link.</small>
                    )}
                  </label>
                )}

                <label className="sf">
                  <span>Full name</span>
                  <div className="sf-box">
                    <User size={17} />
                    <input required autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Juan Dela Cruz" />
                  </div>
                </label>
              </>
            )}

            <label className="sf">
              <span>Email</span>
              <div className="sf-box">
                <Mail size={17} />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={mode === 'signup' && role === 'staff' && inviteOk && !!inviteCheck.result?.email}
                  placeholder="you@store.com"
                />
              </div>
            </label>

            <label className="sf">
              <span>Password</span>
              <div className="sf-box">
                <Lock size={17} />
                <input
                  type={show ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signin' ? 'Your password' : 'At least 8 characters'}
                />
                <button type="button" className="sf-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            {mode === 'signup' && role === 'admin' && (
              <label className="sf">
                <span>Store owner key</span>
                <div className="sf-box">
                  <KeyRound size={17} />
                  <input value={adminCode} onChange={(e) => setAdminCode(e.target.value)} placeholder="Key set by the current store owner" className="mono" />
                </div>
                <small>Setting up a brand-new store? The very first account becomes the store owner automatically — no key needed.</small>
              </label>
            )}

            {mode === 'signin' && (
              <div className="signin-row">
                <label className="signin-check">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  <i />
                  Remember me
                </label>
                <button type="button" className="signin-link" onClick={() => setForgot(true)}>
                  Forgot password?
                </button>
              </div>
            )}

            <button className="signin-cta" disabled={busy || (mode === 'signup' && role === 'staff' && !inviteOk)}>
              {busy ? <Loader2 size={18} className="spin" /> : null}
              <span>{mode === 'signin' ? 'Sign in' : 'Create account'}</span>
              {!busy && <ArrowRight size={18} />}
            </button>

          </form>
          )}

          <footer className="signin-foot">
            <InstallButton className="signin-install" label="Install the app" />
            <span>
              © {new Date().getFullYear()} {STORE_NAME}
            </span>
          </footer>
        </main>
      </div>
    </>
  );
}

/**
 * Forgot password, Supabase only:
 *  - staff: the store owner sets a temporary password for them in Staff & Access
 *  - store owners: Supabase emails a reset link (it reaches the emails on your Supabase team)
 */
function ForgotPassword({ initialEmail, onBack }: { initialEmail: string; onBack: (email?: string) => void }) {
  const [who, setWho] = useState<'staff' | 'owner'>('staff');
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);

  const sendLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return failure('Check your email', 'Enter a valid email address.');
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
    setBusy(false);
    if (error) {
      const msg = errorMessage(error);
      return failure(
        'Could not send the link',
        /rate limit|only request this after|security purposes/i.test(msg) ? 'Too many emails were sent recently. Try again in an hour.' : msg,
      );
    }
    await success('Check your email', `If ${email.trim()} is a store owner account, a reset link is on its way. Open it on this device.`, 3200);
    onBack(email.trim());
  };

  return (
    <form className="signin-card" onSubmit={sendLink}>
      <div className="signin-head">
        <span className="otp-icon">
          <KeyRound size={22} />
        </span>
        <h1>Forgot your password?</h1>
        <p>Choose who you are.</p>
      </div>

      <div className="signin-roles">
        <button type="button" className={who === 'staff' ? 'on' : ''} onClick={() => setWho('staff')}>
          <UserRound size={18} />
          <strong>Staff</strong>
          <span>Ask the owner</span>
        </button>
        <button type="button" className={who === 'owner' ? 'on' : ''} onClick={() => setWho('owner')}>
          <Store size={18} />
          <strong>Store owner</strong>
          <span>Email link</span>
        </button>
      </div>

      {who === 'staff' ? (
        <div className="forgot-steps">
          <p>
            <Users size={16} /> Ask your <b>store owner</b> to reset it. They open <b>Staff &amp; Access</b>, tap <b>Reset password</b> next to your name and give you a
            temporary password.
          </p>
          <p>Sign in with it, and you'll be asked to choose your own new password straight away.</p>
        </div>
      ) : (
        <>
          <label className="sf">
            <span>Your email</span>
            <div className="sf-box">
              <Mail size={17} />
              <input type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@store.com" />
            </div>
            <small>We'll email you a link. Open it on this device to choose a new password. Another store owner can also reset it for you.</small>
          </label>
          <button className="signin-cta" disabled={busy}>
            {busy ? <Loader2 size={18} className="spin" /> : null}
            <span>Send reset link</span>
            {!busy && <ArrowRight size={18} />}
          </button>
        </>
      )}

      <button type="button" className="signin-link otp-resend" onClick={() => onBack()}>
        <ArrowLeft size={13} /> Back to sign in
      </button>
    </form>
  );
}
