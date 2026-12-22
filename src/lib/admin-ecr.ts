import type { CoordinatorAccount, EcrSubmission } from '../shared';
import {
  createCoordinator,
  deleteAllEcrSubmissions,
  deleteCoordinator,
  deleteEcrSubmission,
  fetchCoordinators,
  fetchEcrConfig,
  fetchEcrSubmissions,
  resetCoordinatorPassword,
  updateEcrConfig,
} from './api';

export interface EcrAdminController {
  refresh: () => Promise<void>;
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function generateRandomKey(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (const b of bytes) suffix += chars[b % chars.length];
  const yr = new Date().getFullYear();
  return `bnahs-ecr-${yr}-${suffix}`;
}

export function initEcrAdminPanel(getToken: () => string | null): EcrAdminController {
  const configForm = document.getElementById('ecr-config-form') as HTMLFormElement | null;
  const keyInput = document.getElementById('ecr-key-input') as HTMLInputElement | null;
  const genKeyBtn = document.getElementById('ecr-gen-key-btn') as HTMLButtonElement | null;
  const openCheckbox = document.getElementById('ecr-open-checkbox') as HTMLInputElement | null;
  const saveConfigBtn = document.getElementById('ecr-save-config-btn') as HTMLButtonElement | null;
  const configStatus = document.getElementById('ecr-config-status') as HTMLDivElement | null;
  const endpointCode = document.getElementById('ecr-endpoint-url') as HTMLElement | null;

  const termFilter = document.getElementById('ecr-filter-term') as HTMLSelectElement | null;
  const searchInput = document.getElementById('ecr-filter-search') as HTMLInputElement | null;
  const refreshBtn = document.getElementById('ecr-refresh-btn') as HTMLButtonElement | null;
  const exportCsvBtn = document.getElementById('ecr-export-csv-btn') as HTMLButtonElement | null;
  const deleteAllBtn = document.getElementById('ecr-delete-all-btn') as HTMLButtonElement | null;
  const listStatus = document.getElementById('ecr-list-status') as HTMLDivElement | null;
  const tableBody = document.getElementById('ecr-submissions-tbody') as HTMLTableSectionElement | null;

  const kpiCount = document.getElementById('ecr-kpi-count') as HTMLElement | null;
  const kpiMps = document.getElementById('ecr-kpi-mps') as HTMLElement | null;
  const kpiPass = document.getElementById('ecr-kpi-pass') as HTMLElement | null;
  const kpiFail = document.getElementById('ecr-kpi-fail') as HTMLElement | null;

  const coordForm = document.getElementById('coord-create-form') as HTMLFormElement | null;
  const coordUsernameInput = document.getElementById('coord-username-input') as HTMLInputElement | null;
  const coordNameInput = document.getElementById('coord-name-input') as HTMLInputElement | null;
  const coordPasswordInput = document.getElementById('coord-password-input') as HTMLInputElement | null;
  const coordCreateBtn = document.getElementById('coord-create-btn') as HTMLButtonElement | null;
  const coordStatus = document.getElementById('coord-status') as HTMLDivElement | null;
  const coordTbody = document.getElementById('coord-accounts-tbody') as HTMLTableSectionElement | null;
  const coordLinkEl = document.getElementById('coord-portal-link') as HTMLAnchorElement | null;

  if (endpointCode) {
    endpointCode.textContent = `${window.location.origin}/api/ecr/submit`;
  }
  if (coordLinkEl) {
    coordLinkEl.href = '/coordinator';
    coordLinkEl.textContent = `${window.location.origin}/coordinator`;
  }

  let currentRows: EcrSubmission[] = [];

  function showMsg(el: HTMLDivElement | null, msg: string, kind: 'success' | 'error'): void {
    if (!el) return;
    el.textContent = msg;
    el.className = `status-msg ${kind === 'success' ? 'status-success' : 'status-error'}`;
    el.hidden = false;
  }

  function renderRows(rows: EcrSubmission[]): void {
    currentRows = rows;
    if (deleteAllBtn) deleteAllBtn.disabled = rows.length === 0;
    if (kpiCount) kpiCount.textContent = String(rows.length);

    let mpsSum = 0;
    let mpsCnt = 0;
    let totPass = 0;
    let totFail = 0;
    for (const r of rows) {
      if (typeof r.exam_mps === 'number' && Number.isFinite(r.exam_mps)) {
        mpsSum += r.exam_mps;
        mpsCnt += 1;
      }
      totPass += Number(r.passed_total || 0);
      totFail += Number(r.failed_total || 0);
    }
    if (kpiMps) kpiMps.textContent = mpsCnt > 0 ? `${((mpsSum / mpsCnt) * 100).toFixed(1)}%` : '—';
    if (kpiPass) kpiPass.textContent = String(totPass);
    if (kpiFail) kpiFail.textContent = String(totFail);

    if (!tableBody) return;
    tableBody.replaceChildren();

    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 9;
      td.style.textAlign = 'center';
      td.style.padding = '1.25rem';
      td.style.color = 'var(--text-muted, #64748b)';
      td.textContent = 'No E-Class Record submissions found yet.';
      tr.appendChild(td);
      tableBody.appendChild(tr);
      return;
    }

    for (const row of rows) {
      const tr = document.createElement('tr');

      const cells: string[] = [
        `${row.school_year} (${row.term})`,
        row.grade_section,
        row.subject,
        row.teacher || '—',
        `${row.exam_tot_all} (${row.exam_tot_m}M/${row.exam_tot_f}F)`,
        typeof row.exam_mps === 'number' ? `${(row.exam_mps * 100).toFixed(1)}%` : '—',
        `${row.passed_total} / ${row.failed_total}`,
        row.updated_at ? new Date(row.updated_at).toLocaleString() : '—',
      ];

      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }

      const actTd = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const token = getToken();
        if (!token) return;
        const ok = window.confirm(
          `Delete submission for ${row.grade_section} - ${row.subject} (${row.term})?`
        );
        if (!ok) return;
        delBtn.disabled = true;
        try {
          await deleteEcrSubmission(token, row.id);
          await loadSubmissions();
          showMsg(listStatus, 'Submission removed.', 'success');
        } catch (err) {
          showMsg(listStatus, err instanceof Error ? err.message : 'Could not delete submission.', 'error');
        } finally {
          delBtn.disabled = false;
        }
      });
      actTd.appendChild(delBtn);
      tr.appendChild(actTd);

      tableBody.appendChild(tr);
    }
  }

  async function loadConfig(): Promise<void> {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetchEcrConfig(token);
      if (keyInput) keyInput.value = res.config.submissionKey;
      if (openCheckbox) openCheckbox.checked = res.config.submissionsOpen;
    } catch (err) {
      showMsg(configStatus, err instanceof Error ? err.message : 'Could not load ECR settings.', 'error');
    }
  }

  async function loadSubmissions(): Promise<void> {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetchEcrSubmissions(token, {
        term: termFilter?.value || undefined,
        search: searchInput?.value.trim() || undefined,
      });
      renderRows(res.submissions);
    } catch (err) {
      showMsg(listStatus, err instanceof Error ? err.message : 'Could not load submissions.', 'error');
    }
  }

  function renderCoordinators(list: CoordinatorAccount[]): void {
    if (!coordTbody) return;
    coordTbody.replaceChildren();
    if (list.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.style.textAlign = 'center';
      td.style.padding = '1rem';
      td.style.color = 'var(--ink-muted, #64748b)';
      td.textContent = 'No coordinator accounts provisioned yet.';
      tr.appendChild(td);
      coordTbody.appendChild(tr);
      return;
    }

    for (const acc of list) {
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid var(--border, #e2e8f0)';

      const tdUser = document.createElement('td');
      tdUser.style.padding = '0.5rem';
      const codeEl = document.createElement('code');
      codeEl.textContent = acc.username;
      tdUser.appendChild(codeEl);

      const tdName = document.createElement('td');
      tdName.style.padding = '0.5rem';
      tdName.textContent = acc.displayName || '—';

      const tdCreated = document.createElement('td');
      tdCreated.style.padding = '0.5rem';
      tdCreated.textContent = acc.createdAt ? new Date(acc.createdAt).toLocaleDateString() : '—';

      const tdAct = document.createElement('td');
      tdAct.style.padding = '0.5rem';
      tdAct.style.display = 'flex';
      tdAct.style.gap = '0.4rem';
      tdAct.style.flexWrap = 'wrap';

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-secondary btn-sm';
      resetBtn.textContent = 'Reset Password';
      resetBtn.addEventListener('click', async () => {
        const token = getToken();
        if (!token) return;
        const nextPw = window.prompt(`Enter new password for "${acc.username}" (min 6 characters):`);
        if (!nextPw) return;
        if (nextPw.length < 6) {
          showMsg(coordStatus, 'Password must be at least 6 characters.', 'error');
          return;
        }
        resetBtn.disabled = true;
        try {
          await resetCoordinatorPassword(token, acc.id, nextPw);
          showMsg(coordStatus, `Password updated for "${acc.username}".`, 'success');
        } catch (err) {
          showMsg(coordStatus, err instanceof Error ? err.message : 'Could not reset password.', 'error');
        } finally {
          resetBtn.disabled = false;
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'Remove';
      delBtn.addEventListener('click', async () => {
        const token = getToken();
        if (!token) return;
        if (!window.confirm(`Remove coordinator account "${acc.username}"?`)) return;
        delBtn.disabled = true;
        try {
          await deleteCoordinator(token, acc.id);
          await loadCoordinators();
          showMsg(coordStatus, `Removed coordinator "${acc.username}".`, 'success');
        } catch (err) {
          showMsg(coordStatus, err instanceof Error ? err.message : 'Could not remove coordinator.', 'error');
        } finally {
          delBtn.disabled = false;
        }
      });

      tdAct.append(resetBtn, delBtn);
      tr.append(tdUser, tdName, tdCreated, tdAct);
      coordTbody.appendChild(tr);
    }
  }

  async function loadCoordinators(): Promise<void> {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetchCoordinators(token);
      renderCoordinators(res.coordinators);
    } catch (err) {
      showMsg(coordStatus, err instanceof Error ? err.message : 'Could not load coordinators.', 'error');
    }
  }

  coordForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = getToken();
    if (!token || !coordUsernameInput || !coordNameInput || !coordPasswordInput) return;
    if (coordStatus) coordStatus.hidden = true;

    const username = coordUsernameInput.value.trim();
    const displayName = coordNameInput.value.trim();
    const password = coordPasswordInput.value;

    if (username.length < 3 || password.length < 6) {
      showMsg(coordStatus, 'Username must be at least 3 chars and password at least 6 chars.', 'error');
      return;
    }

    if (coordCreateBtn) coordCreateBtn.disabled = true;
    try {
      const res = await createCoordinator(token, { username, displayName, password });
      coordForm.reset();
      await loadCoordinators();
      showMsg(
        coordStatus,
        `Provisioned coordinator "${res.coordinator.username}". Share /coordinator with their credentials.`,
        'success'
      );
    } catch (err) {
      showMsg(coordStatus, err instanceof Error ? err.message : 'Could not create coordinator.', 'error');
    } finally {
      if (coordCreateBtn) coordCreateBtn.disabled = false;
    }
  });

  genKeyBtn?.addEventListener('click', () => {
    if (keyInput) {
      keyInput.value = generateRandomKey();
      keyInput.focus();
    }
  });

  configForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = getToken();
    if (!token || !keyInput || !openCheckbox) return;
    if (configStatus) configStatus.hidden = true;

    const nextKey = keyInput.value.trim();
    if (nextKey.length < 4) {
      showMsg(configStatus, 'Submission key must be at least 4 characters.', 'error');
      return;
    }

    if (saveConfigBtn) saveConfigBtn.disabled = true;
    try {
      const res = await updateEcrConfig(token, {
        submissionKey: nextKey,
        submissionsOpen: openCheckbox.checked,
      });
      keyInput.value = res.config.submissionKey;
      openCheckbox.checked = res.config.submissionsOpen;
      showMsg(
        configStatus,
        `Saved! Active key is "${res.config.submissionKey}" (Submissions ${res.config.submissionsOpen ? 'OPEN' : 'CLOSED'}).`,
        'success'
      );
    } catch (err) {
      showMsg(configStatus, err instanceof Error ? err.message : 'Could not save ECR settings.', 'error');
    } finally {
      if (saveConfigBtn) saveConfigBtn.disabled = false;
    }
  });

  termFilter?.addEventListener('change', () => {
    void loadSubmissions();
  });

  let searchTimer: number | null = null;
  searchInput?.addEventListener('input', () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      void loadSubmissions();
    }, 250);
  });

  refreshBtn?.addEventListener('click', () => {
    void Promise.all([loadConfig(), loadSubmissions()]);
  });

  deleteAllBtn?.addEventListener('click', async () => {
    const token = getToken();
    if (!token) return;
    const ok = window.confirm(
      'Permanently delete ALL submitted term reports from the database?\n\nThis cannot be undone.'
    );
    if (!ok) return;
    deleteAllBtn.disabled = true;
    try {
      const res = await deleteAllEcrSubmissions(token);
      await loadSubmissions();
      showMsg(
        listStatus,
        `Deleted ${res.deleted} submitted term report${res.deleted === 1 ? '' : 's'}.`,
        'success'
      );
    } catch (err) {
      showMsg(
        listStatus,
        err instanceof Error ? err.message : 'Could not delete submitted term reports.',
        'error'
      );
      deleteAllBtn.disabled = currentRows.length === 0;
    }
  });

  exportCsvBtn?.addEventListener('click', () => {
    if (currentRows.length === 0) {
      showMsg(listStatus, 'No rows to export.', 'error');
      return;
    }
    const headers: Array<keyof EcrSubmission> = [
      'school_id', 'school_year', 'term', 'grade_section', 'track', 'subject_type', 'subject',
      'teacher', 'dept_head', 'ecr_version', 'exam_hps',
      'exam_adv_m', 'exam_adv_f', 'exam_adv_tot',
      'exam_bench_m', 'exam_bench_f', 'exam_bench_tot',
      'exam_conn_m', 'exam_conn_f', 'exam_conn_tot',
      'exam_dev_m', 'exam_dev_f', 'exam_dev_tot',
      'exam_emg_m', 'exam_emg_f', 'exam_emg_tot',
      'exam_tot_m', 'exam_tot_f', 'exam_tot_all',
      'exam_mean', 'exam_mps', 'exam_stdev',
      'grade_adv_m', 'grade_adv_f', 'grade_adv_tot',
      'grade_bench_m', 'grade_bench_f', 'grade_bench_tot',
      'grade_conn_m', 'grade_conn_f', 'grade_conn_tot',
      'grade_dev_m', 'grade_dev_f', 'grade_dev_tot',
      'grade_emg_m', 'grade_emg_f', 'grade_emg_tot',
      'grade_tot_m', 'grade_tot_f', 'grade_tot_all',
      'passed_total', 'failed_total', 'submitted_at', 'updated_at',
    ];
    const lines = [headers.join(',')];
    for (const r of currentRows) {
      lines.push(headers.map((k) => escapeCsvCell(r[k])).join(','));
    }
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ecr-submissions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  return {
    async refresh(): Promise<void> {
      await Promise.all([loadConfig(), loadSubmissions(), loadCoordinators()]);
    },
  };
}
