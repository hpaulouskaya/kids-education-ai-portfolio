ALTER TABLE public.stories ADD COLUMN saved_at timestamptz;
COMMENT ON COLUMN public.stories.saved_at IS 'Set once when story and all pictures are uploaded; NULL = incomplete save.';

CREATE OR REPLACE FUNCTION public.stories_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Story ownership and id cannot be changed';
  END IF;
  IF OLD.saved_at IS NOT NULL AND (NEW.saved_at IS DISTINCT FROM OLD.saved_at
      OR NEW.story IS DISTINCT FROM OLD.story OR NEW.image_count IS DISTINCT FROM OLD.image_count) THEN
    RAISE EXCEPTION 'A completed story cannot be overwritten';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;