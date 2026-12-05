import { cn } from '../lib/utils.js';

/**
 * Dhiyora wordmark. The official logo is not ready yet (owner decision), so the name is shown as
 * text. Replace the contents of this one component when the owner supplies the logo.
 */
export function Wordmark({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizes = { sm: 'text-lg', md: 'text-2xl', lg: 'text-4xl' } as const;
  return (
    <span
      data-slot="wordmark"
      className={cn('font-heading font-bold tracking-tight text-primary', sizes[size], className)}
    >
      Dhiyora
    </span>
  );
}
