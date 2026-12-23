import { Text } from '@astryxdesign/core/Text';
import { useState } from 'react';
import { useBranding } from '../../branding/BrandingProvider.js';

export interface BrandMarkProps {
  /** Logo height: `small` 24px (dense headers), `medium` 32px, `large` 48px (sign in, receipts). */
  size?: 'small' | 'medium' | 'large';
}

const HEIGHT = { small: 'h-6', medium: 'h-8', large: 'h-12' } as const;
const NAME_SIZE = { small: 'sm', medium: 'base', large: 'xl' } as const;

/**
 * The business logo, or its name in type when there is no logo or it fails to load (spec 0005,
 * AC-21). Reads the branding from `StackposUiProvider`; the logo's alt text is the business name.
 */
export function BrandMark({ size = 'medium' }: BrandMarkProps) {
  const { name, logo } = useBranding();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (logo && failedUrl !== logo.url) {
    return (
      <img
        src={logo.url}
        alt={name}
        width={logo.width}
        height={logo.height}
        className={`${HEIGHT[size]} w-auto max-w-full object-contain`}
        onError={() => setFailedUrl(logo.url)}
        data-stackpos-brand-mark="logo"
      />
    );
  }
  return (
    <span data-stackpos-brand-mark="name">
      <Text weight="semibold" size={NAME_SIZE[size]}>
        {name}
      </Text>
    </span>
  );
}
