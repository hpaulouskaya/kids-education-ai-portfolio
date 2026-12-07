CREATE TABLE public.stories (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL DEFAULT '',
  language text NOT NULL,
  child_age integer NOT NULL,
  story_type text NOT NULL DEFAULT 'social',
  story jsonb NOT NULL,
  image_count integer NOT NULL DEFAULT 0,
  approved_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stories_owner_idx ON public.stories(owner_id, approved_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stories TO authenticated;
GRANT ALL ON public.stories TO service_role;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners read own stories" ON public.stories FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "Owners insert own stories" ON public.stories FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Owners update own stories" ON public.stories FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Owners delete own stories" ON public.stories FOR DELETE TO authenticated USING (owner_id = auth.uid());

CREATE OR REPLACE FUNCTION public.stories_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Story ownership and id cannot be changed';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER stories_guard_update BEFORE UPDATE ON public.stories
FOR EACH ROW EXECUTE FUNCTION public.stories_guard_update();

CREATE TABLE public.story_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  token_hash text NOT NULL UNIQUE,
  token_ciphertext text,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX story_shares_one_active ON public.story_shares(story_id) WHERE revoked_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.story_shares TO authenticated;
GRANT ALL ON public.story_shares TO service_role;
ALTER TABLE public.story_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners read own shares" ON public.story_shares FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "Owners create shares for own stories" ON public.story_shares FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND EXISTS (SELECT 1 FROM public.stories s WHERE s.id = story_id AND s.owner_id = auth.uid()));
CREATE POLICY "Owners update own shares" ON public.story_shares FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Owners delete own shares" ON public.story_shares FOR DELETE TO authenticated USING (owner_id = auth.uid());

CREATE OR REPLACE FUNCTION public.story_shares_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.story_id IS DISTINCT FROM OLD.story_id
     OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only revoked_at can be changed on a share';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'A revoked share cannot be reactivated';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER story_shares_guard_update BEFORE UPDATE ON public.story_shares
FOR EACH ROW EXECUTE FUNCTION public.story_shares_guard_update();

CREATE OR REPLACE FUNCTION public.owns_story_folder(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (storage.foldername(_name))[1] = auth.uid()::text
     AND EXISTS (SELECT 1 FROM public.stories s
                 WHERE s.id::text = (storage.foldername(_name))[2] AND s.owner_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.owns_story_folder(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_story_folder(text) TO authenticated;

CREATE POLICY "Owners read own story images" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'story-images' AND public.owns_story_folder(name));
CREATE POLICY "Owners upload own story images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'story-images' AND public.owns_story_folder(name));
CREATE POLICY "Owners replace own story images" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'story-images' AND public.owns_story_folder(name))
  WITH CHECK (bucket_id = 'story-images' AND public.owns_story_folder(name));
CREATE POLICY "Owners delete own story images" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'story-images' AND public.owns_story_folder(name));