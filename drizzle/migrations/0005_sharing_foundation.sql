REVOKE ALL ON public.story_shares FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.story_shares TO service_role;

CREATE OR REPLACE FUNCTION public.share_create(_owner uuid, _story uuid, _hash text, _cipher text)
RETURNS TABLE(status text, share_id uuid, token_ciphertext text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s_saved timestamptz; r public.story_shares%ROWTYPE; cname text;
BEGIN
  IF _owner IS NULL OR _story IS NULL THEN RAISE EXCEPTION 'owner and story required' USING ERRCODE = '22023'; END IF;
  IF _hash IS NULL OR _hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid token hash' USING ERRCODE = '22023'; END IF;
  IF _cipher IS NULL OR length(_cipher) > 512 OR _cipher !~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION 'invalid ciphertext' USING ERRCODE = '22023'; END IF;
  -- Same row lock as begin_story_deletion: share creation and deletion serialise on the story row.
  SELECT st.saved_at INTO s_saved FROM public.stories st WHERE st.id = _story AND st.owner_id = _owner FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text, NULL::uuid, NULL::text; RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = _story) THEN
    RETURN QUERY SELECT 'deleted'::text, NULL::uuid, NULL::text; RETURN; END IF;
  IF s_saved IS NULL THEN RETURN QUERY SELECT 'incomplete'::text, NULL::uuid, NULL::text; RETURN; END IF;
  SELECT * INTO r FROM public.story_shares sh WHERE sh.story_id = _story AND sh.revoked_at IS NULL;
  IF FOUND THEN RETURN QUERY SELECT 'existing'::text, r.id, r.token_ciphertext; RETURN; END IF;
  BEGIN
    INSERT INTO public.story_shares (story_id, owner_id, token_hash, token_ciphertext)
    VALUES (_story, _owner, _hash, _cipher) RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME;
    IF cname IS DISTINCT FROM 'story_shares_one_active' THEN RAISE; END IF;
    SELECT * INTO r FROM public.story_shares sh WHERE sh.story_id = _story AND sh.revoked_at IS NULL;
    IF NOT FOUND THEN RAISE; END IF;
    RETURN QUERY SELECT 'existing'::text, r.id, r.token_ciphertext; RETURN;
  END;
  RETURN QUERY SELECT 'created'::text, r.id, r.token_ciphertext;
END $$;

CREATE OR REPLACE FUNCTION public.share_revoke(_owner uuid, _story uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n int;
BEGIN
  IF _owner IS NULL OR _story IS NULL THEN RAISE EXCEPTION 'owner and story required' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.stories st WHERE st.id = _story AND st.owner_id = _owner FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = _story) THEN RETURN 'deleted'; END IF;
  UPDATE public.story_shares sh SET revoked_at = now()
   WHERE sh.story_id = _story AND sh.owner_id = _owner AND sh.revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN CASE WHEN n > 0 THEN 'revoked' ELSE 'not_shared' END;
END $$;

CREATE OR REPLACE FUNCTION public.share_resolve(_hash text)
RETURNS TABLE(story_id uuid, owner_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT st.id, st.owner_id
    FROM public.story_shares sh
    JOIN public.stories st ON st.id = sh.story_id AND st.owner_id = sh.owner_id
   WHERE _hash ~ '^[0-9a-f]{64}$'
     AND sh.token_hash = _hash
     AND sh.revoked_at IS NULL
     AND st.saved_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = st.id);
$$;

REVOKE ALL ON FUNCTION public.share_create(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_revoke(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_resolve(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_create(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.share_revoke(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.share_resolve(text) TO service_role;