import { Link } from '@tanstack/react-router';
import type { ComponentPropsWithRef } from 'react';

/** Astryx hands a link its `href`; the router's Link wants `to`, so client side navigation keeps working. */
export function RouterLink({ href = '/', ...rest }: ComponentPropsWithRef<'a'>) {
  return <Link to={href} {...rest} />;
}
