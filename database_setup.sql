-- Wurm Online Historical Archive - Database Schema
-- Phase 0: Immutable Raw Log Preservation

-- PHILOSOPHICAL CONTEXT:
-- 1. Canonical archival records.
-- 2. Raw uploaded material is append-only and immutable.
-- 3. Interpretation systems must derive from preserved sources, never modify them.

-- Cleanup for re-execution during Phase 0 development (DISABLED TO PREVENT DATA LOSS)
-- DROP TABLE IF EXISTS raw_logs CASCADE;

-- Minimal table for raw log metadata and file pointers
CREATE TABLE raw_logs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sha256            TEXT UNIQUE NOT NULL
                    CHECK (sha256 ~ '^[0-9a-f]{64}$'), -- Canonical identifier (full-file hash)
  filename          TEXT NOT NULL
                    CHECK (char_length(filename) <= 255),

  log_type          TEXT NOT NULL DEFAULT 'trade'
                    CHECK (log_type IN ('trade', 'ptgl', 'village', 'pm', 'unknown')),

  corpus            TEXT NOT NULL
                    CHECK (corpus IN ('NFI', 'SFI', 'JACKAL', 'unknown')),
  observed_servers  TEXT[], -- Array of server strings found in file (e.g., {'Har', 'Cad', 'Jac'})

  created_at        TIMESTAMPTZ DEFAULT now(), -- Record initialization
  uploaded_at       TIMESTAMPTZ DEFAULT now(), -- Physical ingestion timestamp

  contributor_alias TEXT
                    CHECK (contributor_alias IS NULL OR char_length(contributor_alias) <= 64),
  browser_timezone  TEXT,

  storage_provider  TEXT DEFAULT 'supabase', -- Creates future mirror/migration portability
  storage_key       TEXT NOT NULL, -- Path in object storage (fragments/<sha256>.txt)

  byte_size         BIGINT CHECK (byte_size > 0 AND byte_size <= 52428800), -- Max 50MB per fragment
  compressed_size   BIGINT,
  line_count        INTEGER CHECK (line_count BETWEEN 1 AND 200000),

  period_year       SMALLINT,
  period_month      SMALLINT CHECK (period_month BETWEEN 1 AND 12),
  first_line_raw    TEXT,
  last_line_raw     TEXT,
  temporal_map      JSONB
                    CHECK (temporal_map IS NULL OR (jsonb_typeof(temporal_map) = 'object' AND octet_length(temporal_map::text) <= 65536)),
  cluster           TEXT NOT NULL
                    CHECK (cluster IN ('NFI', 'SFI', 'JACKAL')),
  detected_servers  JSONB,        -- {"Har": 120, "Xan": 40}
  source_sha256     TEXT
                    CHECK (source_sha256 IS NULL OR source_sha256 ~ '^[0-9a-f]{64}$'),

  -- QUALITY CONTROL
  verification_status TEXT DEFAULT 'pending'
                      CHECK (verification_status IN ('pending', 'verified', 'rejected')),

  CONSTRAINT raw_logs_corpus_cluster_sync CHECK (corpus = cluster),

  -- HISTORICAL SANITY CHECKS (Plausibility Filters)
  CONSTRAINT historical_plausibility CHECK (
    (corpus = 'SFI' AND (period_year BETWEEN 2009 AND EXTRACT(YEAR FROM now()) + 1 OR period_year IS NULL))
    OR
    (corpus = 'NFI' AND (period_year BETWEEN 2020 AND EXTRACT(YEAR FROM now()) + 1 OR period_year IS NULL))
    OR
    (corpus = 'JACKAL' AND (period_year BETWEEN 2025 AND EXTRACT(YEAR FROM now()) + 1 OR period_year IS NULL))
    OR
    (corpus = 'unknown' OR corpus IS NULL OR period_year IS NULL)
  )
);

-- Indexes for performance
CREATE INDEX idx_raw_logs_cluster_period ON raw_logs(cluster, period_year, period_month);
CREATE INDEX idx_raw_logs_corpus ON raw_logs(corpus);

-- Row Level Security (RLS)
ALTER TABLE raw_logs ENABLE ROW LEVEL SECURITY;

-- IMMUTABILITY POLICIES: Append-only enforcement
CREATE POLICY "Public can view archive metadata" ON raw_logs FOR SELECT USING (true);
CREATE POLICY "Public can contribute to archive" ON raw_logs FOR INSERT WITH CHECK (
  verification_status = 'pending'
  AND storage_key = 'fragments/' || sha256 || '.txt'
);

-- Explicitly deny any modifications or deletions to preserve archival integrity
CREATE POLICY "No updates allowed" ON raw_logs FOR UPDATE USING (false);
CREATE POLICY "No deletes allowed" ON raw_logs FOR DELETE USING (false);

COMMENT ON TABLE raw_logs IS 'Immutable registry of historical Wurm Online logs. Raw files are never modified after ingestion.';

-- Storage Bucket Hardening (50MB max, text/plain only)
UPDATE storage.buckets
SET
  file_size_limit = 52428800,
  allowed_mime_types = ARRAY['text/plain']
WHERE id = 'logs-archive';

-- Keep-Alive Heartbeat (1-row write target for Supabase Free Tier keep-alive)
CREATE TABLE IF NOT EXISTS public.keepalive_heartbeat (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_ping_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.keepalive_heartbeat (id, last_ping_at)
VALUES (1, now())
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.keepalive_heartbeat ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can view keepalive heartbeat"
  ON public.keepalive_heartbeat
  FOR SELECT
  USING (true);

CREATE OR REPLACE FUNCTION public.ping_keepalive()
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ts TIMESTAMPTZ;
BEGIN
  INSERT INTO public.keepalive_heartbeat (id, last_ping_at)
  VALUES (1, now())
  ON CONFLICT (id) DO UPDATE SET last_ping_at = now()
  RETURNING last_ping_at INTO ts;
  RETURN ts;
END;
$$;

REVOKE ALL ON FUNCTION public.ping_keepalive() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ping_keepalive() TO anon, authenticated;
