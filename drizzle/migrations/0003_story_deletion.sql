CREATE TABLE public.deleted_stories (
  story_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX deleted_stories_owner_idx ON public.deleted_stories (owner_id, completed_at);
GRANT SELECT ON public.deleted_stories TO authenticated;
GRANT ALL ON public.deleted_stories TO service_role;
ALTER TABLE public.deleted_stories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own tombstones" ON public.deleted_stories FOR SELECT TO authenticated USING (owner_id = auth.uid());

-- Physical deletion only through finish_story_deletion().
REVOKE DELETE ON public.stories FROM authenticated;

CREATE OR REPLACE FUNCTION public.stories_reject_tombstoned()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = NEW.id) THEN
    RAISE EXCEPTION 'This story was deleted and cannot be saved again' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stories_reject_tombstoned() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER stories_reject_tombstoned BEFORE INSERT ON public.stories
FOR EACH ROW EXECUTE FUNCTION public.stories_reject_tombstoned();

CREATE OR REPLACE FUNCTION public.stories_guard_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Story ownership and id cannot be changed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id = OLD.id) THEN
    RAISE EXCEPTION 'This story is being deleted' USING ERRCODE = '42501';
  END IF;
  IF OLD.saved_at IS NOT NULL AND (NEW.saved_at IS DISTINCT FROM OLD.saved_at
      OR NEW.story IS DISTINCT FROM OLD.story OR NEW.image_count IS DISTINCT FROM OLD.image_count) THEN
    RAISE EXCEPTION 'A completed story cannot be overwritten';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.stories_guard_update() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_write_story_folder(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.owns_story_folder(_name)
     AND NOT EXISTS (SELECT 1 FROM public.deleted_stories d WHERE d.story_id::text = (storage.foldername(_name))[2]);
$$;
REVOKE ALL ON FUNCTION public.can_write_story_folder(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_story_folder(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.owns_deleted_story_folder(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL
     AND (storage.foldername(_name))[1] = auth.uid()::text
     AND EXISTS (SELECT 1 FROM public.deleted_stories d
                 WHERE d.story_id::text = (storage.foldername(_name))[2] AND d.owner_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.owns_deleted_story_folder(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_deleted_story_folder(text) TO authenticated;

DROP POLICY "Owners read own story images" ON storage.objects;
DROP POLICY "Owners upload own story images" ON storage.objects;
DROP POLICY "Owners replace own story images" ON storage.objects;
DROP POLICY "Owners delete own story images" ON storage.objects;
CREATE POLICY "Owners read own story images" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'story-images' AND (public.owns_story_folder(name) OR public.owns_deleted_story_folder(name)));
CREATE POLICY "Owners upload own story images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'story-images' AND public.can_write_story_folder(name));
CREATE POLICY "Owners replace own story images" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'story-images' AND public.can_write_story_folder(name))
  WITH CHECK (bucket_id = 'story-images' AND public.can_write_story_folder(name));
CREATE POLICY "Owners delete own story images" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'story-images' AND (public.owns_story_folder(name) OR public.owns_deleted_story_folder(name)));

-- Step 1: durable marker. Returns 'pending' | 'already_pending' | 'already_deleted' | 'not_found'.
CREATE OR REPLACE FUNCTION public.begin_story_deletion(_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); t public.deleted_stories%ROWTYPE;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.deleted_stories WHERE story_id = _id AND owner_id = uid;
  IF FOUND THEN RETURN CASE WHEN t.completed_at IS NULL THEN 'already_pending' ELSE 'already_deleted' END; END IF;
  PERFORM 1 FROM public.stories s WHERE s.id = _id AND s.owner_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  INSERT INTO public.deleted_stories (story_id, owner_id) VALUES (_id, uid);
  RETURN 'pending';
END $$;
REVOKE ALL ON FUNCTION public.begin_story_deletion(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_story_deletion(uuid) TO authenticated;

-- Step 2: verified finish. Returns 'deleted' | 'already_deleted' | 'pictures_remain' | 'not_found'.
CREATE OR REPLACE FUNCTION public.finish_story_deletion(_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE uid uuid := auth.uid(); t public.deleted_stories%ROWTYPE; n int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.deleted_stories WHERE story_id = _id AND owner_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT count(*) INTO n FROM storage.objects o
   WHERE o.bucket_id = 'story-images' AND o.name LIKE uid::text || '/' || _id::text || '/%';
  IF n > 0 THEN RETURN 'pictures_remain'; END IF;
  DELETE FROM public.stories s WHERE s.id = _id AND s.owner_id = uid;
  IF EXISTS (SELECT 1 FROM public.stories s WHERE s.id = _id) THEN
    RAISE EXCEPTION 'Story row still present';
  END IF;
  IF t.completed_at IS NOT NULL THEN RETURN 'already_deleted'; END IF;
  UPDATE public.deleted_stories SET completed_at = now() WHERE story_id = _id;
  RETURN 'deleted';
END $$;
REVOKE ALL ON FUNCTION public.finish_story_deletion(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_story_deletion(uuid) TO authenticated;

-- Caller's deleted stories that still have picture files (real count, not RLS-filtered).
CREATE OR REPLACE FUNCTION public.list_orphaned_deletions()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.story_id FROM public.deleted_stories d
   WHERE auth.uid() IS NOT NULL AND d.owner_id = auth.uid() AND d.completed_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'story-images'
                 AND o.name LIKE auth.uid()::text || '/' || d.story_id::text || '/%');
$$;
REVOKE ALL ON FUNCTION public.list_orphaned_deletions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_orphaned_deletions() TO authenticated;