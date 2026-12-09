/**
 * صندوق اعلان‌های کاربر و مدیریت پیام‌های عمومی مدیر.
 */

const NOTIFICATION_POLL_MS = 45000;
const ANNOUNCEMENT_TYPE = "MANAGER_ANNOUNCEMENT";

const NotificationCenterState = {
    items: [],
    unreadCount: 0,
    panel: null,
    pollTimer: null,
    request: null,
};

const AnnouncementState = {
    items: [],
    page: 0,
    editingId: null,
    requestId: 0,
    busy: false,
};

const notificationElement = (id) => document.getElementById(id);

function syncNotificationCenterVisibility() {
    const root = notificationElement("notification-center");
    if (!root) return;
    const signedIn = Boolean(AuthState.user);
    root.classList.toggle("hidden", !signedIn);
    notificationElement("btn-announcements").classList.toggle("hidden", !isManager());

    if (!signedIn) {
        teardownNotificationCenter();
        return;
    }
    if (!isManager() && NotificationCenterState.panel === "announcements") setNotificationPanel(null);
    NotificationCenterState.pollTimer ??= setInterval(refreshNotificationCenter, NOTIFICATION_POLL_MS);
    refreshNotificationCenter();
}

function teardownNotificationCenter() {
    clearInterval(NotificationCenterState.pollTimer);
    NotificationCenterState.pollTimer = null;
    NotificationCenterState.request = null;
    NotificationCenterState.items = [];
    NotificationCenterState.unreadCount = 0;
    setNotificationPanel(null);
    renderNotificationBadge();
    AnnouncementState.requestId += 1;
    AnnouncementState.items = [];
    AnnouncementState.page = 0;
    if (notificationElement("announcement-form")) setAnnouncementBusy(false);
    resetAnnouncementForm();
}

function renderNotificationBadge() {
    const badge = notificationElement("notification-badge");
    if (!badge) return;
    const count = NotificationCenterState.unreadCount;
    badge.classList.toggle("hidden", count <= 0);
    badge.textContent = count > 99 ? "۹۹+" : count.toLocaleString("fa-IR");
}

function notificationAppearance(type) {
    switch (type) {
        case ANNOUNCEMENT_TYPE:
            return ["اعلان مدیر", "announcement", '<path d="M3 10v4h4l9 4V6l-9 4H3m4 4 2 5m10-11 2-2m-1 6h2m-3 4 2 2"/>'];
        case "SMART_WATCH_MATCHED":
            return ["پایش هوشمند", "smart-watch", '<path d="M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.7"/>'];
        case "TENSILE_AUTO_APPROVED":
            return ["تأیید تست کشش", "success", '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'];
        case "TASK_DUE_TODAY":
        case "TASK_DUE_TOMORROW":
        case "TASK_OVERDUE":
            return ["یادآوری وظیفه", "warning", '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4l3 2"/>'];
        default:
            return [type?.startsWith("RADIOGRAPHY_") ? "رادیوگرافی" : "اعلان وظیفه", "default",
                '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 9h6m-6 4h6m-6 4h3"/>'];
    }
}

function renderNotificationList() {
    const list = notificationElement("notification-list");
    if (!list) return;
    notificationElement("btn-notifications-read-all").disabled = NotificationCenterState.unreadCount <= 0;

    const items = NotificationCenterState.items;
    if (!items.length) {
        const message = NotificationCenterState.request ? "در حال بارگذاری…" : "اعلانی ثبت نشده است";
        list.innerHTML = `<div class="notification-empty">${message}</div>`;
        return;
    }

    list.innerHTML = items.map((item) => {
        const [title, tone, icon] = notificationAppearance(item.type);
        const id = escapeHtml(item.id);
        const watch = item.watch;
        const link = watch?.pieceLink && /^#\/pieces\/[0-9a-f-]{36}$/i.test(watch.pieceLink) ? watch.pieceLink : "";
        const itemTag = link ? "a" : "button";
        const itemAttributes = link ? `href="${escapeHtml(link)}"` : 'type="button"';
        const watchBody = watch ? `<span class="notification-item-text smart-watch-notice">
            <strong>${escapeHtml(watch.title)}</strong><br>
            قطعه ${formatFaNumber(item.pieceNumber)} · ${escapeHtml(item.pieceName)} · <bdi>${escapeHtml(item.projectCode)}</bdi><br>
            ${escapeHtml(watchConditionLabel(watch.condition))}
            ${watch.before ? `<br>مقدار قبلی: ${escapeHtml(watchLocationLabel(watch.before))}` : ""}
            ${watch.after ? `<br>مقدار جدید: ${escapeHtml(watchLocationLabel(watch.after))}` : ""}
            <br>عامل: ${escapeHtml(watch.actor)} · اولویت ${escapeHtml(WATCH_PRIORITY[watch.priority] || "عادی")}
            ${watch.endsWatch ? "<br>خاتمه‌یافته پس از تحقق شرط" : ""}</span>` : "";
        return `
            <div class="notification-item">
                <${itemTag} ${itemAttributes} class="notification-item-body" data-notification-id="${id}">
                    <span class="notification-item-icon" data-tone="${tone}" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                             stroke-linecap="round" stroke-linejoin="round">${icon}</svg>
                    </span>
                    <span class="notification-item-copy">
                        <span class="notification-item-title">${title}</span>
                        ${watchBody || `<span class="notification-item-text">${escapeHtml(item.message)}</span>`}
                        ${item.type === "SMART_WATCH_MATCHED" && item.pieceId ? '<span class="smart-watch-notice-link">مشاهده پروفایل قطعه</span>' : ""}
                        <span class="notification-item-meta">${escapeHtml(formatDateTime(item.createdAt))}</span>
                    </span>
                    ${item.read ? "" : '<span class="notification-item-dot" aria-label="خوانده‌نشده"></span>'}
                </${itemTag}>
                <button type="button" class="notification-dismiss" data-notification-id="${id}"
                        title="پنهان کردن برای من" aria-label="پنهان کردن اعلان برای من">×</button>
            </div>`;
    }).join("");
}

function refreshNotificationCenter() {
    if (!AuthState.user) return;
    if (NotificationCenterState.request) return NotificationCenterState.request;

    const userId = AuthState.user.id;
    const request = NotificationAPI.list(40)
        .then((feed) => {
            if (NotificationCenterState.request !== request || AuthState.user?.id !== userId) return;
            NotificationCenterState.items = feed.items || [];
            NotificationCenterState.unreadCount = feed.unreadCount || 0;
            NotificationCenterState.request = null;
            renderNotificationBadge();
            if (NotificationCenterState.panel === "feed") renderNotificationList();
        })
        .catch(() => {
            if (NotificationCenterState.request !== request) return;
            NotificationCenterState.request = null;
            if (NotificationCenterState.panel === "feed" && !NotificationCenterState.items.length) {
                notificationElement("notification-list").innerHTML =
                    '<div class="notification-error">بارگذاری اعلان‌ها ناموفق بود</div>';
            }
        });
    NotificationCenterState.request = request;
    return request;
}

async function refreshNotificationCenterAfterWrite() {
    await NotificationCenterState.request;
    await refreshNotificationCenter();
}

function notificationTrigger(panel) {
    return notificationElement(panel === "feed" ? "btn-notifications" : "btn-announcements");
}

function setNotificationPanel(panel, restoreFocus = false) {
    const center = notificationElement("notification-center");
    if (!center || (panel === "announcements" && !isManager())) return;
    const previous = NotificationCenterState.panel;
    NotificationCenterState.panel = panel;

    for (const [key, id] of [["feed", "notification-panel"], ["announcements", "announcement-panel"]]) {
        notificationElement(id).classList.toggle("hidden", key !== panel);
        notificationTrigger(key).setAttribute("aria-expanded", String(key === panel));
    }
    center.classList.toggle("is-open", Boolean(panel));
    notificationElement("notification-backdrop").classList.toggle("hidden", !panel);

    if (panel) {
        const top = Math.max(12, notificationTrigger(panel).getBoundingClientRect().bottom + 10);
        center.style.setProperty("--notification-panel-top", `${top}px`);
        const popup = notificationElement(panel === "feed" ? "notification-panel" : "announcement-panel");
        popup.tabIndex = -1;
        popup.focus({ preventScroll: true });

        if (panel === "feed") {
            refreshNotificationCenter();
            renderNotificationList();
        } else {
            loadAnnouncements(AnnouncementState.page);
        }
    } else if (previous && restoreFocus) {
        notificationTrigger(previous).focus();
    }
}

async function onNotificationItemClick(item) {
    if (item.type !== ANNOUNCEMENT_TYPE) setNotificationPanel(null);
    if (!item.read) {
        try {
            await NotificationAPI.markRead(item.id);
            await refreshNotificationCenterAfterWrite();
        } catch (error) {
            if (item.type === ANNOUNCEMENT_TYPE || item.type === "SMART_WATCH_MATCHED") showToast(error.message, "error");
            if (item.type === "SMART_WATCH_MATCHED") return;
        }
    }

    if (item.type === ANNOUNCEMENT_TYPE) return;
    if (item.taskId && typeof taskNavigate === "function") {
        taskNavigate(`#/tasks/${item.taskId}`);
        return;
    }
    if (item.watch?.pieceLink && typeof taskNavigate === "function") {
        taskNavigate(item.watch.pieceLink);
        return;
    }
    if (item.pieceId && typeof openPieceProfile === "function") {
        await openPieceProfile(item.pieceId);
        return;
    }
    showToast("مورد مربوط به این اعلان دیگر در دسترس نیست", "error");
}

async function updateNotificationReadState(action) {
    try {
        await action();
        await refreshNotificationCenterAfterWrite();
    } catch (error) {
        showToast(error.message, "error");
    }
}

function renderAnnouncementList(page) {
    const list = notificationElement("announcement-list");
    list.innerHTML = page.items.length ? page.items.map((item) => `
        <article class="announcement-item">
            <p class="notification-item-text">${escapeHtml(item.message)}</p>
            <div class="notification-item-meta">${escapeHtml(formatDateTime(item.createdAt))}</div>
            <div class="announcement-item-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-announcement="${escapeHtml(item.id)}">ویرایش</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-announcement="${escapeHtml(item.id)}">حذف</button>
            </div>
        </article>`).join("") : '<div class="notification-empty">هنوز پیامی ارسال نشده است</div>';

    const pagination = notificationElement("announcement-pagination");
    pagination.classList.toggle("hidden", page.totalPages <= 1);
    notificationElement("btn-announcement-prev").disabled = page.page <= 0;
    notificationElement("btn-announcement-next").disabled = page.page >= page.totalPages - 1;
    notificationElement("announcement-page-status").textContent =
        `${(page.page + 1).toLocaleString("fa-IR")} از ${page.totalPages.toLocaleString("fa-IR")}`;
}

async function loadAnnouncements(page) {
    if (!isManager()) return;
    const requestId = ++AnnouncementState.requestId;
    const list = notificationElement("announcement-list");
    list.innerHTML = '<div class="notification-empty">در حال بارگذاری…</div>';
    notificationElement("announcement-pagination").classList.add("hidden");

    try {
        const result = await NotificationAPI.listAnnouncements(page);
        if (requestId !== AnnouncementState.requestId || !isManager()) return;
        if (result.page > 0 && result.items.length === 0) {
            await loadAnnouncements(Math.max(0, result.totalPages - 1));
            return;
        }
        AnnouncementState.items = result.items;
        AnnouncementState.page = result.page;
        renderAnnouncementList(result);
    } catch (_) {
        if (requestId === AnnouncementState.requestId) {
            list.innerHTML = '<div class="notification-error">بارگذاری پیام‌ها ناموفق بود</div>';
        }
    }
}

function resetAnnouncementForm() {
    const field = notificationElement("announcement-message");
    if (!field) return;
    AnnouncementState.editingId = null;
    field.value = "";
    notificationElement("announcement-message-label").textContent = "متن پیام";
    notificationElement("btn-announcement-save").textContent = "ارسال به همه کاربران";
    notificationElement("btn-announcement-cancel").classList.add("hidden");
    notificationElement("announcement-form-error").textContent = "";
}

function editAnnouncementDraft(item) {
    if (AnnouncementState.busy) return;
    AnnouncementState.editingId = item.id;
    const field = notificationElement("announcement-message");
    field.value = item.message;
    notificationElement("announcement-message-label").textContent = "ویرایش متن پیام";
    notificationElement("btn-announcement-save").textContent = "ذخیره ویرایش";
    notificationElement("btn-announcement-cancel").classList.remove("hidden");
    notificationElement("announcement-form-error").textContent = "";
    field.focus();
}

function setAnnouncementBusy(busy) {
    AnnouncementState.busy = busy;
    for (const id of ["btn-announcement-save", "btn-announcement-cancel", "announcement-message"]) {
        notificationElement(id).disabled = busy;
    }
}

async function saveAnnouncement(event) {
    event.preventDefault();
    if (!isManager() || AnnouncementState.busy) return;
    const userId = AuthState.user.id;
    const field = notificationElement("announcement-message");
    const error = notificationElement("announcement-form-error");
    const message = field.value.trim();
    error.textContent = "";
    if (!message) {
        error.textContent = "متن اعلان را وارد کنید";
        field.focus();
        return;
    }

    const id = AnnouncementState.editingId;
    setAnnouncementBusy(true);
    try {
        if (id) await NotificationAPI.editAnnouncement(id, message);
        else await NotificationAPI.sendAnnouncement(message);
        if (AuthState.user?.id !== userId) return;
        resetAnnouncementForm();
        showToast(id ? "ویرایش اعلان ذخیره شد" : "اعلان برای همه کاربران ارسال شد", "success");
        await Promise.all([loadAnnouncements(id ? AnnouncementState.page : 0), refreshNotificationCenterAfterWrite()]);
    } catch (failure) {
        if (AuthState.user?.id === userId) error.textContent = failure.message;
    } finally {
        if (AuthState.user?.id === userId) setAnnouncementBusy(false);
    }
}

async function deleteAnnouncement(id) {
    if (!isManager() || AnnouncementState.busy) return;
    if (!window.confirm("این پیام از صندوق اعلان همه کاربران حذف شود؟")) return;
    const userId = AuthState.user.id;
    setAnnouncementBusy(true);
    try {
        await NotificationAPI.deleteAnnouncement(id);
        if (AuthState.user?.id !== userId) return;
        if (AnnouncementState.editingId === id) resetAnnouncementForm();
        showToast("اعلان همگانی حذف شد", "success");
        await Promise.all([loadAnnouncements(AnnouncementState.page), refreshNotificationCenterAfterWrite()]);
    } catch (error) {
        if (AuthState.user?.id === userId) showToast(error.message, "error");
    } finally {
        if (AuthState.user?.id === userId) setAnnouncementBusy(false);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const center = notificationElement("notification-center");
    if (!center) return;
    for (const panel of ["feed", "announcements"]) {
        notificationTrigger(panel).addEventListener("click", () => {
            setNotificationPanel(NotificationCenterState.panel === panel ? null : panel);
        });
    }
    for (const id of ["notification-backdrop", "btn-announcements-close"]) {
        notificationElement(id).addEventListener("click", () => setNotificationPanel(null, true));
    }

    notificationElement("notification-list").addEventListener("click", (event) => {
        const button = event.target.closest("[data-notification-id]");
        if (button?.tagName === "A") {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
        }
        if (!button) return;
        const item = NotificationCenterState.items.find((entry) => entry.id === button.dataset.notificationId);
        if (!item) return;
        if (button.classList.contains("notification-dismiss")) {
            updateNotificationReadState(() => NotificationAPI.dismiss(item.id));
        } else {
            onNotificationItemClick(item);
        }
    });
    notificationElement("btn-notifications-read-all").addEventListener("click", () =>
        updateNotificationReadState(() => NotificationAPI.markAllRead())
    );

    notificationElement("announcement-form").addEventListener("submit", saveAnnouncement);
    notificationElement("btn-announcement-cancel").addEventListener("click", resetAnnouncementForm);
    notificationElement("btn-announcement-prev").addEventListener("click", () => loadAnnouncements(AnnouncementState.page - 1));
    notificationElement("btn-announcement-next").addEventListener("click", () => loadAnnouncements(AnnouncementState.page + 1));
    notificationElement("announcement-list").addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const item = AnnouncementState.items.find((entry) => entry.id === button.dataset.editAnnouncement);
        if (item) editAnnouncementDraft(item);
        if (button.dataset.deleteAnnouncement) deleteAnnouncement(button.dataset.deleteAnnouncement);
    });

    document.addEventListener("click", (event) => {
        if (NotificationCenterState.panel && !center.contains(event.target)) setNotificationPanel(null);
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && NotificationCenterState.panel) setNotificationPanel(null, true);
    });
});
