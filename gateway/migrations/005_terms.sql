-- Which version of the terms an account accepted, and when (terms.ts). A row per version: a new
-- version is asked for again, and the earlier answers stay.
CREATE TABLE terms_accepted(
  user_id text NOT NULL,
  version text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, version)
);
