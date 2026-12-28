export function getAdminJwtSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret === 'your-secret-key-change-in-production') {
    throw new Error('Admin session signing is not configured');
  }
  return secret;
}
