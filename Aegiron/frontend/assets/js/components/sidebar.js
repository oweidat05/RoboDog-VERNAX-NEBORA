const sidebarContainer = document.querySelector("[data-sidebar-container]");
const apiHost = window.location.hostname || "127.0.0.1";

function apiUrl(path) {
  return `http://${apiHost}:3000${path}`;
}

function setPageAccessState(state, user = null) {
  // Let privileged pages discard their old principal before becoming visible.
  if (state !== "allowed") document.body?.setAttribute("data-page-access-state", state);
  if (window.CustomEvent && document.dispatchEvent) {
    document.dispatchEvent(new window.CustomEvent("aegiron:page-access", {
      detail: { state, user },
    }));
  }
  if (state === "allowed") document.body?.setAttribute("data-page-access-state", state);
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

let pageAccessGeneration = 0;
let pageAccessController;

function invalidatePageAccess() {
  pageAccessGeneration++;
  // Settle obsolete checks against a new denied result, never their own promise.
  pageAccessPromise = Promise.resolve({ allowed: false, reason: "canceled", user: null });
  pageAccessController?.abort();
  setPageAccessState("checking");
}

async function performPageAccessCheck() {
  const generation = ++pageAccessGeneration;
  pageAccessController?.abort();
  const controller = new window.AbortController();
  pageAccessController = controller;
  setPageAccessState("checking");
  updateRootOnlyVisibility(null);

  try {
    const { response: authResponse, data: authData } = await window.aegironAuthRequest.requestJson(apiUrl("/api/auth/me"), {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    });

    if (generation !== pageAccessGeneration) return pageAccessPromise;

    if (authResponse.status === 401) {
      redirectToLogin();
      return { allowed: false, reason: "unauthenticated", user: null };
    }

    if (!authResponse.ok) {
      redirectToLogin();
      return { allowed: false, reason: "authentication-error", user: null };
    }

    if (generation !== pageAccessGeneration) return pageAccessPromise;

    if (!authData.user) {
      redirectToLogin();
      return { allowed: false, reason: "missing-user", user: null };
    }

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
      const { response: authorizationResponse } = await window.aegironAuthRequest.requestJson(
        apiUrl(authorizationCheckPath),
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        },
      );

      if (generation !== pageAccessGeneration) return pageAccessPromise;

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

    setPageAccessState("allowed", authData.user);
    updateRootOnlyVisibility(authData.user);
    return { allowed: true, reason: "allowed", user: authData.user };
  } catch (_error) {
    if (generation !== pageAccessGeneration) return pageAccessPromise;
    if (_error?.name === "AbortError") {
      return { allowed: false, reason: "canceled", user: null };
    }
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
    if (logoutButton.disabled) return;
    logoutButton.disabled = true;
    invalidatePageAccess();
    const logoutGeneration = pageAccessGeneration;

    try {
      const { response } = await window.aegironAuthRequest.requestJson(apiUrl("/api/auth/logout"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
      });
      if (logoutGeneration !== pageAccessGeneration) return;
      if (!response.ok && response.status !== 401) throw new Error("Unconfirmed logout");
      setPageAccessState("denied");
      window.location.replace("index.html");
    } catch (_error) {
      if (logoutGeneration !== pageAccessGeneration) return;
      let feedback = document.getElementById("logout-request-feedback");
      if (!feedback) {
        feedback = document.createElement("p");
        feedback.id = "logout-request-feedback";
        feedback.setAttribute("role", "alert");
        logoutButton.insertAdjacentElement("afterend", feedback);
      }
      void window.AegironPageAccess.recheck();
      feedback.textContent = "Sign-out could not be confirmed. Your session may still be active. Check the connection and retry Logout.";
    } finally {
      logoutButton.disabled = false;
    }
  });
}

document.addEventListener("component:loaded", (event) => {
  if (event.detail?.name !== "sidebar") {
    return;
  }

  updateActiveSidebarLink();
  setupLogoutButton();

  // The sidebar HTML may arrive after authentication has already completed.
  // Reapply the current check's result without fetching or granting new access.
  const accessCheck = pageAccessPromise;
  updateRootOnlyVisibility(null);
  void accessCheck.then((access) => {
    if (accessCheck !== pageAccessPromise) {
      return;
    }
    updateRootOnlyVisibility(access.allowed ? access.user : null);
  });
});

window.addEventListener("pagehide", () => {
  invalidatePageAccess();
});

window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    window.AegironPageAccess.recheck();
  }
});

updateActiveSidebarLink();
setupLogoutButton();
