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

document.addEventListener(
    "component:loaded",
    (event) => {
        if (
            event.detail &&
            event.detail.name === "sidebar"
        ) {
            updateActiveSidebarLink();
        }
    }
);

updateActiveSidebarLink();