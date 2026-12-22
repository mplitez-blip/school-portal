import JSZip from 'jszip';
import type { EcrSubjectNote } from '../shared';
import type { EnrichedSubmission } from './coordinator-dashboard';

export interface ConsolidatorTotals {
  takersM: number;
  takersF: number;
  takersAll: number;
  examAdvM: number;
  examAdvF: number;
  examAdvTot: number;
  examBenchM: number;
  examBenchF: number;
  examBenchTot: number;
  examConnM: number;
  examConnF: number;
  examConnTot: number;
  examDevM: number;
  examDevF: number;
  examDevTot: number;
  examEmgM: number;
  examEmgF: number;
  examEmgTot: number;
  avgMps: number | null;
  gradeAdvM: number;
  gradeAdvF: number;
  gradeAdvTot: number;
  gradeBenchM: number;
  gradeBenchF: number;
  gradeBenchTot: number;
  gradeConnM: number;
  gradeConnF: number;
  gradeConnTot: number;
  gradeDevM: number;
  gradeDevF: number;
  gradeDevTot: number;
  gradeEmgM: number;
  gradeEmgF: number;
  gradeEmgTot: number;
  gradedM: number;
  gradedF: number;
  gradedAll: number;
  passedTotal: number;
  failedTotal: number;
}

export interface SubjectConsolidationGroup {
  key: string;
  schoolYear: string;
  term: 'TERM1' | 'TERM2' | 'TERM3';
  subject: string;
  hps: number;
  rawBands: [string, string, string, string, string];
  sections: EnrichedSubmission[];
  totals: ConsolidatorTotals;
  note: string;
  noteUpdatedBy: string;
  noteUpdatedAt: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function makeSubjectNoteKey(schoolYear: string, term: string, subject: string): string {
  return `${schoolYear.trim()}||${term.trim().toUpperCase()}||${subject.trim().toLowerCase()}`;
}

export function computeRawScoreBands(hps: number): [string, string, string, string, string] {
  const h = Number.isFinite(hps) && hps > 0 ? Math.round(hps) : 60;
  const advMin = Math.round(h * 0.9);
  const benchMin = Math.round(h * 0.8);
  const connMin = Math.round(h * 0.75);
  const devMin = Math.round(h * 0.65);
  return [
    `${advMin}-${h}`,
    `${benchMin}-${Math.max(benchMin, advMin - 1)}`,
    `${connMin}-${Math.max(connMin, benchMin - 1)}`,
    `${devMin}-${Math.max(devMin, connMin - 1)}`,
    `0-${Math.max(0, devMin - 1)}`,
  ];
}

export function buildConsolidatorGroups(
  rows: EnrichedSubmission[],
  notesList: EcrSubjectNote[]
): SubjectConsolidationGroup[] {
  const noteMap = new Map<string, EcrSubjectNote>();
  for (const n of notesList) {
    noteMap.set(makeSubjectNoteKey(n.school_year, n.term, n.subject), n);
  }

  const bucketMap = new Map<string, { schoolYear: string; term: 'TERM1' | 'TERM2' | 'TERM3'; subject: string; rows: EnrichedSubmission[] }>();
  for (const r of rows) {
    const k = makeSubjectNoteKey(r.school_year, r.term, r.subject);
    let bucket = bucketMap.get(k);
    if (!bucket) {
      bucket = {
        schoolYear: r.school_year,
        term: r.term,
        subject: r.subject,
        rows: [],
      };
      bucketMap.set(k, bucket);
    }
    bucket.rows.push(r);
  }

  const groups: SubjectConsolidationGroup[] = [];

  for (const [key, bucket] of bucketMap.entries()) {
    const sections = [...bucket.rows].sort((a, b) => {
      const ga = a.gradeNum ?? 99;
      const gb = b.gradeNum ?? 99;
      if (ga !== gb) return ga - gb;
      return collator.compare(a.sectionName, b.sectionName);
    });

    // Pick most common positive HPS, fallback 60
    const hpsCounts = new Map<number, number>();
    for (const s of sections) {
      if (typeof s.exam_hps === 'number' && s.exam_hps > 0) {
        const rounded = Math.round(s.exam_hps);
        hpsCounts.set(rounded, (hpsCounts.get(rounded) || 0) + 1);
      }
    }
    let bestHps = 60;
    let bestCnt = 0;
    for (const [val, cnt] of hpsCounts.entries()) {
      if (cnt > bestCnt) {
        bestHps = val;
        bestCnt = cnt;
      }
    }

    const totals: ConsolidatorTotals = {
      takersM: 0,
      takersF: 0,
      takersAll: 0,
      examAdvM: 0,
      examAdvF: 0,
      examAdvTot: 0,
      examBenchM: 0,
      examBenchF: 0,
      examBenchTot: 0,
      examConnM: 0,
      examConnF: 0,
      examConnTot: 0,
      examDevM: 0,
      examDevF: 0,
      examDevTot: 0,
      examEmgM: 0,
      examEmgF: 0,
      examEmgTot: 0,
      avgMps: null,
      gradeAdvM: 0,
      gradeAdvF: 0,
      gradeAdvTot: 0,
      gradeBenchM: 0,
      gradeBenchF: 0,
      gradeBenchTot: 0,
      gradeConnM: 0,
      gradeConnF: 0,
      gradeConnTot: 0,
      gradeDevM: 0,
      gradeDevF: 0,
      gradeDevTot: 0,
      gradeEmgM: 0,
      gradeEmgF: 0,
      gradeEmgTot: 0,
      gradedM: 0,
      gradedF: 0,
      gradedAll: 0,
      passedTotal: 0,
      failedTotal: 0,
    };

    let mpsSum = 0;
    let mpsCnt = 0;

    for (const s of sections) {
      totals.takersM += s.exam_tot_m;
      totals.takersF += s.exam_tot_f;
      totals.takersAll += s.exam_tot_all;

      totals.examAdvM += s.exam_adv_m;
      totals.examAdvF += s.exam_adv_f;
      totals.examAdvTot += s.exam_adv_tot;
      totals.examBenchM += s.exam_bench_m;
      totals.examBenchF += s.exam_bench_f;
      totals.examBenchTot += s.exam_bench_tot;
      totals.examConnM += s.exam_conn_m;
      totals.examConnF += s.exam_conn_f;
      totals.examConnTot += s.exam_conn_tot;
      totals.examDevM += s.exam_dev_m;
      totals.examDevF += s.exam_dev_f;
      totals.examDevTot += s.exam_dev_tot;
      totals.examEmgM += s.exam_emg_m;
      totals.examEmgF += s.exam_emg_f;
      totals.examEmgTot += s.exam_emg_tot;

      if (typeof s.exam_mps === 'number' && Number.isFinite(s.exam_mps)) {
        mpsSum += s.exam_mps;
        mpsCnt += 1;
      }

      totals.gradeAdvM += s.grade_adv_m;
      totals.gradeAdvF += s.grade_adv_f;
      totals.gradeAdvTot += s.grade_adv_tot;
      totals.gradeBenchM += s.grade_bench_m;
      totals.gradeBenchF += s.grade_bench_f;
      totals.gradeBenchTot += s.grade_bench_tot;
      totals.gradeConnM += s.grade_conn_m;
      totals.gradeConnF += s.grade_conn_f;
      totals.gradeConnTot += s.grade_conn_tot;
      totals.gradeDevM += s.grade_dev_m;
      totals.gradeDevF += s.grade_dev_f;
      totals.gradeDevTot += s.grade_dev_tot;
      totals.gradeEmgM += s.grade_emg_m;
      totals.gradeEmgF += s.grade_emg_f;
      totals.gradeEmgTot += s.grade_emg_tot;
      totals.gradedM += s.grade_tot_m;
      totals.gradedF += s.grade_tot_f;
      totals.gradedAll += s.grade_tot_all;
      totals.passedTotal += s.passed_total;
      totals.failedTotal += s.failed_total;
    }

    totals.avgMps = mpsCnt > 0 ? mpsSum / mpsCnt : null;
    const savedNote = noteMap.get(key);

    groups.push({
      key,
      schoolYear: bucket.schoolYear,
      term: bucket.term,
      subject: bucket.subject,
      hps: bestHps,
      rawBands: computeRawScoreBands(bestHps),
      sections,
      totals,
      note: savedNote?.notes ?? '',
      noteUpdatedBy: savedNote?.updated_by ?? '',
      noteUpdatedAt: savedNote?.updated_at ?? '',
    });
  }

  return groups.sort((a, b) => {
    const sy = collator.compare(b.schoolYear, a.schoolYear);
    if (sy !== 0) return sy;
    const tm = collator.compare(a.term, b.term);
    if (tm !== 0) return tm;
    return collator.compare(a.subject, b.subject);
  });
}

// =============================================================================
// MULTI-SHEET STYLED .XLSX EXPORTER (OOXML + JSZip, live SUM/AVERAGE formulas)
// =============================================================================

function xmlEsc(str: string): string {
  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellRef(r: number, c: number): string {
  return `${colLetter(c)}${r}`;
}

function sanitizeSheetName(raw: string, usedLower: Set<string>): string {
  let base = raw
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) base = 'Subject';
  if (base.length > 31) base = base.slice(0, 31).trim();

  let candidate = base;
  let counter = 2;
  while (usedLower.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    counter += 1;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

// Cell style indexes matching STYLES_XML below
const S_DEFAULT = 0;
const S_TITLE = 1;       // 14pt bold navy centered
const S_SUBTITLE = 2;    // 9.5pt italic muted centered
const S_SEC_HDR = 3;     // 11pt bold navy left (I. No. of Learners..., II. PROFICIENCY...)
const S_TBL_HDR = 4;     // 9.5pt bold white on navy #17375D, centered, thin border, wrap
const S_TBL_SUB = 5;     // 9pt bold dark on light blue #DCE6F1, centered, thin border
const S_DATA_TXT = 6;    // 9.5pt left, thin border
const S_DATA_NUM = 7;    // 9.5pt right/center integer, thin border
const S_DATA_TOT = 8;    // 9.5pt bold integer on soft gray #F1F5F9, thin border
const S_YELLOW_TOT = 9;  // 10pt bold centered on yellow #FFFF00, thin border
const S_MPS_PCT = 10;    // 10pt bold 0.00% centered, thin border
const S_MPS_AVG = 11;    // 10pt bold 0.00% centered on yellow #FFFF00, thin border
const S_NOTE_HDR = 12;   // 10pt bold navy left on light amber #FEF3C7, thin border
const S_NOTE_TXT = 13;   // 9.5pt left wrap on #FFFBEB, thin border

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="8">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF17375D"/><name val="Calibri"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF17375D"/><name val="Calibri"/></font>
    <font><b/><sz val="9.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="9"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><sz val="9.5"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF17375D"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFBEB"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="thin"><color rgb="FF94A3B8"/></top>
      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="1" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="7" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="1" fontId="7" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="10" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="10" fontId="7" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

interface CellSpec {
  style: number;
  str?: string;
  num?: number;
  formula?: string;
}

class SheetBuilder {
  private rows = new Map<number, Map<number, CellSpec>>();
  private rowHeights = new Map<number, number>();
  private merges: string[] = [];

  setRowHeight(r: number, ht: number): void {
    this.rowHeights.set(r, ht);
  }

  setStr(r: number, c: number, val: string, style = S_DEFAULT): void {
    this.put(r, c, { style, str: val });
  }

  setNum(r: number, c: number, val: number, style = S_DATA_NUM): void {
    this.put(r, c, { style, num: val });
  }

  setFormula(r: number, c: number, formula: string, cachedVal: number, style = S_DATA_TOT): void {
    this.put(r, c, { style, formula, num: cachedVal });
  }

  setBlank(r: number, c: number, style: number): void {
    this.put(r, c, { style });
  }

  merge(r1: number, c1: number, r2: number, c2: number, style: number): void {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        if (r === r1 && c === c1) continue;
        this.put(r, c, { style });
      }
    }
    if (r1 !== r2 || c1 !== c2) {
      this.merges.push(`${cellRef(r1, c1)}:${cellRef(r2, c2)}`);
    }
  }

  private put(r: number, c: number, spec: CellSpec): void {
    let row = this.rows.get(r);
    if (!row) {
      row = new Map<number, CellSpec>();
      this.rows.set(r, row);
    }
    row.set(c, spec);
  }

  toXml(maxCols: number): string {
    const colWidths: string[] = [];
    colWidths.push(`<col min="1" max="1" width="2.5" customWidth="1"/>`);
    colWidths.push(`<col min="2" max="2" width="22" customWidth="1"/>`);
    for (let c = 3; c <= Math.max(15, maxCols); c++) {
      colWidths.push(`<col min="${c}" max="${c}" width="9.5" customWidth="1"/>`);
    }

    const sortedRows = Array.from(this.rows.keys()).sort((a, b) => a - b);
    const rowXmlParts: string[] = [];

    for (const r of sortedRows) {
      const colsMap = this.rows.get(r)!;
      const sortedCols = Array.from(colsMap.keys()).sort((a, b) => a - b);
      const ht = this.rowHeights.get(r);
      const htAttr = ht ? ` ht="${ht}" customHeight="1"` : '';
      const cellsXml: string[] = [];

      for (const c of sortedCols) {
        const spec = colsMap.get(c)!;
        const ref = cellRef(r, c);
        if (spec.formula !== undefined) {
          const cached = spec.num !== undefined && Number.isFinite(spec.num) ? `<v>${spec.num}</v>` : '';
          cellsXml.push(`<c r="${ref}" s="${spec.style}"><f>${xmlEsc(spec.formula)}</f>${cached}</c>`);
        } else if (spec.str !== undefined) {
          cellsXml.push(`<c r="${ref}" s="${spec.style}" t="inlineStr"><is><t>${xmlEsc(spec.str)}</t></is></c>`);
        } else if (spec.num !== undefined && Number.isFinite(spec.num)) {
          cellsXml.push(`<c r="${ref}" s="${spec.style}"><v>${spec.num}</v></c>`);
        } else {
          cellsXml.push(`<c r="${ref}" s="${spec.style}"/>`);
        }
      }

      rowXmlParts.push(`<row r="${r}"${htAttr}>${cellsXml.join('')}</row>`);
    }

    const mergeXml =
      this.merges.length > 0
        ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
        : '';

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colWidths.join('')}</cols>
  <sheetData>${rowXmlParts.join('')}</sheetData>
  ${mergeXml}
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="1"/>
</worksheet>`;
  }
}

function buildSubjectWorksheetXml(group: SubjectConsolidationGroup, schoolName: string): string {
  const sb = new SheetBuilder();
  const secs = group.sections;
  const n = secs.length;

  // Block I width: 2 cols per section + 2 cols for TOTAL starting at Col B (2)
  const block1EndCol = 2 + (n + 1) * 2 - 1;
  const maxCols = Math.max(15, block1EndCol);

  // Row 1-2: Title & Subtitle
  sb.setRowHeight(1, 24);
  sb.setStr(1, 2, `${group.subject.toUpperCase()} — ${group.term} (${group.schoolYear})`, S_TITLE);
  sb.merge(1, 2, 1, maxCols, S_TITLE);

  sb.setRowHeight(2, 16);
  sb.setStr(
    2,
    2,
    `${schoolName}  |  Auto-Consolidated E-Class Record Report  |  ${n} Section${n === 1 ? '' : 's'}`,
    S_SUBTITLE
  );
  sb.merge(2, 2, 2, maxCols, S_SUBTITLE);

  // =========================================================================
  // BLOCK I: No. of Learners who took the Periodical Test
  // =========================================================================
  sb.setRowHeight(4, 20);
  sb.setStr(4, 2, 'I. No. of Learners who took the Periodical Test', S_SEC_HDR);

  sb.setRowHeight(5, 24);
  const maleRefs: string[] = [];
  const femaleRefs: string[] = [];

  for (let i = 0; i < n; i++) {
    const cM = 2 + i * 2;
    const cF = cM + 1;
    sb.setStr(5, cM, secs[i].grade_section || secs[i].sectionName, S_TBL_HDR);
    sb.merge(5, cM, 5, cF, S_TBL_HDR);

    sb.setStr(6, cM, 'MALE', S_TBL_SUB);
    sb.setStr(6, cF, 'FEMALE', S_TBL_SUB);

    sb.setNum(7, cM, secs[i].exam_tot_m, S_DATA_NUM);
    sb.setNum(7, cF, secs[i].exam_tot_f, S_DATA_NUM);
    maleRefs.push(cellRef(7, cM));
    femaleRefs.push(cellRef(7, cF));

    sb.setFormula(8, cM, `${cellRef(7, cM)}+${cellRef(7, cF)}`, secs[i].exam_tot_all, S_YELLOW_TOT);
    sb.merge(8, cM, 8, cF, S_YELLOW_TOT);
  }

  const totColM = 2 + n * 2;
  const totColF = totColM + 1;
  sb.setStr(5, totColM, 'TOTAL', S_TBL_HDR);
  sb.merge(5, totColM, 5, totColF, S_TBL_HDR);
  sb.setStr(6, totColM, 'MALE', S_TBL_SUB);
  sb.setStr(6, totColF, 'FEMALE', S_TBL_SUB);

  sb.setFormula(7, totColM, maleRefs.join('+'), group.totals.takersM, S_DATA_TOT);
  sb.setFormula(7, totColF, femaleRefs.join('+'), group.totals.takersF, S_DATA_TOT);
  sb.setFormula(8, totColM, `${cellRef(7, totColM)}+${cellRef(7, totColF)}`, group.totals.takersAll, S_YELLOW_TOT);
  sb.merge(8, totColM, 8, totColF, S_YELLOW_TOT);

  // =========================================================================
  // BLOCK II: PROFICIENCY (Term Exam)
  // =========================================================================
  let r = 10;
  sb.setRowHeight(r, 20);
  sb.setStr(r, 2, `II. PROFICIENCY — Periodical Test (HPS: ${group.hps} items)`, S_SEC_HDR);

  const hdrTop = r + 1; // Row 11
  sb.setRowHeight(hdrTop, 20);
  sb.setStr(hdrTop, 2, 'SECTION', S_TBL_HDR);
  sb.merge(hdrTop, 2, hdrTop + 3, 2, S_TBL_HDR);

  const tierNames = ['ADVANCING', 'BENCHMARKING', 'CONNECTING', 'DEVELOPING', 'EMERGING'];
  const tierPcts = ['90-100%', '80-89%', '75-79%', '65-74%', '0-64%'];
  for (let t = 0; t < 5; t++) {
    const c1 = 3 + t * 2;
    const c2 = c1 + 1;
    sb.setStr(hdrTop, c1, tierNames[t], S_TBL_HDR);
    sb.merge(hdrTop, c1, hdrTop, c2, S_TBL_HDR);

    sb.setStr(hdrTop + 1, c1, tierPcts[t], S_TBL_SUB);
    sb.merge(hdrTop + 1, c1, hdrTop + 1, c2, S_TBL_SUB);

    sb.setStr(hdrTop + 2, c1, group.rawBands[t], S_TBL_SUB);
    sb.merge(hdrTop + 2, c1, hdrTop + 2, c2, S_TBL_SUB);

    sb.setStr(hdrTop + 3, c1, 'M', S_TBL_SUB);
    sb.setStr(hdrTop + 3, c2, 'F', S_TBL_SUB);
  }

  sb.setStr(hdrTop, 13, 'NO. OF TAKERS', S_TBL_HDR);
  sb.merge(hdrTop, 13, hdrTop + 2, 14, S_TBL_HDR);
  sb.setStr(hdrTop + 3, 13, 'M', S_TBL_SUB);
  sb.setStr(hdrTop + 3, 14, 'F', S_TBL_SUB);

  sb.setStr(hdrTop, 15, 'TOTAL', S_TBL_HDR);
  sb.merge(hdrTop, 15, hdrTop + 3, 15, S_TBL_HDR);

  const examStartRow = hdrTop + 4; // Row 15
  for (let i = 0; i < n; i++) {
    const rowNum = examStartRow + i;
    const s = secs[i];
    sb.setStr(rowNum, 2, s.grade_section || s.sectionName, S_DATA_TXT);
    sb.setNum(rowNum, 3, s.exam_adv_m, S_DATA_NUM);
    sb.setNum(rowNum, 4, s.exam_adv_f, S_DATA_NUM);
    sb.setNum(rowNum, 5, s.exam_bench_m, S_DATA_NUM);
    sb.setNum(rowNum, 6, s.exam_bench_f, S_DATA_NUM);
    sb.setNum(rowNum, 7, s.exam_conn_m, S_DATA_NUM);
    sb.setNum(rowNum, 8, s.exam_conn_f, S_DATA_NUM);
    sb.setNum(rowNum, 9, s.exam_dev_m, S_DATA_NUM);
    sb.setNum(rowNum, 10, s.exam_dev_f, S_DATA_NUM);
    sb.setNum(rowNum, 11, s.exam_emg_m, S_DATA_NUM);
    sb.setNum(rowNum, 12, s.exam_emg_f, S_DATA_NUM);

    const mSum = s.exam_adv_m + s.exam_bench_m + s.exam_conn_m + s.exam_dev_m + s.exam_emg_m;
    const fSum = s.exam_adv_f + s.exam_bench_f + s.exam_conn_f + s.exam_dev_f + s.exam_emg_f;
    sb.setFormula(rowNum, 13, `C${rowNum}+E${rowNum}+G${rowNum}+I${rowNum}+K${rowNum}`, mSum, S_DATA_TOT);
    sb.setFormula(rowNum, 14, `D${rowNum}+F${rowNum}+H${rowNum}+J${rowNum}+L${rowNum}`, fSum, S_DATA_TOT);
    sb.setFormula(rowNum, 15, `M${rowNum}+N${rowNum}`, mSum + fSum, S_DATA_TOT);
  }
  const examEndRow = examStartRow + n - 1;
  const examTotRow = examEndRow + 1;
  const examCombRow = examTotRow + 1;

  // TOTAL (M / F)
  sb.setStr(examTotRow, 2, 'TOTAL', S_DATA_TOT);
  const examCachedCols = [
    group.totals.examAdvM,
    group.totals.examAdvF,
    group.totals.examBenchM,
    group.totals.examBenchF,
    group.totals.examConnM,
    group.totals.examConnF,
    group.totals.examDevM,
    group.totals.examDevF,
    group.totals.examEmgM,
    group.totals.examEmgF,
  ];
  for (let idx = 0; idx < 10; idx++) {
    const col = 3 + idx;
    const cl = colLetter(col);
    sb.setFormula(examTotRow, col, `SUM(${cl}${examStartRow}:${cl}${examEndRow})`, examCachedCols[idx], S_DATA_TOT);
  }
  const examAllM =
    group.totals.examAdvM + group.totals.examBenchM + group.totals.examConnM + group.totals.examDevM + group.totals.examEmgM;
  const examAllF =
    group.totals.examAdvF + group.totals.examBenchF + group.totals.examConnF + group.totals.examDevF + group.totals.examEmgF;
  sb.setFormula(examTotRow, 13, `SUM(M${examStartRow}:M${examEndRow})`, examAllM, S_DATA_TOT);
  sb.setFormula(examTotRow, 14, `SUM(N${examStartRow}:N${examEndRow})`, examAllF, S_DATA_TOT);
  sb.setFormula(examTotRow, 15, `M${examTotRow}+N${examTotRow}`, examAllM + examAllF, S_DATA_TOT);

  // TOTAL MALE & FEMALE (Yellow highlight)
  sb.setRowHeight(examCombRow, 21);
  sb.setStr(examCombRow, 2, 'TOTAL MALE & FEMALE', S_YELLOW_TOT);
  const examCombCached = [
    group.totals.examAdvM + group.totals.examAdvF,
    group.totals.examBenchM + group.totals.examBenchF,
    group.totals.examConnM + group.totals.examConnF,
    group.totals.examDevM + group.totals.examDevF,
    group.totals.examEmgM + group.totals.examEmgF,
  ];
  for (let t = 0; t < 5; t++) {
    const c1 = 3 + t * 2;
    const c2 = c1 + 1;
    sb.setFormula(examCombRow, c1, `${colLetter(c1)}${examTotRow}+${colLetter(c2)}${examTotRow}`, examCombCached[t], S_YELLOW_TOT);
    sb.merge(examCombRow, c1, examCombRow, c2, S_YELLOW_TOT);
  }
  sb.setBlank(examCombRow, 13, S_DATA_TOT);
  sb.setBlank(examCombRow, 14, S_DATA_TOT);
  sb.setFormula(examCombRow, 15, `C${examCombRow}+E${examCombRow}+G${examCombRow}+I${examCombRow}+K${examCombRow}`, examAllM + examAllF, S_YELLOW_TOT);

  // =========================================================================
  // BLOCK III: MPS (Mean Percentage Score)
  // =========================================================================
  const mpsTitleRow = examCombRow + 2;
  const mpsHdrRow = mpsTitleRow + 1;
  const mpsValRow = mpsTitleRow + 2;
  sb.setRowHeight(mpsTitleRow, 20);
  sb.setStr(mpsTitleRow, 2, 'III. MPS (Mean Percentage Score)', S_SEC_HDR);

  sb.setRowHeight(mpsHdrRow, 24);
  sb.setRowHeight(mpsValRow, 22);
  const mpsCellRefs: string[] = [];
  for (let i = 0; i < n; i++) {
    const c1 = 2 + i * 2;
    const c2 = c1 + 1;
    sb.setStr(mpsHdrRow, c1, secs[i].grade_section || secs[i].sectionName, S_TBL_HDR);
    sb.merge(mpsHdrRow, c1, mpsHdrRow, c2, S_TBL_HDR);
    const mps = secs[i].exam_mps;
    if (typeof mps === 'number' && Number.isFinite(mps)) {
      sb.setNum(mpsValRow, c1, mps, S_MPS_PCT);
      mpsCellRefs.push(cellRef(mpsValRow, c1));
    } else {
      sb.setStr(mpsValRow, c1, '—', S_DATA_NUM);
    }
    sb.merge(mpsValRow, c1, mpsValRow, c2, S_MPS_PCT);
  }
  const avgMpsCol1 = 2 + n * 2;
  const avgMpsCol2 = avgMpsCol1 + 1;
  sb.setStr(mpsHdrRow, avgMpsCol1, 'AVERAGE MPS', S_TBL_HDR);
  sb.merge(mpsHdrRow, avgMpsCol1, mpsHdrRow, avgMpsCol2, S_TBL_HDR);
  if (mpsCellRefs.length > 0 && group.totals.avgMps !== null) {
    sb.setFormula(mpsValRow, avgMpsCol1, `AVERAGE(${mpsCellRefs.join(',')})`, group.totals.avgMps, S_MPS_AVG);
  } else {
    sb.setStr(mpsValRow, avgMpsCol1, '—', S_YELLOW_TOT);
  }
  sb.merge(mpsValRow, avgMpsCol1, mpsValRow, avgMpsCol2, S_MPS_AVG);

  // =========================================================================
  // BLOCK IV: BASED ON FINAL GRADES
  // =========================================================================
  const fgTitleRow = mpsValRow + 2;
  sb.setRowHeight(fgTitleRow, 20);
  sb.setStr(fgTitleRow, 2, 'IV. BASED ON FINAL GRADES', S_SEC_HDR);

  const fgHdrTop = fgTitleRow + 1;
  sb.setRowHeight(fgHdrTop, 20);
  sb.setStr(fgHdrTop, 2, 'SECTION', S_TBL_HDR);
  sb.merge(fgHdrTop, 2, fgHdrTop + 2, 2, S_TBL_HDR);

  const fgRanges = ['90-100', '80-89', '75-79', '65-74', '0-64'];
  for (let t = 0; t < 5; t++) {
    const c1 = 3 + t * 2;
    const c2 = c1 + 1;
    sb.setStr(fgHdrTop, c1, tierNames[t], S_TBL_HDR);
    sb.merge(fgHdrTop, c1, fgHdrTop, c2, S_TBL_HDR);

    sb.setStr(fgHdrTop + 1, c1, fgRanges[t], S_TBL_SUB);
    sb.merge(fgHdrTop + 1, c1, fgHdrTop + 1, c2, S_TBL_SUB);

    sb.setStr(fgHdrTop + 2, c1, 'M', S_TBL_SUB);
    sb.setStr(fgHdrTop + 2, c2, 'F', S_TBL_SUB);
  }

  sb.setStr(fgHdrTop, 13, 'NO. OF LEARNERS', S_TBL_HDR);
  sb.merge(fgHdrTop, 13, fgHdrTop + 1, 14, S_TBL_HDR);
  sb.setStr(fgHdrTop + 2, 13, 'M', S_TBL_SUB);
  sb.setStr(fgHdrTop + 2, 14, 'F', S_TBL_SUB);

  sb.setStr(fgHdrTop, 15, 'TOTAL', S_TBL_HDR);
  sb.merge(fgHdrTop, 15, fgHdrTop + 2, 15, S_TBL_HDR);

  const fgStartRow = fgHdrTop + 3;
  for (let i = 0; i < n; i++) {
    const rowNum = fgStartRow + i;
    const s = secs[i];
    sb.setStr(rowNum, 2, s.grade_section || s.sectionName, S_DATA_TXT);
    sb.setNum(rowNum, 3, s.grade_adv_m, S_DATA_NUM);
    sb.setNum(rowNum, 4, s.grade_adv_f, S_DATA_NUM);
    sb.setNum(rowNum, 5, s.grade_bench_m, S_DATA_NUM);
    sb.setNum(rowNum, 6, s.grade_bench_f, S_DATA_NUM);
    sb.setNum(rowNum, 7, s.grade_conn_m, S_DATA_NUM);
    sb.setNum(rowNum, 8, s.grade_conn_f, S_DATA_NUM);
    sb.setNum(rowNum, 9, s.grade_dev_m, S_DATA_NUM);
    sb.setNum(rowNum, 10, s.grade_dev_f, S_DATA_NUM);
    sb.setNum(rowNum, 11, s.grade_emg_m, S_DATA_NUM);
    sb.setNum(rowNum, 12, s.grade_emg_f, S_DATA_NUM);

    const mSum = s.grade_adv_m + s.grade_bench_m + s.grade_conn_m + s.grade_dev_m + s.grade_emg_m;
    const fSum = s.grade_adv_f + s.grade_bench_f + s.grade_conn_f + s.grade_dev_f + s.grade_emg_f;
    sb.setFormula(rowNum, 13, `C${rowNum}+E${rowNum}+G${rowNum}+I${rowNum}+K${rowNum}`, mSum, S_DATA_TOT);
    sb.setFormula(rowNum, 14, `D${rowNum}+F${rowNum}+H${rowNum}+J${rowNum}+L${rowNum}`, fSum, S_DATA_TOT);
    sb.setFormula(rowNum, 15, `M${rowNum}+N${rowNum}`, mSum + fSum, S_DATA_TOT);
  }
  const fgEndRow = fgStartRow + n - 1;
  const fgTotRow = fgEndRow + 1;
  const fgCombRow = fgTotRow + 1;

  sb.setStr(fgTotRow, 2, 'TOTAL', S_DATA_TOT);
  const fgCachedCols = [
    group.totals.gradeAdvM,
    group.totals.gradeAdvF,
    group.totals.gradeBenchM,
    group.totals.gradeBenchF,
    group.totals.gradeConnM,
    group.totals.gradeConnF,
    group.totals.gradeDevM,
    group.totals.gradeDevF,
    group.totals.gradeEmgM,
    group.totals.gradeEmgF,
  ];
  for (let idx = 0; idx < 10; idx++) {
    const col = 3 + idx;
    const cl = colLetter(col);
    sb.setFormula(fgTotRow, col, `SUM(${cl}${fgStartRow}:${cl}${fgEndRow})`, fgCachedCols[idx], S_DATA_TOT);
  }
  const fgAllM =
    group.totals.gradeAdvM + group.totals.gradeBenchM + group.totals.gradeConnM + group.totals.gradeDevM + group.totals.gradeEmgM;
  const fgAllF =
    group.totals.gradeAdvF + group.totals.gradeBenchF + group.totals.gradeConnF + group.totals.gradeDevF + group.totals.gradeEmgF;
  sb.setFormula(fgTotRow, 13, `SUM(M${fgStartRow}:M${fgEndRow})`, fgAllM, S_DATA_TOT);
  sb.setFormula(fgTotRow, 14, `SUM(N${fgStartRow}:N${fgEndRow})`, fgAllF, S_DATA_TOT);
  sb.setFormula(fgTotRow, 15, `M${fgTotRow}+N${fgTotRow}`, fgAllM + fgAllF, S_DATA_TOT);

  sb.setRowHeight(fgCombRow, 21);
  sb.setStr(fgCombRow, 2, 'TOTAL MALE & FEMALE', S_YELLOW_TOT);
  const fgCombCached = [
    group.totals.gradeAdvM + group.totals.gradeAdvF,
    group.totals.gradeBenchM + group.totals.gradeBenchF,
    group.totals.gradeConnM + group.totals.gradeConnF,
    group.totals.gradeDevM + group.totals.gradeDevF,
    group.totals.gradeEmgM + group.totals.gradeEmgF,
  ];
  for (let t = 0; t < 5; t++) {
    const c1 = 3 + t * 2;
    const c2 = c1 + 1;
    sb.setFormula(fgCombRow, c1, `${colLetter(c1)}${fgTotRow}+${colLetter(c2)}${fgTotRow}`, fgCombCached[t], S_YELLOW_TOT);
    sb.merge(fgCombRow, c1, fgCombRow, c2, S_YELLOW_TOT);
  }
  sb.setBlank(fgCombRow, 13, S_DATA_TOT);
  sb.setBlank(fgCombRow, 14, S_DATA_TOT);
  sb.setFormula(fgCombRow, 15, `C${fgCombRow}+E${fgCombRow}+G${fgCombRow}+I${fgCombRow}+K${fgCombRow}`, fgAllM + fgAllF, S_YELLOW_TOT);

  // =========================================================================
  // BLOCK V: NOTES / REMARKS
  // =========================================================================
  const noteHdrRow = fgCombRow + 2;
  sb.setRowHeight(noteHdrRow, 20);
  sb.setStr(noteHdrRow, 2, 'V. NOTES / REMARKS', S_NOTE_HDR);
  sb.merge(noteHdrRow, 2, noteHdrRow, 15, S_NOTE_HDR);

  const noteLines = group.note
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (noteLines.length === 0) {
    sb.setRowHeight(noteHdrRow + 1, 22);
    sb.setStr(noteHdrRow + 1, 2, '(No remarks recorded)', S_NOTE_TXT);
    sb.merge(noteHdrRow + 1, 2, noteHdrRow + 1, 15, S_NOTE_TXT);
  } else {
    for (let i = 0; i < noteLines.length; i++) {
      const nr = noteHdrRow + 1 + i;
      sb.setRowHeight(nr, 20);
      sb.setStr(nr, 2, noteLines[i], S_NOTE_TXT);
      sb.merge(nr, 2, nr, 15, S_NOTE_TXT);
    }
  }

  return sb.toXml(maxCols);
}

export async function generateConsolidatorXlsx(
  groups: SubjectConsolidationGroup[],
  schoolName = 'Biliran National Agricultural High School'
): Promise<Uint8Array> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const multiTerm = new Set(groups.map((g) => `${g.schoolYear}|${g.term}`)).size > 1;

  const sheetEntries: { id: number; name: string; xml: string }[] = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const rawName = multiTerm ? `${g.subject} (${g.term.replace('TERM', 'T')})` : g.subject;
    const safeName = sanitizeSheetName(rawName, usedNames);
    sheetEntries.push({
      id: i + 1,
      name: safeName,
      xml: buildSubjectWorksheetXml(g, schoolName),
    });
  }

  const contentTypeOverrides = sheetEntries
    .map(
      (s) =>
        `  <Override PartName="/xl/worksheets/sheet${s.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${contentTypeOverrides}
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const sheetsTag = sheetEntries
    .map((s) => `    <sheet name="${xmlEsc(s.name)}" sheetId="${s.id}" r:id="rId${s.id}"/>`)
    .join('\n');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${sheetsTag}
  </sheets>
</workbook>`
  );

  const wbRels = sheetEntries
    .map(
      (s) =>
        `  <Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`
    )
    .join('\n');

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${wbRels}
  <Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file('xl/styles.xml', STYLES_XML);

  for (const s of sheetEntries) {
    zip.file(`xl/worksheets/sheet${s.id}.xml`, s.xml);
  }

  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
