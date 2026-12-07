CREATE TYPE public.ai_quota_kind AS ENUM ('story', 'illustration');

CREATE TABLE public.ai_quota_user (
  user_id uuid NOT NULL,
  day date NOT NULL,
  kind public.ai_quota_kind NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, day, kind)
);
CREATE TABLE public.ai_quota_global (
  day date NOT NULL,
  kind public.ai_quota_kind NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (day, kind)
);

REVOKE ALL ON public.ai_quota_user, public.ai_quota_global FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ai_quota_user, public.ai_quota_global TO service_role;
ALTER TABLE public.ai_quota_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_quota_global ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.reserve_ai_quota(_user uuid, _kind text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE k public.ai_quota_kind; d date; g int; u int; ul int; gl int;
BEGIN
  IF _user IS NULL THEN RAISE EXCEPTION 'user required' USING ERRCODE = '22023'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('story', 'illustration') THEN
    RAISE EXCEPTION 'unsupported quota kind' USING ERRCODE = '22023'; END IF;
  k := _kind::public.ai_quota_kind;
  ul := CASE k WHEN 'story' THEN 5 ELSE 40 END;
  gl := CASE k WHEN 'story' THEN 15 ELSE 100 END;
  d := (now() AT TIME ZONE 'UTC')::date;
  -- Lock order is always global row, then user row.
  INSERT INTO public.ai_quota_global (day, kind) VALUES (d, k) ON CONFLICT DO NOTHING;
  SELECT q.count INTO g FROM public.ai_quota_global q WHERE q.day = d AND q.kind = k FOR UPDATE;
  INSERT INTO public.ai_quota_user (user_id, day, kind) VALUES (_user, d, k) ON CONFLICT DO NOTHING;
  SELECT q.count INTO u FROM public.ai_quota_user q WHERE q.user_id = _user AND q.day = d AND q.kind = k FOR UPDATE;
  IF u >= ul THEN RETURN 'user_limit'; END IF;
  IF g >= gl THEN RETURN 'global_limit'; END IF;
  UPDATE public.ai_quota_global q SET count = q.count + 1 WHERE q.day = d AND q.kind = k;
  UPDATE public.ai_quota_user q SET count = q.count + 1 WHERE q.user_id = _user AND q.day = d AND q.kind = k;
  RETURN 'ok';
END $function$;

REVOKE EXECUTE ON FUNCTION public.reserve_ai_quota(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_quota(uuid, text) TO service_role;