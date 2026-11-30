const AgingCharts = (() => {
    const color = key => `var(--chart-${key})`;
    const palette = { point:"1", average:"2", median:"3", fit:"reference", curve:"5", unusual:"danger", sparse:"neutral", band:"1" };
    const historySeries = {
        mean: ["میانگین", "1", ""], median: ["میانه", "3", "7 4"], min: ["کمینه", "4", "3 4"],
        max: ["بیشینه", "6", "3 4"], movingAverage: ["میانگین متحرک ۳ بازه‌ای", "2", "6 4"],
        trend: ["خط روند", "5", "2 4"],
    };
    const scatterLines = {
        zero: "خط صفر", average: "میانگین", median: "میانه", fit: "رگرسیون خطی",
        curve: "روند غیرخطی", band: "محدوده تاریخی",
    };
    const fa = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 3 });
    const dates = new Intl.DateTimeFormat("fa-IR", { month:"short", day:"numeric", timeZone:"UTC" });
    const unit = { YS:"MPa", UTS:"MPa", EL:"واحد درصد", Q:"" };
    const changeLabel = metric => `Δ${metric}${unit[metric] ? " (" + unit[metric] + ")" : ""}`;
    const initialLabel = metric => `${metric}${metric === "EL" ? " (%)" : unit[metric] ? " (" + unit[metric] + ")" : ""}`;
    const small = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 7 });
    const num = number => Math.abs(number) < 1e-10 ? "۰" : (Math.abs(number) < .01 ? small : fa).format(number);
    const dateNumber = iso => Date.parse(iso + "T00:00:00Z") / 86400000;
    const fmtDate = number => dates.format(new Date(number * 86400000));

    function legend(label, key, shape = "") {
        return `<span class="aging-legend"><i class="${shape}" style="--aging-key:${color(key)}"></i>${escapeHtml(label)}</span>`;
    }

    function line(x1, y1, x2, y2, attrs = "") {
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`;
    }

    function text(x, y, value, anchor = "middle") {
        return `<text x="${x}" y="${y}" text-anchor="${anchor}">${escapeHtml(value)}</text>`;
    }

    function rect(x, y, width, height, attributes = "") {
        return `<rect x="${x}" y="${y}" width="${width}" height="${height}" ${attributes}/>`;
    }

    function poly(points, key, dash = "") {
        if (points.length < 2) return "";
        return `<polyline points="${points.map(point => point.join(",")).join(" ")}" fill="none" stroke="${color(key)}" stroke-width="2.2" stroke-linejoin="round" stroke-dasharray="${dash}"/>`;
    }

    function dot(x, y, key, size = 4, marked = false, hint = "") {
        const shared = `fill="${color(key)}" stroke="var(--chart-point-stroke)" stroke-width="1" ${hint}`;
        return marked
            ? rect(x - size, y - size, 2 * size, 2 * size, `rx="1" transform="rotate(45 ${x} ${y})" ${shared}`)
            : `<circle cx="${x}" cy="${y}" r="${size}" ${shared}/>`;
    }

    function active(row, index) {
        return `class="aging-hit" tabindex="${index < 30 ? 0 : -1}" role="button" aria-label="مشاهده جزئیات قطعه ${escapeHtml(row.pieceNumber)}" data-point="${index}"`;
    }

    function limits(values, includeZero = false) {
        let low = includeZero ? 0 : Infinity;
        let high = includeZero ? 0 : -Infinity;
        for (const value of values) {
            if (value == null || !Number.isFinite(value)) continue;
            low = Math.min(value, low);
            high = Math.max(value, high);
        }
        if (!Number.isFinite(low)) return [0, 1];
        const space = (high - low || Math.abs(high) * .15 || 1) * .09;
        return [low - space, high + space];
    }

    function layout(width, height, xlim, ylim, left = 51) {
        const right = width - 18, top = 27, bottom = height - 46;
        const map = (d, a, b) => x => a + (x - d[0]) / (d[1] - d[0]) * (b - a);
        return { width, height, left, right, top, bottom, x: map(xlim, left, right),
            y: map(ylim, bottom, top), xlim, ylim };
    }

    function ticks([low, high], target = 6) {
        const rough = (high - low) / target;
        if (!(rough > 0)) return [low];
        const power = 10 ** Math.floor(Math.log10(rough));
        const normalized = rough / power;
        const step = power * ([1, 2, 2.5, 5, 10].find(value => value >= normalized) || 10);
        const first = Math.ceil(low / step);
        const last = Math.floor(high / step);
        return Array.from({length:Math.min(16, 1 + last - first)}, (_, i) => (first + i) * step);
    }

    function grid(g, yLabel, xLabel, options = {}) {
        const zero = options.zero !== false;
        const ys = options.yTicks || ticks(g.ylim);
        const xs = options.xTicks || ticks(g.xlim);
        let svg = text(g.left, 16, yLabel, "start");
        svg += ys.map(value => line(g.left, g.y(value), g.right, g.y(value),
            `class="${zero && Math.abs(value) < 1e-9 ? "zero" : "grid"}"`) + text(g.left - 7, g.y(value) + 4, num(value), "end")).join("");
        svg += xs.map(value => line(g.x(value), g.top, g.x(value), g.bottom, 'class="grid"')
            + text(g.x(value), g.bottom + 18, options.formatX ? options.formatX(value) : num(value))).join("");
        svg += text((g.left + g.right) / 2, g.height - 5, xLabel);
        return svg;
    }

    function render(host, g, title, inside, clipped = "") {
        const clip = "aging-clip-" + host.closest("[data-chart]").dataset.chart;
        host.innerHTML = `<svg class="aging-chart-svg" viewBox="0 0 ${g.width} ${g.height}" role="group" aria-label="${escapeHtml(title)}"><defs><clipPath id="${clip}">${rect(g.left, g.top, g.right-g.left, g.bottom-g.top)}</clipPath></defs>${inside}<g clip-path="url(#${clip})">${clipped}</g></svg>`;
    }

    function empty(host, message = "برای این فیلترها داده معتبر وجود ندارد.") {
        host.innerHTML = `<p class="form-hint">${escapeHtml(message)}</p>`;
        host.parentElement.querySelector(".aging-chart-footer").innerHTML = "";
        return [];
    }

    function scatter(host, data, metric, time, options, zoom) {
        if (!data.points.length) return empty(host);
        const xKey = time ? "hours" : "initial";
        const dataX = data.points.map(point => point[xKey]);
        const dataY = data.points.map(point => point.delta);
        const xlim = limits(dataX);
        const span = (xlim[1] - xlim[0]) / zoom;
        const middle = (xlim[1] + xlim[0]) / 2;
        const g = layout(time ? 680 : 540, time ? 265 : 235, [middle - span / 2, middle + span / 2], limits(dataY, true));
        const fit = time ? data.durationFit : data.initialFit;
        const curve = time ? data.durationCurve : data.initialCurve;
        const visible = data.points.filter(point => point[xKey] >= g.xlim[0] && point[xKey] <= g.xlim[1]);
        const dots = visible.slice().sort((a,b) => Number(a.unusual) - Number(b.unusual));
        let marks = "";
        if (options.band) {
            const bands = new Map();
            for (const point of visible) {
                if (point.low == null || point.high == null) continue;
                const x = Math.round(g.x(point[xKey]) / 7) * 7;
                const key = x + ":" + point.low.toPrecision(4) + ":" + point.high.toPrecision(4);
                bands.set(key, rect(x - 11, g.y(point.high), 22, g.y(point.low) - g.y(point.high),
                    `rx="3" fill="${color(palette.band)}" fill-opacity=".08"`));
            }
            marks += [...bands.values()].join("");
        }
        if (options.zero) marks += line(g.left, g.y(0), g.right, g.y(0), 'class="zero"');
        if (options.average && data.mean != null) marks += poly([[g.left,g.y(data.mean)], [g.right,g.y(data.mean)]], palette.average, "5 4");
        if (options.median && data.median != null) marks += poly([[g.left,g.y(data.median)], [g.right,g.y(data.median)]], palette.median, "3 4");
        if (options.fit && fit) marks += poly(fit.curve.map(point => [g.x(point.x),g.y(point.y)]), palette.fit);
        if (options.curve) marks += poly(curve.map(point => [g.x(point.x),g.y(point.y)]), palette.curve, "7 3");
        marks += dots.map(({ detail, delta, unusual, ...point }, i) => dot(g.x(point[xKey]), g.y(delta),
            unusual ? palette.unusual : detail.flag.status === "INSUFFICIENT" ? palette.sparse : palette.point,
            unusual ? 4.7 : 4, unusual, active(detail, i))).join("");
        const xlabel = time ? "مدت عملیات (ساعت)" : `${initialLabel(metric)} اولیه`;
        render(host, g, xlabel, grid(g, changeLabel(metric), xlabel, { zero:false }), marks);
        const equation = fit && options.fit ? `<bdi dir="ltr">y = ${fit.slope.toFixed(3)}x ${fit.intercept < 0 ? "−" : "+"} ${Math.abs(fit.intercept).toFixed(3)} · R² = ${fit.r2 == null ? "—" : fit.r2.toFixed(3)}</bdi>` : "";
        const footer = host.parentElement.querySelector(".aging-chart-footer");
        footer.innerHTML = legend("در محدوده", palette.point) + legend("غیرمعمول", palette.unusual, "diamond")
            + (dots.some(point => point.detail.flag.status === "INSUFFICIENT") ? legend("داده ناکافی", palette.sparse) : "")
            + Object.entries(scatterLines).filter(([key]) => options[key] && key !== "zero"
                && (key !== "curve" || curve.length) && (key !== "fit" || fit) && (key !== "band" || visible.some(point => point.low != null)))
                .map(([key,label]) => legend(label, palette[key], key === "band" ? "" : key === "fit" ? "line" : "line dashed")).join("")
            + equation;
        return dots.map(point => point.detail);
    }

    function history(host, buckets, metric, period, options) {
        if (!buckets.length) return empty(host);
        const xs = buckets.map(item => dateNumber(item.date));
        const shown = Object.entries(historySeries).filter(([key]) => options[key]);
        const g = layout(1200, 230, xs.length === 1 ? [xs[0] - 1, xs[0] + 1] : [xs[0] - .4, xs.at(-1) + .4],
            limits(buckets.flatMap(item => (options.count ? [item.mean] : []).concat(shown.map(([key])=>item[key]))), true));
        const stride = Math.max(1, Math.ceil(xs.length / 9));
        let svc = grid(g, changeLabel(metric), "تاریخ عملیات", {xTicks: xs.filter((_,i)=>i % stride === 0 || i === xs.length - 1 && xs.length % stride > 1), formatX:fmtDate});
        const gap = {DAY:1,WEEK:7,MONTH:31}[period];
        for (const [key, [, ink, dash]] of shown) {
            let points = [];
            for (let i = 0; i < buckets.length; i++) {
                const value = buckets[i][key];
                if (value == null || (i > 0 && xs[i] - xs[i - 1] > gap)) {
                    svc += poly(points, ink, dash);
                    points = [];
                }
                if (value == null) continue;
                points.push([g.x(xs[i]), g.y(value)]);
                svc += dot(g.x(xs[i]), g.y(value), ink, 3.4);
            }
            svc += poly(points, ink, dash);
        }
        if (options.count) svc += buckets.map((bucket,i)=> text(g.x(xs[i]), g.y(bucket.mean) - 8, num(bucket.count))).join("");
        render(host, g, "روند تاریخی تغییر", svc);
        host.parentElement.querySelector(".aging-chart-footer").innerHTML = shown.map(([, [label, ink, dash]]) =>
            legend(label, ink, dash ? "line dashed" : "line")).join("") + (options.count ? "<span>عدد کنار هر نقطه، تعداد نوبت‌های بازه است.</span>" : "");
        return [];
    }

    function comparison(host, rows, metric) {
        if (!rows.length) return empty(host);
        const all = rows.flatMap(row => [row.measures[metric].before, row.measures[metric].after]);
        const g = layout(680, 218, limits(all), [0,1], 70);
        const spacing = (g.bottom - g.top) / rows.length;
        let svc = grid(g, "شماره قطعه", initialLabel(metric), { yTicks: [] });
        svc += rows.map((row,i)=>{
            const m = row.measures[metric], y = g.top + spacing * (i + .5);
            const flagged = row.flag.status === "UNUSUAL", ink = flagged ? palette.unusual : palette.point;
            return text(g.left - 8, y + 4, num(row.pieceNumber), "end")
                + line(g.x(m.before), y, g.x(m.after), y, `stroke="${color(ink)}" stroke-width="2" opacity=".65"`)
                + `<circle cx="${g.x(m.before)}" cy="${y}" r="5" fill="var(--color-surface)" stroke="${color("neutral")}" stroke-width="1.6"/>`
                + dot(g.x(m.after), y, ink, 5, flagged, active(row,i));
        }).join("");
        render(host, g, "مقایسه قبل و بعد عملیات", svc);
        host.parentElement.querySelector(".aging-chart-footer").innerHTML = legend("قبل از عملیات", "neutral")
            + legend("بعد از عملیات", palette.point) + legend("نوبت غیرمعمول", palette.unusual, "diamond");
        return rows;
    }

    function histogram(host, bins, metric) {
        if (!bins.length) return empty(host);
        const g = layout(540, 218, [bins[0].low, bins.at(-1).high], [0, Math.max(...bins.map(bin=>bin.count)) * 1.18]);
        let svc = grid(g, "تعداد نوبت", changeLabel(metric), { yTicks: ticks(g.ylim).filter(Number.isInteger) });
        for (const bin of bins) {
            const x = g.x(bin.low) + 2, width = g.x(bin.high) - g.x(bin.low) - 4;
            const y = g.y(bin.count), mid = g.y(bin.count - bin.unusual), bottom = g.y(0);
            if (bin.count > bin.unusual) svc += rect(x,mid,Math.max(1,width),bottom-mid, `rx="2" fill="${color("1")}" opacity=".72"`);
            if (bin.unusual) svc += rect(x,y,Math.max(1,width),mid-y, `rx="2" fill="${color("danger")}"`);
            if (bin.count) svc += text(x+width/2,y-5,num(bin.count));
        }
        render(host, g, "توزیع فراوانی تغییر خواص", svc);
        host.parentElement.querySelector(".aging-chart-footer").innerHTML = legend("کل نوبت‌ها", "1") + legend("سهم موارد غیرمعمول", "danger", "diamond");
        return [];
    }

    function boxes(host, groups, metric, label) {
        if (!groups.length) return empty(host, "برای رسم توزیع مقایسه‌ای، هر گروه به حداقل ۵ نوبت معتبر نیاز دارد.");
        const g = layout(540, Math.max(218, groups.length * 22 + 75), limits(groups.flatMap(group => [group.low,group.high])), [0,1], 122);
        const spacing = (g.bottom - g.top) / groups.length;
        let svc = grid(g, "", changeLabel(metric), { yTicks:[] });
        svc += groups.map((group,i)=>{
            const y = g.top + spacing * (i + .5);
            const left = g.x(group.low), right = g.x(group.high), q1 = g.x(group.q1), q3 = g.x(group.q3), mid = g.x(group.median);
            const stroke = `stroke="${color("reference")}" stroke-width="1.5"`;
            const name = label(group.group);
            return `<g><title>${escapeHtml(name)}، ${num(group.count)} نوبت، میانه ${num(group.median)}</title>`
                + text(g.left-7,y+4,`${name.slice(0,20)} · ${num(group.count)}`,"end")
                + line(left,y,right,y,stroke) + line(left,y-5,left,y+5,stroke) + line(right,y-5,right,y+5,stroke)
                + rect(q1,y-6,Math.max(1,q3-q1),12,`rx="2" fill="var(--color-accent-soft)" ${stroke}`)
                + line(mid,y-6,mid,y+6,stroke) + "</g>";
        }).join("");
        render(host, g, "نمودار جعبه‌ای گروه‌ها", svc);
        host.parentElement.querySelector(".aging-chart-footer").innerHTML = "<span>خط میانی: میانه · جعبه: چارک اول تا سوم · عدد: تعداد نوبت</span>";
        return [];
    }

    return { scatter, history, comparison, histogram, boxes, scatterLines, historySeries, unit };
})();
