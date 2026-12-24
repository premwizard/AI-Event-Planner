-- The tables of langgraph-checkpoint-postgres 3.3, as its own ten setup steps leave them, in a
-- schema of their own. Tests compare this with the installed package.
CREATE SCHEMA assistant;

CREATE TABLE assistant.checkpoint_migrations (
    v INTEGER PRIMARY KEY
);

CREATE TABLE assistant.checkpoints (
    thread_id TEXT NOT NULL,
    checkpoint_ns TEXT NOT NULL DEFAULT '',
    checkpoint_id TEXT NOT NULL,
    parent_checkpoint_id TEXT,
    type TEXT,
    checkpoint JSONB NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}',
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);

CREATE TABLE assistant.checkpoint_blobs (
    thread_id TEXT NOT NULL,
    checkpoint_ns TEXT NOT NULL DEFAULT '',
    channel TEXT NOT NULL,
    version TEXT NOT NULL,
    type TEXT NOT NULL,
    blob BYTEA,
    PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
);

CREATE TABLE assistant.checkpoint_writes (
    thread_id TEXT NOT NULL,
    checkpoint_ns TEXT NOT NULL DEFAULT '',
    checkpoint_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    idx INTEGER NOT NULL,
    channel TEXT NOT NULL,
    type TEXT,
    blob BYTEA NOT NULL,
    task_path TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

CREATE INDEX checkpoints_thread_id_idx ON assistant.checkpoints (thread_id);
CREATE INDEX checkpoint_blobs_thread_id_idx ON assistant.checkpoint_blobs (thread_id);
CREATE INDEX checkpoint_writes_thread_id_idx ON assistant.checkpoint_writes (thread_id);

-- Tells the package that all of its steps are done.
INSERT INTO assistant.checkpoint_migrations (v) SELECT generate_series(0, 9);
