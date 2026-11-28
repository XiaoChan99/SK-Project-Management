document.addEventListener("DOMContentLoaded", async () => {
    const layouts = [
        { id: "header-placeholder", file: "Layout/header.html" },
        { id: "sidebar-placeholder", file: "Layout/sidebar.html" },
        { id: "footer-placeholder", file: "Layout/footer.html" }
    ];

    try {
        for (const layout of layouts) {
            const container = document.getElementById(layout.id);
            if (!container) continue;

            const response = await fetch(layout.file);
            if (!response.ok) {
                throw new Error(`Failed to load ${layout.file} (${response.status})`);
            }

            container.innerHTML = await response.text();
        }

        // Current year in footer
        const year = document.getElementById("current-year");
        if (year) {
            year.textContent = new Date().getFullYear();
        }

        // Render Lucide icons inside injected header/sidebar/footer
        if (window.lucide) {
            lucide.createIcons();
        }

        // Sidebar toggle controls
        const sidebar = document.getElementById("main-sidebar");
        const overlay = document.getElementById("sidebar-overlay");
        const toggle = document.getElementById("sidebar-toggle");
        const close = document.getElementById("sidebar-close");

        function openSidebar() {
            sidebar?.classList.add("active");
            overlay?.classList.add("active");
            toggle?.setAttribute("aria-expanded", "true");
            document.body.classList.add("sidebar-open");
        }

        function closeSidebar() {
            sidebar?.classList.remove("active");
            overlay?.classList.remove("active");
            toggle?.setAttribute("aria-expanded", "false");
            document.body.classList.remove("sidebar-open");
        }

        toggle?.addEventListener("click", openSidebar);
        close?.addEventListener("click", closeSidebar);
        overlay?.addEventListener("click", closeSidebar);

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                closeSidebar();
            }
        });

        // Highlight active sidebar link
        const rawPage = decodeURIComponent(window.location.pathname.split("/").pop() || "");
        const currentPage = rawPage || "home.html";

        document.querySelectorAll(".sidebar-navigation a").forEach((link) => {
            const isActive = link.dataset.page === currentPage;
            link.classList.toggle("active", isActive);
            if (isActive) {
                link.setAttribute("aria-current", "page");
            } else {
                link.removeAttribute("aria-current");
            }
        });
    } catch (error) {
        console.error("Layout Error:", error);
    }
});
