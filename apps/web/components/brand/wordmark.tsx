/**
 * Dhiyora wordmark. The official logo is not ready yet, so the name is shown as text.
 * Replace the contents of this component when the owner supplies the logo.
 */
export function Wordmark({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const text = size === 'lg' ? 'text-4xl' : 'text-2xl';
  return <span className={`${text} font-bold tracking-tight text-brand-indigo`}>Dhiyora</span>;
}
