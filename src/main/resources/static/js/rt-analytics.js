/* Dashboard subviews. All rates use cast pieces, including those still awaiting RT. */
(() => {
    const $ = id => document.getElementById("rt-" + id);
    const root = $("analytics"), nav = $("tabs");
    if (!root || !nav) return;
    const esc = escapeHtml;
    const fa = n => n == null ? "—" : n.toLocaleString("fa-IR", { maximumFractionDigits: 1, useGrouping: false });
    const pct = n => n == null ? "—" : fa(n) + "٪";
    const months = JALALI_MONTH_NAMES;
    const colors = ["#2563eb", "#0d9488", "#ea7918", "#9055d8", "#d64270", "#548618", "#0885af", "#ad6742"];
    const rowName = row => `ردیف ${fa(row.number)} · ${row.name}`;
    const [currentYear, currentMonth] = todayJalali();
    let view = "detail", sequence = 0, loaded = false, rows = [], drilldowns = [], sheet = [];
    let lastQuery = "", chartMode = "both";

    function multi(id, title) {
        return `<div id="rt-${id}-field"><span>${title}</span>
            <details><summary></summary><div id="rt-${id}-list" class="rt-list"></div></details></div>`;
    }
    function options(id, values, selected = []) {
        $(id+"-list").innerHTML = values.map(([key, label]) =>
            `<label><input type="checkbox" value="${esc(key)}" ${selected.includes(key) ? "checked" : ""}>
            <span>${esc(label)}</span></label>`).join("");
        badge(id);
    }
    const checks = id => [...$(id+"-list").querySelectorAll(":checked")];
    const values = id => checks(id).map(el => el.value);
    function badge(id) {
        const picked = checks(id);
        const summary = $(id+"-field").querySelector("summary");
        const all = { month: "همه ماه‌ها", row: "همه ردیف‌ها", type: "همه عیوب" };
        summary.textContent = !picked.length ? all[id] : picked.length === 1 ?
            picked[0].nextElementSibling.textContent : fa(picked.length) + " مورد";
        summary.title = picked.map(el => el.nextElementSibling.textContent).join("، ");
    }

    function init() {
        root.innerHTML = `<header class="rt-head"><div><h3>تحلیل عیوب رادیوگرافی</h3>
            <p>مبنای محاسبه، تاریخ ذوب‌ریزی و کل قطعات ذوب‌ریزی‌شده هر ردیف است.</p></div>
            <div class="rt-tools">
            <button type="button" id="rt-print" disabled>چاپ نمودار</button>
            <button type="button" id="rt-export" disabled>خروجی اکسل</button>
            <button type="button" id="rt-refresh">به‌روزرسانی</button></div></header>
            <div class="rt-filters">
                <label>پروژه<select id="rt-project"></select></label>
                <label>سال ذوب‌ریزی<input type="number" min="1200" max="1600" id="rt-year" value="${currentYear}"></label>
                ${multi("month","ماه ذوب‌ریزی")}${multi("row","ردیف قطعه")}${multi("type","نوع عیب")}
                <label>وضعیت عیب<select id="rt-status"><option value="">همه وضعیت‌ها</option>
                <option value="APPROVED">بدون نیاز به جوش</option>
                <option value="NEEDS_WELDING">نیازمند جوشکاری</option></select></label>
            </div>
            <div id="rt-bar"><b id="rt-caption"></b><div class="rt-modes">
              <button type="button" data-mode="both" aria-pressed="true">تعداد و درصد</button>
              <button type="button" data-mode="percent" aria-pressed="false">درصد</button>
              <button type="button" data-mode="count" aria-pressed="false">تعداد</button>
            </div></div>
            <div id="rt-output" aria-live="polite"></div>
            <dialog id="rt-pieces"><form method="dialog"><button aria-label="بستن">×</button></form>
              <h3></h3><div class="rt-members"></div></dialog>`;
        options("month", months.map((name,i) => [i+1, name]), [currentMonth]);
        options("row", []);
        options("type", []);
        const project = document.getElementById("defect-report-project");
        $("project").innerHTML = project.innerHTML;
        $("project").value = project.value || DashboardState.projectId || "";
        $("refresh").onclick = load;
        $("print").onclick = () => window.print();
        $("export").onclick = exportExcel;
        root.addEventListener("change", e => {
            if (e.target === $("project") || e.target === $("year")) return load();
            for (const id of ["row", "month", "type"]) badge(id);
            if (loaded) render();
        });
        root.addEventListener("click", e => {
            const button = e.target.closest("button");
            if (!button) return;
            if (button.dataset.mode) {
                chartMode = button.dataset.mode;
                root.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", b === button));
                if (loaded) render();
            } else if (button.dataset.drill != null) {
                const { title, pieces } = drilldowns[Number(button.dataset.drill)];
                const dialog = $("pieces");
                dialog.querySelector("h3").textContent = title + " · " + fa(pieces.length) + " قطعه";
                dialog.querySelector(".rt-members").innerHTML = pieces.map(p =>
                    `<button type="button" data-piece="${esc(p.pieceId)}">قطعه ${fa(p.pieceNumber)}
                    <small>ذوب‌ریزی ${esc(isoToJalaliString(p.castingDate))}</small></button>`).join("");
                dialog.showModal();
            } else if (button.dataset.piece) {
                $("pieces").close();
                openPieceProfile(button.dataset.piece);
            }
        });
        function closeExcept(target) {
            root.querySelectorAll("details[open]").forEach(d => { if (!d.contains(target)) d.open = false; });
        }
        document.addEventListener("click", e => closeExcept(e.target));
        document.addEventListener("keydown", e => { if (e.key === "Escape") closeExcept(null); });
    }

    nav.addEventListener("click", async event => {
        const button = event.target.closest("[data-view]");
        if (!button) return;
        const previous = view;
        view = button.dataset.view;
        nav.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === button));
        $("detail").hidden = view !== "detail";
        root.hidden = view === "detail";
        if (root.hidden) return;
        if (!$("project")) {
            await ensureDashboardProjects();
            if (!$("project")) init();
        }
        $("month-field").hidden = view === "trend";
        if (previous !== view && (previous === "compare" || view === "compare")) {
            $("row-list").querySelectorAll("input").forEach((el,i) => el.checked = view !== "compare" && i === 0);
            badge("row");
        }
        if (!loaded || previous === "detail") await load();
        else render();
    });

    async function load() {
        const token = ++sequence;
        if (!DashboardState.projectsLoaded) {
            await ensureDashboardProjects();
            if (token !== sequence) return;
            $("project").innerHTML = document.getElementById("defect-report-project").innerHTML;
        }
        const project = $("project").value, year = Number($("year").value);
        const query = project + "/" + year;
        loaded = false;
        rows = [];
        $("bar").hidden = true;
        $("print").disabled = $("export").disabled = true;
        function message(text) {
            $("output").innerHTML = `<p class="rt-empty">${esc(text)}</p>`;
        }
        if (query !== lastQuery) {
            lastQuery = "";
            options("row", []);
            options("type", []);
        }
        if (!project) return message("برای مشاهده نمودارها یک پروژه انتخاب کنید.");
        if (!year || !$("year").checkValidity()) return message("سال شمسی را به صورت چهار رقمی وارد کنید.");
        message("در حال دریافت آمار ذوب‌ریزی…");
        try {
            const pieces = await DashboardAPI.getRadiographyCastings(project,
                jalaliToIsoDateString(year-1,12,1), jalaliToIsoDateString(year,12,jalaliMonthLength(year,12)));
            if (token !== sequence) return;
            rows = RtStatistics.group(pieces, year);
            const types = new Set(DEFECT_TYPE_STANDARD.filter(t => t !== "VT"));
            pieces.forEach(p => p.findings.forEach(f => types.add(f.type)));
            const match = rows.find(row => values("month").some(m => row.months[m].length)) || rows[0];
            const active = query === lastQuery ? values("row") : view === "compare" || !match ? [] : [match.id];
            options("row", rows.map(r => [r.id, rowName(r)]), active);
            options("type", [...types].map(t => [t,t]), query === lastQuery ? values("type") : []);
            lastQuery = query;
            loaded = true;
            render();
        } catch (error) {
            if (token === sequence) message(error.message || "دریافت آمار انجام نشد.");
        }
    }

    function drill(title, pieces) {
        if (!pieces.length) return "disabled";
        return `data-drill="${drilldowns.push({title, pieces}) - 1}"`;
    }
    const metric = item => chartMode === "count" ? item.count : item.percent;
    const value = item => chartMode === "count" ? fa(item.count) : chartMode === "percent" ?
        pct(item.percent) : `${fa(item.count)} عدد · ${pct(item.percent)}`;
    const title = (item, total) => `${item.type} | ${fa(item.count)} از ${fa(total)} قطعه · ${pct(item.percent)}`;
    const empty = text => `<p class="rt-empty">${text}</p>`;
    function axis(series) {
        const highest = series.reduce((max,item) => Math.max(max, metric(item) || 0), 0);
        const step = [1,2,3,4,5,6,8,10,12,15,20,25].find(n => n * 5 >= highest) || Math.ceil(highest / 50) * 10;
        const max = step * 5;
        const grid = Array.from({length:6}, (_, i) =>
            `<div class="rt-grid" style="bottom:${20*i}%"><span>${chartMode === "count" ? fa(i*step) : pct(i*step)}</span></div>`
        ).join("");
        return { grid, height: item => metric(item) * 100 / max };
    }
    function summary(stat, previous) {
        const change = previous?.total && stat.total ? stat.percent - previous.percent : null;
        const delta = change == null ? "" : `<span class="rt-change" style="color:var(--color-${change > 0 ? "danger" : "success"})">
            ${!change ? "بدون تغییر" : fa(Math.abs(change)) + " واحد درصد " + (change > 0 ? "افزایش" : "کاهش")} نسبت به ماه قبل</span>`;
        const top = stat.series[0];
        return `<div class="rt-stats">
            <div>کل ذوب‌ریزی<b>${fa(stat.total)} <small>قطعه</small></b></div>
            <button ${drill("قطعات دارای عیب",stat.affected)}>${values("type").length || $("status").value ? "دارای عیب انتخابی" : "قطعات دارای عیب"}<b>${fa(stat.affected.length)} <small>قطعه</small></b></button>
            <div>درصد قطعات دارای عیب<b>${pct(stat.percent)}</b></div>
            <div>بدون عیب در گزارش کامل<b>${fa(stat.clean)}</b></div>
            <div>بدون گزارش کامل<b>${fa(stat.pending)}</b></div>
            <div>شایع‌ترین عیب<b dir="auto">${top?.count ? esc(top.type) : "—"}</b></div>
        </div><div class="rt-meta"><button ${drill("تکرار همان عیب پس از تعمیر", stat.repeated)}>تکرار همان عیب پس از تعمیر · ${fa(stat.repeated.length)} قطعه</button>${delta}</div>`;
    }

    function lollipops(stat) {
        const { grid, height } = axis(stat.series);
        return `<div class="rt-scroll" dir="ltr"><div class="rt-plot rt-needles" style="min-width:${stat.series.length * 116}px">
            ${grid}${stat.series.map((item, i) => `<button type="button" class="rt-needle"
                style="--level:${height(item)}%;--ink:${colors[i % colors.length]}"
                title="${esc(title(item,stat.total))}" ${drill(item.type,item.members)}>
                <span class="rt-stem"><b>${value(item)}</b></span><strong dir="auto">${esc(item.type)}</strong>
            </button>`).join("")}</div></div>`;
    }

    function trend(row, types, status) {
        const buckets = row.months.slice(1).map(p => RtStatistics.summarize(p,types,status));
        buckets.forEach((s,i) => record(row,i+1, RtStatistics.summarize(row.months[i+1],values("type"),status)));
        const { grid, height } = axis(buckets.flatMap(b => b.series));
        let paths = "", points = "";
        const legend = types.map((type,index) => {
            const color = colors[index % colors.length];
            let path = "", last = false;
            buckets.forEach((b,i) => {
                if (!b.total) { last = false; return; }
                const item = b.series.find(entry => entry.type === type);
                const x = (i + 0.5) * 100 / 12, y = height(item);
                path += `${last ? "L" : "M"}${x} ${100-y} `;
                last = true;
                const hint = months[i] + " · " + title(item,b.total);
                points += `<button class="rt-point" style="left:${x}%;bottom:${y}%;--ink:${color}"
                    title="${esc(hint)}" aria-label="${esc(hint)}" ${drill(months[i]+" · "+type, item.members)}></button>`;
            });
            paths += `<path d="${path}" stroke="${color}" fill="none" stroke-width="2.6" vector-effect="non-scaling-stroke"/>`;
            return `<span style="--ink:${color}">${esc(type)}</span>`;
        }).join("");
        return `<div class="rt-legend">${legend}</div><div class="rt-scroll" dir="ltr"><div class="rt-plot rt-trend">
            ${grid}<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>${points}
            ${buckets.map((b,i) => `<div class="rt-month" style="left:${i * 100 / 12}%">${months[i]}
                <small>${b.total ? fa(b.total)+" ذوب‌ریزی" : "فاقد داده"}</small></div>`).join("")}</div></div>
            <details class="rt-values"><summary>جدول تعداد و درصد هر ماه</summary>
            <div class="rt-scroll"><table class="data-table"><thead><tr><th>ماه</th>${types.map(t=>`<th>${esc(t)}</th>`).join("")}</tr></thead>
            <tbody>${buckets.map((b,i)=>`<tr><td>${months[i]}</td>${types.map(t=>{
                const item = b.series.find(entry => entry.type === t);
                return `<td><button ${drill(t,item.members)}>${b.total ? value(item) : "فاقد داده"}</button></td>`;
            }).join("")}</tr>`).join("")}</tbody></table></div></details>`;
    }
    function compare(active, month, types, status) {
        const groups = active.map(row => {
            const stat = RtStatistics.summarize(row.months[month], types, status);
            record(row,month,stat);
            return { row, stat };
        });
        return types.map((type,i) => {
            const items = groups.map(({row,stat}) => ({row,stat,item:stat.series.find(s => s.type === type)}))
                .sort((a,b) => (b.stat.total ? metric(b.item) : -1) - (a.stat.total ? metric(a.item) : -1));
            const peak = items.reduce((max,x) => Math.max(max, metric(x.item) || 0), 1);
            return `<section class="rt-box" style="--ink:${colors[i%colors.length]}">
                <h4>مقایسه ردیف‌ها · ${esc(type)} <small>${months[month-1]} ${fa(Number($("year").value))}</small></h4>
                ${items.map(({row, stat, item}) => `<button class="rt-compare" ${drill(rowName(row)+" · "+type,item.members)}>
                    <span>${esc(rowName(row))}<small>${fa(stat.total)} قطعه ذوب‌ریزی‌شده</small></span>
                    <span class="rt-track"><i style="width:${100 * metric(item) / peak}%"></i></span>
                    <b>${stat.total ? value(item) : "فاقد داده"}</b></button>`).join("")}</section>`;
        }).join("");
    }

    function record(row, month, stat) {
        for (const item of stat.series.length ? stat.series : [null]) {
            sheet.push([$("project").selectedOptions[0].textContent, +$("year").value, months[month-1],
                row.number, row.name, $("status").selectedOptions[0].textContent, stat.total, stat.pending,
                stat.clean, stat.affected.length, stat.percent, stat.repeated.length,
                item?.type || "—", stat.total ? item?.count || 0 : null, item?.percent ?? (stat.total ? 0 : null)]);
        }
    }

    function render() {
        drilldowns = [];
        sheet = [];
        const ids = values("row"), types = values("type"), status = $("status").value;
        const active = rows.filter(r => !ids.length || ids.includes(r.id));
        const selected = values("month").map(Number);
        const period = selected.length ? selected : months.map((_,i) => i+1);
        $("bar").hidden = !active.length;
        $("print").disabled = $("export").disabled = !active.length;
        const unit = chartMode === "count" ? "تعداد قطعات" : "درصد از کل ذوب‌ریزی";
        $("caption").textContent = ({month:"فراوانی عیوب", trend:"روند ماهانه عیوب", compare:"مقایسه ردیف‌ها"})[view] + "  /  " + unit;
        if (!active.length) {
            $("output").innerHTML = empty("برای این سال، قطعه‌ای با تاریخ ذوب‌ریزی ثبت نشده است.");
            return;
        }
        let html = "";
        if (view === "compare") {
            for (const m of period) {
                const stat = RtStatistics.summarize(active.flatMap(r=>r.months[m]),types,status);
                const shown = types.length ? types : stat.series.slice(0,1).map(x=>x.type);
                html += shown.length ? compare(active,m,shown,status) :
                    empty(months[m-1] + (stat.total ? " · عیبی با این فیلتر ثبت نشده است." : " · فاقد داده"));
                if (!shown.length) active.forEach(r => record(r,m,RtStatistics.summarize(r.months[m],types,status)));
            }
        } else for (const row of active) {
            const annual = view === "trend";
            for (const m of annual ? [0] : period) {
                const pieces = annual ? row.months.slice(1).flat() : row.months[m];
                const stat = RtStatistics.summarize(pieces,types,status);
                const date = (annual ? "سال " : months[m-1] + " ") + fa(Number($("year").value));
                html += `<section class="rt-box"><h4>${esc(rowName(row))}<small>${date}</small></h4>`;
                if (!annual) record(row,m,stat);
                if (!stat.total) html += empty("فاقد داده · در این ماه ذوب‌ریزی ثبت نشده است.");
                else {
                    html += summary(stat, annual ? null : RtStatistics.summarize(row.months[m-1],types,status));
                    if (!stat.series.length) {
                        html += empty("با فیلترهای انتخابی عیبی ثبت نشده است.");
                        if (annual) row.months.slice(1).forEach((p,i) => record(row,i+1,RtStatistics.summarize(p,types,status)));
                    } else if (annual) html += trend(row,types.length ? types : stat.series.slice(0,4).map(s=>s.type),status);
                    else html += lollipops(stat);
                }
                html += "</section>";
            }
        }
        $("output").innerHTML = html + `<p class="rt-foot">${!types.length && view !== "month" ?
            (view === "trend" ? "تا چهار عیب شایع سال نمایش داده می‌شود. " : "شایع‌ترین عیب هر ماه نمایش داده می‌شود. ") : ""}
            برای مشاهده قطعات روی نمودار بزنید. هر قطعه برای هر نوع عیب فقط یک‌بار شمرده می‌شود.
            فقط عیوب گزارش‌های تکمیل‌شده در آمار وارد می‌شوند.</p>`;
    }

    // Excel 2003 XML keeps Persian text and numeric cells without external dependencies.
    function exportExcel() {
        const headers = ["پروژه","سال","ماه","ردیف","قطعه","وضعیت","کل ذوب‌ریزی","بدون گزارش کامل","بدون عیب",
            "دارای عیب انتخابی","درصد کل","تکرار پس از تعمیر","نوع عیب","تعداد","درصد"];
        const data = [headers, ...sheet].map(row => "<Row>" + row.map(v => v == null ? "<Cell/>" :
            `<Cell><Data ss:Type="${typeof v === "number" ? "Number" : "String"}">${esc(v)}</Data></Cell>`
        ).join("") + "</Row>").join("");
        const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
            <Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
            <Worksheet ss:Name="RT"><Table>${data}</Table></Worksheet></Workbook>`;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([xml], {type:"application/vnd.ms-excel"}));
        link.download = `RT-${view}-${$("year").value}.xml`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    }
})();
