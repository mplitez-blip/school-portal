-- E-Class Record (ECR) cloud submission settings and data table

CREATE TABLE IF NOT EXISTS ecr_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  submission_key TEXT NOT NULL,
  submissions_open INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO ecr_config (id, submission_key, submissions_open)
VALUES (1, 'bnahs-ecr-2026-uh43', 1);

CREATE TABLE IF NOT EXISTS ecr_submissions (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT '',
  school_year TEXT NOT NULL,
  term TEXT NOT NULL,
  grade_section TEXT NOT NULL,
  track TEXT NOT NULL DEFAULT '',
  subject_type TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  teacher TEXT NOT NULL DEFAULT '',
  dept_head TEXT NOT NULL DEFAULT '',
  ecr_version TEXT NOT NULL DEFAULT '',
  exam_hps REAL,
  exam_adv_m INTEGER NOT NULL DEFAULT 0,
  exam_adv_f INTEGER NOT NULL DEFAULT 0,
  exam_adv_tot INTEGER NOT NULL DEFAULT 0,
  exam_bench_m INTEGER NOT NULL DEFAULT 0,
  exam_bench_f INTEGER NOT NULL DEFAULT 0,
  exam_bench_tot INTEGER NOT NULL DEFAULT 0,
  exam_conn_m INTEGER NOT NULL DEFAULT 0,
  exam_conn_f INTEGER NOT NULL DEFAULT 0,
  exam_conn_tot INTEGER NOT NULL DEFAULT 0,
  exam_dev_m INTEGER NOT NULL DEFAULT 0,
  exam_dev_f INTEGER NOT NULL DEFAULT 0,
  exam_dev_tot INTEGER NOT NULL DEFAULT 0,
  exam_emg_m INTEGER NOT NULL DEFAULT 0,
  exam_emg_f INTEGER NOT NULL DEFAULT 0,
  exam_emg_tot INTEGER NOT NULL DEFAULT 0,
  exam_tot_m INTEGER NOT NULL DEFAULT 0,
  exam_tot_f INTEGER NOT NULL DEFAULT 0,
  exam_tot_all INTEGER NOT NULL DEFAULT 0,
  exam_mean REAL,
  exam_mps REAL,
  exam_stdev REAL,
  grade_adv_m INTEGER NOT NULL DEFAULT 0,
  grade_adv_f INTEGER NOT NULL DEFAULT 0,
  grade_adv_tot INTEGER NOT NULL DEFAULT 0,
  grade_bench_m INTEGER NOT NULL DEFAULT 0,
  grade_bench_f INTEGER NOT NULL DEFAULT 0,
  grade_bench_tot INTEGER NOT NULL DEFAULT 0,
  grade_conn_m INTEGER NOT NULL DEFAULT 0,
  grade_conn_f INTEGER NOT NULL DEFAULT 0,
  grade_conn_tot INTEGER NOT NULL DEFAULT 0,
  grade_dev_m INTEGER NOT NULL DEFAULT 0,
  grade_dev_f INTEGER NOT NULL DEFAULT 0,
  grade_dev_tot INTEGER NOT NULL DEFAULT 0,
  grade_emg_m INTEGER NOT NULL DEFAULT 0,
  grade_emg_f INTEGER NOT NULL DEFAULT 0,
  grade_emg_tot INTEGER NOT NULL DEFAULT 0,
  grade_tot_m INTEGER NOT NULL DEFAULT 0,
  grade_tot_f INTEGER NOT NULL DEFAULT 0,
  grade_tot_all INTEGER NOT NULL DEFAULT 0,
  passed_total INTEGER NOT NULL DEFAULT 0,
  failed_total INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(school_year, term, grade_section, subject)
);

CREATE INDEX IF NOT EXISTS idx_ecr_submissions_sy_term
  ON ecr_submissions(school_year, term, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ecr_submissions_teacher
  ON ecr_submissions(teacher, school_year);
