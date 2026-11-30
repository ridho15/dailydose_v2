'use client';

import {
  BookOpenCheck,
  CalendarClock,
  CalendarDays,
  HandCoins,
  House,
  ListChecks,
  Menu,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { menuStaf } from '@/lib/frontend-pages';
import { iconForPage } from '../lib/page-icons';
import { isInstructorOnlySession } from '@/lib/session-audience';
import { useSessionContext } from '../session-context';
import { useCustomerBadges } from './customer/use-customer-badges';
import { useJumlahTeman } from './customer/use-jumlah-teman';
import { useBahasa } from '../lib/bahasa';
import { isCustomerTabActive } from './customer/customer-navigation';

/** Tab staf di ponsel: empat menu utama peran, sisanya di tombol Menu. */
const MAX_STAFF_TABS = 4;

export interface MobileBottomNavigationProps {
  customerOnly: boolean;
  approved?: boolean;
  onOpenMenu?(): void;
  queueCounts?: Record<string, number>;
}

export function MobileBottomNavigation({
  customerOnly,
  approved = true,
  onOpenMenu,
  queueCounts = {},
}: MobileBottomNavigationProps) {
  const pathname = usePathname();
  const customerBadges = useCustomerBadges();
  const jumlahTeman = useJumlahTeman();
  const { t } = useBahasa();
  const context = useSessionContext();

  if (customerOnly) {
    // Empat tab besar untuk member (banyak yang lebih senior): label 14 px, tinggi 72 px.
    const tabs = [
      {
        href: '/account',
        label: 'Beranda',
        icon: House,
        badge: customerBadges.upcomingBookingsCount,
        dot: customerBadges.verificationActionRequired,
      },
      { href: '/classes', label: 'Jadwal', icon: CalendarDays, badge: 0, dot: false },
      {
        href: '/account/packages',
        label: 'Paket Saya',
        icon: ListChecks,
        badge: customerBadges.actionableOrdersCount,
        dot: false,
      },
      { href: '/account/teman', label: 'Teman', icon: Users, badge: jumlahTeman, dot: false },
    ];

    return (
      <nav
        aria-label={t('Navigasi Bawah Mobile')}
        className="fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-dd-line/80 bg-white/95 backdrop-blur-xl shadow-[0_-4px_20px_rgba(0,0,0,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 items-stretch h-[72px] max-w-lg mx-auto px-1">
          {tabs.map((tab) => {
            const active = isCustomerTabActive(pathname, tab.href);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center h-full py-1 px-1 text-sm font-semibold transition-colors motion-reduce:transition-none select-none ${
                  active ? 'text-dd-forest' : 'text-dd-muted hover:text-dd-forest hover:bg-dd-surface-muted/50'
                }`}
              >
                <span
                  className={`absolute top-0 inset-x-4 h-[3px] rounded-full ${active ? 'bg-dd-forest' : 'bg-transparent'}`}
                  aria-hidden="true"
                />
                <span className="relative shrink-0 mb-1">
                  <Icon className={`size-6 ${active ? 'stroke-[2.2]' : 'stroke-[1.8]'}`} aria-hidden="true" />
                  {tab.badge > 0 ? (
                    <span
                      className={`absolute -top-2 -right-3 grid min-h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-bold leading-none text-white ${
                        tab.href === '/account' ? 'bg-dd-forest' : 'bg-dd-brass'
                      }`}
                    >
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  ) : tab.dot ? (
                    <span
                      className="absolute -top-0.5 -right-1 size-2.5 rounded-full bg-dd-brass ring-2 ring-white"
                      aria-label={t('Perlu tindakan')}
                    />
                  ) : null}
                </span>
                <span className="truncate max-w-full text-center leading-none">{t(tab.label)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  // Navigasi Bawah Instruktur: sama dengan menu samping. QR ada di atas beranda, akun di menu profil.
  if (isInstructorOnlySession(context?.session)) {
    const instructorTabs = [
      { href: '/workspace', label: 'Hari Ini', icon: House },
      { href: '/workspace/classes', label: 'Jadwal Saya', icon: CalendarDays },
      { href: '/workspace/availability', label: 'Ketersediaan', icon: CalendarClock },
      { href: '/workspace/payroll', label: 'Payroll', icon: HandCoins },
    ];

    const isTabActive = (href: string) => {
      if (href === '/workspace') {
        return pathname === '/workspace';
      }
      return pathname === href || pathname.startsWith(`${href}/`);
    };

    return (
      <nav
        aria-label={t('Navigasi Bawah Instruktur')}
        className="fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-dd-line/80 bg-white/95 backdrop-blur-xl shadow-[0_-4px_20px_rgba(0,0,0,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 items-stretch h-[68px] max-w-lg mx-auto px-1">
          {instructorTabs.map((tab) => {
            const active = isTabActive(tab.href);
            const href = tab.href;
            const Icon = tab.icon;

            return (
              <Link
                key={tab.href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center h-full py-1 px-0.5 text-sm font-semibold transition-colors motion-reduce:transition-none select-none ${
                  active
                    ? 'text-ed-green'
                    : 'text-dd-muted hover:text-ed-green hover:bg-dd-surface-muted/50'
                }`}
              >
                {/* Indikator garis atas 3 px saat aktif */}
                <span
                  className={`absolute top-0 inset-x-2 h-[3px] rounded-full transition-colors ${
                    active ? 'bg-ed-green' : 'bg-transparent'
                  }`}
                  aria-hidden="true"
                />
                <div className="relative shrink-0 mb-1">
                  <Icon
                    className={`size-5 transition-transform ${active ? 'scale-105 stroke-[2.2]' : 'stroke-[1.8]'}`}
                    aria-hidden="true"
                  />
                </div>
                <span className="truncate max-w-full tracking-tight text-center leading-none text-[12px]">
                  {t(tab.label)}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  // Staf: empat menu utama perannya (sama dengan sidebar), sisanya lewat tombol Menu.
  const menu = context?.session ? menuStaf(context.session) : null;
  const staffTabs = (menu?.utama ?? []).slice(0, MAX_STAFF_TABS).map((item) => ({
    href: item.href,
    label: item.label,
    icon: iconForPage(item.href),
    badgeColor: 'bg-dd-danger',
    badge: item.href === '/workspace' ? (queueCounts.tindakan ?? 0) : 0,
  }));
  return (
    <nav
      aria-label={t('Navigasi Bawah Workspace')}
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-dd-line/80 bg-white/95 backdrop-blur-xl shadow-[0_-4px_20px_rgba(0,0,0,0.06)] pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-1.5 px-2"
    >
      <div
        className="grid items-center justify-around gap-1 max-w-lg mx-auto"
        style={{ gridTemplateColumns: `repeat(${staffTabs.length + 1}, minmax(0, 1fr))` }}
      >
        {staffTabs.map((tab) => {
          const active =
            pathname === tab.href ||
            (tab.href !== '/workspace' && pathname.startsWith(`${tab.href}/`));
          const Icon = tab.icon;

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center min-h-[48px] py-1 px-1 rounded-dd-md text-[13px] font-semibold transition-all select-none focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-dd-forest-dark ${
                active
                  ? 'text-dd-forest font-bold bg-dd-forest/8'
                  : 'text-dd-muted hover:text-dd-forest hover:bg-dd-surface-muted/60'
              }`}
            >
              <div className="relative shrink-0 mb-0.5">
                <Icon
                  className={`size-5 transition-transform ${active ? 'scale-110 stroke-[2.2]' : 'stroke-[1.8]'}`}
                  aria-hidden="true"
                />
                {tab.badge > 0 ? (
                  <span
                    aria-label={t('{jumlah} antrean', { jumlah: tab.badge })}
                    className={`absolute -top-1.5 -right-2.5 grid min-h-4 min-w-4 place-items-center rounded-full px-1 text-[13px] font-bold text-white leading-none shadow-xs ${tab.badgeColor}`}
                  >
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                ) : null}
              </div>
              <span className="truncate max-w-[64px] tracking-tight">{t(tab.label)}</span>
              {active && (
                <span className="w-4 h-0.5 mt-0.5 rounded-full bg-dd-forest" aria-hidden="true" />
              )}
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={t('Buka semua menu navigasi')}
          className="flex flex-col items-center justify-center min-h-[48px] py-1 px-1 rounded-dd-md text-[13px] font-semibold text-dd-muted hover:text-dd-forest hover:bg-dd-surface-muted/60 transition-all select-none focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-dd-forest-dark"
        >
          <div className="relative shrink-0 mb-0.5">
            <Menu className="size-5 stroke-[1.8]" aria-hidden="true" />
          </div>
          <span className="truncate max-w-[64px] tracking-tight">{t('Menu')}</span>
        </button>
      </div>
    </nav>
  );
}
