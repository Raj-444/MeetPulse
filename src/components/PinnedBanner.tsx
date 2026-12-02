import { ExternalLink, Megaphone, X } from 'lucide-react';
import type { PinnedBannerData } from '../types/database';
import { sanitizeHttpsUrl } from '../utils/urlValidation';

interface PinnedBannerProps {
  banner: PinnedBannerData;
  onDismiss: () => void;
}

export default function PinnedBanner({ banner, onDismiss }: PinnedBannerProps) {
  if (!banner.text.trim()) return null;

  const safeCtaUrl = sanitizeHttpsUrl(banner.cta_url);

  return (
    <div
      className="animate-slide-in-banner absolute left-3 bottom-3 sm:left-4 sm:bottom-4 z-20 max-w-[calc(100%-1.5rem)] sm:max-w-sm rounded-2xl bg-[#1e2024]/90 backdrop-blur-md border border-emerald-500/40 p-3.5 shadow-2xl"
      role="region"
      aria-label="Pinned announcement"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-[#10b981]/15 text-[#10b981] flex items-center justify-center shrink-0 mt-0.5">
          <Megaphone className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs sm:text-sm text-[#f8fafc] leading-snug font-medium pr-4">
            {banner.text}
          </p>

          {banner.cta_label && safeCtaUrl && (
            <a
              href={safeCtaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#10b981] hover:bg-emerald-400 text-[#052e16] font-semibold text-xs px-3 py-1.5 transition-colors"
            >
              <span>{banner.cta_label}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss announcement"
          className="text-[#94a3b8] hover:text-[#f8fafc] p-1 rounded-lg hover:bg-white/5 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
