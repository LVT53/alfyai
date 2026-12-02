/* AlfyAI mockup page "activity": Your activity (the full view behind Settings > Your activity) and
   Administration > Analytics. English only in this round.

   Both views are built from ONE set of analytics pieces, all of them the kit's (README 6.10): a headline number
   (stat--headline, meter, legend), stat tiles (stat--tile), a chart, a data table, a period control.
   Demo data is in activity-data.js.

   Sections of this file:
     1. helpers
     2. formatting       ONE helper, fed by the page's language: every number and date goes through it
     3. the pieces       HTML builders: headline, tiles, chart, table, period control
     4. charts           plain SVG: columns (time) and bars (who or what), with a tooltip and a text summary
     5. app chrome       the kit's sidebar, phone header, drawer, account menu and log-out confirm around the frames
     6. Your activity    the full view, and the Settings summary beside it
     7. Administration   the page with its index, and the five Analytics panes
     8. state and events */
(function () {
	"use strict";
	const D = window.ACTIVITY_DATA;
	const CUR = D.CURRENT_MONTH;

	/* ================================================================ 1. helpers */
	const $ = (s, r) => (r || document).querySelector(s);
	const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
	const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	const ic = (name, size = 16, stroke = 2, cls = "") => `<i data-icon="${name}" data-size="${size}" data-stroke="${stroke}"${cls ? ` class="${cls}"` : ""}></i>`;
	const log = (m) => { if (window.kitLog) window.kitLog(m); };
	const icons = (el) => { if (window.kitIcons) window.kitIcons(el); };
	const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
	const isPhone = (el) => !!el.closest('[data-device="phone"]');
	const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);

	/* ================================================================ 2. formatting
	   Every number and date on this page is written by the functions below. They read the language from the
	   page (the harness's switch, or <html lang>), so changing the language changes 1,234 to 1 234, the dollar
	   sign's side, and "December 2026" to "2026. december", without a word of the page being translated. */
	const fmt = (function () {
		const lang = () => (window.kit && window.kit.state && window.kit.state.lang) || document.documentElement.lang || "en";
		const locale = () => (lang() === "hu" ? "hu-HU" : "en-GB"); // the app's own mapping (intlLocale)
		const cache = new Map();
		const memo = (kind, opts, make) => {
			const key = kind + locale() + JSON.stringify(opts);
			let f = cache.get(key);
			if (!f) cache.set(key, (f = make()));
			return f;
		};
		const nf = (opts) => memo("n", opts, () => new Intl.NumberFormat(locale(), opts));
		const df = (opts) => memo("d", opts, () => new Intl.DateTimeFormat(locale(), Object.assign({ timeZone: "UTC" }, opts)));
		const monthDate = (key) => new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, 1));
		const api = {
			lang,
			int: (n) => nf({ maximumFractionDigits: 0 }).format(n),
			num: (n, digits = 1) => nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n),
			usd: (n, digits = 2) => nf({ style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n),
			pct: (ratio, digits = 0) => nf({ style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(ratio),
			ms: (n) => (n == null ? "—" : api.int(n) + " ms"),
			// like the app's formatCompactNumber: whole numbers up to 9,999, then 131K, then 1.2M
			compact(n) {
				if (n >= 1e6) return nf({ notation: "compact", maximumFractionDigits: 1 }).format(n);
				if (n >= 1e4) return nf({ notation: "compact", maximumFractionDigits: 0 }).format(n);
				return api.int(n);
			},
			monthYear: (key) => df({ month: "long", year: "numeric" }).format(monthDate(key)),
			monthName: (key) => df({ month: "long" }).format(monthDate(key)),
			monthShort: (key) => df({ month: "short" }).format(monthDate(key)),
			day: (iso) => df({ day: "numeric", month: "short" }).format(new Date(iso + "T00:00:00Z")),
			date: (iso) => df({ dateStyle: "long" }).format(new Date(iso + "T00:00:00Z")),
		};
		return api;
	})();

	// the words for a period: a month key ("2026-12") or "all"
	const periodLabel = (k) => (k === "all" ? "All time" : k === CUR ? "This month" : fmt.monthYear(k));
	const prevMonth = (k) => { const i = D.MONTHS.indexOf(k); return i > 0 ? D.MONTHS[i - 1] : null; };
	const shiftMonth = (k, by) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1 + by, 1)).toISOString().slice(0, 7);
	const canPrev = (k) => k === "all" || D.MONTHS.indexOf(k) > 0;
	const canNext = (k) => k !== "all" && D.MONTHS.indexOf(k) < D.MONTHS.length - 1;
	// stepping back from "all time" enters the newest month; stepping forward from it does nothing (as today)
	function stepPeriod(k, dir) {
		if (k === "all") return dir < 0 ? D.MONTHS[D.MONTHS.length - 1] : "all";
		const i = D.MONTHS.indexOf(k) + dir;
		return i < 0 || i >= D.MONTHS.length ? k : D.MONTHS[i];
	}
	const costLabel = (k) => (k === "all" ? "Estimated cost, all time" : k === CUR ? "Estimated cost this month" : "Estimated cost in " + fmt.monthYear(k));
	function compareText(cur, prev, k) {
		if (!k || k === "all" || !prev || !(prev > 0)) return "";
		const prevKey = prevMonth(k);
		if (!prevKey) return "";
		const change = (cur - prev) / prev;
		const name = fmt.monthName(prevKey);
		if (Math.abs(change) < 0.005) return { icon: "minus", text: "The same as in " + name };
		return change > 0 ? { icon: "arrow-up", text: fmt.pct(change) + " more than in " + name } : { icon: "arrow-down", text: fmt.pct(-change) + " less than in " + name };
	}
	// the providers of a set of model rows, the top three named and the rest folded into one part
	function providerSplit(rows, key) {
		const by = {};
		rows.forEach((r) => { by[r.provider] = (by[r.provider] || 0) + r[key]; });
		const ranked = Object.keys(by).map((n) => ({ name: n, amount: by[n] })).filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
		const named = ranked.slice(0, 3);
		const rest = ranked.slice(3).reduce((a, p) => a + p.amount, 0);
		return rest > 0 ? named.concat([{ name: "Other providers", amount: rest }]) : named;
	}

	/* ================================================================ 3. the pieces (HTML) */

	/* ---- headline: the one number (kit stat--headline). `split` = [{name, amount}] or `meter` = {ratio} ---- */
	// a meter part is as wide as its share of the bar (1% at least, so a sliver still shows), less its share of the 2px gaps
	const partWidth = (share, n) => `calc(${share.toFixed(2)}% - ${(((n - 1) * 2 * share) / 100).toFixed(2)}px)`;
	function headlineHTML(h) {
		const cmp = h.compare ? `<span class="stat-compare">${ic(h.compare.icon, 14, 2)}<span>${esc(h.compare.text)}</span></span>` : "";
		const note = h.note ? `<span class="stat-compare">${esc(h.note)}</span>` : "";
		let part = "";
		if (h.split && h.split.length) {
			const total = sum(h.split, (p) => p.amount) || 1;
			const money = h.fmtAmount || fmt.usd;
			part = `<div class="meter meter--sm" role="img" aria-label="${esc(h.splitLabel + ": " + h.split.map((p) => p.name + " " + money(p.amount)).join(", "))}" style="margin-top: var(--space-md)">${h.split.map((p, i) => `<span class="meter-seg ramp-${i + 1}" style="--w: ${partWidth(Math.max((p.amount / total) * 100, 1), h.split.length)}"></span>`).join("")}</div>
				<ul class="legend legend--inline" style="margin-top: 10px">${h.split.map((p, i) => `<li class="ramp-${i + 1}"><span class="swatch"></span><span>${esc(p.name)}</span> <b>${money(p.amount)}</b></li>`).join("")}</ul>`;
		}
		if (h.meter) {
			const pct = Math.max(0, Math.min(100, Math.round(h.meter.ratio * 100)));
			part = `<div class="meter meter--sm" role="meter" aria-label="${esc(h.label)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" style="margin-top: var(--space-md)"><span class="meter-seg ramp-1" style="--w: ${pct}%"></span></div>`;
		}
		return `<div class="stat stat--headline"><span class="stat-num">${h.value}${h.of ? `<span class="stat-of">${h.of}</span>` : ""}</span>
			<span class="stat-label">${esc(h.label)}</span>${cmp}${note}${part}</div>`;
	}

	/* ---- tiles: [{value, label, note?, text?}] (kit stat-row of stat--tile) ---- */
	function tilesHTML(tiles) {
		return `<div class="act-tiles"><div class="stat-row" data-count="${tiles.length}">${tiles.map((t) => `<div class="stat stat--tile"><div class="stat-num${t.text ? " is-text" : ""}">${t.value}</div><div class="stat-label">${esc(t.label)}</div>${t.note ? `<div class="stat-note">${esc(t.note)}</div>` : ""}</div>`).join("")}</div></div>`;
	}

	/* ---- chart: the markup holds a plot box; drawCharts() fills it with SVG ---- */
	let chartSeq = 0;
	const CHARTS = new Map();
	// spec: {kind: "columns"|"bars", title, labels, series:[{name, tone, values, fmt?}], fmtTick, fmtValue, past (columns: every column but the last is an earlier period), controls (html), note, summary}
	function chartHTML(spec) {
		const id = "ch" + ++chartSeq;
		CHARTS.set(id, spec);
		const legend = spec.series.length > 1 ? `<ul class="legend legend--inline" aria-hidden="true">${spec.series.map((s) => `<li class="tone-${s.tone}"><span class="swatch"></span>${esc(s.name)}</li>`).join("")}</ul>` : "";
		const empty = spec.labels.length === 0 || Math.max(0, ...spec.series.flatMap((s) => s.values)) <= 0;
		return `<figure class="chart" data-chart-id="${id}">
			<div class="chart-head"><h3 class="block-title" id="${id}-t">${esc(spec.title)}</h3>${spec.controls || ""}</div>
			${empty ? `<p class="empty-line">Nothing to chart for this period yet.</p>` : `${legend}<div class="chart-plot" data-chart-plot="${id}"></div>${spec.note ? `<p class="chart-note">${esc(spec.note)}</p>` : ""}`}
		</figure>`;
	}

	/* ---- data table ----
	   spec: {id, label, cols:[{key, label, short?, kind, num?, inline?, bar?}], rows, total?, sort:{key,dir}, records?, dense?, limit?, expanded?}
	   kind: text | model | int | tokens | usd | ms | pct | mono | pill:<map> | bar */
	const PILLS = { status: { active: ["Active", "success"], disabled: ["Disabled", "neutral"], removed: ["Removed", "danger"] }, kind: { click: ["Click", "neutral"], command: ["Command", "neutral"], skill: ["Skill", "accent"] } };
	function cellHTML(col, row) {
		const v = row[col.key];
		switch (col.kind) {
			case "model": return `<span class="cell-model"><span class="model-icon" style="--icon-size: 22px" aria-hidden="true"><span class="model-icon-fallback">${esc(row.name.charAt(0))}</span></span><span><span class="cell-name">${esc(row.name)}</span>${row.provider && col.sub ? `<span class="cell-sub">${esc(row.provider)}</span>` : ""}${col.subKey && row[col.subKey] ? `<span class="cell-sub">${esc(row[col.subKey])}</span>` : ""}</span></span>`;
			case "text": return esc(v);
			case "mono": return `<span class="cell-mono">${esc(v)}</span>`;
			case "int": return v == null ? "—" : fmt.int(v);
			case "usd": return fmt.usd(v);
			case "ms": return fmt.ms(v);
			case "pct": return fmt.pct(v, v === 0 ? 0 : 1);
			case "pill": { const p = PILLS[col.pills][v]; return p ? `<span class="pill pill--${p[1]}">${p[0]}</span>` : ""; }
			case "bar": return `<div class="cell-bar"><div class="progress" aria-hidden="true"><div class="progress-bar" style="--value: ${Math.round(v * 100)}%"></div></div></div>`;
			default: return esc(v);
		}
	}
	function sortedRows(rows, sort) {
		if (!sort) return rows.slice();
		const dir = sort.dir === "asc" ? 1 : -1;
		return rows.slice().sort((a, b) => {
			const x = a[sort.key], y = b[sort.key];
			if (x == null && y == null) return 0;
			if (x == null) return 1;
			if (y == null) return -1;
			if (typeof x === "string") return x.localeCompare(y, fmt.lang() === "hu" ? "hu" : "en") * dir;
			return (x - y) * dir;
		});
	}
	function tableHTML(t) {
		const rows = sortedRows(t.rows, t.sort);
		const capped = t.limit && !t.expanded && rows.length > t.limit;
		const shown = capped ? rows.slice(0, t.limit) : rows;
		const keyOf = (c) => c.sortKey || c.key; // a column can sort by another field (a month by its order, not its name)
		const head = t.cols.map((c) => {
			const sorted = t.sort && t.sort.key === keyOf(c);
			const arrow = sorted ? ic(t.sort.dir === "asc" ? "arrow-up" : "arrow-down", 13, 2.2) : "";
			const inner = c.sortable === false ? esc(c.label) : `<button type="button" class="table-sort" data-act="sort" data-table="${t.id}" data-key="${keyOf(c)}" data-focus="sort:${t.id}:${keyOf(c)}">${esc(c.label)}${arrow}</button>`;
			return `<th scope="col" class="${c.num ? "table-num" : ""}"${sorted ? ` aria-sort="${t.sort.dir === "asc" ? "ascending" : "descending"}"` : ""}>${inner}</th>`;
		}).join("");
		const cls = (c) => [c.num ? "table-num" : "", c.inline ? "is-inline" : "", c.kind === "bar" ? "is-bar" : ""].filter(Boolean).join(" ");
		// the first cell is the row's name: no label above it in the records layout; a total row names itself with a header cell
		const cells = (row, foot) => t.cols.map((c, i) => (i === 0
			? (foot ? `<th scope="row">${esc(row[c.key])}</th>` : `<td class="${cls(c)}">${cellHTML(c, row)}</td>`)
			: `<td class="${cls(c)}" data-label="${esc(c.short || c.label)}">${foot && row[c.key] === undefined ? "" : cellHTML(c, row)}</td>`)).join("");
		const body = shown.map((r) => `<tr>${cells(r, false)}</tr>`).join("");
		const fixed = t.cols.some((c) => c.w);
		const colgroup = fixed ? `<colgroup>${t.cols.map((c) => `<col style="--w: ${c.w}%">`).join("")}</colgroup>` : "";
		const foot = t.total ? `<tfoot><tr>${cells(t.total, true)}</tr></tfoot>` : "";
		const more = t.limit && rows.length > t.limit ? `<div class="list-more"><button type="button" class="btn-ghost btn-sm" data-act="show-all" data-table="${t.id}" data-focus="more:${t.id}">${capped ? `Showing ${shown.length} of ${rows.length} · Show all` : "Show fewer"}</button></div>` : "";
		const empty = shown.length === 0 ? `<p class="empty-line">Nothing matches.</p>` : "";
		return `<div class="data-table${t.records ? " data-table--records" : ""}${t.cols.some((c) => c.inline) ? " has-inline" : ""}${t.dense ? " is-dense" : ""}${t.total ? " has-total" : ""}" data-table="${t.id}">
			<div class="table-wrap"><table class="table${fixed ? " table--fixed" : ""}" aria-label="${esc(t.label)}">${colgroup}<thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></div>${empty}${more}</div>`;
	}

	/* ---- period control: earlier, the period (a menu), later ---- */
	function periodNavHTML(ctx, k) {
		return `<div class="period-nav" role="group" aria-label="Period" data-period-nav>
			<button type="button" class="btn-icon-bare" data-act="period-step" data-dir="-1" aria-label="Earlier month"${canPrev(k) ? "" : " disabled"}>${ic("chevron-left", 18, 2)}</button>
			<button type="button" class="btn-ghost period-label" data-menu="${ctx}-period-menu" aria-haspopup="menu" aria-expanded="false"><span data-period-text>${esc(periodLabel(k))}</span></button>
			<button type="button" class="btn-icon-bare" data-act="period-step" data-dir="1" aria-label="Later month"${canNext(k) ? "" : " disabled"}>${ic("chevron-right", 18, 2)}</button>
		</div>`;
	}
	// the menu is built once per frame and rebuilt when the language or the period changes
	function periodMenuHTML(ctx, k) {
		const item = (key, label, hint) => `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${key === k}" data-act="period" data-value="${key}"><span class="menu-text">${esc(label)}</span>${hint ? `<span class="menu-hint">${esc(hint)}</span>` : ""}<i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i></button>`;
		const months = D.MONTHS.slice().reverse().map((m) => (m === CUR ? item(m, "This month", fmt.monthYear(m)) : item(m, fmt.monthYear(m))));
		return `<div class="menu menu--sheet" id="${ctx}-period-menu" role="menu" aria-label="Period" hidden>${months.join("")}<div class="menu-sep" role="separator"></div>${item("all", "All time", "since " + fmt.monthYear(D.MONTHS[0]))}</div>`;
	}
	function updatePeriod(root, k) {
		$$("[data-period-nav]", root).forEach((nav) => {
			$("[data-period-text]", nav).textContent = periodLabel(k);
			$('[data-dir="-1"]', nav).disabled = !canPrev(k);
			$('[data-dir="1"]', nav).disabled = !canNext(k);
		});
		const old = $(`#${root.dataset.ctx}-period-menu`, root);
		if (old) { old.outerHTML = periodMenuHTML(root.dataset.ctx, k); icons(root); }
	}

	/* ---- a segmented control (the kit's .seg) ---- */
	const segHTML = (act, label, options, value) => `<div class="seg" role="group" aria-label="${esc(label)}">${options.map((o) => `<button type="button" class="seg-option" aria-pressed="${o[0] === value}" data-act="${act}" data-value="${o[0]}" data-focus="${act}:${o[0]}">${esc(o[1])}</button>`).join("")}</div>`;

	/* ================================================================ 4. charts: plain SVG */
	let measureCtx = null;
	function textW(text, size) {
		if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
		measureCtx.font = (size || 12.5) + "px \"Nimbus Sans L\", \"Helvetica Neue\", Helvetica, Arial, sans-serif";
		return measureCtx.measureText(String(text)).width;
	}
	function fit(text, width, size) {
		if (textW(text, size) <= width) return text;
		let s = String(text);
		while (s.length > 1 && textW(s + "…", size) > width) s = s.slice(0, -1);
		return s + "…";
	}
	// a scale that ends on a round number, with about four steps
	function niceScale(v) {
		if (!(v > 0)) return { max: 1, step: 0.25 };
		const rough = (v * 1.06) / 4;
		const exp = Math.pow(10, Math.floor(Math.log10(rough)));
		const f = rough / exp;
		const step = [1, 2, 2.5, 5, 10].find((s) => s >= f) * exp;
		return { max: Math.ceil((v * 1.06) / step - 1e-9) * step, step };
	}
	// a bar with the corners rounded where it ends: the top of a column, the right end of a bar
	function barPath(x, y, w, h, r, side) {
		r = Math.max(0, Math.min(r, w / 2, h));
		if (side === "right") return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
		return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
	}
	const svgText = (x, y, cls, text, anchor) => `<text class="${cls}" x="${x}" y="${y}"${anchor ? ` text-anchor="${anchor}"` : ""}>${esc(text)}</text>`;

	function chartSummary(spec) {
		const n = spec.labels.length;
		if (spec.kind === "columns") {
			const totals = spec.labels.map((_, i) => sum(spec.series, (s) => s.values[i]));
			const top = totals.indexOf(Math.max(...totals));
			const parts = spec.series.length > 1 ? " " + spec.series.map((s) => s.name + " " + spec.fmtValue(sum(s.values, (v) => v))).join(", ") + " in all." : "";
			const last = spec.series.length === 1 ? `${spec.labels[n - 1]}: ${spec.fmtValue(spec.series[0].values[n - 1])}${spec.past ? ", still in progress" : ""}. ` : "";
			return `${n} ${n === 1 ? "column" : "columns"}. ${last}Highest: ${spec.labels[top]}, ${spec.series.length === 1 ? spec.fmtValue(totals[top]) : spec.fmtValue(totals[top]) + " in all"}.${parts}`;
		}
		const order = spec.labels.map((l, i) => [l, spec.series[0].values[i]]).sort((a, b) => b[1] - a[1]).slice(0, 3);
		return `${spec.series.map((s) => s.name).join(" and ")} for ${n} ${n === 1 ? "row" : "rows"}. Highest: ${order.map((o) => o[0] + " " + spec.fmtValue(o[1])).join(", ")}.`;
	}

	function drawColumns(plot, spec) {
		const W = Math.floor(plot.clientWidth);
		if (!W) return;
		const phone = isPhone(plot);
		const H = spec.height || (phone ? 200 : 232);
		const n = spec.labels.length, k = spec.series.length;
		const maxVal = Math.max(0, ...spec.series.flatMap((s) => s.values));
		const sc = niceScale(maxVal);
		const ticks = []; for (let i = 0; i * sc.step <= sc.max + 1e-9; i++) ticks.push(i * sc.step);
		const tickText = ticks.map((v) => spec.fmtTick(v, sc.step));
		const padL = Math.ceil(Math.max(...tickText.map((t) => textW(t)))) + 12, padR = 6, padT = 16, padB = 28;
		const pw = W - padL - padR, ph = H - padT - padB, band = pw / n;
		const yOf = (v) => padT + ph - (v / sc.max) * ph;
		const xBand = (i) => padL + i * band;
		let g = "";
		ticks.forEach((v, i) => {
			const y = Math.round(yOf(v)) + 0.5;
			g += `<line class="${i === 0 ? "chart-baseline" : "chart-gridline"}" x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}"/>`;
			g += svgText(padL - 8, y + 4, "chart-tick", tickText[i], "end");
		});
		// bars
		const groupW = k === 1 ? Math.min(band * 0.62, 56) : Math.min(band * 0.78, 30 * k + 3 * (k - 1));
		const barW = k === 1 ? groupW : (groupW - 3 * (k - 1)) / k;
		const tops = [];
		for (let i = 0; i < n; i++) {
			const x0 = xBand(i) + (band - groupW) / 2;
			let top = yOf(0);
			spec.series.forEach((s, j) => {
				const v = s.values[i];
				const h = v > 0 ? Math.max(2, (v / sc.max) * ph) : 0;
				if (h) {
					const past = spec.past && i < n - 1;
					g += `<path class="chart-bar tone-${s.tone}${past ? " is-past" : ""}" data-i="${i}" d="${barPath(x0 + j * (barW + 3), yOf(0) - h, barW, h, 4, "top")}"/>`;
					top = Math.min(top, yOf(0) - h);
				}
			});
			tops.push(top);
		}
		// the number on the period still running, so nothing needs a hover to be read
		if (k === 1 && spec.past) {
			const v = spec.series[0].values[n - 1];
			if (v > 0) g += svgText(xBand(n - 1) + band / 2, tops[n - 1] - 6, "chart-value", spec.fmtValue(v), "middle");
		}
		// x labels, thinned to fit, always ending on the last
		const lw = Math.max(...spec.labels.map((t) => textW(t)));
		const every = Math.max(1, Math.ceil((lw + 12) / band));
		for (let i = n - 1; i >= 0; i -= every) {
			const cx = xBand(i) + band / 2;
			const anchor = cx + lw / 2 > W ? "end" : "middle";
			g += svgText(anchor === "end" ? W : cx, H - 8, "chart-label", spec.labels[i], anchor);
		}
		const id = plot.dataset.chartPlot;
		plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-labelledby="${id}-t ${id}-d"><desc id="${id}-d">${esc(chartSummary(spec))}</desc>
			<rect class="chart-cursor" x="0" y="${padT}" width="0" height="${ph}" rx="6" hidden/>${g}</svg><div class="chart-tip" role="status" hidden></div>`;
		plot.style.height = H + "px";
		plot._geo = { kind: "columns", n, band, padL, padT, ph, W, H, tops };
	}

	function drawBars(plot, spec) {
		const W = Math.floor(plot.clientWidth);
		if (!W) return;
		const n = spec.labels.length, k = spec.series.length;
		const rowH = k === 1 ? 34 : 52, barH = k === 1 ? 14 : 13, gap = 3;
		const labelW = Math.min(Math.ceil(Math.max(...spec.labels.map((t) => textW(t, 13.4)))) + 16, Math.floor(W * 0.4));
		const all = spec.series.flatMap((s) => s.values);
		const valW = Math.ceil(Math.max(...all.map((v) => textW(spec.fmtValue(v))))) + 10;
		const trackW = Math.max(40, W - labelW - valW);
		const max = Math.max(...all, 1e-9);
		const H = n * rowH + 4;
		let g = "";
		spec.labels.forEach((label, i) => {
			const y0 = i * rowH + (rowH - (k * barH + (k - 1) * gap)) / 2;
			g += svgText(0, i * rowH + rowH / 2 + 4.5, "chart-row-label", fit(label, labelW - 14, 13.4));
			spec.series.forEach((s, j) => {
				const v = s.values[i];
				const w = v > 0 ? Math.max(3, (v / max) * trackW) : 0;
				const y = y0 + j * (barH + gap);
				if (w) g += `<path class="chart-bar tone-${s.tone}" d="${barPath(labelW, y, w, barH, 4, "right")}"/>`;
				g += svgText(labelW + w + 6, y + barH - 2.5, "chart-value chart-value--end", spec.fmtValue(v));
			});
		});
		g = `<line class="chart-baseline" x1="${labelW + 0.5}" x2="${labelW + 0.5}" y1="0" y2="${H - 4}"/>` + g;
		const id = plot.dataset.chartPlot;
		plot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t ${id}-d"><desc id="${id}-d">${esc(chartSummary(spec))}</desc>${g}</svg>`;
		plot.style.height = H + "px";
		plot._geo = null;
	}

	function drawChart(plot) {
		const spec = CHARTS.get(plot.dataset.chartPlot);
		if (!spec) return;
		if (spec.kind === "bars") drawBars(plot, spec); else drawColumns(plot, spec);
		plot._spec = spec;
	}

	// the tooltip of a column chart: a column's band under the pointer, or under the keyboard
	function showTip(plot, i) {
		const m = plot._geo, spec = plot._spec;
		if (!m || i < 0 || i >= m.n) return;
		plot._i = i;
		const tip = $(".chart-tip", plot), cursor = $(".chart-cursor", plot);
		const rows = spec.series.map((s) => (spec.series.length > 1 ? `<div class="chart-tip-row"><span><span class="swatch tone-${s.tone}"></span>${esc(s.name)}</span><b>${spec.fmtValue(s.values[i])}</b></div>` : `<div class="chart-tip-row"><span>${esc(spec.unit || "")}</span><b>${spec.fmtValue(s.values[i])}</b></div>`)).join("");
		tip.innerHTML = `<div><b>${esc(spec.labels[i])}</b>${spec.past && i === m.n - 1 ? " · so far" : ""}</div>${rows}`;
		tip.hidden = false;
		cursor.setAttribute("x", m.padL + i * m.band + 1); cursor.setAttribute("width", Math.max(0, m.band - 2)); cursor.hidden = false;
		const cx = m.padL + i * m.band + m.band / 2;
		const tw = tip.offsetWidth, th = tip.offsetHeight;
		// above the column when there is room; else beside it, so the tooltip never hides the bar it describes
		const above = m.tops[i] - th - 10;
		let left, top;
		if (above >= 0) {
			left = Math.max(0, Math.min(cx - tw / 2, m.W - tw)); top = above;
		} else {
			left = cx - m.band / 2 - tw - 6;
			if (left < 0) left = cx + m.band / 2 + 6;
			left = Math.max(0, Math.min(left, m.W - tw)); top = Math.max(0, Math.min(m.tops[i], m.H - th - 28));
		}
		tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
		plot.classList.add("has-cursor");
		$$(".chart-bar", plot).forEach((b) => b.classList.toggle("is-hot", +b.dataset.i === i));
	}
	function hideTip(plot) {
		const tip = $(".chart-tip", plot), cursor = $(".chart-cursor", plot);
		if (tip) tip.hidden = true;
		if (cursor) cursor.hidden = true;
		plot.classList.remove("has-cursor");
		plot._i = null;
	}
	function bandAt(plot, e) {
		const m = plot._geo; if (!m) return -1;
		const r = plot.getBoundingClientRect(), k = r.width / plot.clientWidth || 1;
		return Math.floor(((e.clientX - r.left) / k - m.padL) / m.band);
	}
	function wireChart(plot) {
		if (plot._wired) return;
		plot._wired = true;
		plot.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons) { const i = bandAt(plot, e); if (i >= 0 && i < (plot._geo ? plot._geo.n : 0)) showTip(plot, i); else hideTip(plot); } });
		plot.addEventListener("pointerdown", (e) => { const i = bandAt(plot, e); if (i >= 0 && i < (plot._geo ? plot._geo.n : 0)) showTip(plot, i); });
		plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(plot); });
		plot.addEventListener("keydown", (e) => {
			const m = plot._geo; if (!m) return;
			const last = m.n - 1;
			const cur = plot._i == null ? last : plot._i;
			const to = { ArrowLeft: Math.max(0, cur - 1), ArrowRight: Math.min(last, cur + 1), Home: 0, End: last }[e.key];
			if (to != null) { e.preventDefault(); showTip(plot, to); } else if (e.key === "Escape") hideTip(plot);
		});
		plot.addEventListener("focusin", () => { if (plot._geo && plot._i == null) showTip(plot, plot._geo.n - 1); });
		plot.addEventListener("focusout", () => hideTip(plot));
	}
	// a tap outside any chart puts a touch tooltip away
	document.addEventListener("pointerdown", (e) => { $$(".chart-plot.has-cursor").forEach((p) => { if (!p.contains(e.target)) hideTip(p); }); });

	// charts are drawn at the width of their box, so type is never scaled; a box that was hidden draws when it is shown
	const resizer = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => entries.forEach((en) => {
		const plot = en.target;
		if (plot.isConnected && Math.floor(plot.clientWidth) !== plot._w) { plot._w = Math.floor(plot.clientWidth); drawChart(plot); }
	})) : null;
	function activateCharts(scope) {
		$$("[data-chart-plot]", scope).forEach((plot) => {
			plot._w = 0;
			wireChart(plot);
			drawChart(plot);
			plot._w = Math.floor(plot.clientWidth);
			if (resizer) resizer.observe(plot);
		});
	}

	/* ================================================================ 5. app chrome: the kit's partials (README 7.1 to 7.2)
	   One builder each, so no frame is a paste. The chrome is not part of this page: its buttons only log
	   (data-act="chrome"), apart from what the kit gives them for free (a section folds, the profile row opens
	   the account menu and Log out its confirm, the phone's menu button opens the drawer). */
	const LOGO = `<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>`;
	const ADMIN = { name: "Admin User", email: "admin@local" }; // who is signed in on the Administration frames
	const CHATS = ["Explain gradient descent simply", "Regex for Hungarian phone numbers", "A mosógép hibakódja", "Sourdough starter troubleshooting", "Birthday party checklist", "Energy bill comparison", "Kids' book recommendations"];

	// the sidebar (7.1). `ctx` is the frame's id prefix; `drawer` is the phone's copy, closed by an x instead of collapsed
	function sidebarHTML(ctx, who, drawer) { // who: {name, email}
		const gid = drawer ? ctx + "-dr" : ctx; // ids of the section groups: the drawer is a second sidebar in the same frame
		const act = ' data-act="chrome"';
		const more = (label) => `<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="${label}"${act}>${ic("ellipsis-vertical", 16, 2)}</button>`;
		const chat = (title, o = {}) => `<div class="sb-row hover-host"><button type="button" class="sb-main"${act}>${o.icon ? ic(o.icon, 14, 1.8) : ""}<span class="sb-text"><span class="sb-title">${title}</span>${o.sub ? `<span class="sb-sub">${o.sub}</span>` : ""}</span></button>${more("Chat options")}</div>`;
		const project = (title, count) => `<div class="sb-row sb-row--project hover-host"><button type="button" class="sb-main"${act}>${ic("chevron-right", 14, 2.4)}${ic("folder", 16, 1.9)}<span class="sb-text"><span class="sb-title">${title}</span></span>${count ? `<span class="sb-count">${count}</span>` : ""}</button><button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="New chat in this project"${act}>${ic("message-square-plus", 16, 2)}</button>${more("Project options")}</div>`;
		const quiet = (icon, size, stroke, title, end, cls) => `<div class="sb-row sb-row--quiet${cls}"><button type="button" class="sb-main"${act}>${ic(icon, size, stroke)}<span class="sb-text"><span class="sb-title">${title}</span></span>${end}</button></div>`;
		const head = (id, icon, label) => `<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="${gid}-sb-${id}"><span class="sb-caret">${ic("chevron-down", 14, 2.4)}</span>${ic(icon, 12, 2.4)}<span class="sb-label">${label}</span></button>`;
		const pair = drawer ? "btn-secondary" : "btn-secondary btn-sm"; // a phone's buttons are regular size
		const endButton = drawer
			? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${ic("x", 18, 2)}</button>`
			: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar"${act}>${ic("chevron-left", 18, 2)}</button>`;
		return `<aside class="sidebar" aria-label="Sidebar">
			<div class="sidebar-head">${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0"${act}>v2.3.0</button><span class="grow"></span>${endButton}</div>
			<div class="sidebar-actions">
				<button type="button" class="btn-secondary btn-block"${act}>${ic("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button>
				<button type="button" class="search-pill" aria-label="Search"${act}>${ic("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button>
				<div class="sb-pair"><button type="button" class="${pair}"${act}>${ic("book-open", 16, 1.9)}<span>Knowledge Base</span></button><button type="button" class="${pair}"${act}>${ic("circle-question-mark", 16, 1.9)}<span>Guide</span></button></div>
			</div>
			<div class="sidebar-scroll">
				${head("pinned", "pin", "Pinned")}<div class="sb-group" id="${gid}-sb-pinned">${chat("Heti menü és bevásárlólista")}${chat("Q3 Revenue Deep-Dive", { sub: "Q3 Revenue Program" })}</div>
				${head("projects", "folder", "Projects")}<div class="sb-group" id="${gid}-sb-projects">${project("Balatoni nyaralás", 4)}${project("Lakásfelújítás", 1)}${project("Q3 Revenue Program")}${quiet("folder-plus", 16, 1.9, "New project", "", " sb-row--add")}</div>
				${head("recent", "clock", "Recent")}<div class="sb-group" id="${gid}-sb-recent">${chat("Surprise gift ideas", { icon: "venetian-mask" })}${CHATS.map((t) => chat(t)).join("")}${quiet("chevron-down", 14, 2.2, "Show more", '<span class="sb-hidden-count">5</span>', "")}</div>
			</div>
			<div class="sidebar-foot"><button type="button" class="profile-btn" data-menu="${ctx}-account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar">${who.name.charAt(0)}</span><span class="profile-text"><span class="profile-name">${who.name}</span><span class="profile-mail">${who.email}</span></span></button><button type="button" class="btn-icon-bare" aria-label="Settings"${act}>${ic("settings", 18, 2)}</button></div>
		</aside>`;
	}
	// the phone header (7.2): the menu button opens the drawer; on a page that is not a chat the centre is the mark and the page's name
	const phoneHeader = (ctx, page) => `<header class="phone-header"><div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${ctx}-drawer" aria-label="Open the menu">${ic("menu", 24, 2)}</button></div><div class="ph-center">${LOGO}<span class="ph-title">${page}</span></div><div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat" data-act="chrome">${ic("venetian-mask", 20, 1.8)}</button></div></header>`;
	// the drawer, the account menu (a sheet on a phone) and the Log out confirm it opens (7.2)
	const drawerHTML = (ctx, who) => `<div class="layer layer--drawer" id="${ctx}-drawer" hidden>${sidebarHTML(ctx, who, true)}</div>`;
	const accountMenuHTML = (ctx, who) => `<div class="menu menu--sheet menu--up" id="${ctx}-account-menu" role="menu" aria-label="Account menu" hidden><div class="menu-label">${who.email}</div><button type="button" class="menu-item" role="menuitem" data-act="chrome">${ic("settings", 18, 2.1)}<span class="menu-text">Settings</span></button><div class="menu-sep" role="separator"></div><button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${ctx}-logout-confirm" aria-haspopup="dialog">${ic("log-out", 18, 2.1)}<span class="menu-text">Log out</span></button></div>`;
	const logoutConfirmHTML = (ctx) => `<div class="layer" id="${ctx}-logout-confirm" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${ctx}-logout-confirm-t" aria-describedby="${ctx}-logout-confirm-d" tabindex="-1"><h2 class="dialog-title" id="${ctx}-logout-confirm-t">Log out</h2><p class="dialog-desc" id="${ctx}-logout-confirm-d">You will need to sign in again to use Alfy.</p><div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button></div></div></div></div>`;
	// everything around the page column of one frame: the chrome before it, the layers after it
	const chromeBefore = (ctx, dev, who, page) => (dev === "phone" ? phoneHeader(ctx, page) : sidebarHTML(ctx, who));
	const chromeAfter = (ctx, dev, who) => (dev === "phone" ? drawerHTML(ctx, who) : "") + accountMenuHTML(ctx, who) + logoutConfirmHTML(ctx);

	/* ================================================================ 6. Your activity */

	// everything the full view and the summary show for one period, from one place
	function personalModel(k) {
		const t = D.personTotals(k);
		const models = D.personModels(k);
		const prev = prevMonth(k);
		const favorite = models.slice().sort((a, b) => b.calls - a.calls)[0];
		return { k, t, models, favorite, prevCost: prev ? D.personTotals(prev).cost : 0 };
	}
	function weekLabels() {
		const out = [];
		const start = Date.UTC(+D.TODAY.weekStart.slice(0, 4), +D.TODAY.weekStart.slice(5, 7) - 1, +D.TODAY.weekStart.slice(8, 10));
		for (let i = D.WEEK_TOKENS.length - 1; i >= 0; i--) out.push(fmt.day(new Date(start - i * 7 * 864e5).toISOString().slice(0, 10)));
		return out;
	}
	function activityChartSpec(gran) {
		const base = { kind: "columns", past: true, fmtTick: (v) => fmt.compact(v), fmtValue: (v) => fmt.compact(v), unit: "Tokens" };
		if (gran === "week") return Object.assign(base, { title: "Tokens used per week", labels: weekLabels(), series: [{ name: "Tokens", tone: 1, values: D.WEEK_TOKENS }] });
		if (gran === "month") return Object.assign(base, { title: "Tokens used per month", labels: D.MONTHS.map(fmt.monthShort), series: [{ name: "Tokens", tone: 1, values: D.MONTH_TOKENS }] });
		return Object.assign(base, { title: "Tokens used per year", labels: D.YEAR_TOKENS.map((y) => String(y[0])), series: [{ name: "Tokens", tone: 1, values: D.YEAR_TOKENS.map((y) => y[1]) }] });
	}
	const MODEL_COLS = [
		{ key: "name", label: "Model", kind: "model" },
		{ key: "calls", label: "Calls", kind: "int", num: true },
		{ key: "tokens", label: "Tokens", kind: "int", num: true },
		{ key: "cost", label: "Cost", kind: "usd", num: true },
	];
	function renderActivity(root) {
		const s = ST.activity, m = personalModel(s.period);
		const cmp = compareText(m.t.cost, m.prevCost, s.period);
		const set = (name, html) => { const el = $(`[data-region="${name}"]`, root); if (el) el.innerHTML = html; };
		set("headline", headlineHTML({ value: fmt.usd(m.t.cost), label: costLabel(s.period), compare: cmp, split: providerSplit(m.models, "cost"), splitLabel: "Where the estimate goes" }));
		set("tiles", tilesHTML([
			{ value: fmt.int(m.t.messages), label: "Messages sent" },
			{ value: fmt.compact(m.t.tokens), label: "Tokens used", note: `${fmt.compact(m.t.output)} output · ${fmt.compact(m.t.reasoning)} reasoning` },
			{ value: fmt.int(m.t.conversations), label: "Conversations" },
			{ value: esc(m.favorite.name), label: "Favorite model", text: true },
		]));
		const seg = segHTML("gran", "Chart period", [["week", "Week"], ["month", "Month"], ["year", "Year"]], s.gran);
		const spec = activityChartSpec(s.gran);
		spec.controls = seg;
		spec.note = "The solid column is the period still in progress, so a part-period is not mistaken for a fall.";
		set("chart", chartHTML(spec));
		const total = { name: "Total", calls: sum(m.models, (r) => r.calls), tokens: sum(m.models, (r) => r.tokens), cost: Math.round(sum(m.models, (r) => r.cost) * 100) / 100 };
		set("table", `<div class="block-head"><h3 class="block-title">Usage by model · ${esc(periodLabel(s.period))}</h3></div>` + tableHTML({ id: "me-models", label: "Usage by model", cols: MODEL_COLS, rows: m.models, total, sort: s.sort }));
		icons(root);
		activateCharts(root);
	}
	// the Settings summary: the same period, the same numbers, named in the same words
	function renderSummary(root) {
		const k = ST.activity.period, t = D.personTotals(k);
		const el = $('[data-region="summary"]', root);
		if (!el) return;
		el.innerHTML = `<div class="card-head"><div><div class="card-title" data-summary-title>${esc(periodLabel(k))}</div></div></div>
			<div class="stat-row act-summary-stats"><div class="stat"><span class="stat-num">${fmt.int(t.messages)}</span><span class="stat-label">Messages</span></div><div class="stat"><span class="stat-num">${fmt.int(t.conversations)}</span><span class="stat-label">Conversations</span></div><div class="stat"><span class="stat-num">${fmt.usd(t.cost)}</span><span class="stat-label">Cost</span></div></div>
			<button type="button" class="setting setting--link" data-act="open-activity" data-focus="open-activity"><span class="setting-text"><span class="setting-label">See details</span><span class="setting-help">Models, trends and your full history.</span></span><span class="setting-end">${ic("chevron-right", 16, 2)}</span></button>`;
		icons(el);
	}
	function activityIndex() {
		const item = (s, i) => `<a class="section-index-item" href="#${s.id}"${s.id === "activity" ? ' aria-current="true"' : ""}>${ic(s.icon, 18, 1.9)}<span class="section-index-label">${s.name}</span></a>`;
		return `<nav class="section-index" data-section-index data-mode="scroll" aria-label="Settings sections"><div class="section-index-list">${D.SETTINGS_SECTIONS.map(item).join("")}</div></nav>`;
	}
	function settingsView(p) {
		const secs = D.SETTINGS_SECTIONS.map((s) => `<section data-section="${s.id}" aria-labelledby="${p}-h-${s.id}"><h2 class="section-heading" id="${p}-h-${s.id}">${s.name}</h2><p class="section-lede">${s.lede}</p>${s.id === "activity" ? `<div class="card" data-region="summary"></div>` : `<p class="act-stub">Drawn on the Settings page.</p>`}</section>`).join("");
		return `<div class="page-shell page-shell--index" data-page-view="settings" hidden><h1 class="page-title">Settings</h1><div class="section-layout">${activityIndex()}<div class="section-body">${secs}</div></div></div>`;
	}
	function activityView(p) {
		return `<div class="page-shell page-shell--sub" data-page-view="activity"><div class="act-col">
			<div class="page-back"><button type="button" class="btn-ghost" data-act="to-settings">${ic("chevron-left", 18, 2)}<span>Settings</span></button></div>
			<div class="page-head"><div class="page-head-text"><h1 class="section-heading" id="${p}-h">Your activity</h1><p class="section-lede">Your own usage. Nobody else can see this page.</p></div>${periodNavHTML(p, ST.activity.period)}</div>
			<div class="act-stack" aria-labelledby="${p}-h">
				<div data-region="headline"></div><div data-region="tiles"></div><div data-region="chart"></div><div data-region="table"></div>
			</div></div></div>`;
	}
	function buildActivity(root) {
		const p = root.dataset.ctx, dev = root.dataset.dev;
		root.classList.add("act-root");
		root.innerHTML = `${chromeBefore(p, dev, D.PERSON, "Settings")}<div class="main"><div class="main-scroll">${activityView(p)}${settingsView(p)}</div></div>${periodMenuHTML(p, ST.activity.period)}${chromeAfter(p, dev, D.PERSON)}`;
		renderActivity(root);
		renderSummary(root);
		icons(root);
		if (window.kitSectionIndex) window.kitSectionIndex(root);
	}
	// "See details" opens the full view; the back button returns to the summary, at its section
	function showView(root, view) {
		$$("[data-page-view]", root).forEach((el) => { el.hidden = el.dataset.pageView !== view; });
		const sc = $(".main-scroll", root);
		sc.scrollTop = 0;
		if (view === "settings") {
			renderSummary(root);
			const nav = $("[data-section-index]", root);
			const ix = nav && window.kitSectionIndex ? window.kitSectionIndex(nav) : null;
			if (ix) ix.select("activity");
		} else {
			activateCharts(root);
		}
		log(view === "settings" ? "Back to Settings: the summary reads " + periodLabel(ST.activity.period) : "Opened Your activity for " + periodLabel(ST.activity.period));
	}

	/* ================================================================ 7. Administration > Analytics */

	/* ---- the panes: each returns its regions as HTML. They read the shared period and filters in ST.admin. ---- */
	const sys = () => D.systemTotals(ST.admin.period);
	// the model rows after the filters (provider, model; the person narrows the numbers to their share)
	function filteredModels() {
		const a = ST.admin, k = a.period;
		let rows = D.systemModels(k);
		if (a.filters.provider) rows = rows.filter((r) => r.provider === a.filters.provider);
		if (a.filters.model) rows = rows.filter((r) => r.id === a.filters.model);
		if (a.filters.user) {
			const total = D.systemTotals(k), mine = D.userRows(k).find((u) => u.id === a.filters.user) || { cost: 0, tokens: 0, calls: 0 };
			const f = { calls: total.calls ? mine.calls / total.calls : 0, tokens: total.tokens ? mine.tokens / total.tokens : 0, cost: total.cost ? mine.cost / total.cost : 0 };
			rows = rows.map((r) => Object.assign({}, r, { calls: Math.round(r.calls * f.calls), tokens: Math.round(r.tokens * f.tokens), cost: Math.round(r.cost * f.cost * 100) / 100 }));
		}
		return rows;
	}
	const totalOf = (rows, extra) => Object.assign({ name: "Total", calls: sum(rows, (r) => r.calls), tokens: sum(rows, (r) => r.tokens), cost: Math.round(sum(rows, (r) => r.cost) * 100) / 100 }, extra || {});
	// the median of the first-token times, weighted by calls (the demo's stand-in for the server's own median)
	const weighted = (rows, key) => { const w = sum(rows.filter((r) => r[key] != null), (r) => r.calls); return w ? Math.round(sum(rows.filter((r) => r[key] != null), (r) => r[key] * r.calls) / w) : null; };
	const sortOf = (id, def) => ST.admin.sorts[id] || (ST.admin.sorts[id] = def);
	const modelTable = (id, rows, label, extra) => tableHTML(Object.assign({ id, label, cols: MODEL_COLS, rows, total: totalOf(rows), sort: sortOf(id, { key: "cost", dir: "desc" }) }, extra || {}));
	const periodWord = () => periodLabel(ST.admin.period);

	function paneOverview() {
		const a = ST.admin, k = a.period, t = sys(), models = D.systemModels(k);
		const prev = prevMonth(k), pt = prev ? D.systemTotals(prev) : null;
		const par = D.PARALLEL.months;
		const web = k === "all" ? { turbo: sum(Object.values(par), (m) => m.turbo), extract: sum(Object.values(par), (m) => m.extract), images: sum(Object.values(par), (m) => m.images) } : par[k];
		const mc = D.monthlyCost();
		const spec = { kind: "columns", past: true, title: "Monthly cost", labels: mc.map((m) => fmt.monthShort(m.month)), series: [{ name: "Cost", tone: 1, values: mc.map((m) => m.cost) }], fmtTick: (v, step) => fmt.usd(v, Number.isInteger(step) ? 0 : 2), fmtValue: (v) => fmt.usd(v), unit: "Cost", note: "The solid column is the month still in progress." };
		return {
			headline: headlineHTML({ value: fmt.usd(t.cost), label: costLabel(k), compare: compareText(t.cost, pt && pt.cost, k), split: providerSplit(models, "cost"), splitLabel: "Where the estimate goes" }),
			tiles: tilesHTML([
				{ value: fmt.int(t.messages), label: "Total messages" },
				{ value: fmt.compact(t.tokens), label: "Total tokens" },
				{ value: fmt.int(web.turbo + web.extract + web.images), label: "Web calls", note: `${fmt.int(web.turbo)} Turbo · ${fmt.int(web.extract)} Extract · ${fmt.int(web.images)} image searches` },
				{ value: fmt.int(t.conversations), label: "Total conversations" },
				{ value: `${fmt.int(t.activeUsers)} / ${fmt.int(t.accounts)}`, label: "Active users", note: "People who sent a message" },
				{ value: fmt.ms(weighted(models, "p50")), label: "First token median", note: "First token p90 " + fmt.ms(weighted(models, "p90")) },
			]),
			chart: chartHTML(spec),
			table: `<div class="block-head"><h3 class="block-title">Usage by model · ${esc(periodWord())}</h3></div>` + modelTable("ov-models", models.filter((r) => r.calls > 0), "Usage by model"),
		};
	}

	function filterBar() {
		const f = ST.admin.filters, providers = Array.from(new Set(D.MODELS.map((m) => m.provider)));
		const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
		return `<div class="act-filters" role="group" aria-label="Filters">
			<div class="act-field"><div class="select"><select aria-label="User" data-filter="user" data-focus="filter:user">${opt("", "All users", f.user)}${D.USERS.map((u) => opt(u.id, u.name, f.user)).join("")}</select></div></div>
			<div class="act-field"><div class="select"><select aria-label="Provider" data-filter="provider" data-focus="filter:provider">${opt("", "All providers", f.provider)}${providers.map((p) => opt(p, p, f.provider)).join("")}</select></div></div>
			<div class="act-field"><div class="select"><select aria-label="Model" data-filter="model" data-focus="filter:model">${opt("", "All models", f.model)}${D.MODELS.map((m) => opt(m.id, m.name, f.model)).join("")}</select></div></div>
			<label class="check"><input type="checkbox" class="checkbox" data-filter="retired" data-focus="filter:retired"${ST.admin.showRetired ? " checked" : ""}><span>Show retired</span></label></div>`;
	}
	const SYS_COLS = [
		{ key: "name", label: "Model", kind: "model", sub: true, w: 22 },
		{ key: "status", label: "Status", kind: "pill", pills: "status", inline: true, w: 9 },
		{ key: "calls", label: "Calls", kind: "int", num: true, w: 7 },
		{ key: "tokens", label: "Tokens", kind: "int", num: true, w: 10 },
		{ key: "cost", label: "Cost", kind: "usd", num: true, w: 8 },
		{ key: "p50", label: "First token p50", short: "First p50", kind: "ms", num: true, w: 11 },
		{ key: "p90", label: "First token p90", short: "First p90", kind: "ms", num: true, w: 11 },
		{ key: "gen", label: "Generation p50", short: "Gen p50", kind: "ms", num: true, w: 12 },
		{ key: "reasoning", label: "Reasoning tokens", short: "Reasoning", kind: "int", num: true, w: 10 },
	];
	function paneByModel() {
		const a = ST.admin, k = a.period;
		let rows = filteredModels();
		const q = (a.q.models || "").trim().toLowerCase();
		const visible = rows.filter((r) => !q || (r.name + " " + r.provider).toLowerCase().includes(q));
		const active = rows.filter((r) => r.status === "active").length;
		const t = totalOf(rows);
		const spec = { kind: "bars", title: "Cost by model", labels: rows.slice().sort((x, y) => y.cost - x.cost).map((r) => r.name), series: [{ name: "Cost", tone: 1, values: rows.slice().sort((x, y) => y.cost - x.cost).map((r) => r.cost) }], fmtValue: (v) => fmt.usd(v) };
		const retired = a.showRetired ? D.systemRetired(k).filter((r) => (!a.filters.provider || r.provider === a.filters.provider)) : [];
		const retiredHTML = retired.length ? `<div><div class="block-head"><h3 class="block-title">Retired · no longer offered by any provider</h3></div>${tableHTML({ id: "bm-retired", label: "Retired models", cols: SYS_COLS, rows: retired, sort: sortOf("bm-retired", { key: "cost", dir: "desc" }), records: true, dense: true })}</div>` : "";
		return {
			filters: filterBar(),
			headline: headlineHTML({ value: fmt.usd(t.cost), label: costLabel(k), compare: compareText(t.cost, filteredPrevCost(), k), split: providerSplit(rows, "cost"), splitLabel: "Where the estimate goes" }),
			tiles: tilesHTML([
				{ value: fmt.int(t.calls), label: "Model calls" },
				{ value: fmt.compact(t.tokens), label: "Total tokens" },
				{ value: fmt.ms(weighted(rows, "p50")), label: "First token median" },
				{ value: fmt.ms(weighted(rows, "p90")), label: "First token p90" },
				{ value: `${active} / ${D.MODELS.length}`, label: "Models active / configured" },
			]),
			chart: chartHTML(spec),
			table: `<div class="block-head"><h3 class="block-title">All models · ${esc(periodWord())}</h3></div><div class="list-tools act-tools"><div class="search"><i data-icon="search" data-stroke="1.8"></i><input type="search" placeholder="Filter models…" aria-label="Filter models" data-q="models" value="${esc(a.q.models || "")}"><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear" data-act="clear-q" data-q="models"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div></div>`
				+ tableHTML({ id: "bm-models", label: "Usage by model", cols: SYS_COLS, rows: visible, total: totalOf(visible), sort: sortOf("bm-models", { key: "cost", dir: "desc" }), records: true, dense: true }) + (retiredHTML ? `<div class="act-gap">${retiredHTML}</div>` : ""),
		};
	}
	function filteredPrevCost() {
		const prev = prevMonth(ST.admin.period);
		if (!prev) return 0;
		const save = ST.admin.period; ST.admin.period = prev;
		const c = totalOf(filteredModels()).cost;
		ST.admin.period = save;
		return c;
	}

	function paneTools() {
		const a = ST.admin, k = a.period;
		const f = k === "all" ? 1 : D.MONTH_SHARE[D.MONTHS.indexOf(k)];
		const scale = (n) => Math.round(n * f);
		const tools = D.TOOLS.map((t) => ({ name: t.name, calls: scale(t.calls), failed: t.failed, cached: t.cached, p50: t.p50 })).filter((t) => t.calls > 0);
		const cmds = D.COMMANDS.map((c) => ({ name: c.name, kind: c.kind, uses: scale(c.uses) })).filter((c) => c.uses > 0);
		const totalCalls = sum(tools, (r) => r.calls);
		const failedAll = sum(tools, (r) => r.calls * r.failed) / (totalCalls || 1);
		const cachedAll = sum(tools, (r) => r.calls * r.cached) / (totalCalls || 1);
		const lat = D.LATENCY.map((l) => ({ bucket: l.bucket, turns: scale(l.turns), p50: l.p50, p90: l.p90, reasoning: l.reasoning, order: D.LATENCY.indexOf(l) }));
		const maxR = Math.max(...lat.map((l) => l.reasoning), 1);
		lat.forEach((l) => { l.bar = l.reasoning / maxR; });
		const models = D.systemModels(k);
		const spec = { kind: "columns", title: "First token time by prompt size", labels: D.LATENCY.map((l) => l.bucket), series: [{ name: "First token p50", tone: 1, values: D.LATENCY.map((l) => l.p50) }, { name: "First token p90", tone: 2, values: D.LATENCY.map((l) => l.p90) }], fmtTick: (v) => (v === 0 ? "0" : fmt.num(v / 1000, v % 1000 ? 1 : 0) + "\u00a0s"), fmtValue: (v) => fmt.ms(v), unit: "" };
		const toolCols = [
			{ key: "name", label: "Tool", kind: "mono" },
			{ key: "calls", label: "Calls", kind: "int", num: true },
			{ key: "failed", label: "Failed", kind: "pct", num: true },
			{ key: "cached", label: "Cached", kind: "pct", num: true },
			{ key: "p50", label: "Duration p50", short: "Duration p50", kind: "ms", num: true },
		];
		const cmdCols = [
			{ key: "name", label: "Name", kind: "text" },
			{ key: "kind", label: "Kind", kind: "pill", pills: "kind" },
			{ key: "uses", label: "Uses", kind: "int", num: true },
		];
		const latCols = [
			{ key: "bucket", sortKey: "order", label: "Prompt size", kind: "text" },
			{ key: "turns", label: "Turns", kind: "int", num: true },
			{ key: "p50", label: "First token p50", short: "First p50", kind: "ms", num: true },
			{ key: "p90", label: "First token p90", short: "First p90", kind: "ms", num: true },
			{ key: "reasoning", label: "Reasoning median", short: "Reasoning", kind: "int", num: true },
			{ key: "bar", label: "", kind: "bar", sortable: false },
		];
		const block = (title, html) => `<div><div class="block-head"><h3 class="block-title">${title}</h3></div>${html}</div>`;
		return {
			filters: filterBar(),
			headline: headlineHTML({ value: fmt.ms(weighted(models, "p50")), label: "First token median", note: "9 in 10 replies start within " + fmt.ms(weighted(models, "p90")) }),
			tiles: tilesHTML([
				{ value: fmt.int(totalCalls), label: "Tool calls" },
				{ value: fmt.pct(failedAll, 1), label: "Failed" },
				{ value: fmt.pct(cachedAll, 1), label: "Served from cache" },
				{ value: fmt.int(sum(cmds, (c) => c.uses)), label: "Commands and skills used" },
			]),
			chart: chartHTML(spec),
			tables: `<div class="act-stack">` + block("Tools", tableHTML({ id: "tl-tools", label: "Tools", cols: toolCols, rows: tools, sort: sortOf("tl-tools", { key: "calls", dir: "desc" }), records: true, limit: 5, expanded: !!a.expanded["tl-tools"] }))
				+ block("Commands, skills and actions", tableHTML({ id: "tl-cmds", label: "Commands, skills and actions", cols: cmdCols, rows: cmds, sort: sortOf("tl-cmds", { key: "uses", dir: "desc" }) }))
				+ block("Latency by prompt size", tableHTML({ id: "tl-lat", label: "Latency by prompt size", cols: latCols, rows: lat, sort: sortOf("tl-lat", { key: "order", dir: "asc" }), records: true })) + `</div>`,
		};
	}

	function paneParallel() {
		const a = ST.admin, k = a.period, P = D.PARALLEL;
		const keys = k === "all" ? D.MONTHS : [k];
		const m = { turbo: sum(keys, (x) => P.months[x].turbo), extract: sum(keys, (x) => P.months[x].extract), images: sum(keys, (x) => P.months[x].images), list: sum(keys, (x) => P.months[x].list) };
		const calls = m.turbo + m.extract + m.images;
		const monthKey = k === "all" ? CUR : k;
		const used = P.months[monthKey].list;
		const counted = Math.max(0, used - P.allowance);
		const nextMonth = fmt.monthName(shiftMonth(monthKey, 1));
		const spec = {
			kind: "columns", past: true, title: "Calls by tool, per month", labels: D.MONTHS.map(fmt.monthShort),
			series: [{ name: "Turbo searches", tone: 1, values: D.MONTHS.map((x) => P.months[x].turbo) }, { name: "Extract fetches", tone: 2, values: D.MONTHS.map((x) => P.months[x].extract) }, { name: "Image searches", tone: 3, values: D.MONTHS.map((x) => P.months[x].images) }],
			fmtTick: (v) => fmt.int(v), fmtValue: (v) => fmt.int(v),
		};
		const pic = P.pictures, micro = (n) => fmt.usd(n / 1e6);
		const list = (rows) => `<dl class="stat-list">${rows.map((r) => `<div><dt>${esc(r[0])}</dt><dd>${r[1]}</dd></div>`).join("")}</dl>`;
		const budgetRows = [
			{ name: "Picture searches for included accounts", list: pic.listMicros / 1e6, covered: pic.listMicros / 1e6, charged: 0 },
			{ name: "Additional searches", list: pic.extraListMicros / 1e6, covered: pic.extraListMicros / 1e6, charged: 0 },
			{ name: "All Parallel tools", list: pic.sharedListMicros / 1e6, covered: pic.sharedListMicros / 1e6, charged: 0 },
		];
		const budgetCols = [
			{ key: "name", label: "Usage", kind: "text", sortable: false },
			{ key: "list", label: "List price", kind: "usd", num: true, sortable: false },
			{ key: "covered", label: "Covered by credit", short: "Covered", kind: "usd", num: true, sortable: false },
			{ key: "charged", label: "Charged", kind: "usd", num: true, sortable: false },
		];
		const monthRows = D.MONTHS.map((x, i) => { const r = P.months[x]; return { month: fmt.monthYear(x), order: i, turbo: r.turbo, extract: r.extract, images: r.images, calls: r.turbo + r.extract + r.images, free: Math.min(r.list, P.allowance), counted: Math.max(0, r.list - P.allowance) }; });
		const monthTotal = { month: "Total", turbo: sum(monthRows, (r) => r.turbo), extract: sum(monthRows, (r) => r.extract), images: sum(monthRows, (r) => r.images), calls: sum(monthRows, (r) => r.calls), free: sum(monthRows, (r) => r.free), counted: sum(monthRows, (r) => r.counted) };
		const monthCols = [
			{ key: "month", sortKey: "order", label: "Month", kind: "text" },
			{ key: "turbo", label: "Turbo", kind: "int", num: true },
			{ key: "extract", label: "Extract", kind: "int", num: true },
			{ key: "images", label: "Image searches", short: "Images", kind: "int", num: true },
			{ key: "calls", label: "Calls", kind: "int", num: true },
			{ key: "free", label: "Free usage", short: "Free usage", kind: "usd", num: true },
			{ key: "counted", label: "Counted cost", short: "Counted", kind: "usd", num: true },
		];
		const block = (title, html) => `<div><div class="block-head"><h3 class="block-title">${title}</h3></div>${html}</div>`;
		return {
			headline: headlineHTML({ value: fmt.usd(used), of: "of " + fmt.usd(P.allowance), label: "Free allowance used in " + fmt.monthYear(monthKey), note: `Resets 1 ${nextMonth} · people are charged ${fmt.usd(counted)}`, meter: { ratio: used / P.allowance } }),
			tiles: tilesHTML([
				{ value: fmt.int(m.turbo), label: "Turbo searches" },
				{ value: fmt.int(m.extract), label: "Extract fetches" },
				{ value: fmt.int(m.images), label: "Image searches" },
				{ value: fmt.usd(m.list), label: "Parallel cost" },
				{ value: fmt.int(calls), label: "Total calls" },
				{ value: fmt.usd(k === "all" ? sum(D.MONTHS, (x) => Math.max(0, P.months[x].list - P.allowance)) : counted), label: "Counted as cost" },
			]),
			chart: chartHTML(spec),
			pictures: `<div><div class="block-head"><h3 class="block-title">Chat pictures · ${esc(fmt.monthYear(CUR))}</h3></div>
				<p class="block-note">Chat counts cover saved, non-incognito chats for included accounts. The shared budget includes Parallel usage from every account.</p>
				<p class="block-note">Search and preview tracking began on ${esc(fmt.date(P.trackingSince))}. Billing covers the whole month.</p>
				<div class="stat-groups" style="margin-top: var(--space-md)">
					<div><p class="stat-group-title">Chat turns with a picture search</p><p class="stat-group-value">${fmt.int(pic.searched)} of ${fmt.int(pic.turns)}<small>${fmt.pct(pic.searched / pic.turns, 1)}</small></p>
						${list([["Search attempts", fmt.int(pic.attempts)], ["Additional searches in the same turn", fmt.int(pic.extra)], ["Searches with no results", fmt.int(pic.empty)], ["Failed searches", fmt.int(pic.failed)], ["Image results returned", fmt.int(pic.candidates)]])}</div>
					<div><p class="stat-group-title">Pictures in replies</p><p class="stat-group-value">${fmt.int(pic.shown)}<small>included in replies</small></p>
						${list([["Loaded in a browser", fmt.int(pic.loaded)], ["Failed to load", fmt.int(pic.loadFailed)], ["No load report", fmt.int(pic.shown - pic.loaded - pic.loadFailed)]])}
						<p class="block-note">Each searched picture counts once per reply. Reopening a chat can confirm a load.</p></div>
				</div></div>`,
			budget: block("Shared Parallel budget", tableHTML({ id: "pa-budget", label: "Shared Parallel budget", cols: budgetCols, rows: budgetRows, sort: null, records: true }) + `<p class="block-note">${fmt.usd(P.allowance - pic.sharedListMicros / 1e6)} of the ${fmt.usd(P.allowance)} monthly credit remains.</p>`),
			months: block("Monthly breakdown", tableHTML({ id: "pa-months", label: "Monthly breakdown", cols: monthCols, rows: monthRows, total: monthTotal, sort: sortOf("pa-months", { key: "order", dir: "desc" }), records: true })),
		};
	}

	function paneByUser() {
		const a = ST.admin, k = a.period;
		const all = D.userRows(k).filter((r) => a.excluded.indexOf(r.id) < 0);
		const t = { messages: sum(all, (r) => r.messages), conversations: sum(all, (r) => r.conversations), calls: sum(all, (r) => r.calls), tokens: sum(all, (r) => r.tokens), cost: sum(all, (r) => r.cost) };
		const q = (a.q.users || "").trim().toLowerCase();
		const rows = all.filter((r) => !q || (r.name + " " + r.email).toLowerCase().includes(q));
		const top = all.slice().sort((x, y) => y.messages - x.messages).filter((r) => r.messages > 0).slice(0, 10);
		const spec = { kind: "bars", title: "Messages and conversations by person", labels: top.map((r) => r.name), series: [{ name: "Messages", tone: 1, values: top.map((r) => r.messages) }, { name: "Conversations", tone: 2, values: top.map((r) => r.conversations) }], fmtValue: (v) => fmt.int(v) };
		const cols = [
			{ key: "name", label: "User", kind: "model", subKey: "email" },
			{ key: "messages", label: "Messages", kind: "int", num: true },
			{ key: "conversations", label: "Conversations", kind: "int", num: true },
			{ key: "calls", label: "Model calls", short: "Model calls", kind: "int", num: true },
			{ key: "tokens", label: "Tokens", kind: "int", num: true },
			{ key: "cost", label: "Cost", kind: "usd", num: true, inline: true },
		];
		const people = D.USERS.map((u) => `<label class="check"><input type="checkbox" class="checkbox" data-excl="${u.id}" data-focus="excl:${u.id}"${a.excluded.indexOf(u.id) >= 0 ? " checked" : ""}><span class="truncate">${esc(u.name)}<small>${esc(u.email)}</small></span></label>`).join("");
		return {
			headline: headlineHTML({ value: fmt.int(t.messages), label: "Messages sent", note: `From ${fmt.int(all.filter((r) => r.messages > 0).length)} people · ${esc(periodWord())}` }),
			tiles: tilesHTML([
				{ value: fmt.int(t.conversations), label: "Conversations" },
				{ value: fmt.int(t.calls), label: "Model calls" },
				{ value: fmt.compact(t.tokens), label: "Total tokens" },
				{ value: fmt.usd(t.cost), label: "Estimated cost" },
			]),
			chart: chartHTML(spec),
			table: `<div class="block-head"><h3 class="block-title">Per-user breakdown · ${esc(periodWord())}</h3></div><div class="list-tools act-tools"><div class="search"><i data-icon="search" data-stroke="1.8"></i><input type="search" placeholder="Filter users…" aria-label="Filter users" data-q="users" value="${esc(a.q.users || "")}"><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear" data-act="clear-q" data-q="users"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div></div>`
				+ tableHTML({ id: "bu-users", label: "Per-user breakdown", cols, rows, sort: sortOf("bu-users", { key: "messages", dir: "desc" }), records: true, dense: true }),
			leftOut: `<div><div class="block-head"><h3 class="block-title">Excluded users</h3><span class="act-save" data-save-state aria-live="polite"></span></div>
				<p class="block-note" style="margin-bottom: var(--space-sm)">Excluded users are hidden from Overview and By user. Your own activity is not affected.</p><div class="act-leftout">${people}</div></div>`,
		};
	}

	const PANES = {
		overview: { build: paneOverview, order: ["headline", "tiles", "chart", "table"] },
		"by-model": { build: paneByModel, order: ["filters", "headline", "tiles", "chart", "table"] },
		tools: { build: paneTools, order: ["filters", "headline", "tiles", "chart", "tables"] },
		parallel: { build: paneParallel, order: ["headline", "tiles", "chart", "pictures", "budget", "months"] },
		"by-user": { build: paneByUser, order: ["headline", "tiles", "chart", "table", "leftOut"] },
	};

	function renderPane(root, id) {
		const el = $(`[data-pane-body="${id}"]`, root);
		if (!el) return;
		const parts = PANES[id].build();
		el.innerHTML = PANES[id].order.map((n) => `<div data-region="${n}">${parts[n]}</div>`).join("");
		icons(el);
		activateCharts(el);
	}
	function renderAdmin(root) { Object.keys(PANES).forEach((id) => renderPane(root, id)); }

	function adminIndex(p) {
		const sub = (e) => `<a class="section-index-item" href="#${e.id}"${e.id === "overview" ? ' aria-current="true"' : ""}><span class="section-index-label">${esc(e.name)}</span>${e.count ? `<span class="section-index-count">${window.kit.count(e.count)}</span>` : ""}</a>`;
		const top = (e) => `<a class="section-index-item" href="#${e.id}">${ic(e.icon, 18, 1.9)}<span class="section-index-label">${esc(e.name)}</span>${e.count ? `<span class="section-index-count">${window.kit.count(e.count)}</span>` : ""}</a>`;
		const parts = D.ADMIN_INDEX.map((e) => (e.group ? `<div class="section-index-group" role="group" aria-labelledby="${p}-grp-${slug(e.group)}"><div class="section-index-group-label" id="${p}-grp-${slug(e.group)}">${e.group}</div>${e.items.map(sub).join("")}</div>` : top(e)));
		return `<nav class="section-index" data-section-index data-mode="switch" aria-label="Administration sections"><div class="section-index-list">${parts.join("")}</div></nav>`;
	}
	function adminPanes(p) {
		const out = [];
		D.ADMIN_INDEX.forEach((e) => (e.group ? e.items : [e]).forEach((x) => {
			const real = PANES[x.id];
			const head = `<div class="page-head"><div class="page-head-text"><h2 class="section-heading" id="${p}-h-${x.id}">${esc(x.name)}</h2><p class="section-lede">${esc(x.lede)}</p></div>${real ? periodNavHTML(p, ST.admin.period) : ""}</div>`;
			out.push(`<section data-section="${x.id}" aria-labelledby="${p}-h-${x.id}"${x.id === "overview" ? "" : " hidden"}>${head}${real ? `<div class="act-stack" data-pane-body="${x.id}"></div>` : `<p class="act-stub">Drawn on the Administration page.</p>`}</section>`);
		}));
		return out.join("");
	}
	function buildAdmin(root) {
		const p = root.dataset.ctx, dev = root.dataset.dev;
		root.classList.add("act-root");
		root.innerHTML = `${chromeBefore(p, dev, ADMIN, "Administration")}<div class="main"><div class="main-scroll"><div class="page-shell page-shell--index">
			<div class="page-back"><button type="button" class="btn-ghost" data-act="chrome">${ic("chevron-left", 18, 2)}<span>Settings</span></button></div>
			<h1 class="page-title">Administration</h1>
			<div class="section-layout">${adminIndex(p)}<div class="section-body">${adminPanes(p)}</div></div></div></div></div>${periodMenuHTML(p, ST.admin.period)}${chromeAfter(p, dev, ADMIN)}`;
		renderAdmin(root);
		icons(root);
		if (window.kitSectionIndex) window.kitSectionIndex(root);
	}

	/* ================================================================ 8. state and events */
	// One state per topic, shared by its two frames (desktop and phone), so the two always agree.
	const ST = {
		activity: { period: CUR, gran: "week", sort: { key: "cost", dir: "desc" } },
		admin: { period: CUR, filters: { user: "", provider: "", model: "" }, showRetired: false, sorts: {}, q: {}, expanded: {}, excluded: [] },
	};
	const roots = (kind) => $$(".act-root").filter((r) => r.dataset.page === kind);
	const keepFocus = (fn) => {
		// a re-render replaces the control that has the focus: put the focus on its twin in the same frame
		const a = document.activeElement, key = a && a.dataset ? a.dataset.focus : null, frame = a && a.closest ? a.closest(".act-root") : null;
		const scrollers = $$(".main-scroll").map((s) => [s, s.scrollTop]);
		fn();
		scrollers.forEach((s) => { s[0].scrollTop = s[1]; });
		if (key && frame) { const n = frame.querySelector(`[data-focus="${key}"]`); if (n && n !== a) n.focus({ preventScroll: true }); }
	};
	function refreshActivity() { keepFocus(() => roots("activity").forEach((r) => { renderActivity(r); renderSummary(r); })); }
	function refreshAdmin(only) { keepFocus(() => roots("admin").forEach((r) => (only ? renderPane(r, only) : renderAdmin(r)))); }
	const currentPane = (root) => { const n = $("[data-section-index]", root); const ix = n && window.kitSectionIndex ? window.kitSectionIndex(n) : null; return ix ? ix.current : "overview"; };

	function setPeriod(kind, k) {
		const s = ST[kind];
		if (s.period === k) return;
		s.period = k;
		roots(kind).forEach((r) => updatePeriod(r, k));
		log("Period: " + periodLabel(k));
		if (kind === "activity") refreshActivity(); else refreshAdmin();
	}

	document.addEventListener("click", (e) => {
		const t = e.target.closest("[data-act]");
		if (!t) return;
		const root = t.closest(".act-root");
		if (!root) return;
		const kind = root.dataset.page;
		switch (t.dataset.act) {
			case "period": setPeriod(kind, t.dataset.value); break;
			case "period-step": setPeriod(kind, stepPeriod(ST[kind].period, +t.dataset.dir)); break;
			case "gran": if (ST.activity.gran !== t.dataset.value) { ST.activity.gran = t.dataset.value; log("Chart: per " + t.dataset.value); refreshActivity(); } break;
			case "sort": {
				const id = t.dataset.table, key = t.dataset.key;
				const cur = id === "me-models" ? ST.activity.sort : ST.admin.sorts[id];
				const next = cur && cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "order" ? "asc" : "desc" };
				if (id === "me-models") ST.activity.sort = next; else ST.admin.sorts[id] = next;
				log("Sorted " + id + " by " + key + " (" + next.dir + "ending)");
				if (kind === "activity") refreshActivity(); else refreshAdmin(currentPane(root));
				break;
			}
			case "show-all": ST.admin.expanded[t.dataset.table] = !ST.admin.expanded[t.dataset.table]; refreshAdmin(currentPane(root)); break;
			case "clear-q": ST.admin.q[t.dataset.q] = ""; refreshAdmin(currentPane(root)); break;
			case "open-activity": roots("activity").forEach((r) => { if (r.contains(t)) showView(r, "activity"); }); break;
			case "to-settings": showView(root, "settings"); break;
			case "chrome": log("App chrome: not part of this page"); break;
		}
	});
	document.addEventListener("change", (e) => {
		const t = e.target, root = t.closest && t.closest(".act-root");
		if (!root || root.dataset.page !== "admin") return;
		if (t.dataset.filter) {
			if (t.dataset.filter === "retired") ST.admin.showRetired = t.checked; else ST.admin.filters[t.dataset.filter] = t.value;
			log("Filter " + t.dataset.filter + ": " + (t.type === "checkbox" ? (t.checked ? "on" : "off") : t.value || "all"));
			refreshAdmin();
		} else if (t.dataset.excl) {
			const i = ST.admin.excluded.indexOf(t.dataset.excl);
			if (t.checked && i < 0) ST.admin.excluded.push(t.dataset.excl); else if (!t.checked && i >= 0) ST.admin.excluded.splice(i, 1);
			log((t.checked ? "Left out " : "Counted again: ") + t.dataset.excl);
			refreshAdmin();
			roots("admin").forEach((r) => { const s = $("[data-save-state]", r); if (s) { s.textContent = "Saved"; s.classList.add("is-saved"); clearTimeout(s._t); s._t = setTimeout(() => { s.textContent = ""; s.classList.remove("is-saved"); }, 2200); } });
		}
	});
	document.addEventListener("input", (e) => {
		const t = e.target;
		if (!t.dataset || !t.dataset.q) return;
		const root = t.closest(".act-root");
		ST.admin.q[t.dataset.q] = t.value;
		const pos = t.selectionStart;
		refreshAdmin(currentPane(root));
		const again = $(`[data-q="${t.dataset.q}"]`, root);
		if (again && again.tagName === "INPUT") { again.focus({ preventScroll: true }); try { again.setSelectionRange(pos, pos); } catch (err) { /* a search box has no selection in some browsers */ } }
	});

	// a change of language re-writes every number and date, and the menu's labels
	let lastLang = fmt.lang();
	window.addEventListener("kit:state", () => {
		if (fmt.lang() === lastLang) return;
		lastLang = fmt.lang();
		roots("activity").forEach((r) => updatePeriod(r, ST.activity.period));
		roots("admin").forEach((r) => updatePeriod(r, ST.admin.period));
		refreshActivity();
		refreshAdmin();
		log("Numbers and dates now follow the language: " + fmt.lang());
	});

	function boot() {
		$$(".app[data-build]").forEach((root) => {
			root.dataset.page === "admin" ? buildAdmin(root) : buildActivity(root);
		});
	}
	boot();
})();
