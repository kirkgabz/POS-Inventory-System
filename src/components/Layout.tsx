import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Bell,
  Clock3,
  History,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Menu,
  Package,
  Palette,
  Printer,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Store as StoreIcon,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { useMessages } from '../context/MessageContext';
import { useStore } from '../context/StoreContext';
import MessagePopups from './MessagePopups';
import { confirmAction, toast } from '../lib/alerts';
import { BRAND, initials } from '../lib/format';
import { LogoMark } from './Logo';
import NotificationCards from './NotificationCards';
import ThemePicker from './ThemePicker';
import InstallButton from './InstallButton';

export default function Layout() {
  const { profile, isAdmin, canManageProducts, signOut } = useAuth();
  const { unread } = useNotifications();
  const { unread: unreadMsgs } = useMessages();
  const [open, setOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const { stores, store, storeId, setStoreId } = useStore();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  const links = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, show: true, end: true },
    { to: '/pos', label: 'Point of Sale', icon: ScanLine, show: true },
    { to: '/products', label: 'Inventory', icon: Package, show: true },
    { to: '/sales', label: 'Sales', icon: ReceiptText, show: true },
    { to: '/dtr', label: 'Time clock', icon: Clock3, show: true },
    { to: '/messages', label: 'Messages', icon: MessageSquareText, show: true, badge: unreadMsgs },
    { to: '/stores', label: 'Stores', icon: StoreIcon, show: isAdmin },
    { to: '/activity', label: 'Inventory log', icon: History, show: isAdmin },
    { to: '/staff', label: 'Staff & Access', icon: Users, show: isAdmin },
    { to: '/payments', label: 'Payment accounts', icon: Wallet, show: isAdmin },
    { to: '/receipt', label: 'Receipt & invoice', icon: Printer, show: isAdmin },
    { to: '/notifications', label: 'Notifications', icon: Bell, show: isAdmin, badge: unread },
  ];

  const handleSignOut = async () => {
    if (await confirmAction({ title: 'Sign out?', text: 'You will need to sign in again to use the register.', confirmText: 'Sign out' })) {
      await signOut();
      toast('Signed out. See you soon!');
    }
  };

  return (
    <div className="shell">
      <button className="icon-btn mobile-menu" onClick={() => setOpen(true)} aria-label="Open menu">
        <Menu size={20} />
      </button>
      <div className={`sidebar-scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />

      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <LogoMark size={42} />
          <div>
            <div className="brand-name display">
              {BRAND.first}
              <em>{BRAND.second}</em>
            </div>
            <div className="eyebrow">Point of sale</div>
          </div>
          <button className="icon-btn sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="store-switch">
          <StoreIcon size={16} strokeWidth={1.7} />
          {stores.length > 1 ? (
            <select
              value={storeId ?? ''}
              onChange={(e) => {
                setStoreId(e.target.value);
                toast(`Now in ${stores.find((s) => s.id === e.target.value)?.name}`, 'info');
              }}
              aria-label="Store"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="store-switch-name">{store?.name}</span>
          )}
        </div>

        <nav className="nav">
          <span className="eyebrow nav-label">Workspace</span>
          {links
            .filter((l) => l.show)
            .map(({ to, label, icon: Icon, end, badge }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <Icon size={18} strokeWidth={1.6} />
                <span>{label}</span>
                {!!badge && <em className="badge pulse">{badge > 99 ? '99+' : badge}</em>}
              </NavLink>
            ))}
        </nav>

        <div className="sidebar-foot">
          <div className="me">
            <span className="avatar">{initials(profile?.full_name ?? '')}</span>
            <div className="me-text">
              <strong>{profile?.full_name}</strong>
              <span className="me-role">
                {isAdmin ? (
                  'Store owner'
                ) : canManageProducts ? (
                  <>
                    <ShieldCheck size={12} /> Authorized staff
                  </>
                ) : (
                  'Staff'
                )}
              </span>
            </div>
          </div>
          <InstallButton className="icon-btn" iconOnly label="Install app" />
          <button className="icon-btn" onClick={() => setThemeOpen(true)} title="Colour theme" aria-label="Colour theme">
            <Palette size={17} />
          </button>
          <button className="icon-btn" onClick={handleSignOut} title="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <main className="main">
        <div key={`${storeId}:${location.pathname}`} className="page-enter">
          <Outlet />
        </div>
      </main>

      {isAdmin && <NotificationCards />}
      <MessagePopups />
      <ThemePicker open={themeOpen} onClose={() => setThemeOpen(false)} />
    </div>
  );
}
