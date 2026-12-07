REVOKE ALL ON public.stories FROM anon, PUBLIC;
REVOKE ALL ON public.story_shares FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.stories_guard_update() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.story_shares_guard_update() FROM anon, PUBLIC;