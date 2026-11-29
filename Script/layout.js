document.addEventListener("DOMContentLoaded", () => {
    const currentFile = window.location.pathname.split("/").pop() || "home.html";

    // Helper to inject shared HTML partials
    async function loadPartial(placeholderId, filePath) {
        const container = document.getElementById(placeholderId);
        if (!container) return;
        try {
            const response = await fetch(filePath);
            if (!response.ok) throw new Error(`Failed to load ${filePath}`);
            container.innerHTML = await response.text();
        } catch (err) {
            console.warn(err.message);
        }
    }

    // Load Header, Sidebar, and Footer
    Promise.all([
        loadPartial("header-placeholder", "header.html"),
        loadPartial("sidebar-placeholder", "sidebar.html"),
        loadPartial("footer-placeholder", "footer.html")
    ]).then(() => {
        initNavigation();
        initFooterYear();
        initInteractiveHelpers();
        if (window.lucide) {
            window.lucide.createIcons();
        }
    });

    function initNavigation() {
        const sidebar = document.getElementById("main-sidebar");
        const overlay = document.getElementById("sidebar-overlay");
        const toggleBtn = document.getElementById("sidebar-toggle");
        const closeBtn = document.getElementById("sidebar-close");

        function setSidebar(open) {
            if (!sidebar || !overlay) return;
            sidebar.classList.toggle("open", open);
            overlay.classList.toggle("open", open);
            document.body.classList.toggle("locked", open);
            if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(open));
        }

        if (toggleBtn) toggleBtn.addEventListener("click", () => setSidebar(true));
        if (closeBtn) closeBtn.addEventListener("click", () => setSidebar(false));
        if (overlay) overlay.addEventListener("click", () => setSidebar(false));

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") setSidebar(false);
        });

        window.addEventListener("resize", () => {
            if (window.innerWidth > 1020) setSidebar(false);
        });

        // Highlight active sidebar link
        document.querySelectorAll(".sidebar-navigation a").forEach((link) => {
            const targetPage = link.getAttribute("data-page");
            if (targetPage === currentFile) {
                link.classList.add("active");
                link.setAttribute("aria-current", "page");
            }
            link.addEventListener("click", () => setSidebar(false));
        });
    }

    function initFooterYear() {
        const yearEl = document.getElementById("current-year");
        if (yearEl) {
            yearEl.textContent = new Date().getFullYear();
        }
    }

    function initInteractiveHelpers() {
        // Table Search Filter
        document.querySelectorAll("[data-search-table]").forEach((input) => {
            const tableId = input.getAttribute("data-search-table");
            const table = document.getElementById(tableId);
            if (!table) return;

            input.addEventListener("input", () => {
                const query = input.value.toLowerCase().trim();
                table.querySelectorAll("tbody tr").forEach((row) => {
                    row.style.display = row.textContent.toLowerCase().includes(query) ? "" : "none";
                });
            });
        });

        // Category / Status Filter Pills
        document.querySelectorAll("[data-filter-table]").forEach((group) => {
            const tableId = group.getAttribute("data-filter-table");
            const table = document.getElementById(tableId);
            if (!table) return;

            group.addEventListener("click", (e) => {
                const btn = e.target.closest("button");
                if (!btn) return;
                group.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
                btn.classList.add("active");

                const filter = btn.getAttribute("data-filter");
                table.querySelectorAll("tbody tr").forEach((row) => {
                    if (filter === "all") {
                        row.style.display = "";
                    } else {
                        row.style.display = row.getAttribute("data-status") === filter ? "" : "none";
                    }
                });
            });
        });

        // Demo Form Save Feedback
        document.querySelectorAll("form.admin-form").forEach((form) => {
            form.addEventListener("submit", (e) => {
                e.preventDefault();
                showToast("Changes saved successfully to the SK Admin Portal.");
            });
        });
    }

    window.showToast = function (message) {
        let toast = document.getElementById("admin-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "admin-toast";
            toast.className = "toast";
            document.body.appendChild(toast);
        }
        toast.innerHTML = `<i data-lucide="circle-check"></i><span>${message}</span>`;
        if (window.lucide) window.lucide.createIcons();
        toast.classList.add("show");
        setTimeout(() => toast.classList.remove("show"), 3200);
    };
});
