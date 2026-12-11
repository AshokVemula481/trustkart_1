import { useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldQuestion, Package } from 'lucide-react';

interface TrustMeta {
  label: string;
  barColor: string;
  textColor: string;
  Icon: typeof ShieldCheck;
}

export function getTrustMeta(score: number): TrustMeta {
  if (score >= 80) {
    return {
      label: 'High Trust',
      barColor: 'bg-[#1B4332]',
      textColor: 'text-[#1B4332]',
      Icon: ShieldCheck,
    };
  }
  if (score >= 60) {
    return {
      label: 'Moderate Trust',
      barColor: 'bg-[#B0893E]',
      textColor: 'text-[#8C6826]',
      Icon: ShieldQuestion,
    };
  }
  return {
    label: 'Caution · Fake Activity',
    barColor: 'bg-[#9E2A2B]',
    textColor: 'text-[#9E2A2B]',
    Icon: ShieldAlert,
  };
}

interface TrustScoreDisplayProps {
  score: number;
  genuineCount: number;
  flaggedCount: number;
  variant?: 'card' | 'detail';
}

export function TrustScoreDisplay({
  score,
  genuineCount,
  flaggedCount,
  variant = 'card',
}: TrustScoreDisplayProps) {
  const { label, barColor, textColor, Icon } = getTrustMeta(score);

  if (variant === 'detail') {
    return (
      <div className="border border-[#E5DEC9] bg-[#F3EFE6]/70 rounded-xl p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#575D54] tracking-wide">
              ML Review Trust Score
            </p>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className={`font-mono tabular-nums text-3xl font-semibold ${textColor}`}>
                {score}
              </span>
              <span className="font-mono text-sm text-[#575D54]">/ 100</span>
            </div>
          </div>
          <div className={`flex items-center gap-1.5 text-xs font-semibold ${textColor} pt-1`}>
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </div>
        </div>

        <div className="mt-3.5 h-1.5 w-full bg-[#E5DEC9] rounded-full overflow-hidden">
          <div
            className={`h-full ${barColor} rounded-full transition-all duration-300`}
            style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#575D54] tabular-nums">
          <span>{genuineCount} genuine reviews verified</span>
          <span aria-hidden="true">·</span>
          <span className={flaggedCount > 0 ? 'text-[#9E2A2B] font-medium' : ''}>
            {flaggedCount} suspicious {flaggedCount === 1 ? 'review' : 'reviews'} filtered
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-3 border-t border-[#E5DEC9]/80">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={`inline-flex items-center gap-1.5 font-semibold ${textColor}`}>
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
        <span className={`font-mono tabular-nums font-semibold ${textColor}`}>
          {score}/100
        </span>
      </div>
      <div className="mt-2 h-1 w-full bg-[#E5DEC9] rounded-full overflow-hidden">
        <div
          className={`h-full ${barColor} rounded-full`}
          style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#575D54] tabular-nums">
        <span>{genuineCount} verified</span>
        <span aria-hidden="true">·</span>
        <span className={flaggedCount > 0 ? 'text-[#9E2A2B]' : ''}>
          {flaggedCount} flagged
        </span>
      </div>
    </div>
  );
}

const FOCUS_CLASSES: Record<string, string> = {
  center: 'object-center',
  left: 'object-left',
  right: 'object-right',
  top: 'object-top',
  bottom: 'object-bottom',
  zoom_left: 'object-left scale-[1.28] origin-left group-hover:scale-[1.33]',
  zoom_right: 'object-right scale-[1.28] origin-right group-hover:scale-[1.33]',
  zoom_center: 'object-center scale-[1.25] origin-center group-hover:scale-[1.30]',
  zoom_top: 'object-top scale-[1.28] origin-top group-hover:scale-[1.33]',
  zoom_bottom: 'object-bottom scale-[1.28] origin-bottom group-hover:scale-[1.33]',
  zoom_tr: 'object-right-top scale-[1.32] origin-top-right group-hover:scale-[1.37]',
  zoom_bl: 'object-left-bottom scale-[1.32] origin-bottom-left group-hover:scale-[1.37]',
  zoom_br: 'object-right-bottom scale-[1.32] origin-bottom-right group-hover:scale-[1.37]',
};

interface ProductVisualProps {
  src: string;
  alt: string;
  category: string;
  focus?: string;
  aspectClass?: string;
  className?: string;
}

export function ProductVisual({
  src,
  alt,
  category,
  focus = 'center',
  aspectClass = 'aspect-[4/3]',
  className = '',
}: ProductVisualProps) {
  const [failed, setFailed] = useState(false);
  const focusClass = FOCUS_CLASSES[focus] || 'object-center group-hover:scale-[1.03]';
  const hoverZoom = focusClass.includes('group-hover:') ? '' : 'group-hover:scale-[1.03]';

  return (
    <div
      className={`relative overflow-hidden bg-[#F3EFE6] ${aspectClass} ${className}`}
    >
      {!failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${focusClass} ${hoverZoom} transition-transform duration-300 ease-out`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#F3EFE6] to-[#E5DEC9]/70">
          <Package className="w-7 h-7 text-[#1B4332]/60 mb-2" aria-hidden="true" />
          <p className="text-xs font-medium text-[#575D54] capitalize">{category}</p>
          <p className="text-sm font-serif text-[#181A17] mt-1 line-clamp-2">{alt}</p>
        </div>
      )}
    </div>
  );
}
