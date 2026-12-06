-- Apply after the core relational schema.
CREATE TABLE auth_session (
    token_digest BYTEA       PRIMARY KEY CHECK (octet_length(token_digest) = 32),
    user_id      BIGINT      NOT NULL REFERENCES app_user (user_id) ON DELETE CASCADE,
    expires_at   TIMESTAMPTZ NOT NULL
);

CREATE INDEX auth_session_user_idx ON auth_session (user_id);
