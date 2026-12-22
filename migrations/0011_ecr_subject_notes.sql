-- Persisted coordinator remarks / notes per Subject + School Year + Term
-- Displayed in the Consolidator view and exported into each subject sheet of the .xlsx workbook.

CREATE TABLE IF NOT EXISTS ecr_subject_notes (
  school_year TEXT NOT NULL,
  term TEXT NOT NULL,
  subject TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (school_year, term, subject)
);

CREATE INDEX IF NOT EXISTS idx_ecr_subject_notes_sy_term
  ON ecr_subject_notes(school_year, term);
