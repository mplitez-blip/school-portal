import type { EcrSubmission } from '../shared';

export type SchoolLevel = 'JHS' | 'SHS';
export type TableViewPreset = 'overview' | 'exam' | 'grades' | 'all';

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

const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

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

export function countActiveFilters(f: CoordinatorFilterState): number {
  let n = 0;
  if (f.schoolYear) n++;
  if (f.term) n++;
  if (f.level) n++;
  if (f.level !== 'JHS') {
    if (f.track) n++;
    if (f.subjectType) n++;
  }
  if (f.subject) n++;
  if (f.gradeLabel) n++;
  if (f.sectionName) n++;
  if (f.search.trim()) n++;
  return n;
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
      const av = String(a[key] ?? '');
      const bv = String(b[key] ?? '');
      return textCollator.compare(av, bv) * factor;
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

export interface CoordinatorKpiSummary {
  submissionsCount: number;
  uniqueSections: number;
  uniqueTeachers: number;
  examTotAll: number;
  examTotM: number;
  examTotF: number;
  avgMps: number | null;
  avgMean: number | null;
  avgStdev: number | null;
  passedTotal: number;
  failedTotal: number;
  passRate: number | null;
  advBenchExamTot: number;
  advBenchExamPct: number | null;
  sums: Record<string, number>;
}

const SUMMABLE_NUMERIC_KEYS: SortKey[] = [
  'exam_tot_m',
  'exam_tot_f',
  'exam_tot_all',
  'exam_adv_m',
  'exam_adv_f',
  'exam_adv_tot',
  'exam_bench_m',
  'exam_bench_f',
  'exam_bench_tot',
  'exam_conn_m',
  'exam_conn_f',
  'exam_conn_tot',
  'exam_dev_m',
  'exam_dev_f',
  'exam_dev_tot',
  'exam_emg_m',
  'exam_emg_f',
  'exam_emg_tot',
  'grade_adv_m',
  'grade_adv_f',
  'grade_adv_tot',
  'grade_bench_m',
  'grade_bench_f',
  'grade_bench_tot',
  'grade_conn_m',
  'grade_conn_f',
  'grade_conn_tot',
  'grade_dev_m',
  'grade_dev_f',
  'grade_dev_tot',
  'grade_emg_m',
  'grade_emg_f',
  'grade_emg_tot',
  'grade_tot_m',
  'grade_tot_f',
  'grade_tot_all',
  'passed_total',
  'failed_total',
];

export function computeCoordinatorKpis(rows: EnrichedSubmission[]): CoordinatorKpiSummary {
  const secSet = new Set<string>();
  const tchrSet = new Set<string>();
  let examTotAll = 0;
  let examTotM = 0;
  let examTotF = 0;
  let mpsSum = 0;
  let mpsCnt = 0;
  let meanSum = 0;
  let meanCnt = 0;
  let sdSum = 0;
  let sdCnt = 0;
  let passedTotal = 0;
  let failedTotal = 0;
  let advBenchExamTot = 0;

  const sums: Record<string, number> = {};
  for (const k of SUMMABLE_NUMERIC_KEYS) sums[k] = 0;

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
    if (typeof r.exam_stdev === 'number' && Number.isFinite(r.exam_stdev)) {
      sdSum += r.exam_stdev;
      sdCnt += 1;
    }
    passedTotal += Number(r.passed_total || 0);
    failedTotal += Number(r.failed_total || 0);
    advBenchExamTot += r.advBenchExamTot;

    for (const k of SUMMABLE_NUMERIC_KEYS) {
      sums[k] += Number(r[k] || 0);
    }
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
    avgStdev: sdCnt > 0 ? sdSum / sdCnt : null,
    passedTotal,
    failedTotal,
    passRate: gradedTot > 0 ? passedTotal / gradedTot : null,
    advBenchExamTot,
    advBenchExamPct: examTotAll > 0 ? advBenchExamTot / examTotAll : null,
    sums,
  };
}

export function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) =>
    textCollator.compare(a, b)
  );
}

export function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export type ColumnGroupId = 'meta' | 'stats' | 'exam' | 'grade' | 'outcome';

export interface TableColumnDef {
  key: SortKey;
  label: string;
  group: ColumnGroupId;
  align?: 'left' | 'right' | 'center';
  isTotal?: boolean;
  isMfDetail?: boolean;
  isShsOnly?: boolean;
  isPill?: 'mps' | 'passRate';
  format: (r: EnrichedSubmission) => string;
  formatWithPct?: (r: EnrichedSubmission) => string;
  formatFooter?: (k: CoordinatorKpiSummary) => string;
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

export function fmtPct(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—';
}

export function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function fmtCountPct(count: number, total: number): string {
  if (!total) return String(count);
  return `${count} (${((count / total) * 100).toFixed(0)}%)`;
}

// Complete 54-column definitions (used for CSV export and "All 54 Columns" preset)
export const COORDINATOR_TABLE_COLUMNS: TableColumnDef[] = [
  // Group 1: Assignment & Identity
  { key: 'school_year', label: 'SY', group: 'meta', align: 'center', format: (r) => r.school_year },
  { key: 'term', label: 'Term', group: 'meta', align: 'center', format: (r) => r.term },
  { key: 'level', label: 'Level', group: 'meta', align: 'center', format: (r) => r.level },
  { key: 'gradeNum', label: 'Grade', group: 'meta', align: 'center', format: (r) => r.gradeLabel },
  { key: 'sectionName', label: 'Section', group: 'meta', format: (r) => r.sectionName },
  { key: 'subject', label: 'Subject', group: 'meta', format: (r) => r.subject },
  { key: 'track', label: 'Track', group: 'meta', isShsOnly: true, format: (r) => (r.level === 'JHS' ? '—' : r.track || '—') },
  { key: 'subject_type', label: 'Subject Type', group: 'meta', isShsOnly: true, format: (r) => (r.level === 'JHS' ? '—' : r.subject_type || '—') },
  { key: 'teacher', label: 'Teacher', group: 'meta', format: (r) => r.teacher || '—' },
  { key: 'dept_head', label: 'Dept. Head', group: 'meta', format: (r) => r.dept_head || '—' },

  // Group 2: Term Exam Statistics
  { key: 'exam_hps', label: 'HPS', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_hps, 0), formatFooter: () => '—' },
  { key: 'exam_tot_m', label: 'Takers M', group: 'stats', align: 'right', isMfDetail: true, format: (r) => String(r.exam_tot_m), formatFooter: (k) => String(k.sums.exam_tot_m) },
  { key: 'exam_tot_f', label: 'Takers F', group: 'stats', align: 'right', isMfDetail: true, format: (r) => String(r.exam_tot_f), formatFooter: (k) => String(k.sums.exam_tot_f) },
  { key: 'exam_tot_all', label: 'Takers', group: 'stats', align: 'right', isTotal: true, format: (r) => String(r.exam_tot_all), formatFooter: (k) => String(k.examTotAll) },
  { key: 'exam_mean', label: 'Mean', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_mean, 2), formatFooter: (k) => fmtNum(k.avgMean, 2) },
  { key: 'exam_mps', label: 'MPS %', group: 'stats', align: 'right', isPill: 'mps', format: (r) => fmtPct(r.exam_mps), formatFooter: (k) => fmtPct(k.avgMps) },
  { key: 'exam_stdev', label: 'SD', group: 'stats', align: 'right', format: (r) => fmtNum(r.exam_stdev, 2), formatFooter: (k) => fmtNum(k.avgStdev, 2) },

  // Group 3: Term Exam Proficiency Breakdown (M / F / Tot)
  { key: 'exam_adv_m', label: 'Adv M', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_adv_m), formatFooter: (k) => String(k.sums.exam_adv_m) },
  { key: 'exam_adv_f', label: 'Adv F', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_adv_f), formatFooter: (k) => String(k.sums.exam_adv_f) },
  { key: 'exam_adv_tot', label: 'Advancing', group: 'exam', align: 'right', isTotal: true, format: (r) => String(r.exam_adv_tot), formatWithPct: (r) => fmtCountPct(r.exam_adv_tot, r.exam_tot_all), formatFooter: (k) => fmtCountPct(k.sums.exam_adv_tot, k.examTotAll) },
  { key: 'exam_bench_m', label: 'Bench M', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_bench_m), formatFooter: (k) => String(k.sums.exam_bench_m) },
  { key: 'exam_bench_f', label: 'Bench F', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_bench_f), formatFooter: (k) => String(k.sums.exam_bench_f) },
  { key: 'exam_bench_tot', label: 'Benchmarking', group: 'exam', align: 'right', isTotal: true, format: (r) => String(r.exam_bench_tot), formatWithPct: (r) => fmtCountPct(r.exam_bench_tot, r.exam_tot_all), formatFooter: (k) => fmtCountPct(k.sums.exam_bench_tot, k.examTotAll) },
  { key: 'exam_conn_m', label: 'Conn M', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_conn_m), formatFooter: (k) => String(k.sums.exam_conn_m) },
  { key: 'exam_conn_f', label: 'Conn F', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_conn_f), formatFooter: (k) => String(k.sums.exam_conn_f) },
  { key: 'exam_conn_tot', label: 'Connecting', group: 'exam', align: 'right', isTotal: true, format: (r) => String(r.exam_conn_tot), formatWithPct: (r) => fmtCountPct(r.exam_conn_tot, r.exam_tot_all), formatFooter: (k) => fmtCountPct(k.sums.exam_conn_tot, k.examTotAll) },
  { key: 'exam_dev_m', label: 'Dev M', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_dev_m), formatFooter: (k) => String(k.sums.exam_dev_m) },
  { key: 'exam_dev_f', label: 'Dev F', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_dev_f), formatFooter: (k) => String(k.sums.exam_dev_f) },
  { key: 'exam_dev_tot', label: 'Developing', group: 'exam', align: 'right', isTotal: true, format: (r) => String(r.exam_dev_tot), formatWithPct: (r) => fmtCountPct(r.exam_dev_tot, r.exam_tot_all), formatFooter: (k) => fmtCountPct(k.sums.exam_dev_tot, k.examTotAll) },
  { key: 'exam_emg_m', label: 'Emg M', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_emg_m), formatFooter: (k) => String(k.sums.exam_emg_m) },
  { key: 'exam_emg_f', label: 'Emg F', group: 'exam', align: 'right', isMfDetail: true, format: (r) => String(r.exam_emg_f), formatFooter: (k) => String(k.sums.exam_emg_f) },
  { key: 'exam_emg_tot', label: 'Emerging', group: 'exam', align: 'right', isTotal: true, format: (r) => String(r.exam_emg_tot), formatWithPct: (r) => fmtCountPct(r.exam_emg_tot, r.exam_tot_all), formatFooter: (k) => fmtCountPct(k.sums.exam_emg_tot, k.examTotAll) },

  // Group 4: Final Grade Descriptor Breakdown (M / F / Tot)
  { key: 'grade_adv_m', label: 'Adv M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_adv_m), formatFooter: (k) => String(k.sums.grade_adv_m) },
  { key: 'grade_adv_f', label: 'Adv F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_adv_f), formatFooter: (k) => String(k.sums.grade_adv_f) },
  { key: 'grade_adv_tot', label: 'Advancing', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_adv_tot), formatWithPct: (r) => fmtCountPct(r.grade_adv_tot, r.grade_tot_all), formatFooter: (k) => fmtCountPct(k.sums.grade_adv_tot, k.sums.grade_tot_all) },
  { key: 'grade_bench_m', label: 'Bench M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_bench_m), formatFooter: (k) => String(k.sums.grade_bench_m) },
  { key: 'grade_bench_f', label: 'Bench F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_bench_f), formatFooter: (k) => String(k.sums.grade_bench_f) },
  { key: 'grade_bench_tot', label: 'Benchmarking', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_bench_tot), formatWithPct: (r) => fmtCountPct(r.grade_bench_tot, r.grade_tot_all), formatFooter: (k) => fmtCountPct(k.sums.grade_bench_tot, k.sums.grade_tot_all) },
  { key: 'grade_conn_m', label: 'Conn M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_conn_m), formatFooter: (k) => String(k.sums.grade_conn_m) },
  { key: 'grade_conn_f', label: 'Conn F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_conn_f), formatFooter: (k) => String(k.sums.grade_conn_f) },
  { key: 'grade_conn_tot', label: 'Connecting', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_conn_tot), formatWithPct: (r) => fmtCountPct(r.grade_conn_tot, r.grade_tot_all), formatFooter: (k) => fmtCountPct(k.sums.grade_conn_tot, k.sums.grade_tot_all) },
  { key: 'grade_dev_m', label: 'Dev M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_dev_m), formatFooter: (k) => String(k.sums.grade_dev_m) },
  { key: 'grade_dev_f', label: 'Dev F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_dev_f), formatFooter: (k) => String(k.sums.grade_dev_f) },
  { key: 'grade_dev_tot', label: 'Developing', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_dev_tot), formatWithPct: (r) => fmtCountPct(r.grade_dev_tot, r.grade_tot_all), formatFooter: (k) => fmtCountPct(k.sums.grade_dev_tot, k.sums.grade_tot_all) },
  { key: 'grade_emg_m', label: 'Emg M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_emg_m), formatFooter: (k) => String(k.sums.grade_emg_m) },
  { key: 'grade_emg_f', label: 'Emg F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_emg_f), formatFooter: (k) => String(k.sums.grade_emg_f) },
  { key: 'grade_emg_tot', label: 'Emerging', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_emg_tot), formatWithPct: (r) => fmtCountPct(r.grade_emg_tot, r.grade_tot_all), formatFooter: (k) => fmtCountPct(k.sums.grade_emg_tot, k.sums.grade_tot_all) },
  { key: 'grade_tot_m', label: 'Graded M', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_tot_m), formatFooter: (k) => String(k.sums.grade_tot_m) },
  { key: 'grade_tot_f', label: 'Graded F', group: 'grade', align: 'right', isMfDetail: true, format: (r) => String(r.grade_tot_f), formatFooter: (k) => String(k.sums.grade_tot_f) },
  { key: 'grade_tot_all', label: 'Graded', group: 'grade', align: 'right', isTotal: true, format: (r) => String(r.grade_tot_all), formatFooter: (k) => String(k.sums.grade_tot_all) },

  // Group 5: Outcomes & Timestamp
  { key: 'passed_total', label: 'Passed', group: 'outcome', align: 'right', isTotal: true, format: (r) => String(r.passed_total), formatFooter: (k) => String(k.passedTotal) },
  { key: 'failed_total', label: 'Failed', group: 'outcome', align: 'right', isTotal: true, format: (r) => String(r.failed_total), formatFooter: (k) => String(k.failedTotal) },
  { key: 'passRate', label: 'Pass Rate', group: 'outcome', align: 'right', isPill: 'passRate', format: (r) => fmtPct(r.passRate), formatFooter: (k) => fmtPct(k.passRate) },
  {
    key: 'updated_at',
    label: 'Updated',
    group: 'outcome',
    align: 'center',
    format: (r) => fmtShortDate(r.updated_at),
    formatFooter: () => '',
  },
];

const COL_BY_KEY = new Map<SortKey, TableColumnDef>(
  COORDINATOR_TABLE_COLUMNS.map((c) => [c.key, c])
);

function pickCols(keys: SortKey[]): TableColumnDef[] {
  const out: TableColumnDef[] = [];
  for (const k of keys) {
    const col = COL_BY_KEY.get(k);
    if (col) out.push(col);
  }
  return out;
}

export interface GroupHeaderSpan {
  group: ColumnGroupId;
  label: string;
  colSpan: number;
}

const GROUP_LABELS: Record<ColumnGroupId, string> = {
  meta: 'Assignment',
  stats: 'Term Exam Statistics',
  exam: 'Exam Proficiency',
  grade: 'Final Grade Descriptors',
  outcome: 'Outcomes',
};

/**
 * Returns the active non-sticky data columns for the chosen preset.
 * (The frozen left identity column "Section & Subject" is rendered separately as <th scope="row">.)
 */
export function getVisibleColumns(
  preset: TableViewPreset,
  showMfBreakdown: boolean,
  isJhsFilter: boolean
): TableColumnDef[] {
  if (preset === 'overview') {
    const keys: SortKey[] = [
      'term',
      'teacher',
      'exam_tot_all',
      'exam_hps',
      'exam_mean',
      'exam_mps',
      'exam_stdev',
      'passed_total',
      'failed_total',
      'passRate',
      'updated_at',
    ];
    return pickCols(keys);
  }

  if (preset === 'exam') {
    const base: SortKey[] = showMfBreakdown
      ? [
          'term',
          'exam_tot_m',
          'exam_tot_f',
          'exam_tot_all',
          'exam_mean',
          'exam_mps',
          'exam_adv_m',
          'exam_adv_f',
          'exam_adv_tot',
          'exam_bench_m',
          'exam_bench_f',
          'exam_bench_tot',
          'exam_conn_m',
          'exam_conn_f',
          'exam_conn_tot',
          'exam_dev_m',
          'exam_dev_f',
          'exam_dev_tot',
          'exam_emg_m',
          'exam_emg_f',
          'exam_emg_tot',
        ]
      : [
          'term',
          'exam_tot_all',
          'exam_mean',
          'exam_mps',
          'exam_adv_tot',
          'exam_bench_tot',
          'exam_conn_tot',
          'exam_dev_tot',
          'exam_emg_tot',
        ];
    return pickCols(base);
  }

  if (preset === 'grades') {
    const base: SortKey[] = showMfBreakdown
      ? [
          'term',
          'grade_tot_m',
          'grade_tot_f',
          'grade_tot_all',
          'passed_total',
          'failed_total',
          'passRate',
          'grade_adv_m',
          'grade_adv_f',
          'grade_adv_tot',
          'grade_bench_m',
          'grade_bench_f',
          'grade_bench_tot',
          'grade_conn_m',
          'grade_conn_f',
          'grade_conn_tot',
          'grade_dev_m',
          'grade_dev_f',
          'grade_dev_tot',
          'grade_emg_m',
          'grade_emg_f',
          'grade_emg_tot',
        ]
      : [
          'term',
          'grade_tot_all',
          'passed_total',
          'failed_total',
          'passRate',
          'grade_adv_tot',
          'grade_bench_tot',
          'grade_conn_tot',
          'grade_dev_tot',
          'grade_emg_tot',
        ];
    return pickCols(base);
  }

  // 'all' — All columns (minus sectionName & subject which live in the frozen row header, and minus Track/Subject Type when JHS is filtered)
  return COORDINATOR_TABLE_COLUMNS.filter((c) => {
    if (c.key === 'sectionName' || c.key === 'subject') return false;
    if (isJhsFilter && c.isShsOnly) return false;
    return true;
  });
}

export function buildGroupSpans(cols: TableColumnDef[]): GroupHeaderSpan[] {
  const spans: GroupHeaderSpan[] = [];
  for (const col of cols) {
    const last = spans[spans.length - 1];
    if (last && last.group === col.group) {
      last.colSpan += 1;
    } else {
      spans.push({ group: col.group, label: GROUP_LABELS[col.group], colSpan: 1 });
    }
  }
  return spans;
}

export const MOBILE_SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'updated_at', label: 'Recently Updated' },
  { key: 'sectionName', label: 'Section (A–Z)' },
  { key: 'subject', label: 'Subject (A–Z)' },
  { key: 'exam_mps', label: 'Exam MPS %' },
  { key: 'passRate', label: 'Pass Rate %' },
  { key: 'failed_total', label: 'Failed Count' },
  { key: 'exam_tot_all', label: 'Exam Takers' },
  { key: 'teacher', label: 'Teacher (A–Z)' },
];

/**
 * Estimates the current DepEd School Year (June–May calendar).
 * June–Dec of year Y -> "Y-(Y+1)"; Jan–May of year Y -> "(Y-1)-Y".
 */
export function estimateCurrentSchoolYear(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = now.getMonth() + 1; // 1..12
  return m >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/**
 * Estimates the current 3-Term period (June–March DepEd 3-Term calendar):
 * TERM1: Jun–Sep (6..9), TERM2: Oct–Dec (10..12), TERM3: Jan–May (1..5).
 */
export function estimateCurrentTerm(now: Date = new Date()): 'TERM1' | 'TERM2' | 'TERM3' {
  const m = now.getMonth() + 1;
  if (m >= 6 && m <= 9) return 'TERM1';
  if (m >= 10 && m <= 12) return 'TERM2';
  return 'TERM3';
}
