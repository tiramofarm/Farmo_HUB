/**
 * Single Source of Truth for the official FARMO HUB Founder account.
 * Strictly locked to the verified Google account tiramofarm@gmail.com (or VITE_SUPER_ADMIN_EMAIL).
 */
const ENV_FOUNDER_EMAIL =
  typeof import.meta !== 'undefined' &&
  typeof import.meta.env?.VITE_SUPER_ADMIN_EMAIL === 'string' &&
  import.meta.env.VITE_SUPER_ADMIN_EMAIL.trim().length > 0
    ? import.meta.env.VITE_SUPER_ADMIN_EMAIL.trim().toLowerCase()
    : 'tiramofarm@gmail.com';

export const FOUNDER_EMAIL = ENV_FOUNDER_EMAIL;
export const PRIMARY_FOUNDER_TENANT_ID = 'tiramo-farm';

export function isFounderUser(
  user?: { email?: string | null; emailVerified?: boolean | null } | null
): boolean {
  if (!user?.email) return false;
  return (
    user.email.trim().toLowerCase() === FOUNDER_EMAIL &&
    user.emailVerified === true
  );
}

