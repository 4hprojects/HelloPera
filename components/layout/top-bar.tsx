import Link from 'next/link';
import { BellIcon, SearchIcon } from '@/components/icons';
import { TextField } from '@/components/ui/field';
import { AppLogo } from '@/components/brand/app-logo';
import { Avatar } from '@/components/ui/avatar';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { PrivacyToggle } from '@/components/privacy/privacy-toggle';
import { NavDrawer } from '@/components/navigation/nav-drawer';
import type { NavItem } from '@/lib/constants/navigation';

/**
 * Application top bar — search, notifications, account.
 *
 * The search field is a GET form onto /transactions rather than a live
 * combobox: it is the one search surface that already exists, and a box that
 * looks like it searches everything while searching one table is worse than
 * one that says what it does. Its placeholder and its label say so.
 *
 * The bell is a link to the bills list, not a notification centre —
 * notifications are Phase 08. It shows a count only when there is one.
 */
export function TopBar({
  user,
  unreadCount = 0,
  nav,
}: {
  user: { name: string | null; email: string };
  /** Drawer contents for widths below `lg`, where the sidebar is hidden. */
  nav: {
    items: NavItem[];
    user: { name: string | null; email: string; plan: string; href: string };
    footer: React.ReactNode;
  };
  /**
   * Unread notifications — PHASE-08 §20.
   *
   * Was a count of bills due or overdue. That number could not be cleared:
   * it stayed lit until the user paid something, so the badge stopped meaning
   * "there is something new here" and became permanent furniture. Unread
   * notifications are dismissible, which is what makes a badge worth looking
   * at.
   */
  unreadCount?: number;
}) {
  const displayName = user.name ?? user.email;

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
      <div className="flex h-16 items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <NavDrawer items={nav.items} user={nav.user} footer={nav.footer} />

        {/* The rail carries the wordmark on desktop; on mobile it is hidden,
            so the bar carries it instead. */}
        <Link href="/dashboard" className="inline-flex rounded lg:hidden">
          <AppLogo size="sm" />
        </Link>

        <form
          action="/transactions"
          method="get"
          className="hidden min-w-0 flex-1 sm:block"
          role="search"
        >
          {/*
            The documented exception to the floating label (see globals.css).
            A floated micro-label in a 40px pill, beside a 40px bell and a 40px
            avatar, wrecks the bar's vertical rhythm — and the label it would
            float is what the magnifier already says. So the label stays
            sr-only and the placeholder stays visible. Still rendered through
            TextField, so there remains one source of truth for field styling.
          */}
          <TextField
            id="global-search"
            name="search"
            label="Search transactions"
            labelHidden
            variant="search"
            type="search"
            autoComplete="off"
            placeholder="Search transactions…"
            showMessage={false}
            leadingIcon={<SearchIcon size={18} />}
            wrapClassName="max-w-md"
          />
        </form>

        {/* Below `sm` the bar holds menu, logo, privacy, bell and account:
            at 360px there is no room left for a usable search box, which had
            shrunk to 24px and overflowed onto the privacy button. Phones
            search from the Transactions page, one tap away in the bottom nav. */}
        <span className="flex-1 sm:hidden" aria-hidden="true" />

        {/* At phone width the bar is already search + bell + account. The
            same control sits in Settings, which is where the mobile bar's
            "More" tab lands. */}
        <div className="hidden sm:block">
          <ThemeToggle />
        </div>

        <PrivacyToggle />

        <Link
          href="/notifications"
          className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:text-text"
        >
          <BellIcon size={19} />
          <span className="sr-only">
            {unreadCount > 0 ? `Notifications: ${unreadCount} unread` : 'Notifications'}
          </span>
          {unreadCount > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-danger-text px-1 text-[0.625rem] font-bold text-white"
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
        </Link>

        <Link href="/settings" className="inline-flex shrink-0 rounded-full">
          <Avatar name={displayName} size={40} />
          <span className="sr-only">Account settings for {displayName}</span>
        </Link>
      </div>
    </header>
  );
}
