import { useState } from 'react';
import { Check } from 'lucide-react';
import Modal from './Modal';
import { useAuth } from '../context/AuthContext';
import { errorMessage, supabase } from '../lib/supabase';
import { applyTheme, getCachedThemeId, THEMES, type Theme } from '../lib/theme';
import { failure, toast } from '../lib/alerts';

function Swatch({ theme }: { theme: Theme }) {
  const v = theme.vars;
  return (
    <span
      className="theme-swatch"
      style={{
        background: `radial-gradient(120% 90% at 0% 0%, ${v['--glow-1']}, transparent 70%),
          radial-gradient(120% 90% at 100% 100%, ${v['--glow-2']}, transparent 70%),
          linear-gradient(135deg, ${v['--bg-1']}, ${v['--bg-2']} 45%, ${v['--bg-3']})`,
      }}
    >
      <i className="theme-side" style={{ background: v['--side'] }}>
        <b style={{ background: v['--lavender'] }} />
        <b />
        <b />
      </i>
      <span className="theme-body">
        <b className="theme-card" />
        <b className="theme-cart" style={{ background: `linear-gradient(180deg, ${v['--cart-top']}, ${v['--lavender-2']})` }} />
      </span>
      <span className="theme-dots">
        <em style={{ background: v['--accent'] }} />
        <em style={{ background: v['--lime'] }} />
      </span>
    </span>
  );
}

export default function ThemePicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth();
  const [saving, setSaving] = useState(false);
  const current = profile?.theme ?? getCachedThemeId();
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked ?? current;

  const choose = async (id: string) => {
    if (saving || id === selected) return;
    const previous = selected;
    setPicked(id);
    applyTheme(id); // instant preview
    if (!profile) return;
    setSaving(true);
    const { error } = await supabase.from('profiles').update({ theme: id }).eq('id', profile.id);
    setSaving(false);
    if (error) {
      setPicked(previous);
      applyTheme(previous);
      failure('Could not save theme', errorMessage(error));
    } else {
      toast(`${THEMES.find((t) => t.id === id)?.name} theme saved`);
    }
  };

  const close = () => {
    setPicked(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      wide
      title={<>Colour <em>theme</em></>}
      subtitle="Pick the colours for your screen. Only your account changes; everyone else keeps their own theme."
    >
      <div className="theme-grid">
        {THEMES.map((t) => {
          const on = t.id === selected;
          return (
            <button
              key={t.id}
              type="button"
              className={`theme-opt ${on ? 'on' : ''}`}
              onClick={() => choose(t.id)}
              aria-pressed={on}
              disabled={saving}
            >
              <Swatch theme={t} />
              <span className="theme-name">
                {t.name}
                {on && (
                  <span className="theme-check">
                    <Check size={13} strokeWidth={3} />
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
