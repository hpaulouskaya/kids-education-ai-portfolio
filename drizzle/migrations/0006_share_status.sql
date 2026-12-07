CREATE OR REPLACE FUNCTION public.share_status(_owner uuid, _story uuid)
RETURNS TABLE(status text, token_ciphertext text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s_saved timestamptz; c text;
BEGIN
  IF _owner IS NULL OR _story IS NULL THEN RAISE EXCEPTION 'owner and story required' USING ERRCODE = '22023'; END IF;
  -- FOR SHARE waits for an in-flight share_create/begin_story_deletion (FOR UPDATE) on the same row,
  -- so the answer reflects committed state; it never blocks other readers.
  SELECT st.saved_at INTO s_saved FROM public.stories st WHERE st.id = _story AND st.owner_id = _owner FOR SHARE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text, NULL::text; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = _story) THEN
    RETURN QUERY SELECT 'deleted'::text, NULL::text; RETURN; END IF;
  IF s_saved IS NULL THEN RETURN QUERY SELECT 'incomplete'::text, NULL::text; RETURN; END IF;
  SELECT sh.token_ciphertext INTO c FROM public.story_shares sh
   WHERE sh.story_id = _story AND sh.owner_id = _owner AND sh.revoked_at IS NULL;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_shared'::text, NULL::text; RETURN; END IF;
  RETURN QUERY SELECT 'shared'::text, c;
END $$;

REVOKE ALL ON FUNCTION public.share_status(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_status(uuid, uuid) TO service_role;