-- A null session represents account-wide email consent. Push belongs to a single browser session.
CREATE TABLE IF NOT EXISTS auth.nudge_targets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
    session_digest text UNIQUE REFERENCES auth.sessions ON DELETE CASCADE,
    endpoint text UNIQUE,
    p256dh text,
    auth_key text,
    CHECK (num_nonnulls(session_digest, endpoint, p256dh, auth_key) IN (0, 4))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_nudge_email ON auth.nudge_targets(user_id) WHERE session_digest IS NULL;
CREATE INDEX IF NOT EXISTS nudge_recipient ON auth.nudge_targets(user_id);

CREATE TABLE IF NOT EXISTS auth.nudge_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nudge_id uuid NOT NULL REFERENCES public.nudges ON DELETE CASCADE,
    target_id uuid NOT NULL REFERENCES auth.nudge_targets ON DELETE CASCADE,
    attempts int NOT NULL DEFAULT 0,
    due_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (nudge_id, target_id)
);
CREATE INDEX IF NOT EXISTS nudge_due ON auth.nudge_jobs(due_at);
CREATE INDEX IF NOT EXISTS nudge_target ON auth.nudge_jobs(target_id);
REVOKE ALL ON auth.nudge_targets, auth.nudge_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON auth.nudge_targets TO handshake_app;
GRANT SELECT, UPDATE, DELETE ON auth.nudge_jobs TO handshake_app;

CREATE OR REPLACE FUNCTION private.enqueue_nudge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO auth.nudge_jobs(nudge_id, target_id)
    SELECT NEW.id, t.id FROM public.group_members m
    JOIN auth.nudge_targets t ON t.user_id = m.user_id
    WHERE m.id = NEW.to_member_id;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.enqueue_nudge() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enqueue_nudge ON public.nudges;
CREATE TRIGGER enqueue_nudge AFTER INSERT ON public.nudges FOR EACH ROW EXECUTE FUNCTION private.enqueue_nudge();

-- Lease a bounded batch. A crashed worker releases its jobs automatically after a minute.
CREATE OR REPLACE FUNCTION auth.claim_nudges()
RETURNS TABLE(job_id uuid, attempt int, target_id uuid, group_id uuid, email text,
              endpoint text, p256dh text, auth_key text, eligible boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH batch AS (
        SELECT j.id FROM auth.nudge_jobs j WHERE j.due_at <= now()
        ORDER BY j.due_at LIMIT 10 FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE auth.nudge_jobs j SET attempts = j.attempts + 1, due_at = now() + interval '1 minute'
        FROM batch b WHERE j.id = b.id RETURNING j.*
    )
    SELECT c.id, c.attempts, t.id, n.group_id, CASE WHEN t.endpoint IS NULL THEN u.email END,
           t.endpoint, t.p256dh, t.auth_key,
           c.attempts <= 8 AND n.created_at > now() - interval '24 hours'
           AND g.completed_at IS NULL AND g.deleted_at IS NULL
           AND sender.deleted_at IS NULL AND recipient.deleted_at IS NULL AND recipient.user_id = t.user_id
           AND (CASE WHEN t.session_digest IS NULL THEN u.email IS NOT NULL AND NOT u.is_anonymous
                     ELSE s.user_id = t.user_id AND s.expires > now() END)
           AND private.debt_between(n.group_id, n.to_member_id, n.from_member_id) > 0
    FROM claimed c JOIN auth.nudge_targets t ON t.id = c.target_id
    JOIN auth.users u ON u.id = t.user_id
    LEFT JOIN auth.sessions s ON s.digest = t.session_digest
    JOIN public.nudges n ON n.id = c.nudge_id
    JOIN public.groups g ON g.id = n.group_id
    JOIN public.group_members recipient ON recipient.id = n.to_member_id
    JOIN public.group_members sender ON sender.id = n.from_member_id;
$$;
REVOKE ALL ON FUNCTION auth.claim_nudges() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.claim_nudges() TO handshake_app;
