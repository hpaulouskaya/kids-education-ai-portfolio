REVOKE ALL ON public.deleted_stories FROM anon, authenticated;
GRANT SELECT ON public.deleted_stories TO authenticated;