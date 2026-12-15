ALTER TABLE reports ADD COLUMN owner_hash TEXT;
ALTER TABLE reports ADD COLUMN intentional INTEGER NOT NULL DEFAULT 0 CHECK (intentional IN (0,1));
