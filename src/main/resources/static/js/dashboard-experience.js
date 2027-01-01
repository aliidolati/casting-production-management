/* Dashboard presentation: existing report actions and permissions remain authoritative. */
const ReportHubGroups = [
    { id: "process", title: "تولید و فرایند", description: "سوابق و وضعیت مراحل تولید", icon: "layers", reports: [
        ["btn-change-effectiveness", "trend", "مقایسه کیفیت قطعات پیش و پس از تغییر"],
        ["occupancy-report", "layers", "توزیع و وضعیت قطعات در مراحل تولید"],
        ["btn-melt-register", "flame", "مشاهده شناسنامه‌ها و سوابق ذوب"],
        ["btn-dashboard-furnaces", "temperature", "سوابق کوره‌ها و عملیات حرارتی"]
    ] },
    { id: "inspection", title: "رادیوگرافی و تعمیرات", description: "بازرسی، عیوب و جوشکاری", icon: "scan", reports: [
        ["defect-report", "scan", "عیوب ثبت‌شده در آزمون رادیوگرافی"],
        ["welding-report", "welding", "سوابق تعمیر و جوشکاری قطعات"]
    ] },
    { id: "metallurgy", title: "خواص مکانیکی و متالورژی", description: "نتایج آزمون‌ها و تحلیل مهندسی", icon: "flask", reports: [
        ["tensile-quality-report", "clipboard", "نتایج و شاخص‌های تست کشش"],
        ["tensile-trend-report", "trend", "روند خواص مکانیکی و شاخص کیفیت Q"],
        ["btn-dashboard-spectrometry", "flask", "ثبت و تحلیل ترکیب شیمیایی"],
        ["btn-dashboard-aging-analysis", "scatter", "تحلیل تغییر خواص پس از پیرسازی"],
        ["btn-dashboard-mechanical-similarity", "scatter", "خوشه‌بندی خواص، قطعات مشابه و سوابق مشترک بچ‌ها"],
        ["btn-dashboard-rejections", "scan", "مقایسه مردودی ذوب، کوره‌ها و بچ شمش با سایر قطعات"],
        ["btn-dashboard-batch-quality", "layers", "مقایسه کیفیت و یکنواختی بچ‌های ذوب و عملیات حرارتی"]
    ] },
    { id: "scrap", title: "اسقاط و ضایعات", description: "سوابق قطعات اسقاط‌شده", icon: "archive", reports: [
        ["scrap-report", "archive", "گزارش قطعات اسقاطی"]
    ] }
];
const DashboardExperience = { ready: false, filter: "all", user: null, favorites: new Set(), recent: [], entries: [], groups: [] };
const DashboardMotionPaths = {
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    flame: '<path d="M12 22c-4 0-7-3-7-7 0-3 2-6 5-9 0 3 2 4 2 4 2-3 3-5 2-8 4 4 5 9 5 13 0 4-3 7-7 7Z"/>',
    temperature: '<path d="M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM12 8v9"/><circle cx="12" cy="18" r="1"/>',
    scan: '<path d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M3 12h18"/><circle cx="12" cy="12" r="3"/>',
    flask: '<path d="M9 3h6m-5 0v7L4 20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-10V3M7 16h10"/>',
    clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/>',
    trend: '<path d="M3 3v18h18M6 16l5-5 4 2 5-7m-5 0h5v5"/>',
    scatter: '<path d="M3 3v18h18"/><circle cx="7" cy="16" r="1.5"/><circle cx="11" cy="12" r="1.5"/><circle cx="15" cy="14" r="1.5"/><circle cx="19" cy="6" r="1.5"/>',
    archive: '<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v12h14V8m-9 5 4 4m0-4-4 4"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
    arrow: '<path d="m15 6-6 6 6 6"/>',
    overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
};
function dashboardMotionIcon(name, extraClass = "") {
    if (name === "welding") return '<i class="fi fi-rr-welding" aria-hidden="true"></i>';
    return '<svg class="' + extraClass + '" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (DashboardMotionPaths[name] || DashboardMotionPaths.layers) + '</svg>';
}
function dashboardHubUser() {
    return AuthState.user ? String(AuthState.user.id ?? AuthState.user.username ?? "") : "";
}
function dashboardHubSyncUser() {
    const user = dashboardHubUser();
    if (DashboardExperience.user === user) return;
    DashboardExperience.user = user;
    DashboardExperience.filter = "all";
    DashboardExperience.favorites = new Set();
    DashboardExperience.recent = [];
    const search = document.getElementById("report-hub-search");
    if (search) search.value = "";
    if (!user) return;
    try {
        const saved = JSON.parse(localStorage.getItem("pm_report_hub_v1:" + user) || "{}");
        DashboardExperience.favorites = new Set(Array.isArray(saved.favorites) ? saved.favorites : []);
        DashboardExperience.recent = Array.isArray(saved.recent) ? saved.recent.slice(0, 5) : [];
    } catch (_) { /* storage unavailable: preferences remain in memory */ }
}
function dashboardHubSave() {
    if (!DashboardExperience.user) return;
    try {
        localStorage.setItem("pm_report_hub_v1:" + DashboardExperience.user, JSON.stringify({
            favorites: [...DashboardExperience.favorites], recent: DashboardExperience.recent
        }));
    } catch (_) { /* storage unavailable */ }
}
function dashboardHubNormalize(value) {
    return String(value || "").normalize("NFKC").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200d]/g, " ").trim().toLowerCase();
}
function renderDashboardReportHub() {
    if (!DashboardExperience.ready) return;
    dashboardHubSyncUser();
    const search = dashboardHubNormalize(document.getElementById("report-hub-search")?.value);
    const filter = DashboardExperience.filter;
    document.querySelectorAll(".report-hub-filter").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.filter === filter)));
    let allowedCount = 0, visibleCount = 0;
    for (const entry of DashboardExperience.entries) {
        const allowed = !entry.button.classList.contains("hidden") && !entry.button.hidden && !!AuthState.user && hasPermission("VIEW_DASHBOARD");
        const favorite = DashboardExperience.favorites.has(entry.id);
        const shown = allowed && (filter === "all" || filter === entry.category || (filter === "favorites" && favorite))
            && (!search || dashboardHubNormalize(entry.title + " " + entry.description + " " + entry.groupTitle).includes(search));
        entry.wrapper.hidden = !shown;
        entry.star.setAttribute("aria-pressed", String(favorite));
        entry.star.setAttribute("aria-label", (favorite ? "حذف از علاقه‌مندی‌ها: " : "افزودن به علاقه‌مندی‌ها: ") + entry.title);
        if (allowed) allowedCount++;
        if (shown) visibleCount++;
    }
    for (const group of DashboardExperience.groups) group.element.hidden = !group.entries.some(entry => !entry.wrapper.hidden);
    document.getElementById("report-hub-count").textContent = formatFaNumber(visibleCount) + " از " + formatFaNumber(allowedCount) + " گزارش";
    document.getElementById("report-hub-empty").hidden = visibleCount > 0;
    const recent = document.getElementById("report-hub-recent");
    const list = document.getElementById("report-hub-recent-list");
    list.replaceChildren();
    for (const id of DashboardExperience.recent) {
        const entry = DashboardExperience.entries.find(item => item.id === id);
        if (!entry || entry.button.classList.contains("hidden") || entry.button.hidden || !AuthState.user || !hasPermission("VIEW_DASHBOARD")) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "report-hub-filter";
        button.textContent = entry.title;
        button.addEventListener("click", () => entry.button.click());
        list.append(button);
    }
    recent.hidden = !list.children.length || filter !== "all" || !!search;
}
function initDashboardReportHub() {
    if (DashboardExperience.ready) return;
    const menu = document.getElementById("dashboard-reports-menu");
    if (!menu) return;
    const buttons = [...menu.querySelectorAll(".dashboard-report-link")];
    const byId = new Map(buttons.map(button => [button.dataset.tab || button.id, button]));
    const observer = new MutationObserver(renderDashboardReportHub);
    for (const group of ReportHubGroups) {
        const section = document.createElement("section");
        section.className = "report-hub-group";
        section.dataset.category = group.id;
        section.innerHTML = '<header class="report-hub-group-head"><span class="report-icon">' + dashboardMotionIcon(group.icon) + '</span><div><h4>' + group.title + '</h4><p>' + group.description + '</p></div></header><div class="report-hub-items"></div>';
        const list = section.querySelector(".report-hub-items");
        const groupEntries = [];
        for (const [id, icon, description] of group.reports) {
            const button = byId.get(id);
            if (!button) continue;
            const title = button.textContent.trim();
            const wrapper = document.createElement("div");
            wrapper.className = "report-hub-item";
            button.removeAttribute("role");
            button.innerHTML = '<span class="report-icon">' + dashboardMotionIcon(icon) + '</span><span class="report-hub-copy"><strong></strong><small></small></span>' + dashboardMotionIcon("arrow", "report-hub-arrow");
            button.querySelector("strong").textContent = title;
            button.querySelector("small").textContent = description;
            const star = document.createElement("button");
            star.type = "button";
            star.className = "report-hub-favorite";
            star.innerHTML = dashboardMotionIcon("star");
            const entry = { id, category: group.id, groupTitle: group.title, title, description, button, wrapper, star };
            star.addEventListener("click", () => {
                dashboardHubSyncUser();
                if (DashboardExperience.favorites.has(id)) DashboardExperience.favorites.delete(id);
                else DashboardExperience.favorites.add(id);
                dashboardHubSave(); renderDashboardReportHub();
            });
            button.addEventListener("click", () => {
                dashboardHubSyncUser();
                if (!AuthState.user || !hasPermission("VIEW_DASHBOARD") || button.classList.contains("hidden") || button.hidden) return;
                DashboardExperience.recent = [id, ...DashboardExperience.recent.filter(item => item !== id)].slice(0, 5);
                dashboardHubSave();
            });
            observer.observe(button, { attributes: true, attributeFilter: ["class", "hidden"] });
            wrapper.append(button, star); list.append(wrapper);
            groupEntries.push(entry); DashboardExperience.entries.push(entry);
        }
        DashboardExperience.groups.push({ element: section, entries: groupEntries });
        menu.append(section);
    }
    // Preserve any future report actions not yet mapped to a category.
    const unmapped = buttons.filter(button => button.parentElement === menu);
    if (unmapped.length) {
        const section = document.createElement("section");
        section.className = "report-hub-group";
        section.setAttribute("aria-label", "سایر گزارش‌ها");
        unmapped.forEach(button => section.append(button));
        menu.append(section);
    }
    document.getElementById("report-hub-search")?.addEventListener("input", renderDashboardReportHub);
    document.getElementById("report-hub-filters")?.addEventListener("click", event => {
        const button = event.target.closest("[data-filter]");
        if (!button) return;
        DashboardExperience.filter = button.dataset.filter;
        renderDashboardReportHub();
    });
    for (const id of DASHBOARD_REPORT_TABS) {
        const panel = document.getElementById("dashboard-tab-" + id);
        if (!panel) continue;
        panel.setAttribute("aria-labelledby", "dashboard-tab-btn-reports");
        const back = document.createElement("button");
        back.type = "button"; back.className = "btn btn-secondary btn-sm report-hub-back";
        back.textContent = "بازگشت به مرکز گزارش‌ها";
        back.addEventListener("click", () => {
            switchDashboardTab("reports");
            document.getElementById("dashboard-tab-btn-reports")?.focus();
        });
        panel.prepend(back);
    }
    DashboardExperience.ready = true;
    renderDashboardReportHub();
}
function initDashboardMotion() {
    for (const [selector, buttonSelector] of [[".main-nav", ".nav-btn"], ["#dashboard-nav .dashboard-tabs", ".dashboard-tab"]]) {
        const nav = document.querySelector(selector);
        if (!nav) continue;
        const indicator = document.createElement("span");
        indicator.className = "nav-motion-indicator";
        indicator.setAttribute("aria-hidden", "true");
        nav.prepend(indicator);
        let frame = 0;
        function update() {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const active = [...nav.querySelectorAll(buttonSelector)].find(button => button.classList.contains("active") && button.getClientRects().length);
                if (!active || !nav.getClientRects().length) {
                    nav.classList.remove("has-motion-indicator");
                    indicator.classList.remove("is-visible"); return;
                }
                const parent = nav.getBoundingClientRect(), rect = active.getBoundingClientRect();
                // Physical left offsets keep the motion correct for RTL and horizontal scrolling.
                const x = rect.left - parent.left - nav.clientLeft + nav.scrollLeft;
                const y = rect.top - parent.top - nav.clientTop + nav.scrollTop;
                indicator.style.transform = "translate3d(" + x + "px," + y + "px,0)";
                indicator.style.width = rect.width + "px"; indicator.style.height = rect.height + "px";
                indicator.classList.add("is-visible"); nav.classList.add("has-motion-indicator");
            });
        }
        const observer = new MutationObserver(update);
        nav.querySelectorAll(buttonSelector).forEach(button => observer.observe(button, { attributes: true, attributeFilter: ["class", "hidden"] }));
        if (typeof ResizeObserver === "function") {
            const resize = new ResizeObserver(update);
            resize.observe(nav); nav.querySelectorAll(buttonSelector).forEach(button => resize.observe(button));
        }
        nav.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update, { passive: true }); update();
    }
    // Decorate existing tab controls without changing their text or event contracts.
    for (const [id, icon] of [["overview", "overview"], ["alerts", "bell"], ["smart-watch", "eye"], ["reports", "trend"]]) {
        const button = document.getElementById("dashboard-tab-btn-" + id);
        if (button && !button.querySelector("svg")) button.insertAdjacentHTML("afterbegin", dashboardMotionIcon(icon, "dash-icon"));
    }
    if (typeof MutationObserver !== "function") return;
    const section = document.getElementById("dashboard-section");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const values = section?.querySelectorAll(".stat-value");
    values?.forEach(value => {
        let previous = value.textContent;
        new MutationObserver(() => {
            const next = value.textContent;
            if (next === previous) return;
            previous = next;
            if (!reduceMotion.matches && typeof value.animate === "function" && value.getClientRects().length) {
                value.getAnimations().forEach(animation => animation.cancel());
                value.animate([{ opacity: .5, transform: "translateY(3px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 260, easing: "ease-out" });
            }
        }).observe(value, { childList: true, characterData: true, subtree: true });
    });
}
