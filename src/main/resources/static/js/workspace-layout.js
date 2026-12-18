/** Keep the same navigation nodes, permission checks and section routing at every width. */
(() => {
    const shell = document.getElementById("app-shell");
    const toggle = document.getElementById("workspace-toggle");
    const desktop = matchMedia("(min-width: 1101px)");
    const buttons = shell.querySelectorAll("#workspace-nav .nav-btn");
    for (const button of buttons) {
        const label = button.textContent.trim();
        button.title = label;
        button.setAttribute("aria-label", label);
    }

    let compact = false;
    try { compact = localStorage.getItem("foundry.nav.compact") === "1"; } catch {}
    function sync() {
        shell.classList.toggle("rail-mini", compact && desktop.matches);
        toggle.setAttribute("aria-expanded", String(!desktop.matches || !compact));
        toggle.title = compact ? "باز کردن منو" : "جمع کردن منو";
    }
    toggle.onclick = () => {
        compact = !compact;
        try { localStorage.setItem("foundry.nav.compact", compact ? "1" : "0"); } catch {}
        sync();
    };
    desktop.addEventListener("change", sync);
    sync();

    document.getElementById("stage-distribution").addEventListener("click", event => {
        const stage = event.target.closest("[data-track-stage]")?.dataset.trackStage;
        if (!STAGE_DEFINITIONS.some(item => item.key === stage)) return;
        TrackingState.activeFilter = stage;
        TrackingState.page = 0;
        shell.querySelector('.nav-btn[data-section="tracking"]').click();
    });
})();
