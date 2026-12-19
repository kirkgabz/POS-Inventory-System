import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { info, toast } from '../lib/alerts';
import { canPromptInstall, isInstalled, isIos, onInstallChange, promptInstall } from '../lib/pwa';
import { STORE_NAME } from '../lib/format';

/** How to install when the browser has no install dialog to show. */
function installHelp() {
  const ua = navigator.userAgent;
  if (isIos())
    return `On iPhone or iPad, open this page in <b>Safari</b>, tap <b>Share</b> <span style="font-size:1.1em">⎋</span> at the bottom, then <b>Add to Home Screen</b>.`;
  if (/android/i.test(ua))
    return `Tap the browser menu <b>⋮</b> (top right), then <b>Install app</b> or <b>Add to Home screen</b>.`;
  if (/firefox/i.test(ua)) return `Firefox can't install web apps on computers. Open this page in <b>Chrome</b> or <b>Edge</b>, then click <b>Install</b> again.`;
  return `Click the <b>install icon</b> at the right end of the address bar, or open the browser menu <b>⋮</b> → <b>Cast, save and share</b> → <b>Install page as app</b>.`;
}

/**
 * "Install app" button: uses the browser's own install dialog where it can,
 * otherwise shows the steps for this phone or browser. Hidden once installed.
 */
export default function InstallButton({ className = 'btn btn-ghost btn-sm', label = 'Install app', iconOnly = false }: { className?: string; label?: string; iconOnly?: boolean }) {
  const [, rerender] = useState(0);
  useEffect(() => onInstallChange(() => rerender((n) => n + 1)), []);
  if (isInstalled()) return null;

  const install = async () => {
    if (canPromptInstall()) {
      const res = await promptInstall();
      if (res === 'accepted') toast(`${STORE_NAME} installed`);
      return;
    }
    info(`Install ${STORE_NAME}`, `${installHelp()}<br/><br/><small>It opens like a normal app, in its own window, and still works in the browser too.</small>`);
  };

  return (
    <button type="button" className={className} onClick={install} title={label} aria-label={label}>
      <Download size={iconOnly ? 17 : 15} />
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}
