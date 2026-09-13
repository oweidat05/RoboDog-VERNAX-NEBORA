const sidebarContainer =
    document.querySelector(
        "[data-sidebar-container]"
    );

function updateActiveSidebarLink() {
    if (!sidebarContainer) {
        return;
    }

    const sidebarLinks =
        sidebarContainer.querySelectorAll(
            ".sidebar-link[href]"
        );

    const currentPage =
        window.location.pathname
            .split("/")
            .pop();

    sidebarLinks.forEach((link) => {
        const linkPage =
            link.getAttribute("href");

        const isCurrentPage =
            linkPage === currentPage;

        link.classList.toggle(
            "sidebar-link-active",
            isCurrentPage
        );

        if (isCurrentPage) {
            link.setAttribute(
                "aria-current",
                "page"
            );
        } else {
            link.removeAttribute(
                "aria-current"
            );
        }
    });
}

function setupLogoutButton() {
    const logoutBtn = document.querySelector(".sidebar-logout-button");
    if (!logoutBtn || logoutBtn.dataset.logoutBound) return;
    logoutBtn.dataset.logoutBound = "true";

    logoutBtn.addEventListener("click", async (event) => {
        event.preventDefault();
        try {
            const host = window.location.hostname || "127.0.0.1";
            await fetch(`http://${host}:3000/api/auth/logout`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                credentials: "include"
            });
        } catch (error) {
            console.error("Logout request error:", error);
        } finally {
            window.location.href = "index.html";
        }
    });
}

async function verifySession() {
    try {
        const host = window.location.hostname || "127.0.0.1";
        const response = await fetch(`http://${host}:3000/api/auth/me`, {
            method: "GET",
            credentials: "include"
        });

        if (!response.ok) {
            window.location.href = "index.html";
            return;
        }

        const data = await response.json();
        const isRoot = data.user && data.user.role === "root";
        const rootElements = document.querySelectorAll("[data-root-only]");
        rootElements.forEach((el) => {
            el.style.display = isRoot ? "" : "none";
        });
    } catch (error) {
        window.location.href = "index.html";
    }
}

document.addEventListener(
    "component:loaded",
    (event) => {
        if (
            event.detail &&
            event.detail.name === "sidebar"
        ) {
            updateActiveSidebarLink();
            setupLogoutButton();
        }
    }
);

window.addEventListener("pageshow", () => {
    verifySession();
});

updateActiveSidebarLink();
setupLogoutButton();
verifySession();