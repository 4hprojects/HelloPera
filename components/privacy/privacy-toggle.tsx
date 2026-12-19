'use client';

import { useRouter } from 'next/navigation';
import { EyeIcon, EyeOffIcon } from '@/components/icons';
import { usePrivacy } from '@/components/privacy/privacy-provider';

/** HP-053 — show or hide money figures on this device. */
export function PrivacyToggle() {
  const { hidden, setHidden } = usePrivacy();
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        setHidden(!hidden);
        // Server-rendered figures (charts, summaries) re-render with the cookie.
        router.refresh();
      }}
      aria-pressed={hidden}
      title={
        hidden
          ? 'Show amounts on this device'
          : 'Hide amounts on this screen. This does not encrypt your data.'
      }
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:text-text"
    >
      {hidden ? <EyeOffIcon size={19} /> : <EyeIcon size={19} />}
      <span className="sr-only">{hidden ? 'Show amounts' : 'Hide amounts'}</span>
    </button>
  );
}
