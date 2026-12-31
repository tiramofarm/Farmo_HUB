import { useState } from 'react';

export const OFFICIAL_LOGO_PRIMARY = '/logo.png';
export const OFFICIAL_LOGO_FALLBACK =
  '/assets/aistudio/FARMO_HUB_Mushroom_Agri-Tech_Logo._5b698c36.png';

type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface BrandLogoProps {
  size?: BrandLogoSize;
  framed?: boolean;
  pulse?: boolean;
  withWordmark?: boolean;
  subtitle?: string;
  inverted?: boolean;
  className?: string;
}

const SIZE_MAP: Record<BrandLogoSize, string> = {
  xs: 'w-8 h-8',
  sm: 'w-10 h-10',
  md: 'w-12 h-12',
  lg: 'w-16 h-16',
  xl: 'w-28 h-28',
};

export function BrandLogo({
  size = 'sm',
  framed = true,
  pulse = false,
  withWordmark = false,
  subtitle,
  inverted = false,
  className = '',
}: BrandLogoProps) {
  const [src, setSrc] = useState(OFFICIAL_LOGO_PRIMARY);

  const imgEl = (
    <img
      src={src}
      onError={() => {
        if (src !== OFFICIAL_LOGO_FALLBACK) {
          setSrc(OFFICIAL_LOGO_FALLBACK);
        }
      }}
      alt="FARMO HUB"
      referrerPolicy="no-referrer"
      className={`${SIZE_MAP[size]} ${
        framed
          ? 'rounded-2xl bg-white p-1 border border-[#E6ECE8] dark:border-[#1E3328] shadow-xs'
          : ''
      } object-contain shrink-0 select-none ${pulse ? 'animate-pulse' : ''} ${
        !withWordmark ? className : ''
      }`}
    />
  );

  if (!withWordmark) return imgEl;

  return (
    <div className={`inline-flex items-center gap-3 min-w-0 ${className}`}>
      {imgEl}
      <div className="min-w-0">
        <div
          className={`font-bold tracking-tight truncate ${
            size === 'lg' || size === 'xl' ? 'text-lg' : 'text-[15px]'
          } ${inverted ? 'text-white' : 'text-[#0B3D2C] dark:text-[#ECFDF5]'}`}
        >
          FARMO <span className="text-[#D98A36]">HUB</span>
        </div>
        {subtitle && (
          <div
            className={`text-[11px] truncate ${
              inverted ? 'text-white/65' : 'text-[#627569] dark:text-[#86A394]'
            }`}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
