import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarCheck,
  Compass,
  History,
  LogOut,
  User,
  Wallet,
} from 'lucide-react';
import { ParkViewLogo } from './ParkViewLogo';
import { ThemeToggle } from './ThemeToggle';
import { useParkViewStore } from '../../store/useParkViewStore';

const DRIVER_NAV = [
  { to: '/driver', label: 'Discover', icon: Compass, end: true },
  { to: '/driver/monthly', label: 'Monthly', icon: CalendarCheck, end: false },
  { to: '/driver/history', label: 'Trips', icon: History, end: false },
  { to: '/driver/wallet', label: 'Wallet', icon: Wallet, end: false },
  { to: '/driver/notifications', label: 'Alerts', icon: Bell, end: false },
  { to: '/driver/profile', label: 'Profile', icon: User, end: false },
];

interface DriverShellProps {
  children: React.ReactNode;
  hideBottomNav?: boolean;
}

/**
 * Responsive shell: thumb-reachable BottomNav on mobile, clean sidebar rail on desktop.
 */
export const DriverShell: React.FC<DriverShellProps> = ({
  children,
  hideBottomNav = false,
}) => {
  const navigate = useNavigate();
  const userName = useParkViewStore((s) => s.userName);
  const activeBooking = useParkViewStore((s) => s.activeBooking);
  const notifications = useParkViewStore((s) => s.notifications);
  const logout = useParkViewStore((s) => s.logout);

  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <div className="min-h-screen bg-[#F7FAF8] text-slate-900 dark:bg-[#090F0C] dark:text-white lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-emerald-900/10 lg:bg-white lg:px-4 lg:py-6 dark:lg:border-emerald-500/20 dark:lg:bg-[#0D1611]">
        <div>
          <div className="flex items-center justify-between px-1 pb-1">
            <ParkViewLogo size="md" />
            <ThemeToggle compact />
          </div>

          <div className="mt-3 px-1">
            <span className="inline-flex items-center rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              User
            </span>
          </div>

          <nav className="mt-5 space-y-1" aria-label="User Navigation">
            {DRIVER_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-[#F3F8F5] hover:text-emerald-900 dark:text-slate-300 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-200'
                  }`
                }
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate">{item.label}</span>
                {item.label === 'Alerts' && unreadCount > 0 && (
                  <span className="flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          {activeBooking &&
            (activeBooking.phase === 'confirmed' ||
              activeBooking.phase === 'holding' ||
              activeBooking.phase === 'active') && (
              <button
                type="button"
                onClick={() => navigate(`/driver/hold/${activeBooking.id}`)}
                className="mt-5 w-full rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-left transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/40"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  {activeBooking.phase === 'active' ? 'Parked Now' : '🎟️ Active Ticket'}
                </span>
                <p className="mt-1 font-display text-sm font-bold text-[#111318] dark:text-white">
                  Bay {activeBooking.slotId}
                </p>
                <p className="truncate text-xs text-[#4B5262] dark:text-slate-400">
                  {activeBooking.locationName}
                </p>
              </button>
            )}
        </div>

        <div className="border-t border-black/8 pt-4 dark:border-white/10">
          <div className="flex items-center justify-between px-1">
            <div>
              <p className="text-xs font-semibold text-[#111318] dark:text-white">{userName}</p>
              <p className="text-[11px] text-[#717889] dark:text-slate-400">User · Kolkata</p>
            </div>
            <button
              type="button"
              onClick={() => { logout(); navigate('/login'); }}
              className="rounded-xl p-2 text-[#717889] hover:bg-[#F6F5F1] hover:text-[#111318] dark:hover:bg-slate-800 dark:hover:text-white"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className={`min-w-0 flex-1 ${hideBottomNav ? '' : 'pb-20 lg:pb-8'}`}>
        {/* Mobile Top Bar */}
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-emerald-900/10 bg-white/95 px-4 py-3 backdrop-blur-md dark:border-emerald-500/20 dark:bg-[#111B16]/95 lg:hidden">
          <ParkViewLogo size="sm" />
          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            {activeBooking &&
              (activeBooking.phase === 'confirmed' ||
                activeBooking.phase === 'holding' ||
                activeBooking.phase === 'active') && (
              <button
                type="button"
                onClick={() => navigate(`/driver/hold/${activeBooking.id}`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
              >
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-300" />
                Bay {activeBooking.slotId}
              </button>
            )}
          </div>
        </div>
        {children}
      </main>

      {/* Mobile Bottom Nav */}
      {!hideBottomNav && (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-black/8 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-emerald-500/15 dark:bg-[#111B16]/95 lg:hidden"
          aria-label="User Navigation"
        >
          <div className="mx-auto flex max-w-md items-center justify-around py-1">
            {DRIVER_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[10px] font-semibold transition-all ${
                    isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#717889]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <div className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all ${isActive ? 'bg-emerald-50 dark:bg-emerald-950/60' : ''}`}>
                      <item.icon className="h-4.5 w-4.5" />
                    </div>
                    <span className="max-w-full truncate">{item.label}</span>
                    {item.label === 'Alerts' && unreadCount > 0 && (
                      <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-0.5 text-[9px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
};
