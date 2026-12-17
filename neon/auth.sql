DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','handshake_app','handshake_api'] LOOP
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT',r);
  END IF;
 END LOOP;
END $$;
GRANT anon,authenticated TO handshake_app;
GRANT anon,authenticated,handshake_api TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (auth.jwt()->>'sub')::uuid
$$;
CREATE TABLE IF NOT EXISTS auth.users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE,
 is_anonymous boolean NOT NULL DEFAULT false, raw_user_meta_data jsonb NOT NULL DEFAULT '{}',
 instance_id uuid, aud text, role text
);
CREATE TABLE IF NOT EXISTS auth.sessions(
 digest text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
 expires timestamptz NOT NULL DEFAULT now()+interval '90 days'
);
CREATE INDEX IF NOT EXISTS sessions_user ON auth.sessions(user_id);
CREATE TABLE IF NOT EXISTS auth.codes(
 target text PRIMARY KEY, email text NOT NULL, digest text NOT NULL, link text UNIQUE,
 attempts integer NOT NULL DEFAULT 0, issued timestamptz NOT NULL DEFAULT now(),
 change_for uuid REFERENCES auth.users ON DELETE CASCADE
);
GRANT USAGE ON SCHEMA auth TO anon,authenticated,handshake_app;
GRANT USAGE ON SCHEMA extensions TO anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON auth.users TO handshake_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON auth.codes,auth.sessions TO handshake_app;
