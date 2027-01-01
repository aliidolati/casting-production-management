const AgingAnalysis = (() => {
    const byId = id => document.getElementById("aging-" + id);
    const permission = "VIEW_AGING_ANALYSIS";
    const text = value => escapeHtml(value ?? "—");
    const fmt = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });
    const dates = new Intl.DateTimeFormat("fa-IR", { year:"numeric", month:"2-digit", day:"2-digit", timeZone:"UTC" });
    const num = value => value == null ? "—" : fmt.format(value);
    const delta = value => value == null ? "—" : (value > 0 ? "+" : "") + num(value);
    const date = value => dates.format(new Date(value + "T00:00:00Z"));
    const stages = {STAGE_3:"مرحله سوم", STAGE_4:"مرحله چهارم", STAGE_5:"مرحله پنجم"};
    const types = {AGING:"پیرسازی تجویزشده", STAGED:"عملیات مرحله‌ای"};
    const statuses = {TYPICAL:"در محدوده", UNUSUAL:"غیرمعمول", INSUFFICIENT:"داده کافی نیست"};
    const reasons = {
        IQR:"بیرون از محدوده تاریخی چارک‌ها", MAD:"فاصله از میانه تاریخی بیش از معیار MAD",
        TREND:"انحراف از منحنی روند تاریخی", MANUAL_BOTH:"عبور از هر دو آستانه دستی", MANUAL_DELTA:"عبور از آستانه تغییر",
        MANUAL_RATE:"عبور از آستانه سرعت", INSUFFICIENT_REFERENCE:"نمونه‌های تاریخی کافی یا پراکندگی قابل ارزیابی وجود ندارد",
        MISSING_METRIC:"پارامتر انتخاب‌شده برای هر دو تست موجود نیست", MISSING_TEMPERATURE:"دمای ثبت‌شده برای مقایسه گروهی موجود نیست",
        NO_MANUAL_THRESHOLD:"آستانه دستی تعریف نشده", OUTSIDE_REFERENCE_DURATION:"مدت عملیات خارج از دامنه سوابق مرجع است",
    };
    const exclusions = {
        NO_RETURN:"برگشت مستند به کشش موجود نیست", AMBIGUOUS_ORDER:"ترتیب تست و عملیات مبهم است",
        INTERVENING_OPERATION:"بین دو تست چند عملیات حرارتی محتمل است", NO_TEST_PAIR:"تست قبل یا بعد موجود نیست",
        INCONSISTENT_STAGE:"مرحله عملیات قابل تأیید نیست", INVALID_DURATION:"مدت عملیات موجود یا معتبر نیست",
        MISSING_MEASUREMENT:"اندازه‌گیری قابل مقایسه در دو تست وجود ندارد",
    };
    const methods = {IQR:"IQR", MAD:"MAD", TREND:"انحراف از روند", MANUAL:"آستانه دستی"};
    const chartRows = new WeakMap();
    let pickerFrom, pickerTo, state;
    let furnaces = {};
    let requestId = 0, tableRequest = 0, comparisonRequest = 0;
    const defaults = { metric:"YS", method:"IQR", period:"WEEK", groupBy:"FURNACE" };
    const keys = ["pieceNumber", "minHours", "maxHours", "temperature", "round", "minInitialYs", "maxInitialYs", "minDeltaYs", "maxDeltaYs", "minRateYs", "maxRateYs", "manualDelta", "manualRate"];

    const options = row => row.furnace ? furnaces[row.furnace] || row.furnace : null;
    const measure = (row, metric, property) => row.measures[metric]?.[property];
    const changeColumns = [
        ["YS_BEFORE","YS قبل",row=>num(measure(row,"YS","before"))],
        ["YS_AFTER","YS بعد",row=>num(measure(row,"YS","after"))],
        ["DELTA_YS","ΔYS",row=>delta(measure(row,"YS","delta"))],
        ["RATE_YS","ΔYS/h",row=>delta(measure(row,"YS","rate"))],
        ["DELTA_UTS","ΔUTS",row=>delta(measure(row,"UTS","delta"))],
        ["DELTA_EL","ΔEL",row=>delta(measure(row,"EL","delta")),false],
        ["DELTA_Q","ΔQ",row=>delta(measure(row,"Q","delta")),false],
    ];
    const columns = [
        ["PROJECT","پروژه",row=>row.projectCode],["PART","نام قطعه",row=>row.partName],
        ["NUMBER","شماره قطعه",row=>num(row.pieceNumber)],["DATE","تاریخ عملیات",row=>date(row.date)],
        ["STAGE","مرحله",row=>stages[row.stage]],["ROUND","نوبت",row=>num(row.round),false],
        ["DURATION","مدت (ساعت)",row=>num(row.hours) + (row.durationSource === "PRESCRIBED" ? " · تجویزی" : "")],
        ["TEMPERATURE","دما (°C)",row=>num(row.temperature),false],["FURNACE","کوره",options],
        ...changeColumns,["STATUS","وضعیت آماری",row=>statuses[row.flag.status]],
    ];

    function fresh() {
        return {
            filters:{...defaults}, page:0, size:Number(byId("page-size").value), sort:"DATE", ascending:false,
            comparePage:0, compareRows:[], compareTotal:0, distribution:"histogram", summary:null, table:null,
            enabledColumns:new Set(columns.filter(column=>column[3] !== false).map(([key])=>key)),
            zoom:{duration:1,initial:1}, duration:{zero:true, fit:true, band:true}, initial:{zero:true, fit:true},
            history:{mean:true,movingAverage:true,count:true},
        };
    }

    function canOpenProfile() {
        // Piece/profile reads currently use the existing authenticated access policy.
        return typeof openPieceProfile === "function" && hasPermission(permission);
    }

    function isOpen() {
        return byId("analysis-section").classList.contains("active") && hasPermission(permission);
    }

    function close() {
        byId("outcomes")?.replaceChildren();
        if(byId("excel"))byId("excel").onclick=null;
        requestId++;
        tableRequest++;
        comparisonRequest++;
        hideTip();
    }

    function open() {
        if (!hasPermission(permission)) return;
        showSection("aging-analysis-section");
        const dashboard = hasPermission("VIEW_DASHBOARD");
        setActiveNavButton(dashboard ? "dashboard" : "aging-analysis");
        byId("back").hidden = !dashboard;
        byId("breadcrumb").hidden = !dashboard;
        byId("title").focus();
        if (!state) state = fresh();
        loadOptions();
        loadSummary();
    }

    async function loadOptions() {
        try {
            const info = await AgingAnalysisAPI.options();
            if (!isOpen()) return;
            function choose(input, choices) {
                const selected = input.value;
                [...input.options].slice(1).forEach(item=>item.remove());
                choices.forEach(item=>input.add(new Option(item.label, item.value)));
                input.value = selected;
            }
            const form = byId("filters");
            furnaces = Object.fromEntries(info.furnaces.map(item=>[item.value,item.label]));
            choose(form.elements.namedItem("stage"), info.stages);
            choose(form.elements.namedItem("furnace"), info.furnaces);
            byId("projects").replaceChildren(...info.projects.map(item=>new Option(item)));
            byId("parts").replaceChildren(...info.parts.map(item=>new Option(item)));
            if (state.table) renderTable();
        } catch (error) {
            if (isOpen()) showError(error);
        }
    }

    function normalize(value) {
        return value.replace(/[۰-۹]/g, digit=>String(digit.charCodeAt(0)-0x6f0))
            .replace(/[٠-٩]/g, digit=>String(digit.charCodeAt(0)-0x660)).replace("٫", ".").replace("−","-");
    }

    function readForm(form) {
        const requested = {};
        for (const [key, raw] of new FormData(form)) {
            const value = raw.trim();
            if (!value) continue;
            if (key === "dateFrom" || key === "dateTo") {
                const day = parseJalaliDateInput(value);
                if (!day) throw new Error("تاریخ را به شکل سال/ماه/روز وارد کنید.");
                requested[key] = jalaliToGregorian(day.jy, day.jm, day.jd).map((part,i)=>String(part).padStart(i ? 2 : 4,"0")).join("-");
            } else if (keys.includes(key)) {
                const number = normalize(value);
                const pattern = key === "pieceNumber" || key === "round" ? /^\d+$/ : /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
                if (!pattern.test(number)) throw new Error("مقدار فیلدهای عددی را بررسی کنید.");
                requested[key] = number;
            } else {
                requested[key] = form.elements.namedItem(key)?.type === "checkbox" ? true : value;
            }
        }
        return requested;
    }

    function sortParams() {
        return {sort:state.sort,ascending:state.ascending,size:state.size};
    }

    function showError(error) {
        byId("error").textContent = error.message || String(error);
        byId("error").hidden = false;
    }

    async function loadSummary() {
        const current = ++requestId;
        tableRequest++;
        comparisonRequest++;
        hideTip();
        byId("loading").hidden = false;
        byId("error").hidden = true;
        byId("results").setAttribute("aria-busy","true");
        byId("export").disabled = true;
        try {
            const data = await AgingAnalysisAPI.summary({...state.filters,...sortParams()});
            if (current !== requestId || !isOpen()) return;
            state.summary = data;
            state.table = data.firstPage;
            state.page = 0;
            state.comparePage = 0;
            state.compareRows = data.comparisons;
            state.compareTotal = data.scatter.total;
            byId("results").hidden = false;
            render();
        } catch (error) {
            if (current === requestId && isOpen()) {
                state.summary = null;
                state.table = null;
                byId("results").hidden = true;
                showError(error);
            }
        } finally {
            if (current === requestId) {
                byId("loading").hidden = true;
                byId("results").removeAttribute("aria-busy");
            }
        }
    }

    async function loadTable(page) {
        const current = ++tableRequest;
        try {
            const result = await AgingAnalysisAPI.rows({...state.filters,...sortParams(),page});
            if (!isOpen() || current !== tableRequest) return;
            state.table = result;
            state.page = result.page;
            renderTable();
        } catch (error) {
            if (isOpen() && current === tableRequest) showError(error);
        }
    }

    async function loadComparison(page) {
        const current = ++comparisonRequest;
        try {
            const result = await AgingAnalysisAPI.rows({...state.filters, page, size:6, measuredOnly:true});
            if (!isOpen() || current !== comparisonRequest) return;
            state.comparePage = result.page;
            state.compareRows = result.items;
            state.compareTotal = result.totalElements;
            renderChart("compare");
        } catch (error) {
            if (isOpen() && current === comparisonRequest) showError(error);
        }
    }

    function renderOutcomes(){
        const picker=byId("breakdown"),key=picker.value;
        const rows=state.summary?.outcomes||[];
        const groups=MechanicalRoutes.outcomes(key==="agingRound"?rows.filter(r=>r.kind==="AGING"):rows,key);
        const label=picker.selectedOptions[0].textContent;
        const metrics=["YS","UTS","EL","Q"],metric=state.filters.metric;
        const header=[label,"نوبت‌ها","تأیید","تعیین‌تکلیف","موفقیت",...metrics.flatMap(k=>[k+" قبل",k+" بعد","Δ"+k,"n "+k])];
        const values=groups.map(g=>[g.label??"نامشخص",g.count,g.approved,g.decided,MechanicalRoutes.pct(g.approved,g.decided),
            ...metrics.flatMap(k=>["before","after","delta","n"].map(f=>g.metrics[k][f]))]);
        const root=byId("outcomes");
        root.replaceChildren();
        const t=document.createElement("table"),h=t.createTHead().insertRow();
        for(const s of [label,"نوبت‌ها","موفقیت بعد از عملیات",metric+" قبل",metric+" بعد","Δ"+metric,"n معتبر","اندازه تغییر"]){
            const cell=document.createElement("th");cell.textContent=s;h.append(cell);
        }
        const max=groups.reduce((m,g)=>Math.max(m,Math.abs(g.metrics[metric].delta||0)),0);
        const body=t.createTBody();
        for(const g of groups){
            const row=body.insertRow(),m=g.metrics[metric];
            const success=MechanicalRoutes.pct(g.approved,g.decided)+" ("+num(g.approved)+" از "+num(g.decided)+")";
            for(const v of [g.label??"نامشخص",num(g.count),success,num(m.before),num(m.after),delta(m.delta),num(m.n)])
                row.insertCell().textContent=v;
            const cell=row.insertCell();
            if(m.delta!=null){
                const bar=document.createElement("i");bar.className="route-bar";
                bar.style.width=(max?Math.abs(m.delta)/max*110:0)+"px";
                if(m.delta<0)bar.style.background="var(--color-warning,#cd821c)";
                cell.append(bar,m.delta<0?"کاهش":m.delta>0?"افزایش":"ثابت");
            }
        }
        if(groups.length)root.append(t);else root.textContent="جفت آزمون معتبری یافت نشد.";
        byId("excel").disabled=!groups.length;
        byId("excel").onclick=()=>{if(isOpen())MechanicalRoutes.excel("aging",{"نتایج":[header,...values]});};
        picker.onchange=renderOutcomes;
    }

    function render() {
        renderOutcomes();
        const { cards, excluded, scatter, insufficient, firstUnusual } = state.summary;
        const values = [
            ["قطعات یکتا",cards.pieces,"قطعه"],["نوبت‌های معتبر",cards.operations,"نوبت"],["میانگین مدت عملیات",cards.meanHours,"ساعت"],
            ["میانگین ΔYS",cards.meanDeltaYs,"MPa"],["میانه ΔYS",cards.medianDeltaYs,"MPa"],["بیشترین ΔYS",cards.maxDeltaYs,"MPa"],
            ["میانگین ΔYS/h",cards.meanRateYs,"MPa/h"],["موارد غیرمعمول",cards.unusual,"نوبت"],
        ];
        byId("cards").innerHTML = values.map(([label, amount, unit]) =>
            `<article class="aging-card aging-kpi"><span>${text(label)}</span><strong><bdi>${num(amount)}</bdi></strong>${amount == null ? "" : `<small><bdi>${text(unit)}</bdi></small>`}</article>`).join("");
        byId("exclusions").hidden = !Object.keys(excluded).length;
        byId("exclusion-title").textContent = `${num(Object.values(excluded).reduce((a,b)=>a+b,0))} سابقه از محاسبات کنار گذاشته شد`;
        byId("exclusion-list").innerHTML = Object.entries(excluded).map(([key, count])=>`<li>${text(exclusions[key])} · ${num(count)}</li>`).join("");
        const messages = [];
        if (firstUnusual) messages.push(`اولین نوبت غیرمعمول در نتایج: ${date(firstUnusual)}.`);
        if (insufficient) messages.push(`برای ${num(insufficient)} نوبت، وضعیت آماری قابل تعیین نیست. علت در جزئیات سطر آمده است.`);
        if (scatter.points.length < scatter.total) messages.push(`پراکندگی ${num(scatter.points.length)} نقطه از ${num(scatter.total)} نوبت را نشان می‌دهد. آمار و CSV همه نتایج را پوشش می‌دهند.`);
        byId("chart-status").textContent = messages.join(" ");
        byId("method-label").textContent = methods[state.filters.method];
        document.querySelectorAll("[data-aging-metric]").forEach(node=>node.textContent=state.filters.metric);
        byId("manual-unit").textContent = AgingCharts.unit[state.filters.metric];
        byId("manual-rate").textContent = AgingCharts.unit[state.filters.metric] ? AgingCharts.unit[state.filters.metric] + " بر ساعت" : "بر ساعت";
        ["duration","initial","history","compare","distribution"].forEach(renderChart);
        renderTable();
    }

    function renderChart(chart) {
        if (!state.summary) return;
        const card = document.querySelector(`.aging-chart[data-chart="${chart}"]`);
        const host = card.querySelector(".aging-chart-host");
        const { filters, summary } = state;
        const metric = filters.metric;
        let points;
        if (chart === "duration" || chart === "initial") {
            points = AgingCharts.scatter(host, summary.scatter, metric, chart === "duration", state[chart], state.zoom[chart]);
        } else if (chart === "history") {
            points = AgingCharts.history(host, summary.history, metric, filters.period, state.history);
        } else if (chart === "compare") {
            points = AgingCharts.comparison(host, state.compareRows, metric);
            byId("compare-prev").disabled = state.comparePage === 0;
            byId("compare-next").disabled = (state.comparePage+1)*6 >= state.compareTotal;
            byId("compare-state").textContent = !state.compareRows.length ? "" : `${num(state.comparePage*6+1)} تا ${num(state.comparePage*6+state.compareRows.length)} از ${num(state.compareTotal)}`;
        } else {
            points = state.distribution === "box"
                ? AgingCharts.boxes(host, summary.boxes, metric, key=>stages[key] || types[key] || (filters.groupBy === "DURATION" ? num(+key) + " ساعت" : key))
                : AgingCharts.histogram(host, summary.histogram, metric);
        }
        chartRows.set(host, points);
    }

    function renderTable() {
        const {table, enabledColumns} = state;
        const displayed = columns.filter(([key])=>enabledColumns.has(key));
        byId("table-head").innerHTML = `<tr><th scope="col">ردیف</th>${displayed.map(([key,label])=>{
            const selected = state.sort === key;
            return `<th scope="col"${selected ? ` aria-sort="${state.ascending?"ascending":"descending"}"` : ""}><button type="button" data-sort="${key}">${text(label)}${selected ? state.ascending ? " ↑" : " ↓" : ""}</button></th>`;
        }).join("")}<th scope="col">جزئیات</th></tr>`;
        byId("table-body").innerHTML = table.items.length ? table.items.map((row,i)=>
            `<tr data-status="${row.flag.status}"><td>${num(table.page*table.size+i+1)}</td>${displayed.map(([key,,display])=>
                `<td${key==="STATUS" ? ` class="aging-status-${row.flag.status}"` : ""}><bdi>${key==="STATUS"&&row.flag.status==="UNUSUAL"?"◆ ":""}${text(display(row))}</bdi></td>`
            ).join("")}<td><button class="btn-link" type="button" data-detail="${i}">مشاهده</button>${canOpenProfile() ? ` <button class="btn-link" type="button" data-profile="${i}">پروفایل</button>` : ""}</td></tr>`
        ).join("") : `<tr><td colspan="${displayed.length+2}">نوبت معتبری برای این فیلترها پیدا نشد.</td></tr>`;
        byId("table-count").textContent = `${num(table.totalElements)} نوبت معتبر`;
        byId("page-label").textContent = table.totalPages ? `صفحه ${num(table.page+1)} از ${num(table.totalPages)}` : "—";
        byId("prev").disabled = table.page === 0;
        byId("next").disabled = table.page + 1 >= table.totalPages;
        byId("export").disabled = !table.totalElements;
    }

    function details(row, full) {
        const metric = state.filters.metric;
        const m = row.measures[metric];
        const unit = AgingCharts.unit[metric];
        const info = [
            ["مرحله",stages[row.stage]],["نوع عملیات",types[row.operationKind]],["نوبت",num(row.round)],
            ["تاریخ عملیات",date(row.date)],["محموله",row.batchCode],["مدت تحلیل",num(row.hours) + " ساعت"],
            ["منبع مدت",row.durationSource==="PRESCRIBED"?"تجویزی":"ثبت‌شده در محموله"],
            ["مدت ثبت‌شده / تجویزی (ساعت)",num(row.recordedHours)+" / "+num(row.prescribedHours)],
            ["دمای ثبت‌شده / تجویزی (°C)",num(row.temperature)+" / "+num(row.prescribedTemperature)],["کوره",options(row)],
            ["شماره تست قبل / بعد",num(row.beforeTest.number)+" / "+num(row.afterTest.number)],
            ["ثبت‌کننده تست قبل",row.beforeTest.recorder],["ثبت‌کننده تست بعد",row.afterTest.recorder],
            ["مسئول تعیین‌تکلیف",row.reviewer],["ثبت‌کننده عملیات",row.heatRecorder],
            ["وضعیت آماری",statuses[row.flag.status]],["علت",reasons[row.flag.reason]],
            ["نوبت‌های مرجع",row.flag.referenceCount || null],
            ["تغییر و سرعت متوسط",m ? `${delta(m.delta)} ${unit} · ${delta(m.rate)} ${unit} بر ساعت` : null],
        ];
        const subtitle = `<strong>${text(row.partName)} · <bdi>${text(row.projectCode)}</bdi> · ${num(row.pieceNumber)}</strong>`;
        const desc = `<dl>${info.filter(entry=>entry[1]!=null).map(([label,value])=>`<dt>${text(label)}</dt><dd><bdi>${text(value)}</bdi></dd>`).join("")}</dl>`;
        const values = ["YS","UTS","EL","Q"].map(key=>{
            const value = row.measures[key];
            return full ? `<tr><th scope="row">${key}</th><td>${num(value?.before)}</td><td>${num(value?.after)}</td><td><bdi>${delta(value?.delta)}</bdi></td><td><bdi>${delta(value?.rate)}</bdi></td><td>${value ? num(value.beforeCount) + " / " + num(value.afterCount) : "—"}</td></tr>`
                : `<span><bdi>${key}</bdi> قبل ${num(value?.before)}، بعد ${num(value?.after)}</span>`;
        }).join(full ? "" : " · ");
        if (!full) return subtitle + desc + values;
        return `<div class="aging-detail">${subtitle}${desc}<div class="table-container"><table class="data-table"><thead><tr><th>پارامتر</th><th>قبل</th><th>بعد</th><th>تغییر</th><th>سرعت / ساعت</th><th>تعداد نمونه قبل / بعد</th></tr></thead><tbody>${values}</tbody></table></div>${canOpenProfile() ? '<button id="aging-detail-profile" type="button" class="btn btn-primary btn-sm">پروفایل قطعه</button>' : ""}</div>`;
    }

    function openDetails(row) {
        hideTip();
        openModal("جزئیات نوبت عملیات",details(row,true),{size:"lg"});
        byId("detail-profile")?.addEventListener("click",()=>openPieceProfile(row.pieceId));
    }

    function hideTip() {
        byId("tooltip").hidden = true;
    }

    function showTip(row, target) {
        const box = byId("tooltip");
        const position = target.getBoundingClientRect();
        box.innerHTML = details(row,false);
        box.hidden = false;
        box.style.left = `${Math.max(8,Math.min(position.right+9, innerWidth-box.offsetWidth-8))}px`;
        box.style.top = `${Math.max(8,Math.min(position.top+8, innerHeight-box.offsetHeight-8))}px`;
    }

    function bindChart(card) {
        const chart = card.dataset.chart;
        const host = card.querySelector(".aging-chart-host");
        function rowAt(event) {
            const point = event.target.closest("[data-point]");
            return point ? chartRows.get(host)?.[Number(point.dataset.point)] : null;
        }
        for (const type of ["pointerover","focusin","pointermove"]) {
            host.addEventListener(type,event=>{const row=rowAt(event);if (row && (type!=="pointermove" || byId("tooltip").hidden)) showTip(row,event.target);});
        }
        for (const type of ["pointerout","focusout"]) host.addEventListener(type,hideTip);
        host.addEventListener("click",event=>{
            const row = rowAt(event);
            if (!row) return;
            hideTip();
            if (canOpenProfile()) openPieceProfile(row.pieceId);
            else openDetails(row);
        });
        host.addEventListener("keydown",event=>{
            const row = rowAt(event);
            if (event.key === "Escape") hideTip();
            if (!row || !["Enter"," "].includes(event.key)) return;
            event.preventDefault();
            host.dispatchEvent(new Event("focusout"));
            openDetails(row);
        });

        if (!["duration","initial","history"].includes(chart)) return;
        const time = chart === "history";
        const controls = card.querySelector(".aging-chart-controls");
        const items = time ? {...Object.fromEntries(Object.entries(AgingCharts.historySeries).map(([key,[label]])=>[key,label])), count:"تعداد نوبت"} : AgingCharts.scatterLines;
        controls.innerHTML = (time ? "" : '<button type="button" class="btn btn-secondary btn-sm" data-zoom="in" aria-label="بزرگ‌نمایی نمودار">+</button><button type="button" class="btn btn-secondary btn-sm" data-zoom="out" aria-label="کوچک‌نمایی نمودار">−</button><button type="button" class="btn btn-secondary btn-sm" data-zoom="reset" aria-label="بازنشانی بزرگ‌نمایی">↺</button>')
            + `<details class="aging-popover"><summary>${time?"سری‌های نمودار":"خطوط تحلیلی"}</summary><div class="aging-card aging-popover-body">${Object.entries(items).map(([key,label])=>
                `<label class="aging-check"><input type="checkbox" data-render-option="${key}" ${state[chart][key]?"checked":""}> ${text(label)}</label>`).join("")}</div></details>`;
        controls.addEventListener("change",event=>{
            state[chart][event.target.dataset.renderOption] = event.target.checked;
            renderChart(chart);
        });
        controls.addEventListener("click",event=>{
            const zoom = event.target.dataset.zoom;
            if (!zoom) return;
            state.zoom[chart] = zoom === "reset" ? 1 : Math.max(1,Math.min(8,state.zoom[chart] * (zoom === "in" ? 1.4 : 1/1.4)));
            renderChart(chart);
        });
    }

    async function exportCsv() {
        const button = byId("export");
        button.disabled = true;
        try {
            const blob = await AgingAnalysisAPI.csv({...state.filters,...sortParams()});
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = "aging-analysis.csv";
            anchor.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        } catch (error) {
            showError(error);
        } finally {
            button.disabled = !state.table?.totalElements;
        }
    }

    function init() {
        state = fresh();
        const form = byId("filters");
        pickerFrom = attachPersianDatePicker(form.elements.namedItem("dateFrom"),{editable:true});
        pickerTo = attachPersianDatePicker(form.elements.namedItem("dateTo"),{editable:true});
        form.addEventListener("submit",event=>{
            event.preventDefault();
            try {
                const {metric,method,manualDelta,manualRate,period,groupBy} = state.filters;
                state.filters = {...readForm(form),metric,method,manualDelta,manualRate,period,groupBy};
                state.zoom = {duration:1,initial:1};
                loadSummary();
            } catch (error) { showError(error); }
        });
        byId("reset").addEventListener("click",()=>{
            form.reset();
            pickerFrom.clear();
            pickerTo.clear();
            form.requestSubmit();
        });
        byId("back").addEventListener("click",()=>document.getElementById("nav-btn-dashboard").click());
        byId("method").elements.namedItem("method").addEventListener("change",event=>byId("manual").hidden=event.target.value!=="MANUAL");
        byId("method").addEventListener("submit",event=>{
            event.preventDefault();
            try {
                const values = readForm(event.currentTarget);
                if (values.method === "MANUAL" && !values.manualDelta && !values.manualRate) throw new Error("حداقل یک آستانه دستی وارد کنید.");
                const {method, manualDelta, manualRate} = values;
                if (method === "MANUAL" && [manualDelta,manualRate].some(value=>Number(value)<0)) throw new Error("آستانه دستی باید صفر یا مثبت باشد.");
                state.filters = {...state.filters,method,manualDelta,manualRate};
                event.currentTarget.closest("details").open = false;
                loadSummary();
            } catch (error) { showError(error); }
        });
        byId("metrics").addEventListener("click",event=>{
            const metric = event.target.dataset.metric;
            if (!metric || metric === state.filters.metric) return;
            byId("metrics").querySelectorAll("button").forEach(button=>button.setAttribute("aria-pressed",button.dataset.metric===metric));
            state.filters.metric = metric;
            if (state.filters.method === "MANUAL") {
                // A threshold entered in MPa must not silently apply to EL or Q.
                state.filters.method = "IQR";
                delete state.filters.manualDelta;
                delete state.filters.manualRate;
                byId("method").reset();
                byId("manual").hidden = true;
            }
            loadSummary();
        });
        byId("period").addEventListener("change",event=>{state.filters.period=event.target.value;loadSummary();});
        byId("group-by").addEventListener("change",event=>{state.filters.groupBy=event.target.value;loadSummary();});
        byId("distribution").addEventListener("click",event=>{
            if (!event.target.dataset.distribution) return;
            state.distribution=event.target.dataset.distribution;
            byId("box-group").hidden=state.distribution!=="box";
            byId("distribution").querySelectorAll("button").forEach(button=>button.setAttribute("aria-pressed",button.dataset.distribution===state.distribution));
            renderChart("distribution");
        });
        byId("compare-prev").addEventListener("click",()=>loadComparison(state.comparePage-1));
        byId("compare-next").addEventListener("click",()=>loadComparison(state.comparePage+1));
        byId("prev").addEventListener("click",()=>loadTable(state.page-1));
        byId("next").addEventListener("click",()=>loadTable(state.page+1));
        byId("page-size").addEventListener("change",event=>{state.size=Number(event.target.value);loadTable(0);});
        byId("table-head").addEventListener("click",event=>{
            const sort = event.target.dataset.sort;
            if (!sort) return;
            state.ascending = state.sort === sort ? !state.ascending : sort !== "DATE";
            state.sort = sort;
            loadTable(0);
        });
        byId("table-body").addEventListener("click",event=>{
            const {detail,profile}=event.target.dataset;
            if (detail!==undefined) openDetails(state.table.items[Number(detail)]);
            if (profile!==undefined && canOpenProfile()) openPieceProfile(state.table.items[Number(profile)].pieceId);
        });
        byId("columns").innerHTML = columns.map(([key,label])=>`<label class="aging-check"><input type="checkbox" value="${key}" ${state.enabledColumns.has(key)?"checked":""}> ${text(label)}</label>`).join("");
        byId("columns").addEventListener("change",event=>{
            if (event.target.checked) state.enabledColumns.add(event.target.value);
            else state.enabledColumns.delete(event.target.value);
            renderTable();
        });
        byId("export").addEventListener("click",exportCsv);
        document.querySelectorAll(".aging-chart").forEach(bindChart);
        window.addEventListener("resize",hideTip);
        window.addEventListener("scroll",hideTip,{passive:true});
    }

    document.addEventListener("DOMContentLoaded",init);
    return {open,close};
})();
