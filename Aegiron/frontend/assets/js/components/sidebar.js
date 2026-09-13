const sidebarContainer = document.querySelector("[data-sidebar-container]");
const apiHost = window.location.hostname || "127.0.0.1";

function apiUrl(path) {
  return `http://${apiHost}:3000${path}`;
}

function setPageAccessState(state) {
  document.body?.setAttribute("data-page-access-state", state);
}

function redirectToLogin() {
  setPageAccessState("denied");
  if (window.location.pathname.endsWith("/index.html")) {
    return;
  }
  window.location.replace("index.html");
}

function redirectToDashboard() {
  setPageAccessState("denied");
  if (window.location.pathname.endsWith("/dashboard.html")) {
    return;
  }
  window.location.replace("dashboard.html");
}

function isChangePasswordPage() {
  return window.location.pathname.endsWith("/change-password.html");
}

function redirectToChangePassword() {
  setPageAccessState("denied");
  if (isChangePasswordPage()) {
    return;
  }
  window.location.replace("change-password.html");
}

function updateRootOnlyVisibility(user) {
  const isRoot = String(user?.role || "").trim().toLowerCase() === "root";
  const rootElements = document.querySelectorAll("[data-root-only]");

  rootElements.forEach((element) => {
    element.style.display = isRoot ? "" : "none";
  });
}

async function performPageAccessCheck() {
  setPageAccessState("checking");

  try {
    const authResponse = await fetch(apiUrl("/api/auth/me"), {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });

    if (authResponse.status === 401) {
      redirectToLogin();
      return { allowed: false, reason: "unauthenticated", user: null };
    }

    if (!authResponse.ok) {
      redirectToLogin();
      return { allowed: false, reason: "authentication-error", user: null };
    }

    const authData = await authResponse.json().catch(() => ({}));
    if (!authData.user) {
      redirectToLogin();
      return { allowed: false, reason: "missing-user", user: null };
    }

    updateRootOnlyVisibility(authData.user);

    if (authData.user.mustChangePassword === true) {
      if (!isChangePasswordPage()) {
        redirectToChangePassword();
        return {
          allowed: false,
          reason: "password-change-required",
          user: authData.user,
        };
      }
    } else if (isChangePasswordPage()) {
      redirectToDashboard();
      return {
        allowed: false,
        reason: "password-change-not-required",
        user: authData.user,
      };
    }

    const authorizationCheckPath = document.body?.dataset.pageAccessEndpoint;
    if (authorizationCheckPath) {
      const authorizationResponse = await fetch(
        apiUrl(authorizationCheckPath),
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
        },
      );

      if (authorizationResponse.status === 401) {
        redirectToLogin();
        return { allowed: false, reason: "unauthenticated", user: null };
      }

      if (authorizationResponse.status === 403) {
        redirectToDashboard();
        return { allowed: false, reason: "forbidden", user: authData.user };
      }

      if (!authorizationResponse.ok) {
        redirectToDashboard();
        return {
          allowed: false,
          reason: "authorization-error",
          user: authData.user,
        };
      }
    }

    setPageAccessState("allowed");
    return { allowed: true, reason: "allowed", user: authData.user };
  } catch (_error) {
    redirectToLogin();
    return { allowed: false, reason: "network-error", user: null };
  }
}

let pageAccessPromise = performPageAccessCheck();

window.AegironPageAccess = Object.freeze({
  get ready() {
    return pageAccessPromise;
  },
  recheck() {
    pageAccessPromise = performPageAccessCheck();
    return pageAccessPromise;
  },
});

function updateActiveSidebarLink() {
  if (!sidebarContainer) {
    return;
  }

  const sidebarLinks = sidebarContainer.querySelectorAll(
    ".sidebar-link[href]",
  );
  const currentPage = window.location.pathname.split("/").pop();

  sidebarLinks.forEach((link) => {
    const isCurrentPage = link.getAttribute("href") === currentPage;

    link.classList.toggle("sidebar-link-active", isCurrentPage);

    if (isCurrentPage) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

function setupLogoutButton() {
  const logoutButton = document.querySelector(".sidebar-logout-button");
  if (!logoutButton || logoutButton.dataset.logoutBound) {
    return;
  }

  logoutButton.dataset.logoutBound = "true";
  logoutButton.addEventListener("click", async (event) => {
    event.preventDefault();
    logoutButton.disabled = true;

    try {
      await fetch(apiUrl("/api/auth/logout"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
      });
    } catch (_error) {
      // The redirect still takes the user to the public entry page.
    } finally {
      window.location.replace("index.html");
    }
  });
}

document.addEventListener("component:loaded", (event) => {
  if (event.detail?.name !== "sidebar") {
    return;
  }

  updateActiveSidebarLink();
  setupLogoutButton();
});

window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    window.AegironPageAccess.recheck();
  }
});

updateActiveSidebarLink();
setupLogoutButton();
