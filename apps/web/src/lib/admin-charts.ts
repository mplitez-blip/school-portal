import type { Category, DailyAccessPoint, Resource, Subcategory } from '@school-portal/shared';

const SVG_NS = 'http://www.w3.org/2000/svg';

const CATEGORY_COLORS = [
  '#0f4c5c', // Primary teal
  '#ea580c', // Warm orange
  '#2563eb', // Cobalt blue
  '#059669', // Emerald
  '#7c3aed', // Violet
  '#d97706', // Amber
  '#db2777', // Rose
  '#475569', // Slate
];

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function formatFullDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function niceMax(rawMax: number): number {
  if (rawMax <= 0) return 4;
  if (rawMax <= 4) return 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  let nice = 1;
  if (normalized <= 1.2) nice = 1.2;
  else if (normalized <= 1.6) nice = 1.6;
  else if (normalized <= 2) nice = 2;
  else if (normalized <= 4) nice = 4;
  else if (normalized <= 5) nice = 5;
  else if (normalized <= 8) nice = 8;
  else nice = 10;
  return Math.max(4, Math.ceil(nice * magnitude));
}

function buildPolylinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function buildAreaPath(points: Array<{ x: number; y: number }>, baselineY: number): string {
  if (points.length === 0) return '';
  const line = buildPolylinePath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${line} L${last.x.toFixed(1)},${baselineY.toFixed(1)} L${first.x.toFixed(1)},${baselineY.toFixed(1)} Z`;
}

export function renderDailyTrendChart(
  container: HTMLElement,
  allDaily: DailyAccessPoint[],
  rangeDays: 14 | 30
): void {
  const points = allDaily.slice(-rangeDays);
  if (points.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No daily activity recorded yet.';
    container.replaceChildren(empty);
    return;
  }

  const totalDownloads = points.reduce((sum, p) => sum + p.downloads, 0);
  const totalLinks = points.reduce((sum, p) => sum + p.linkVisits, 0);
  const peakVal = points.reduce((m, p) => Math.max(m, p.downloads, p.linkVisits), 0);
  const yMax = niceMax(peakVal);

  // Legend strip
  const legend = document.createElement('div');
  legend.className = 'chart-legend';

  const dlLegend = document.createElement('span');
  dlLegend.className = 'chart-legend-item';
  const dlDot = document.createElement('span');
  dlDot.className = 'chart-dot chart-dot-file';
  dlLegend.append(dlDot, document.createTextNode(`File Downloads (${totalDownloads.toLocaleString()})`));

  const linkLegend = document.createElement('span');
  linkLegend.className = 'chart-legend-item';
  const linkDot = document.createElement('span');
  linkDot.className = 'chart-dot chart-dot-link';
  linkLegend.append(linkDot, document.createTextNode(`Link Visits (${totalLinks.toLocaleString()})`));

  legend.append(dlLegend, linkLegend);

  // SVG chart
  const width = 720;
  const height = 250;
  const padLeft = 44;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const baselineY = padTop + plotH;

  const stage = document.createElement('div');
  stage.className = 'trend-chart-stage';

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'trend-chart-svg',
    role: 'img',
    'aria-label': `Daily activity over the last ${points.length} days: ${totalDownloads} file downloads and ${totalLinks} link visits.`,
  });

  // Gradients
  const defs = svgEl('defs');
  const dlGrad = svgEl('linearGradient', { id: 'trend-grad-file', x1: '0', y1: '0', x2: '0', y2: '1' });
  dlGrad.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#0f4c5c', 'stop-opacity': '0.24' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#0f4c5c', 'stop-opacity': '0.01' })
  );
  const linkGrad = svgEl('linearGradient', { id: 'trend-grad-link', x1: '0', y1: '0', x2: '0', y2: '1' });
  linkGrad.append(
    svgEl('stop', { offset: '0%', 'stop-color': '#ea580c', 'stop-opacity': '0.22' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#ea580c', 'stop-opacity': '0.01' })
  );
  defs.append(dlGrad, linkGrad);
  svg.append(defs);

  // Horizontal grid lines + Y labels (4 intervals)
  const ySteps = 4;
  for (let i = 0; i <= ySteps; i += 1) {
    const ratio = i / ySteps;
    const val = Math.round(yMax * (1 - ratio));
    const y = padTop + plotH * ratio;
    svg.append(
      svgEl('line', {
        x1: padLeft,
        y1: y.toFixed(1),
        x2: width - padRight,
        y2: y.toFixed(1),
        class: i === ySteps ? 'chart-axis-line' : 'chart-grid-line',
      })
    );
    const label = svgEl('text', {
      x: padLeft - 8,
      y: (y + 4).toFixed(1),
      'text-anchor': 'end',
      class: 'chart-tick-label',
    });
    label.textContent = String(val);
    svg.append(label);
  }

  const xStep = points.length > 1 ? plotW / (points.length - 1) : 0;
  const xFor = (idx: number) => (points.length === 1 ? padLeft + plotW / 2 : padLeft + idx * xStep);
  const yFor = (val: number) => baselineY - (Math.max(0, val) / yMax) * plotH;

  const dlCoords = points.map((p, idx) => ({ x: xFor(idx), y: yFor(p.downloads) }));
  const linkCoords = points.map((p, idx) => ({ x: xFor(idx), y: yFor(p.linkVisits) }));

  // X axis labels (evenly spaced ~6 ticks)
  const labelStride = points.length <= 14 ? 2 : 5;
  for (let i = 0; i < points.length; i += 1) {
    const isFirst = i === 0;
    const isLast = i === points.length - 1;
    const isTick = i % labelStride === 0;
    if (!isFirst && !isLast && !isTick) continue;
    // Avoid colliding with last label
    if (!isLast && points.length - 1 - i < Math.ceil(labelStride / 2)) continue;

    const text = svgEl('text', {
      x: xFor(i).toFixed(1),
      y: (height - 10).toFixed(1),
      'text-anchor': isFirst ? 'start' : isLast ? 'end' : 'middle',
      class: 'chart-tick-label',
    });
    text.textContent = formatShortDate(points[i].date);
    svg.append(text);
  }

  // Area fills & series lines
  svg.append(svgEl('path', { d: buildAreaPath(dlCoords, baselineY), fill: 'url(#trend-grad-file)' }));
  svg.append(svgEl('path', { d: buildAreaPath(linkCoords, baselineY), fill: 'url(#trend-grad-link)' }));
  svg.append(
    svgEl('path', {
      d: buildPolylinePath(dlCoords),
      fill: 'none',
      stroke: '#0f4c5c',
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );
  svg.append(
    svgEl('path', {
      d: buildPolylinePath(linkCoords),
      fill: 'none',
      stroke: '#ea580c',
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    })
  );

  // Hover indicator elements
  const crosshair = svgEl('line', {
    x1: 0,
    y1: padTop,
    x2: 0,
    y2: baselineY,
    class: 'chart-crosshair',
    visibility: 'hidden',
  });
  const dlDotActive = svgEl('circle', {
    cx: 0,
    cy: 0,
    r: 5,
    fill: '#0f4c5c',
    stroke: '#ffffff',
    'stroke-width': 2,
    visibility: 'hidden',
  });
  const linkDotActive = svgEl('circle', {
    cx: 0,
    cy: 0,
    r: 5,
    fill: '#ea580c',
    stroke: '#ffffff',
    'stroke-width': 2,
    visibility: 'hidden',
  });
  svg.append(crosshair, dlDotActive, linkDotActive);

  // Static subtle points when points <= 14 or non-zero
  for (let i = 0; i < points.length; i += 1) {
    if (points[i].downloads > 0 || points.length <= 14) {
      svg.append(
        svgEl('circle', {
          cx: dlCoords[i].x.toFixed(1),
          cy: dlCoords[i].y.toFixed(1),
          r: points[i].downloads > 0 ? 3 : 2,
          fill: '#0f4c5c',
          opacity: points[i].downloads > 0 ? '0.9' : '0.35',
        })
      );
    }
    if (points[i].linkVisits > 0 || points.length <= 14) {
      svg.append(
        svgEl('circle', {
          cx: linkCoords[i].x.toFixed(1),
          cy: linkCoords[i].y.toFixed(1),
          r: points[i].linkVisits > 0 ? 3 : 2,
          fill: '#ea580c',
          opacity: points[i].linkVisits > 0 ? '0.9' : '0.35',
        })
      );
    }
  }

  // Tooltip element
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;

  const showPoint = (idx: number) => {
    const pt = points[idx];
    const x = dlCoords[idx].x;
    crosshair.setAttribute('x1', x.toFixed(1));
    crosshair.setAttribute('x2', x.toFixed(1));
    crosshair.setAttribute('visibility', 'visible');

    dlDotActive.setAttribute('cx', x.toFixed(1));
    dlDotActive.setAttribute('cy', dlCoords[idx].y.toFixed(1));
    dlDotActive.setAttribute('visibility', 'visible');

    linkDotActive.setAttribute('cx', x.toFixed(1));
    linkDotActive.setAttribute('cy', linkCoords[idx].y.toFixed(1));
    linkDotActive.setAttribute('visibility', 'visible');

    const title = document.createElement('div');
    title.className = 'chart-tooltip-date';
    title.textContent = formatFullDate(pt.date);

    const row1 = document.createElement('div');
    row1.className = 'chart-tooltip-row';
    const d1 = document.createElement('span');
    d1.className = 'chart-dot chart-dot-file';
    row1.append(d1, document.createTextNode(`Downloads: ${pt.downloads.toLocaleString()}`));

    const row2 = document.createElement('div');
    row2.className = 'chart-tooltip-row';
    const d2 = document.createElement('span');
    d2.className = 'chart-dot chart-dot-link';
    row2.append(d2, document.createTextNode(`Link Visits: ${pt.linkVisits.toLocaleString()}`));

    const row3 = document.createElement('div');
    row3.className = 'chart-tooltip-total';
    row3.textContent = `Total: ${pt.total.toLocaleString()}`;

    tooltip.replaceChildren(title, row1, row2, row3);
    tooltip.hidden = false;

    const pctX = (x / width) * 100;
    tooltip.style.left = `${pctX.toFixed(2)}%`;
    tooltip.classList.toggle('align-right', pctX > 68);
    tooltip.classList.toggle('align-left', pctX < 28);
  };

  const hidePoint = () => {
    crosshair.setAttribute('visibility', 'hidden');
    dlDotActive.setAttribute('visibility', 'hidden');
    linkDotActive.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
  };

  // Interactive invisible hit columns for mouse + keyboard focus
  const colW = points.length > 1 ? xStep : plotW;
  for (let i = 0; i < points.length; i += 1) {
    const cx = xFor(i);
    const rx = Math.max(padLeft, cx - colW / 2);
    const rw = Math.min(width - padRight, cx + colW / 2) - rx;
    const hit = svgEl('rect', {
      x: rx.toFixed(1),
      y: padTop,
      width: Math.max(4, rw).toFixed(1),
      height: plotH,
      fill: 'transparent',
      class: 'chart-hit-col',
      tabindex: '0',
      role: 'button',
      'aria-label': `${formatFullDate(points[i].date)}: ${points[i].downloads} downloads, ${points[i].linkVisits} link visits`,
    });
    hit.addEventListener('mouseenter', () => showPoint(i));
    hit.addEventListener('focus', () => showPoint(i));
    hit.addEventListener('blur', hidePoint);
    svg.append(hit);
  }

  svg.addEventListener('mouseleave', hidePoint);
  stage.append(svg, tooltip);

  const nodes: HTMLElement[] = [legend, stage];
  if (totalDownloads + totalLinks === 0) {
    const note = document.createElement('p');
    note.className = 'chart-empty-note';
    note.textContent = 'No teacher downloads or link visits recorded in this period yet — activity updates automatically as teachers use the portal.';
    nodes.push(note);
  }

  container.replaceChildren(...nodes);
}

export function renderTopResourcesChart(
  container: HTMLElement,
  resources: Resource[],
  categories: Category[]
): void {
  if (resources.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No resources added yet. Upload files or add links to see top usage here.';
    container.replaceChildren(empty);
    return;
  }

  const catNames = new Map(categories.map((c) => [c.id, c.name]));
  const ranked = [...resources]
    .sort((a, b) => {
      const diff = (b.accessCount ?? 0) - (a.accessCount ?? 0);
      if (diff !== 0) return diff;
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, 10);

  const maxCount = Math.max(1, ...ranked.map((r) => r.accessCount ?? 0));
  const totalTop = ranked.reduce((sum, r) => sum + (r.accessCount ?? 0), 0);

  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  const fItem = document.createElement('span');
  fItem.className = 'chart-legend-item';
  const fDot = document.createElement('span');
  fDot.className = 'chart-dot chart-dot-file';
  fItem.append(fDot, document.createTextNode('File Download'));

  const lItem = document.createElement('span');
  lItem.className = 'chart-legend-item';
  const lDot = document.createElement('span');
  lDot.className = 'chart-dot chart-dot-link';
  lItem.append(lDot, document.createTextNode('External Link'));
  legend.append(fItem, lItem);

  const list = document.createElement('ol');
  list.className = 'hbar-list';

  for (let i = 0; i < ranked.length; i += 1) {
    const res = ranked[i];
    const count = res.accessCount ?? 0;
    const pct = totalTop > 0 ? Math.max(count > 0 ? 4 : 0, (count / maxCount) * 100) : 0;

    const li = document.createElement('li');
    li.className = 'hbar-row';

    const head = document.createElement('div');
    head.className = 'hbar-head';

    const labelWrap = document.createElement('div');
    labelWrap.className = 'hbar-title-wrap';

    const rank = document.createElement('span');
    rank.className = 'hbar-rank';
    rank.textContent = `#${i + 1}`;

    const title = document.createElement('span');
    title.className = 'hbar-title';
    title.textContent = res.title;
    title.title = res.title;

    const catTag = document.createElement('span');
    catTag.className = 'hbar-cat';
    catTag.textContent = catNames.get(res.categoryId) || '';

    labelWrap.append(rank, title);
    if (catTag.textContent) labelWrap.append(catTag);

    const val = document.createElement('span');
    val.className = 'hbar-val';
    const unit = res.type === 'file' ? (count === 1 ? 'download' : 'downloads') : count === 1 ? 'visit' : 'visits';
    val.textContent = `${count.toLocaleString()} ${unit}`;

    head.append(labelWrap, val);

    const track = document.createElement('div');
    track.className = 'hbar-track';

    const fill = document.createElement('div');
    fill.className = `hbar-fill ${res.type === 'file' ? 'hbar-fill-file' : 'hbar-fill-link'}`;
    fill.style.width = `${pct.toFixed(1)}%`;

    track.append(fill);
    li.append(head, track);
    list.append(li);
  }

  const nodes: HTMLElement[] = [legend, list];
  if (totalTop === 0) {
    const note = document.createElement('p');
    note.className = 'chart-empty-note';
    note.textContent = 'All resources currently have 0 recorded accesses. Bars will fill in automatically as teachers open items.';
    nodes.push(note);
  }

  container.replaceChildren(...nodes);
}

export function renderCategoryBreakdownChart(
  container: HTMLElement,
  categories: Category[],
  subcategories: Subcategory[],
  resources: Resource[]
): void {
  if (categories.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No categories configured yet.';
    container.replaceChildren(empty);
    return;
  }

  const catStats = categories.map((cat, idx) => {
    const catResources = resources.filter((r) => r.categoryId === cat.id);
    const accesses = catResources.reduce((sum, r) => sum + (r.accessCount ?? 0), 0);
    const subs = subcategories
      .filter((s) => s.categoryId === cat.id)
      .map((sub) => {
        const subRes = catResources.filter((r) => r.subcategoryId === sub.id);
        return {
          id: sub.id,
          name: sub.name,
          itemCount: subRes.length,
          accesses: subRes.reduce((sum, r) => sum + (r.accessCount ?? 0), 0),
        };
      });

    return {
      id: cat.id,
      name: cat.name,
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
      itemCount: catResources.length,
      accesses,
      subs,
    };
  });

  const totalAccesses = catStats.reduce((sum, c) => sum + c.accesses, 0);
  const totalItems = catStats.reduce((sum, c) => sum + c.itemCount, 0);
  const useAccessMetric = totalAccesses > 0;
  const metricTotal = useAccessMetric ? totalAccesses : totalItems;

  const layout = document.createElement('div');
  layout.className = 'donut-layout';

  // Left: Donut SVG
  const donutWrap = document.createElement('div');
  donutWrap.className = 'donut-wrap';

  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 76;
  const strokeWidth = 28;
  const circumference = 2 * Math.PI * radius;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    class: 'donut-svg',
    role: 'img',
    'aria-label': useAccessMetric
      ? `Accesses by category: ${totalAccesses} total accesses across ${categories.length} categories.`
      : `Resources by category: ${totalItems} total resources across ${categories.length} categories.`,
  });

  // Base track ring
  svg.append(
    svgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: 'none',
      stroke: '#e2e8f0',
      'stroke-width': strokeWidth,
    })
  );

  // Center readout
  const centerNum = svgEl('text', {
    x: cx,
    y: cy - 3,
    'text-anchor': 'middle',
    class: 'donut-center-num',
  });
  centerNum.textContent = metricTotal.toLocaleString();

  const centerSub = svgEl('text', {
    x: cx,
    y: cy + 16,
    'text-anchor': 'middle',
    class: 'donut-center-label',
  });
  centerSub.textContent = useAccessMetric ? 'Total Accesses' : 'Total Resources';

  const sliceEls = new Map<string, SVGCircleElement>();
  const rowEls = new Map<string, HTMLLIElement>();

  const resetHighlight = () => {
    centerNum.textContent = metricTotal.toLocaleString();
    centerSub.textContent = useAccessMetric ? 'Total Accesses' : 'Total Resources';
    for (const el of sliceEls.values()) el.classList.remove('is-dimmed', 'is-active');
    for (const el of rowEls.values()) el.classList.remove('is-active');
  };

  const highlightCategory = (catId: string) => {
    const stat = catStats.find((c) => c.id === catId);
    if (!stat) return;
    const val = useAccessMetric ? stat.accesses : stat.itemCount;
    const pct = metricTotal > 0 ? Math.round((val / metricTotal) * 100) : 0;
    centerNum.textContent = `${pct}%`;
    centerSub.textContent = stat.name.length > 16 ? `${stat.name.slice(0, 15)}…` : stat.name;

    for (const [id, el] of sliceEls.entries()) {
      el.classList.toggle('is-active', id === catId);
      el.classList.toggle('is-dimmed', id !== catId);
    }
    for (const [id, el] of rowEls.entries()) {
      el.classList.toggle('is-active', id === catId);
    }
  };

  let cumulativeOffset = 0;
  for (const stat of catStats) {
    const val = useAccessMetric ? stat.accesses : stat.itemCount;
    if (metricTotal <= 0 || val <= 0) continue;

    const segLen = (val / metricTotal) * circumference;
    const gap = catStats.filter((c) => (useAccessMetric ? c.accesses : c.itemCount) > 0).length > 1 ? 2.5 : 0;
    const visibleLen = Math.max(1, segLen - gap);

    const circle = svgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: 'none',
      stroke: stat.color,
      'stroke-width': strokeWidth,
      'stroke-dasharray': `${visibleLen.toFixed(2)} ${(circumference - visibleLen).toFixed(2)}`,
      'stroke-dashoffset': (-cumulativeOffset).toFixed(2),
      transform: `rotate(-90 ${cx} ${cy})`,
      class: 'donut-slice',
      tabindex: '0',
      role: 'button',
      'aria-label': `${stat.name}: ${stat.accesses} accesses, ${stat.itemCount} items`,
    });

    circle.addEventListener('mouseenter', () => highlightCategory(stat.id));
    circle.addEventListener('mouseleave', resetHighlight);
    circle.addEventListener('focus', () => highlightCategory(stat.id));
    circle.addEventListener('blur', resetHighlight);

    sliceEls.set(stat.id, circle);
    svg.append(circle);
    cumulativeOffset += segLen;
  }

  svg.append(centerNum, centerSub);
  donutWrap.append(svg);

  // Right: Category & Subcategory Breakdown
  const breakdownList = document.createElement('ul');
  breakdownList.className = 'cat-breakdown-list';

  for (const stat of catStats) {
    const val = useAccessMetric ? stat.accesses : stat.itemCount;
    const pct = metricTotal > 0 ? Math.round((val / metricTotal) * 100) : 0;

    const li = document.createElement('li');
    li.className = 'cat-breakdown-item';
    li.addEventListener('mouseenter', () => highlightCategory(stat.id));
    li.addEventListener('mouseleave', resetHighlight);
    rowEls.set(stat.id, li);

    const topRow = document.createElement('div');
    topRow.className = 'cat-breakdown-head';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'cat-breakdown-name';

    const swatch = document.createElement('span');
    swatch.className = 'chart-dot';
    swatch.style.background = stat.color;

    const name = document.createElement('strong');
    name.textContent = stat.name;

    nameWrap.append(swatch, name);

    const metrics = document.createElement('span');
    metrics.className = 'cat-breakdown-metrics';
    metrics.textContent = `${stat.accesses.toLocaleString()} ${stat.accesses === 1 ? 'access' : 'accesses'} · ${stat.itemCount} ${stat.itemCount === 1 ? 'item' : 'items'} (${pct}%)`;

    topRow.append(nameWrap, metrics);
    li.append(topRow);

    // Nested subcategory bars
    if (stat.subs.length > 0) {
      const subWrap = document.createElement('div');
      subWrap.className = 'subcat-bars';
      const subMax = Math.max(
        1,
        ...stat.subs.map((s) => (useAccessMetric ? s.accesses : s.itemCount))
      );

      for (const sub of stat.subs) {
        const subRow = document.createElement('div');
        subRow.className = 'subcat-bar-row';

        const subTop = document.createElement('div');
        subTop.className = 'subcat-bar-head';

        const subName = document.createElement('span');
        subName.textContent = sub.name;

        const subVal = document.createElement('span');
        subVal.className = 'subcat-bar-val';
        subVal.textContent = `${sub.accesses.toLocaleString()} · ${sub.itemCount} ${sub.itemCount === 1 ? 'item' : 'items'}`;

        subTop.append(subName, subVal);

        const subTrack = document.createElement('div');
        subTrack.className = 'subcat-bar-track';

        const subMetric = useAccessMetric ? sub.accesses : sub.itemCount;
        const subPct = subMetric > 0 ? Math.max(5, (subMetric / subMax) * 100) : 0;
        const subFill = document.createElement('div');
        subFill.className = 'subcat-bar-fill';
        subFill.style.width = `${subPct.toFixed(1)}%`;
        subFill.style.background = stat.color;

        subTrack.append(subFill);
        subRow.append(subTop, subTrack);
        subWrap.append(subRow);
      }

      li.append(subWrap);
    }

    breakdownList.append(li);
  }

  layout.append(donutWrap, breakdownList);

  const nodes: HTMLElement[] = [layout];
  if (!useAccessMetric && totalItems > 0) {
    const note = document.createElement('p');
    note.className = 'chart-empty-note';
    note.textContent = 'Showing resource distribution by category until teacher downloads and visits are recorded.';
    nodes.push(note);
  }

  container.replaceChildren(...nodes);
}
