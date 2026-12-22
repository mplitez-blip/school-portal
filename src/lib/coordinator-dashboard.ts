import type { EcrSubmission } from '../shared';

export type SchoolLevel = 'JHS' | 'SHS';

export interface EnrichedSubmission extends EcrSubmission {
  level: SchoolLevel;
  gradeNum: number | null;
  gradeLabel: string;
  sectionName: string;
  passRate: number | null;
  advBenchExamTot: number;
  advBenchExamPct: number | null;
}

export interface CoordinatorFilterState {
  schoolYear: string;
  term: string;
  level: '' | SchoolLevel;
  track: string;
  subjectType: string;
  subject: string;
  gradeLabel: string;
  sectionName: string;
  search: string;
}

export interface SortState {
  key: SortKey;
  dir: 'asc' | 'desc';
}

export type SortKey =
  | 'school_year'
  | 'term'
  | 'level'
  | 'gradeNum'
  | 'sectionName'
  | 'track'
  | 'subject_type'
  | 'subject'
  | 'teacher'
  | 'dept_head'
  | 'exam_hps'
  | 'exam_tot_m'
  | 'exam_tot_f'
  | 'exam_tot_all'
  | 'exam_mean'
  | 'exam_mps'
  | 'exam_stdev'
  | 'exam_adv_m'
  | 'exam_adv_f'
  | 'exam_adv_tot'
  | 'exam_bench_m'
  | 'exam_bench_f'
  | 'exam_bench_tot'
  | 'exam_conn_m'
  | 'exam_conn_f'
  | 'exam_conn_tot'
  | 'exam_dev_m'
  | 'exam_dev_f'
  | 'exam_dev_tot'
  | 'exam_emg_m'
  | 'exam_emg_f'
  | 'exam_emg_tot'
  | 'grade_adv_m'
  | 'grade_adv_f'
  | 'grade_adv_tot'
  | 'grade_bench_m'
  | 'grade_bench_f'
  | 'grade_bench_tot'
  | 'grade_conn_m'
  | 'grade_conn_f'
  | 'grade_conn_tot'
  | 'grade_dev_m'
  | 'grade_dev_f'
  | 'grade_dev_tot'
  | 'grade_emg_m'
  | 'grade_emg_f'
  | 'grade_emg_tot'
  | 'grade_tot_m'
  | 'grade_tot_f'
  | 'grade_tot_all'
  | 'passed_total'
  | 'failed_total'
  | 'passRate'
  | 'updated_at';

export function parseGradeSection(raw: string): {
  gradeNum: number | null;
  gradeLabel: string;
  sectionName: string;
} {
  const cleaned = (raw || '').trim();
  if (!cleaned) {
    return { gradeNum: null, gradeLabel: 'Unspecified', sectionName: '—' };
  }

  // Matches "12-Machiavelli", "Grade 10 - Acacia", "G7 Narra", "11 Ruby", "10_Acacia"
  const m = cleaned.match(/^(?:grade\s*|gr\.?\s*|g\s*)?(\d{1,2})\s*[-–—_:\/\s]+\s*(.+)$/i);
  if (m) {
    const num = Number.parseInt(m[1], 10);
    const sec = m[2].trim();
    if (Number.isFinite(num) && num >= 1 && num <= 12) {
      return {
        gradeNum: num,
        gradeLabel: `Grade ${num}`,
        sectionName: sec || cleaned,
      };
    }
  }

  const leadingNum = cleaned.match(/^(?:grade\s*)?(\d{1,2})\b/i);
  if (leadingNum) {
    const num = Number.parseInt(leadingNum[1], 10);
    if (Number.isFinite(num) && num >= 1 && num <= 12) {
      return {
        gradeNum: num,
        gradeLabel: `Grade ${num}`,
        sectionName: cleaned,
      };
    }
  }

  return { gradeNum: null, gradeLabel: 'Other', sectionName: cleaned };
}

export function detectSchoolLevel(track: string, gradeNum: number | null): SchoolLevel {
  const tr = (track || '').toLowerCase();
  if (tr.includes('junior high') || tr.includes('(jhs)') || tr === 'jhs') {
    return 'JHS';
  }
  if (gradeNum !== null && gradeNum >= 7 && gradeNum <= 10) {
    return 'JHS';
  }
  return 'SHS';
}

export function enrichSubmission(row: EcrSubmission): EnrichedSubmission {
  const parsed = parseGradeSection(row.grade_section);
  const level = detectSchoolLevel(row.track, parsed.gradeNum);
  const gradedTot = Number(row.passed_total || 0) + Number(row.failed_total || 0);
  const passRate = gradedTot > 0 ? Number(row.passed_total || 0) / gradedTot : null;
  const advBenchExamTot = Number(row.exam_adv_tot || 0) + Number(row.exam_bench_tot || 0);
  const examTot = Number(row.exam_tot_all || 0);
  const advBenchExamPct = examTot > 0 ? advBenchExamTot / examTot : null;

  return {
    ...row,
    level,
    gradeNum: parsed.gradeNum,
    gradeLabel: parsed.gradeLabel,
    sectionName: parsed.sectionName,
    passRate,
    advBenchExamTot,
    advBenchExamPct,
  };
}

export function filterSubmissions(
  rows: EnrichedSubmission[],
  f: CoordinatorFilterState
): EnrichedSubmission[] {
  const q = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.schoolYear && r.school_year !== f.schoolYear) return false;
    if (f.term && r.term !== f.term) return false;
    if (f.level && r.level !== f.level) return false;
    if (f.level !== 'JHS') {
      if (f.track && r.track !== f.track) return false;
      if (f.subjectType && r.subject_type !== f.subjectType) return false;
    }
    if (f.subject && r.subject !== f.subject) return false;
    if (f.gradeLabel && r.gradeLabel !== f.gradeLabel) return false;
    if (f.sectionName && r.sectionName !== f.sectionName) return false;
    if (q) {
      const hay = `${r.grade_section} ${r.sectionName} ${r.subject} ${r.teacher} ${r.dept_head} ${r.track} ${r.subject_type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const STRING_SORT_KEYS = new Set<SortKey>([
  'school_year',
  'term',
  'level',
  'sectionName',
  'track',
  'subject_type',
  'subject',
  'teacher',
  'dept_head',
  'updated_at',
]);

export function sortSubmissions(
  rows: EnrichedSubmission[],
  sort: SortState
): EnrichedSubmission[] {
  const factor = sort.dir === 'asc' ? 1 : -1;
  const key = sort.key;
  const isStr = STRING_SORT_KEYS.has(key);

  return [...rows].sort((a, b) => {
    if (isStr) {
      const av = String(a[key] ?? '').toLowerCase();
      const bv = String(b[key] ?? '').toLowerCase();
      return av.localeCompare(bv, undefined, { numeric: true }) * factor;
    }
    const av = a[key];
    const bv = b[key];
    const aNull = av === null || av === undefined || av === '';
    const bNull = bv === null || bv === undefined || bv === '';
    if (aNull && bNull) return 0;
    if (aNull) return 1; // Always push nulls to the bottom
    if (bNull) return -1;
    return (Number(av) - Number(bv)) * factor;
  });
}

export function computeCoordinatorKpis(rows: EnrichedSubmission[]): {
  submissionsCount: number;
  uniqueSections: number;
  uniqueTeachers: number;
  examTotAll: number;
  examTotM: number;
  examTotF: number;
  avgMps: number | null;
  avgMean: number | null;
  passedTotal: number;
  failedTotal: number;
  passRate: number | null;
  advBenchExamTot: number;
  advBenchExamPct: number | null;
} {
  const secSet = new Set<string>();
  const tchrSet = new Set<string>();
  let examTotAll = 0;
  let examTotM = 0;
  let examTotF = 0;
  let mpsSum = 0;
  let mpsCnt = 0;
  let meanSum = 0;
  let meanCnt = 0;
  let passedTotal = 0;
  let failedTotal = 0;
  let advBenchExamTot = 0;

  for (const r of rows) {
    secSet.add(r.grade_section);
    if (r.teacher) tchrSet.add(r.teacher.toLowerCase());
    examTotAll += Number(r.exam_tot_all || 0);
    examTotM += Number(r.exam_tot_m || 0);
    examTotF += Number(r.exam_tot_f || 0);
    if (typeof r.exam_mps === 'number' && Number.isFinite(r.exam_mps)) {
      mpsSum += r.exam_mps;
      mpsCnt += 1;
    }
    if (typeof r.exam_mean === 'number' && Number.isFinite(r.exam_mean)) {
      meanSum += r.exam_mean;
      meanCnt += 1;
    }
    passedTotal += Number(r.passed_total || 0);
    failedTotal += Number(r.failed_total || 0);
    advBenchExamTot += r.advBenchExamTot;
  }

  const gradedTot = passedTotal + failedTotal;
  return {
    submissionsCount: rows.length,
    uniqueSections: secSet.size,
    uniqueTeachers: tchrSet.size,
    examTotAll,
    examTotM,
    examTotF,
    avgMps: mpsCnt > 0 ? mpsSum / mpsCnt : null,
    avgMean: meanCnt > 0 ? meanSum / meanCnt : null,
    passedTotal,
    failedTotal,
    passRate: gradedTot > 0 ? passedTotal / gradedTot : null,
    advBenchExamTot,
    advBenchExamPct: examTotAll > 0 ? advBenchExamTot / examTotAll : null,
  };
}

export function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

export function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export interface TableColumnDef {
  key: SortKey;
  label: string;
  group: 'meta' | 'stats' | 'exam' | 'grade' | 'outcome';
  align?: 'left' | 'right' | 'center';
  sticky?: boolean;
  format: (r: EnrichedSubmission) => string;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function fmtPct(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—';
}

export const COORDINATOR_TABLE_COLUMNS: TableColumnDef[] = [
  // Group 1: Assignment & Identity
  { key: 'school_year', label: 'SY', group: 'meta', align: 'center', format: (r) => r.school_year },
  { key: 'term', label: 'Term', group: 'meta', align: 'center', format: (r) => r.term },
  { key: 'level', label: 'Level', group: 'meta', align: 'center', format: (r) => r.level },
  { key: 'gradeNum', label: 'Grade', group: 'meta', align: 'center', format: (r) => r.gradeLabel },
  { key: 'sectionName', label: 'Section', group: 'meta', sticky: true, format: (r) => r.sectionName },
  { key: 'subject', label: 'Subject', group: 'meta', sticky: true, format: (r) => r.subject },
  { key: 'track', label: 'Track', group: 'meta', format: (r) => (r.level === 'JHS' ? '—' : r.track || '—') },
  { key: 'subject_type', label: 'Subject Type', group: 'meta', format: (r) => (r.level === 'JHS' ? '—' : r.subject_type || '—') },
  { key: 'teacher', label: 'Teacher', group: 'meta', format: (r) => r.teacher || '—' },
  { key: 'dept_head', label: 'Dept. Head', group: 'meta', format: (r) => r.dept_head || '—' },

  // Group 2: Term Exam Statistics
  { key: 'exam_hps', label: 'HPS', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_hps, 0) },
  { key: 'exam_tot_m', label: 'Takers M', group: 'stats', align: 'right', format: (r) => String(r.exam_tot_m) },
  { key: 'exam_tot_f', label: 'Takers F', group: 'stats', align: 'right', format: (r) => String(r.exam_tot_f) },
  { key: 'exam_tot_all', label: 'Takers Tot', group: 'stats', align: 'right', format: (r) => String(r.exam_tot_all) },
  { key: 'exam_mean', label: 'Mean', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_mean, 2) },
  { key: 'exam_mps', label: 'MPS %', group: 'stats', align: 'right', format: (r) => fmtPct(r.exam_mps) },
  { key: 'exam_stdev', label: 'SD', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_stdev, 2) },

  // Group 3: Term Exam Proficiency Breakdown (M / F / Tot)
  { key: 'exam_adv_m', label: 'Adv M', group: 'exam', align: 'right', format: (r) => String(r.exam_adv_m) },
  { key: 'exam_adv_f', label: 'Adv F', group: 'exam', align: 'right', format: (r) => String(r.exam_adv_f) },
  { key: 'exam_adv_tot', label: 'Adv Tot', group: 'exam', align: 'right', format: (r) => String(r.exam_adv_tot) },
  { key: 'exam_bench_m', label: 'Bench M', group: 'exam', align: 'right', format: (r) => String(r.exam_bench_m) },
  { key: 'exam_bench_f', label: 'Bench F', group: 'exam', align: 'right', format: (r) => String(r.exam_bench_f) },
  { key: 'exam_bench_tot', label: 'Bench Tot', group: 'exam', align: 'right', format: (r) => String(r.exam_bench_tot) },
  { key: 'exam_conn_m', label: 'Conn M', group: 'exam', align: 'right', format: (r) => String(r.exam_conn_m) },
  { key: 'exam_conn_f', label: 'Conn F', group: 'exam', align: 'right', format: (r) => String(r.exam_conn_f) },
  { key: 'exam_conn_tot', label: 'Conn Tot', group: 'exam', align: 'right', format: (r) => String(r.exam_conn_tot) },
  { key: 'exam_dev_m', label: 'Dev M', group: 'exam', align: 'right', format: (r) => String(r.exam_dev_m) },
  { key: 'exam_dev_f', label: 'Dev F', group: 'exam', align: 'right', format: (r) => String(r.exam_dev_f) },
  { key: 'exam_dev_tot', label: 'Dev Tot', group: 'exam', align: 'right', format: (r) => String(r.exam_dev_tot) },
  { key: 'exam_emg_m', label: 'Emg M', group: 'exam', align: 'right', format: (r) => String(r.exam_emg_m) },
  { key: 'exam_emg_f', label: 'Emg F', group: 'exam', align: 'right', format: (r) => String(r.exam_emg_f) },
  { key: 'exam_emg_tot', label: 'Emg Tot', group: 'exam', align: 'right', format: (r) => String(r.exam_emg_tot) },

  // Group 4: Final Grade Descriptor Breakdown (M / F / Tot)
  { key: 'grade_adv_m', label: 'Adv M', group: 'grade', align: 'right', format: (r) => String(r.grade_adv_m) },
  { key: 'grade_adv_f', label: 'Adv F', group: 'grade', align: 'right', format: (r) => String(r.grade_adv_f) },
  { key: 'grade_adv_tot', label: 'Adv Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_adv_tot) },
  { key: 'grade_bench_m', label: 'Bench M', group: 'grade', align: 'right', format: (r) => String(r.grade_bench_m) },
  { key: 'grade_bench_f', label: 'Bench F', group: 'grade', align: 'right', format: (r) => String(r.grade_bench_f) },
  { key: 'grade_bench_tot', label: 'Bench Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_bench_tot) },
  { key: 'grade_conn_m', label: 'Conn M', group: 'grade', align: 'right', format: (r) => String(r.grade_conn_m) },
  { key: 'grade_conn_f', label: 'Conn F', group: 'grade', align: 'right', format: (r) => String(r.grade_conn_f) },
  { key: 'grade_conn_tot', label: 'Conn Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_conn_tot) },
  { key: 'grade_dev_m', label: 'Dev M', group: 'grade', align: 'right', format: (r) => String(r.grade_dev_m) },
  { key: 'grade_dev_f', label: 'Dev F', group: 'grade', align: 'right', format: (r) => String(r.grade_dev_f) },
  { key: 'grade_dev_tot', label: 'Dev Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_dev_tot) },
  { key: 'grade_emg_m', label: 'Emg M', group: 'grade', align: 'right', format: (r) => String(r.grade_emg_m) },
  { key: 'grade_emg_f', label: 'Emg F', group: 'grade', align: 'right', format: (r) => String(r.grade_emg_f) },
  { key: 'grade_emg_tot', label: 'Emg Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_emg_tot) },
  { key: 'grade_tot_m', label: 'Graded M', group: 'grade', align: 'right', format: (r) => String(r.grade_tot_m) },
  { key: 'grade_tot_f', label: 'Graded F', group: 'grade', align: 'right', format: (r) => String(r.grade_tot_f) },
  { key: 'grade_tot_all', label: 'Graded Tot', group: 'grade', align: 'right', format: (r) => String(r.grade_tot_all) },

  // Group 5: Outcomes & Timestamp
  { key: 'passed_total', label: 'Passed', group: 'outcome', align: 'right', format: (r) => String(r.passed_total) },
  { key: 'failed_total', label: 'Failed', group: 'outcome', align: 'right', format: (r) => String(r.failed_total) },
  { key: 'passRate', label: 'Pass Rate %', group: 'outcome', align: 'right', format: (r) => fmtPct(r.passRate) },
  {
    key: 'updated_at',
    label: 'Updated',
    group: 'outcome',
    align: 'center',
    format: (r) => (r.updated_at ? new Date(r.updated_at).toLocaleString() : '—'),
  },
];
