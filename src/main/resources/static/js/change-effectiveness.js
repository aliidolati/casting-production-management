/** Change evaluation. The server selects pieces, the report keeps each metric's denominator and evidence. */
const ChangeEffectiveness = (() => {
    const kinds = { FEEDER: "تغذیه‌گذاری", GATING: "راهگاه", MATERIAL: "مواد اولیه", CHEMISTRY: "ترکیب شیمیایی",
        HEAT: "سیکل حرارتی", TEMPERATURE: "دمای مذاب", WELDING: "روش جوشکاری", PATTERN: "مدل یا ماهیچه",
        MACHINING: "ماشین‌کاری", OTHER: "سایر" };
    const bases = { CASTING: "ریخته‌گری", FIRST: "عملیات اول", SECOND: "عملیات دوم", AGING: "پیرسازی",
        WELDING: "اولین اعزام به جوشکاری", MACHINING: "خشن‌تراشی" };
    const goals = { RT: "درصد قطعات معیوب RT", DEFECTS: "عیب اولیه به ازای قطعه بازرسی‌شده",
        PASS: "درصد تأیید اولین تست", SCRAP: "درصد اسقاط در قطعات تعیین‌تکلیف‌شده", WELD: "درصد اعزام به جوشکاری",
        REPEAT: "درصد عملیات مجدد", AGING: "درصد پیرسازی", RESHOOT: "بررسی مجدد به ازای قطعه بازرسی‌شده" };
    const decisions = { EFFECTIVE: "مؤثر", PARTIAL: "نسبتاً مؤثر", INEFFECTIVE: "نامؤثر",
        NEGATIVE: "اثر منفی", UNCERTAIN: "غیرقابل قضاوت", CONTINUE: "ادامه ارزیابی" };
    const esc = value => escapeHtml(value);
    const num = value => value == null ? "—" : value.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
    const date = value => value ? isoToJalaliString(value).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]) : "—";
    const choices = (map, selected) => Object.entries(map).map(([k, v]) =>
        `<option value="${k}" ${selected === k ? "selected" : ""}>${esc(v)}</option>`).join("");
    const integer = value => value.replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
        .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
    const unique = items => [...new Set(items)].sort((a, b) => a.localeCompare(b, "fa", { numeric: true }));
    const total = items => items.reduce((sum, n) => sum + n, 0);
    const mean = items => items.length ? total(items) / items.length : null;
    const deviation = items => {
        const avg = mean(items);
        return items.length < 2 ? null : Math.sqrt(total(items.map(n => (n - avg) ** 2)) / (items.length - 1));
    };

    function planForm(plan) {
        return `<div class="ef-plan"><label><input type="checkbox" name="evaluate" ${plan ? "checked disabled" : ""}>
            تعریف هدف و برنامه ارزیابی</label>
            <div class="ef-fields" data-plan>
                <label>نوع تغییر<select name="kind">${choices(kinds, plan?.kind)}</select></label>
                <label>مبنای تاریخ<select name="basis">${choices(bases, plan?.basis)}</select></label>
                <label class="ef-wide">هدف تغییر<input name="goal" required maxlength="500" value="${esc(plan?.goal)}" placeholder="مثلاً کاهش عیوب انقباضی"></label>
                <label class="ef-wide">شاخص اصلی<select name="metric">${choices(goals, plan?.metric)}</select></label>
                <label>حداقل بهبود نسبی (٪)<input type="number" min="1" max="100" required name="targetPct" value="${plan?.target ?? 20}"></label>
                <label>تعداد قطعه در هر گروه<input type="number" min="1" max="300" required name="sample" value="${plan?.sample ?? 30}"></label>
                <label>نوع عیب هدف<input name="defect" list="ef-types" maxlength="80" value="${esc(plan?.defect)}" placeholder="همه">
                    <datalist id="ef-types">${DEFECT_TYPE_STANDARD.map(v => `<option value="${esc(v)}"></option>`).join("")}</datalist></label>
                <label>کورس‌های هدف<input name="courses" maxlength="200" value="${esc(plan?.courses)}" placeholder="مثلاً ۵، ۶"></label>
                <small class="ef-wide">تاریخ شروع و شماره قطعه مرز مقایسه‌اند. تاریخ پایان، آخرین روز اعمال تغییر است. فیلتر عیب فقط روی شاخص‌های عیب RT اعمال می‌شود.</small>
            </div></div>`;
    }
    function bindPlan(form) {
        const f = form.elements, fields = form.querySelector("[data-plan]");
        f.evaluate.onchange = () => {
            fields.hidden = !f.evaluate.checked;
            fields.querySelectorAll("input,select").forEach(el => el.disabled = fields.hidden);
        };
        f.evaluate.onchange();
        f.kind.onchange = () => {
            const defaults = { HEAT: ["SECOND", "PASS"], WELDING: ["WELDING", "RESHOOT"],
                CHEMISTRY: ["CASTING", "PASS"], MACHINING: ["MACHINING", "SCRAP"] };
            [f.basis.value, f.metric.value] = defaults[f.kind.value] || ["CASTING", "RT"];
        };
    }
    function readPlan(form) {
        const f = form.elements;
        if (!f.evaluate.checked) return null;
        return { kind: f.kind.value, basis: f.basis.value, metric: f.metric.value,
            goal: f.goal.value.trim(), target: Number(f.targetPct.value), sample: Number(f.sample.value),
            defect: f.defect.value.trim(), courses: f.courses.value.trim() };
    }

    async function index(query = "", page = 0) {
        openModal("اثربخشی تغییرات خط تولید", `<section id="ef-index" class="ef">
            <form class="ef-actions"><input name="query" type="search" aria-label="جستجوی تغییرات" value="${esc(query)}"
                placeholder="کد پروژه، نام قطعه، تغییر یا هدف"><button class="btn btn-primary">جستجو</button></form>
            <div data-results>در حال دریافت سوابق…</div></section>`, { size: "xl" });
        const root = document.getElementById("ef-index");
        root.querySelector("form").onsubmit = e => { e.preventDefault(); index(e.target.elements.query.value); };
        const box = root.querySelector("[data-results]");
        try {
            const result = await ProductionLineChangeAPI.evaluations(query, page);
            if (!root.isConnected) return;
            box.innerHTML = result.items.map(({ change: c, projectCode, lastDecision }) =>
                `<button class="ef-record" type="button"><span><b>${esc(projectCode)} · ${esc(c.pieceName)} · ردیف ${num(c.definitionRow)}</b>
                <small>${date(c.startDate)} · ${esc(c.responsibleName)}</small></span><span>${esc(c.description)}
                <small>${esc(c.plan?.goal)}</small></span><span>${lastDecision ? "آخرین نظر · " + decisions[lastDecision] : "بدون نظر فنی"} ‹</span></button>`).join("")
                || "تغییری یافت نشد.";
            box.querySelectorAll(".ef-record").forEach((b, i) => {
                const item = result.items[i];
                b.onclick = () => open(item.projectId, item.change.id, null, () => index(query, page));
            });
            if (result.totalPages > 1) {
                box.insertAdjacentHTML("beforeend", `<div class="ef-actions"><button class="btn btn-secondary" data-prev ${!page ? "disabled" : ""}>قبلی</button>
                    ${num(page + 1)} از ${num(result.totalPages)}
                    <button class="btn btn-secondary" data-next ${page + 1 >= result.totalPages ? "disabled" : ""}>بعدی</button></div>`);
                box.querySelector("[data-prev]").onclick = () => index(query, page - 1);
                box.querySelector("[data-next]").onclick = () => index(query, page + 1);
            }
        } catch (error) { box.textContent = error.message; }
    }

    // Never convert an absent inspection, measurement or pending disposition to zero.
    function summarize(data) {
        const plan = data.change.plan;
        const courses = integer(plan?.courses || "").toUpperCase().split(/[,،;؛]+/).map(x => x.trim()).filter(Boolean);
        const type = plan?.defect?.trim().toUpperCase();
        const selected = p => p.inspections.filter(i => !courses.length || courses.includes(integer(i.course.trim()).toUpperCase()));
        function count(p, course, defect) {
            const lines = course == null ? selected(p) : p.inspections.filter(i => i.course === course);
            if (!lines.length) return null;
            return lines.flatMap(i => i.defects).filter(d => !defect || d.toUpperCase() === defect.toUpperCase()).length;
        }
        function aggregate(items, measure, op = mean) {
            const samples = items.map(piece => ({ piece, value: measure(piece) })).filter(s => s.value != null);
            const values = samples.map(s => s.value);
            return { samples, n: values.length, value: op(values), sum: total(values) };
        }
        const metrics = [];
        function add(key, label, measure, unit = "%", op = mean, section = "overview", course = null) {
            const a = aggregate(data.before, measure, op), b = aggregate(data.after, measure, op);
            const delta = a.value == null || b.value == null ? null : b.value - a.value;
            const relative = delta == null || a.value === 0 ? null : delta * 100 / Math.abs(a.value);
            metrics.push({ key, label, a, b, delta, relative, unit, section, course });
        }
        const defectCount = p => count(p, null, type);
        add("RT", goals.RT, p => defectCount(p) == null ? null : defectCount(p) ? 100 : 0);
        add("DEFECTS", goals.DEFECTS, defectCount, "");
        add("RESHOOT", goals.RESHOOT, p => selected(p).length ? total(selected(p).map(i => i.reshoots)) : null, "");
        add("PASS", goals.PASS, p => !p.test || p.test.status === "PENDING_REVIEW" ? null : p.test.status === "APPROVED" ? 100 : 0);
        add("SCRAP", goals.SCRAP, p => p.stage === "SCRAPPED" ? 100 : ["READY","DELIVERED"].includes(p.stage) ? 0 : null);
        add("WELD", goals.WELD, p => p.welds ? 100 : 0);
        add("REPEAT", goals.REPEAT, p => p.repeats ? 100 : 0);
        add("AGING", goals.AGING, p => p.aging ? 100 : 0);
        add("TIME", "میانگین روز تا آماده‌سازی", p => p.daysToReady, "روز");
        for (const key of ["uts","ys","el","hb"]) {
            const unit = { uts:"MPa", ys:"MPa", el:"%", hb:"HB" }[key];
            add(key, "میانگین " + key.toUpperCase(), p => p.test?.[key], unit, mean, "tests");
            add(key + "Sd", "انحراف معیار " + key.toUpperCase(), p => p.test?.[key], unit, deviation, "tests");
        }
        const pieces = [...data.before, ...data.after];
        const lines = pieces.flatMap(p => p.inspections);
        for (const name of unique(pieces.flatMap(selected).flatMap(i => i.defects))) {
            add("TYPE", name, p => count(p, null, name), "", mean, "types");
        }
        for (const code of unique(lines.map(i => i.course))) {
            add("COURSE", code, p => count(p, code, type), "", mean, "courses", code);
        }
        return metrics;
    }

    function display(m, group) {
        if (group.value == null) return "—";
        return num(group.value) + (m.unit === "%" ? "٪" : m.unit ? " " + m.unit : "");
    }
    function delta(m) {
        if (m.relative == null) return m.delta === 0 ? "بدون تغییر" : "—";
        return (m.relative > 0 ? "+" : "") + num(m.relative) + "٪";
    }
    // Wilson score interval, for piece-level binary proportions only.
    function uncertainty(m, g) {
        if (!g.n || m.section !== "overview" || m.unit !== "%") return "";
        const z = 1.959964, p = g.value / 100, n = g.n, k = z * z / n;
        const center = (p + k/2) / (1+k);
        const half = z/(1+k) * Math.sqrt((p*(1-p) + k/4)/n);
        return `<small>بازه ۹۵٪ · ${num(100*Math.max(0,center-half))} تا ${num(100*Math.min(1,center+half))}٪</small>`;
    }
    function summary(data, m) {
        const plan = data.change.plan;
        const gain = m.relative == null ? null : m.relative * (m.key === "PASS" ? 1 : -1);
        const need = plan?.sample || 30;
        const enough = Math.min(m.a.n, m.b.n) >= need;
        let status = "مقایسه توصیفی";
        if (data.change.startDate > new Date().toLocaleDateString("sv-SE")) status = "در انتظار اجرا";
        else if (!data.standard) status = "مقایسه آزمایشی";
        else if (["WELD","REPEAT","AGING"].includes(m.key) && [...data.before,...data.after]
                .some(p => !["READY","DELIVERED","SCRAPPED"].includes(p.stage))) status = "در انتظار تکمیل تولید";
        else if (["FIRST","SECOND","AGING","WELDING"].includes(plan?.basis)
                && ["RT","DEFECTS","RESHOOT","WELD"].includes(m.key)) status = "نیازمند بررسی ترتیب فرایند";
        else if (!enough) status = "در حال جمع‌آوری داده";
        else if (gain == null) status = "مبنای درصد نامشخص";
        else if (plan) status = gain >= plan.target ? "هدف عددی محقق شده" : gain < 0 ? "افت شاخص هدف" : "به هدف نرسیده";
        return `<div class="ef-summary">
            <div><small>شاخص اصلی · ${esc(m.label)}</small><strong>${status}</strong>
            <small>${plan ? "هدف بهبود نسبی " + num(plan.target) + "٪" : "بدون هدف عددی"} · حداقل ${num(need)} قطعه در هر گروه</small></div>
            ${[m.a,m.b].map((g,i) => `<div><small>${i ? "بعد" : "قبل"} از تغییر</small><strong><bdi>${display(m,g)}</bdi></strong>
            <small>${num(g.n)} از ${num((i ? data.after : data.before).length)} قطعه با داده</small>${uncertainty(m,g)}</div>`).join("")}
            <div><small>تغییر نسبی</small><strong><bdi dir="ltr">${delta(m)}</bdi></strong>
            <small>${gain == null ? "درصد قابل محاسبه نیست" : gain > 0 ? "بهبود مشاهده‌شده" : gain < 0 ? "افت مشاهده‌شده" : "بدون تغییر"}</small></div>
        </div>`;
    }

    function warnings(data, metrics, main) {
        const messages = [];
        const all = data.before.concat(data.after);
        const plan = data.change.plan;
        const coverage = items => unique(items.flatMap(p => p.inspections.map(i => i.course)));
        const a = coverage(data.before), b = coverage(data.after);
        if (data.missingDates) messages.push(`${num(data.missingDates)} قطعه در این ردیف تاریخ معتبر برای فرایند انتخابی ندارند.`);
        if (all.length > main.a.n + main.b.n) messages.push("شاخص اصلی برای بعضی قطعات موجود نیست. این قطعات از مخرج همان شاخص کنار گذاشته شده‌اند.");
        if (data.overlaps.length) messages.push(...data.overlaps.map(c => `تغییر هم‌زمان یا باز در همان ردیف · ${date(c.start)} · ${c.description}`));
        if (a.join("|") !== b.join("|")) messages.push("کورس‌های بازرسی‌شده دو گروه یکسان نیستند.");
        if (all.some(p => !p.inspections.length)) messages.push("برخی قطعات گزارش تکمیل‌شده با کورس دارای نتیجه یا عیب ندارند.");
        const melts = group => unique(group.map(p => p.melt).filter(Boolean));
        const left = melts(data.before), right = melts(data.after);
        if (left.length && right.length && !left.some(v => right.includes(v))) messages.push("دو گروه ذوب مشترک ندارند. تفاوت مواد اولیه را بررسی کنید.");
        if (main.unit === "%") messages.push("بازه‌های ویلسون برای هر نسبت جداگانه‌اند و استقلال قطعات را فرض می‌کنند. هم‌بچ بودن قطعات می‌تواند دقت برآورد را کم کند.");
        const unfinished = all.filter(p => !["READY","SCRAPPED","DELIVERED"].includes(p.stage));
        if (unfinished.length) messages.push(`${num(unfinished.length)} قطعه هنوز در مسیر تولیدند. تعداد اعزام و عملیات روی آن‌ها ممکن است بیشتر شود.`);
        if (plan && !["CASTING","MACHINING"].includes(plan.basis)) messages.push("سوابق RT، جوشکاری و عملیات کل قطعه نمایش داده می‌شوند. رویدادهای پیش از فرایند منتخب را به تغییر نسبت ندهید.");
        if (all.length && !all.some(p => p.id === data.change.pieceId)) messages.push("قطعه شروع در نمونه انتخاب‌شده نیست. تاریخ فرایند و محدوده را بررسی کنید.");
        if (data.standard && data.review && data.review.snapshot !== data.snapshot) messages.push("پس از ثبت نظر، داده‌ها یا مشخصات مقایسه تغییر کرده‌اند. نظر قبلی نیاز به بازبینی دارد.");
        const worse = metrics.filter(m => m.section === "types" && m.delta > 0);
        if (worse.length) messages.push("افزایش میانگین عیب در کورس‌های منتخب · " + worse.map(m => m.label).join("، "));
        return `<div class="ef-caution"><b>این مقایسه به‌تنهایی رابطهٔ علت و معلولی را ثابت نمی‌کند.</b>
            ${messages.length ? `<ul>${messages.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</div>`;
    }

    function table(metrics, section, title, hint) {
        const rows = metrics.filter(m => m.section === section);
        const max = Math.max(0.01, ...rows.flatMap(m => [m.a.value || 0, m.b.value || 0]));
        const heat = section === "courses";
        function cell(m, side) {
            const g = m[side];
            if (!g.n) return "<td>—</td>";
            const detail = m.unit === "" ? `${num(g.sum)} مورد در ${num(g.n)} قطعه` :
                section === "overview" && m.unit === "%" ? `${num(g.sum/100)} از ${num(g.n)} قطعه` : num(g.n) + " قطعه";
            return `<td ${heat ? `style="background:rgba(226,125,32,${0.04 + 0.42*g.value/max})"` : ""}>
                <button class="ef-value" data-metric="${metrics.indexOf(m)}" data-side="${side}">
                <bdi>${display(m,g)}</bdi><small>${detail}</small></button></td>`;
        }
        return `<section class="ef-block"><h4>${title}</h4><p>${esc(hint)}</p>${!rows.length ? "<p>داده‌ای برای این بخش موجود نیست.</p>" :
            `<div class="ef-scroll"><table><thead><tr><th>شاخص</th><th>قبل</th><th>بعد</th><th>تغییر نسبی</th><th>مقایسه</th></tr></thead><tbody>
            ${rows.map(m => {
                const scale = ["types","courses"].includes(section) ? max : Math.max(m.a.value || 0,m.b.value || 0,0.01);
                return `<tr><th scope="row"><bdi>${esc(m.label)}</bdi></th>${cell(m,"a")}${cell(m,"b")}<td><bdi dir="ltr">${delta(m)}</bdi></td>
                <td><div class="ef-bars">${[m.a,m.b].map(g => `<i style="width:${Math.max(0,100*g.value/scale)}%"></i>`).join("")}</div></td></tr>`;
            }).join("")}</tbody></table></div>`}</section>`;
    }

    function trend(data, metric) {
        const values = new Map([...metric.a.samples,...metric.b.samples].map(s => [s.piece.id, s.value]));
        if (!values.size) return "";
        const max = Math.max(1, ...values.values());
        const group = pieces => pieces.map(p => {
            const value = values.get(p.id);
            const title = `قطعه ${num(p.number)} · ${date(p.date)} · ${value == null ? "بدون داده" : num(value)}`;
            return `<button data-piece="${esc(p.id)}" title="${title}" aria-label="${title}">
                <i style="height:${Math.max(2,100*value/max)}%" ${value == null ? 'class="ef-absent"' : ""}></i><span>${num(p.number)}</span></button>`;
        }).join("");
        return `<section class="ef-block"><h4>روند قطعه به قطعه · ${esc(metric.label)}</h4>
            <p>از چپ به راست، به ترتیب تاریخ فرایند · بیشینه ${num(Math.max(...values.values()))} · خط‌چین مرز تغییر است. خاکستری یعنی بدون داده.</p>
            <div class="ef-scroll"><div class="ef-trend" dir="ltr"><div>${group(data.before)}</div><div>${group(data.after)}</div></div></div></section>`;
    }

    function evidence(samples, title, course) {
        openNestedModal(title, `<div class="ef"><p>انتخاب شماره، پروفایل قطعه را باز می‌کند.</p>
            ${samples.map(({ piece: p, value }, i) => {
                const lines = p.inspections.filter(l => course === null || l.course === course);
                const reports = new Map(lines.map(l => [l.reportId, l.lineId]));
                return `<div class="ef-item"><button class="btn btn-secondary" data-piece="${esc(p.id)}">قطعه ${num(p.number)}</button>
                <div>${date(p.date)} · ${esc(stageLabel(p.stage))} ${p.archived ? "· بایگانی" : ""}
                <small>ذوب ${esc(p.melt || "—")} · کوره ${esc(p.batches.join("، ") || "—")}</small>
                ${[...reports.values()].map((line,j) => `<button class="ef-link" data-report="${esc(line)}" data-row="${i}">گزارش RT ${num(j+1)}</button>`).join("")}</div>
                <bdi>${num(value)}</bdi></div>`;
            }).join("") || "بدون قطعه"}</div>`);
        const body = document.getElementById("nested-modal-body");
        body.querySelectorAll("[data-piece]").forEach(b => b.onclick = () => { closeNestedModal(); openPieceProfile(b.dataset.piece); });
        body.querySelectorAll("[data-report]").forEach(b => b.onclick = async () => {
            try {
                const piece = await PieceAPI.getById(samples[Number(b.dataset.row)].piece.id);
                if (!b.isConnected) return;
                closeNestedModal();
                await openRadiographyReportModal(piece, b.dataset.report);
            } catch (error) { showToast(error.message, "error"); }
        });
    }

    function stability(data, metric) {
        const series = metric.b.samples;
        if (series.length < 6 || metric.a.value == null) return "";
        const size = Math.floor(series.length / 3);
        const blocks = [series.slice(0,size), series.slice(size,2*size), series.slice(2*size)].filter(g => g.length);
        return `<section class="ef-block"><h4>پایداری پس از تغییر</h4>
            <p>شاخص اصلی در سه بخش متوالی از قطعات دارای داده · مبنا ${display(metric,metric.a)}</p>
            <div class="ef-actions">${blocks.map(g => `<div><small>${date(g[0].piece.date)} تا ${date(g.at(-1).piece.date)} · ${num(g.length)} قطعه</small>
            <bdi>${display(metric, { value: mean(g.map(s => s.value)) })}</bdi></div>`).join("")}</div></section>`;
    }

    function filters(plan, params) {
        const mode = params.days ? "days" : params.numbers ? "numbers" : params.match ? "match" : params.count ? "count" : "standard";
        return `<form class="ef-actions ef-tools" data-filter>
            <label>روش مقایسه<select name="mode">${choices({ standard: "برنامه ثبت‌شده", count: "تعداد قطعه",
                days: "بازه روزانه", numbers: "شماره‌های دستی", match: "ذوب‌های مشترک دو گروه" }, mode)}</select></label>
            <label data-size>تعداد در هر گروه<input name="count" type="number" min="1" max="300" value="${params.count || plan?.sample || 30}"></label>
            <label data-days>روز در هر طرف<input name="days" type="number" min="1" max="3650" value="${params.days || 30}"></label>
            <label data-numbers>شماره قطعات هر دو گروه<input name="numbers" placeholder="مثلاً ۱۵، ۱۸، ۲۶" value="${esc(params.numbers)}"></label>
            <button class="btn btn-primary">اعمال</button>
            <button type="button" class="btn btn-secondary" data-print>چاپ / PDF</button>
            ${hasPermission("MANAGE_TASKS") ? '<button type="button" class="btn btn-secondary" data-task>ارجاع برای بررسی</button>' : ""}
            </form>`;
    }

    function review(data) {
        const r = data.review;
        return `<section class="ef-block"><h4>نظر مسئول فنی</h4>
            ${r ? `<p>${decisions[r.decision]} · ${esc(r.author)} · ${date(r.date)}</p><div>${esc(r.note)}</div>` : "<p>هنوز نظری ثبت نشده است.</p>"}
            ${!data.standard ? "<p>نظر فنی مربوط به برنامه ثبت‌شده است. برای ثبت نتیجه به همان روش برگردید.</p>" :
                hasPermission("MANAGE_PRODUCTION_LINE_CHANGES") ? `<form data-review class="ef-fields ef-tools">
                <label>نتیجه<select name="decision" required><option value="">انتخاب نتیجه</option>${choices(decisions)}</select></label>
                <label>توضیح فنی<textarea name="note" required maxlength="1500"></textarea></label>
                <button class="btn btn-primary">${r ? "به‌روزرسانی نظر" : "ثبت نظر فنی"}</button>
                <span role="alert"></span></form>` : ""}</section>`;
    }

    function costBox() {
        return `<details class="ef-block ef-tools"><summary>برآورد هزینه دوباره‌کاری</summary>
        <p>هزینه واحد را به تومان وارد کنید. برآورد به ازای هر قطعه در دو گروه، براساس رویدادهای ثبت‌شده تا امروز است. نرخ‌ها ذخیره نمی‌شوند.</p>
        <div class="ef-fields">${Object.entries({welds:"اعزام به جوشکاری", repeats:"عملیات مجدد", aging:"پیرسازی", scrap:"اسقاط"})
            .map(([k,label]) => `<label>${label}<input type="number" min="0" step="1" data-cost="${k}"></label>`).join("")}</div>
        <output data-estimate></output></details>`;
    }

    function render(data, params) {
        const c = data.change, plan = c.plan;
        const metrics = summarize(data), main = metrics.find(m => m.key === (plan?.metric || "RT"));
        const all = data.before.concat(data.after);
        const range = list => list.length ? `${date(list[0].date)} تا ${date(list.at(-1).date)}` : "بدون قطعه";
        const html = `<div class="ef-actions ef-tools"><button class="ef-link" data-back>همه تغییرات پروژه‌ها</button></div>
            <header><small>پروژه ${esc(data.projectCode)} · ردیف ${num(c.definitionRow)} · ${esc(c.pieceName)} · مسئول ${esc(c.responsibleName)}</small>
            <h3>${esc(c.description)}</h3>
            ${plan ? `<p>${kinds[plan.kind]} · ${esc(plan.goal)} · عیب ${esc(plan.defect || "همه")} · کورس ${esc(plan.courses || "همه")}</p>` : ""}
            <p>تاریخ ${bases[plan?.basis || "CASTING"]} · شروع ${date(c.startDate)} از قطعه ${num(c.pieceNumber)}${c.endDate ? " · پایان " + date(c.endDate) : ""}
            · در روز شروع، شماره‌های کوچک‌تر در گروه قبل قرار می‌گیرند.</p></header>
            ${filters(plan,params)}
            ${!data.standard ? `<p>انتخاب آزمایشی · ${params.days ? num(params.days) + " روز در هر طرف" : params.numbers ? "شماره‌های دستی " + esc(params.numbers) :
                (params.match ? "جفت‌های هم‌ذوب" : "قطعات نزدیک به تغییر") + " · سقف " + num(params.count)}</p>` : ""}
            <div class="ef-actions ef-key">
                ${[data.before,data.after].map((list,i) => `<button data-list="${i}">${i ? "بعد" : "قبل"} · ${num(list.length)} قطعه · ${range(list)}</button>`).join("")}
                <small>${num(data.excluded)} قطعه تاریخ‌دار خارج از انتخاب</small></div>
            ${summary(data, main)}${warnings(data,metrics,main)}
            ${trend(data,main)}${stability(data,main)}
            ${table(metrics,"overview","مقایسه شاخص‌ها","روی هر مقدار برای مشاهده قطعات کلیک کنید. نرخ اسقاط از قطعات آماده، تحویلی و اسقاطی است. عملیات مجدد بر اساس عملیات انجام‌شده با تجویز مجدد و جوشکاری بر اساس اعزام‌های لغونشده محاسبه می‌شود.")}
            ${table(metrics,"types","عیوب اولیه به تفکیک نوع","تعداد عیب به ازای هر قطعه بازرسی‌شده در کورس‌های منتخب. عیب شوت مجدد در این جدول شمرده نمی‌شود.")}
            ${table(metrics,"courses","شدت عیب در کورس‌ها","میانگین عیب منتخب به ازای قطعات بازرسی‌شده در هر کورس. رنگ پررنگ‌تر یعنی میانگین بیشتر. کدهای یکسان در قالب‌های مختلف تجمیع می‌شوند.")}
            ${table(metrics,"tests","خواص مکانیکی","اولین تست ثبت‌شده از روز فرایند به بعد. هر قطعه یک وزن دارد و نمونه‌های فاقد مقدار حذف می‌شوند. افزایش مقدار لزوماً بهبود نیست.")}
            ${all.length ? costBox() : ""}${review(data)}`;
        return { html, metrics };
    }

    async function open(project, id, changed, back, params = {}) {
        openModal("تحلیل اثربخشی تغییر خط تولید", '<div class="ef" id="ef-report" role="region">در حال مقایسه قطعات…</div>', { size: "xl" });
        const root = document.getElementById("ef-report");
        const reload = next => open(project, id, changed, back, next);
        try {
            const data = await ProductionLineChangeAPI.report(project, id, params);
            if (!root.isConnected) return;
            const { html, metrics } = render(data, params);
            root.innerHTML = html;
            const c = data.change, form = root.querySelector("[data-filter]");
            root.querySelector("[data-back]").onclick = back || (() => index());
            root.querySelector("[data-print]").onclick = () => window.print();
            form.elements.mode.onchange = () => {
                const mode = form.elements.mode.value;
                for (const [attr, active] of Object.entries({ size: ["count","match"].includes(mode), days: mode === "days", numbers: mode === "numbers" })) {
                    const label = form.querySelector("[data-" + attr + "]");
                    label.hidden = !active;
                    label.querySelector("input").disabled = !active;
                    label.querySelector("input").required = active;
                }
            };
            form.elements.mode.onchange();
            form.onsubmit = e => {
                e.preventDefault();
                const f = form.elements;
                if (f.mode.value === "standard") return reload({});
                if (f.mode.value === "days") return reload({ days: Number(f.days.value) });
                if (f.mode.value === "numbers") {
                    const list = integer(f.numbers.value).trim().split(/[\s,،;؛]+/);
                    if (!list.every(n => /^\d+$/.test(n))) return showToast("شماره‌ها را با ویرگول جدا کنید", "error");
                    return reload({ numbers: list.join(",") });
                }
                reload({ count: Number(f.count.value), match: f.mode.value === "match" });
            };
            const task = root.querySelector("[data-task]");
            if (task) task.onclick = async () => {
                await openTaskForm(null, () => reload(params));
                const input = document.getElementById("task-form-title");
                if (!input) return;
                input.value = ("بررسی اثربخشی · " + c.description).slice(0,200);
                document.getElementById("task-form-description").value =
                    `پروژه ${data.projectCode}، ردیف ${c.definitionRow}، قطعه ${c.pieceNumber}، ${date(c.startDate)}\n${c.plan?.goal || c.description}`;
                document.getElementById("task-form-project").value = project;
                document.getElementById("task-form-assignee").value = c.responsibleId;
            };
            root.querySelectorAll("[data-metric]").forEach(b => b.onclick = () => {
                const m = metrics[Number(b.dataset.metric)];
                evidence(m[b.dataset.side].samples, m.label + (b.dataset.side === "a" ? " · قبل" : " · بعد"), m.course);
            });
            root.querySelectorAll("[data-list]").forEach(b => b.onclick = () => {
                const before = b.dataset.list === "0";
                evidence((before ? data.before : data.after).map(piece => ({ piece })), before ? "قبل از تغییر" : "بعد از تغییر", null);
            });
            root.querySelectorAll("[data-piece]").forEach(b => b.onclick = () => openPieceProfile(b.dataset.piece));
            const costs = [...root.querySelectorAll("[data-cost]")];
            costs.forEach(input => input.oninput = () => {
                const cost = group => mean(group.map(p => total(costs.map(el =>
                    (el.dataset.cost === "scrap" ? Number(p.stage === "SCRAPPED") : p[el.dataset.cost]) * Number(el.value)))));
                const a = cost(data.before), b = cost(data.after);
                root.querySelector("[data-estimate]").textContent = costs.some(el => !el.validity.valid) ? "نرخ معتبر وارد کنید" :
                    a == null || b == null ? "هر دو گروه باید قطعه داشته باشند" :
                    `قبل ${num(a)} · بعد ${num(b)} · صرفه‌جویی برآوردی هر قطعه ${num(a-b)} تومان`;
            });
            const verdict = root.querySelector("[data-review]");
            if (verdict) verdict.onsubmit = async e => {
                e.preventDefault();
                const button = verdict.querySelector("button");
                if (button.disabled) return;
                button.disabled = true;
                try {
                    await ProductionLineChangeAPI.review(project, id, { version: c.version, snapshot: data.snapshot,
                        decision: verdict.elements.decision.value, note: verdict.elements.note.value.trim() });
                    changed?.();
                    if (root.isConnected) { showToast("نظر فنی ثبت شد"); reload({}); }
                } catch (error) { verdict.querySelector("[role=alert]").textContent = error.message; }
                finally { button.disabled = false; }
            };
        } catch (error) {
            root.textContent = error.message;
            const reset = document.createElement("button");
            reset.className = "btn btn-secondary";
            reset.textContent = "بازگشت به برنامه ثبت‌شده";
            reset.onclick = () => reload({});
            root.append(reset);
        }
    }

    document.getElementById("btn-change-effectiveness")?.addEventListener("click", () => index());
    return { open, planForm, bindPlan, readPlan, summarize };
})();
