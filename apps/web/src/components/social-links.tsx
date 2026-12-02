import type { SocialLink } from "@/lib/site-settings";

export interface SocialLinksProps {
  socials: SocialLink[];
  label: string;
  newTabLabel: string;
  className?: string;
}

export function SocialLinks({ socials, label, newTabLabel, className }: SocialLinksProps) {
  if (socials.length === 0) {
    return null;
  }

  return (
    <ul className={className} aria-label={label}>
      {socials.map((social) => (
        <li key={social.key}>
          <a
            href={social.href}
            rel="noreferrer noopener"
            target="_blank"
            className="decoration-current/30 inline-flex min-h-11 items-center text-sm text-current underline underline-offset-4 transition-colors hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
          >
            {social.label}
            <span className="sr-only"> ({newTabLabel})</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
