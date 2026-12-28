-- Revoke the removed delegated admin account at the database layer as well.
UPDATE public.admin_roles
SET is_active = false,
    updated_at = now()
WHERE lower(email) = 'amine@takimia.com';
