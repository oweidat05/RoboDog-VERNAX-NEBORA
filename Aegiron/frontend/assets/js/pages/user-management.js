const ALLOWED_CREATE_ROLES = Object.freeze([
  "ADMIN",
  "OPERATOR",
  "VIEWER",
]);
const USER_TABLE_COLUMN_COUNT = 8;
let authenticatedRootUserId = "";
let usersListGeneration = 0;
let usersListController;
const uncertainUsernames = new Set();
const pendingUserWrites = new Set();
const uncertainUserWrites = new Set();

function beginUserWrite(userId) {
  pendingUserWrites.add(userId);
  // A list snapshot taken before this write must not repaint its result.
  usersListGeneration++;
  usersListController?.abort();
  const refresh = document.getElementById("refresh-users-button");
  if (refresh) refresh.disabled = true;
}

function finishUserWrite(userId) {
  pendingUserWrites.delete(userId);
  const refresh = document.getElementById("refresh-users-button");
  if (refresh) refresh.disabled = pendingUserWrites.size > 0;
}

// A restored document must acquire a current principal before using cached UI.
let userManagementEpoch = 0;
let userManagementActive = true;
let userManagementInitialized = false;
let userManagementPrincipal = "";
let pendingCreateUsername = "";
let credentialDialogGeneration = 0;
const userManagementControllers = new Set();

function isCurrentUserManagement(epoch) {
  return userManagementActive && epoch === userManagementEpoch;
}

function invalidateUserManagement() {
  userManagementActive = false;
  userManagementEpoch++;
  authenticatedRootUserId = "";
  usersListGeneration++;
  usersListController?.abort();
  usersListController = undefined;
  // Cancellation cannot establish whether a server-side write completed.
  if (pendingCreateUsername) uncertainUsernames.add(pendingCreateUsername);
  pendingCreateUsername = "";
  for (const id of pendingUserWrites) uncertainUserWrites.add(id);
  pendingUserWrites.clear();
  for (const controller of userManagementControllers) controller.abort();
  userManagementControllers.clear();
  for (const entry of userDialogs) entry.observer.disconnect();
  userDialogs.length = 0;
  updateUserDialogBackground();
  for (const id of ["create-user-modal", "reset-password-modal"]) {
    const modal = document.getElementById(id);
    if (!modal) continue;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }
  const modal = document.getElementById("create-user-modal");
  const form = document.getElementById("create-user-form");
  if (modal && form) clearCreateUserState(modal, form);
  const resetModal = document.getElementById("reset-password-modal");
  if (resetModal) clearResetPasswordState(resetModal);
  document.getElementById("users-table-body")?.replaceChildren();
  for (const id of ["users-count-badge", "user-management-feedback"]) {
    const element = document.getElementById(id);
    if (element) element.textContent = "";
  }
  const feedback = document.getElementById("user-management-feedback");
  if (feedback) feedback.hidden = true;
  const refresh = document.getElementById("refresh-users-button");
  if (refresh) refresh.disabled = true;
  if (document.activeElement?.closest?.("#create-user-modal, #reset-password-modal")) {
    document.activeElement.blur();
  }
}

function acceptUserManagementAccess(access) {
  if (!access?.allowed || !access.user?.id || access.user.role !== "ROOT"
      || access.user.mustChangePassword === true) return;
  if (userManagementActive && userManagementInitialized
      && authenticatedRootUserId === access.user.id) return;
  if (userManagementPrincipal && userManagementPrincipal !== access.user.id) {
    uncertainUsernames.clear();
    uncertainUserWrites.clear();
  }
  userManagementPrincipal = access.user.id;
  authenticatedRootUserId = access.user.id;
  userManagementActive = true;
  const host = window.location.hostname || "127.0.0.1";
  if (!userManagementInitialized) {
    setupCreateUserModal(host);
    setupResetPasswordModal();
    setupUserStatusActions(host);
    setupUserDeleteActions(host);
    document.getElementById("refresh-users-button")?.addEventListener("click", () => {
      if (userManagementActive) void loadUsersList(host);
    });
    userManagementInitialized = true;
  }
  void loadUsersList(host);
}

document.addEventListener("aegiron:page-access", (event) => {
  if (event.detail?.state === "allowed") {
    acceptUserManagementAccess({ allowed: true, user: event.detail.user });
  } else {
    invalidateUserManagement();
  }
});
window.addEventListener?.("pagehide", invalidateUserManagement);

document.addEventListener("DOMContentLoaded", async () => {
  const access = window.AegironPageAccess;
  if (!access?.ready) { window.location.replace("index.html"); return; }
  const check = access.ready;
  const epoch = userManagementEpoch;
  try {
    const result = await check;
    if (check !== access.ready || epoch !== userManagementEpoch) return;
    acceptUserManagementAccess(result);
  } catch (_error) {
    if (epoch !== userManagementEpoch) return;
    invalidateUserManagement();
    window.location.replace("index.html");
  }
});

function userManagementResponseAllowed(response, rejectionMessage) {
  if (response.status !== 401 && response.status !== 403) return true;
  const principal = userManagementPrincipal;
  invalidateUserManagement();
  const check = window.AegironPageAccess?.recheck();
  // A definite action denial remains useful only to the same revalidated ROOT.
  if (response.status === 403 && rejectionMessage && check) {
    void check.then((access) => {
      if (check !== window.AegironPageAccess.ready || !userManagementActive
          || !access.allowed || access.user?.id !== principal
          || authenticatedRootUserId !== principal) return;
      showUserManagementFeedback(rejectionMessage, "error");
    });
  }
  return false;
}

// Reset may finish while Create is open. Only the top dialog is interactive.
const userDialogs = [];
let inertBackground = [];

function activeUserDialog() {
  return userDialogs.at(-1);
}

function updateUserDialogBackground() {
  for (const element of inertBackground) element.inert = false;
  inertBackground = [];

  for (let branch = activeUserDialog()?.modal; branch && branch !== document.body; branch = branch.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling !== branch && !sibling.inert) {
        sibling.inert = true;
        inertBackground.push(sibling);
      }
    }
  }
  document.body.classList.toggle("modal-open", userDialogs.length > 0);
}

function userDialogTabStops(dialog) {
  return Array.from(dialog.querySelectorAll("button, input, select, textarea, a[href], [tabindex]"))
    .filter((element) => element.tabIndex >= 0 && !element.matches(":disabled")
      && !element.closest("[hidden], [inert]") && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === "visible");
}

function openUserDialog(modal, trigger, initialFocus, dismiss) {
  const openEntry = userDialogs.find((entry) => entry.modal === modal);
  if (openEntry) {
    openEntry.trigger = trigger;
    return;
  }
  const dialog = modal.querySelector('[role="dialog"]');
  const observer = new MutationObserver(() => {
    if (activeUserDialog()?.modal === modal && !dialog.contains(document.activeElement)) {
      (userDialogTabStops(dialog)[0] || dialog).focus();
    }
  });

  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  userDialogs.push({ modal, dialog, trigger, dismiss, observer });
  updateUserDialogBackground();
  (initialFocus || dialog).focus();
  observer.observe(dialog, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["hidden", "disabled", "tabindex"] });
}

function closeUserDialog(modal) {
  const active = activeUserDialog();
  if (active?.modal !== modal) return;
  active.observer.disconnect();
  userDialogs.pop();
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  updateUserDialogBackground();

  const next = activeUserDialog();
  const trigger = active.trigger;
  if (trigger?.isConnected && !trigger.matches(":disabled")) trigger.focus();
  if (next) {
    if (!next.dialog.contains(document.activeElement)) {
      (userDialogTabStops(next.dialog)[0] || next.dialog).focus();
    }
  } else if (document.activeElement !== trigger) {
    const openButton = document.getElementById("open-create-user-button");
    openButton?.focus();
    if (document.activeElement !== openButton) {
      document.querySelector(".users-table-scroll")?.focus();
    }
  }
}

document.addEventListener("keydown", (event) => {
  const active = activeUserDialog();
  if (!active) return;
  if (event.key === "Escape") {
    event.preventDefault();
    active.dismiss();
    return;
  }
  if (event.key !== "Tab") return;

  const stops = userDialogTabStops(active.dialog);
  const first = stops[0];
  const last = stops.at(-1);
  const focused = document.activeElement;
  if (!stops.includes(focused) || (event.shiftKey ? focused === first : focused === last)) {
    event.preventDefault();
    ((event.shiftKey ? last : first) || active.dialog).focus();
  }
});

function setupCreateUserModal(host) {
  const modal = document.getElementById("create-user-modal");
  const openButton = document.getElementById("open-create-user-button");
  const form = document.getElementById("create-user-form");
  const closeButton = modal?.querySelector("[data-create-user-close]");
  const cancelButton = modal?.querySelector("[data-create-user-cancel]");
  const backdrop = modal?.querySelector("[data-create-user-dismiss]");
  const successCloseButton = modal?.querySelector(
    "[data-create-user-success-close]",
  );

  if (!modal || !openButton || !form) {
    return;
  }

  const closeModal = () => {
    if (form.dataset.submitting === "true") {
      return;
    }

    if (activeUserDialog()?.modal !== modal) return;
    closeUserDialog(modal);
    clearCreateUserState(modal, form);
  };

  const openModal = () => {
    clearCreateUserState(modal, form);
    const usernameInput = document.getElementById("create-user-username");
    openUserDialog(modal, openButton, usernameInput, closeModal);
  };

  openButton.addEventListener("click", openModal);
  closeButton?.addEventListener("click", closeModal);
  cancelButton?.addEventListener("click", closeModal);
  successCloseButton?.addEventListener("click", closeModal);
  backdrop?.addEventListener("click", closeModal);

  form.addEventListener("submit", (event) => {
    handleCreateUserSubmit(event, host, modal, form);
  });
}

function clearCreateUserState(modal, form) {
  credentialDialogGeneration++;
  form.reset();
  form.dataset.submitting = "false";

  const formView = document.getElementById("create-user-form-view");
  const successView = document.getElementById("create-user-success-view");
  const errorMessage = document.getElementById("create-user-error");
  const submitButton = document.getElementById("create-user-submit-button");
  const fields = form.querySelector("[data-create-user-fields]");
  const successUsername = document.getElementById("created-user-username");
  const successRole = document.getElementById("created-user-role");
  const temporaryPassword = document.getElementById(
    "created-user-temporary-password",
  );

  if (formView) formView.hidden = false;
  if (successView) successView.hidden = true;
  if (errorMessage) {
    errorMessage.textContent = "";
    errorMessage.hidden = true;
  }
  if (submitButton) {
    submitButton.disabled = false;
    submitButton.textContent = "Create User";
  }
  if (fields) {
    fields.disabled = false;
  }
  form.querySelectorAll("input, select").forEach((control) => {
    control.disabled = false;
    control.removeAttribute("aria-invalid");
  });
  modal
    .querySelectorAll("[data-create-user-close], [data-create-user-cancel]")
    .forEach((button) => {
      button.disabled = false;
    });
  if (successUsername) successUsername.textContent = "—";
  if (successRole) successRole.textContent = "—";
  if (temporaryPassword) temporaryPassword.textContent = "";
}

async function handleCreateUserSubmit(event, host, modal, form) {
  event.preventDefault();

  if (form.dataset.submitting === "true") {
    return;
  }

  const usernameInput = document.getElementById("create-user-username");
  const displayNameInput = document.getElementById("create-user-display-name");
  const emailInput = document.getElementById("create-user-email");
  const roleSelect = document.getElementById("create-user-role");
  const values = {
    username: usernameInput?.value?.trim() || "",
    displayName: displayNameInput?.value?.trim() || "",
    email: emailInput?.value?.trim() || "",
    role: roleSelect?.value?.trim().toUpperCase() || "",
  };

  const validation = validateCreateUser(values);
  if (!validation.valid) {
    showCreateUserError(validation.message);
    validation.element?.focus();
    validation.element?.setAttribute("aria-invalid", "true");
    return;
  }

  const usernameKey = values.username.toLowerCase();
  if (uncertainUsernames.has(usernameKey)) {
    showCreateUserError("Creation of this username is unconfirmed. Refresh users to verify it; do not submit it again. A deliberate password reset may be needed if the account exists.");
    return;
  }

  if (!userManagementActive) return;
  const epoch = userManagementEpoch;
  const controller = new window.AbortController();
  userManagementControllers.add(controller);
  pendingCreateUsername = usernameKey;
  let result;
  clearCreateUserError();
  setCreateUserSubmitting(modal, form, true);

  try {
    result = await window.aegironAuthRequest.requestJson(`http://${host}:3000/api/auth/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      signal: controller.signal,
      body: JSON.stringify({
        username: values.username,
        displayName: values.displayName,
        email: values.email || undefined,
        role: values.role,
      }),
    });

    const { response, data } = result;
    if (!isCurrentUserManagement(epoch)) return;
    if (response.status === 401 || response.status === 403) pendingCreateUsername = "";
    if (!userManagementResponseAllowed(response, window.aegironAuthRequest.errorMessage(data, "This action is not permitted."))) return;
    if (response.status >= 500) throw Object.assign(new Error("Unconfirmed creation"), { outcomeUnknown: true });
    if (!response.ok) {
      showCreateUserError(
        window.aegironAuthRequest.errorMessage(data,
          "User could not be created. Please review the details and try again."),
      );
      setCreateUserSubmitting(modal, form, false);
      return;
    }

    if (
      !data.user ||
      typeof data.temporaryPassword !== "string" ||
      data.temporaryPassword.length === 0
    ) {
      throw Object.assign(new Error("Incomplete creation result"), { outcomeUnknown: true });
    }

    showCreateUserSuccess(modal, form, data.user, data.temporaryPassword);
    delete data.temporaryPassword;
    void loadUsersList(host);
  } catch (error) {
    if (!isCurrentUserManagement(epoch)) return;
    if (error?.outcomeUnknown) uncertainUsernames.add(usernameKey);
    showCreateUserError(
      error?.outcomeUnknown
        ? "Creation could not be confirmed. Refresh users to check whether the account exists. This username will not be submitted again on this page; a deliberate password reset may be needed."
        : "Cannot connect to the server. Check the connection and refresh users.",
    );
    setCreateUserSubmitting(modal, form, false);
  } finally {
    if (result?.data) delete result.data.temporaryPassword;
    result = undefined;
    userManagementControllers.delete(controller);
    if (isCurrentUserManagement(epoch)) pendingCreateUsername = "";
  }
}

function validateCreateUser(values) {
  if (!values.username) {
    return {
      valid: false,
      message: "Username is required.",
      element: document.getElementById("create-user-username"),
    };
  }

  if (values.username.length > 50) {
    return {
      valid: false,
      message: "Username must be 50 characters or fewer.",
      element: document.getElementById("create-user-username"),
    };
  }

  if (!values.displayName) {
    return {
      valid: false,
      message: "Display Name is required.",
      element: document.getElementById("create-user-display-name"),
    };
  }

  if (values.displayName.length > 100) {
    return {
      valid: false,
      message: "Display Name must be 100 characters or fewer.",
      element: document.getElementById("create-user-display-name"),
    };
  }

  if (values.email) {
    if (!values.email.includes("@") || values.email.length > 254) {
      return {
        valid: false,
        message: "Email is invalid.",
        element: document.getElementById("create-user-email"),
      };
    }
  }

  if (!ALLOWED_CREATE_ROLES.includes(values.role)) {
    return {
      valid: false,
      message: "Please select ADMIN, OPERATOR, or VIEWER.",
      element: document.getElementById("create-user-role"),
    };
  }

  return { valid: true };
}

function setCreateUserSubmitting(modal, form, isSubmitting) {
  form.dataset.submitting = String(isSubmitting);
  const dialog = modal.querySelector('[role="dialog"]');
  if (isSubmitting && activeUserDialog()?.modal === modal) dialog.focus();
  const submitButton = document.getElementById("create-user-submit-button");
  const fields = form.querySelector("[data-create-user-fields]");

  form.querySelectorAll("input, select").forEach((control) => {
    control.disabled = isSubmitting;
  });
  if (fields) fields.disabled = isSubmitting;
  if (submitButton) {
    submitButton.disabled = isSubmitting;
    submitButton.textContent = isSubmitting ? "Creating User..." : "Create User";
  }
  modal
    .querySelectorAll("[data-create-user-close], [data-create-user-cancel]")
    .forEach((button) => {
      button.disabled = isSubmitting;
    });
  if (!isSubmitting && document.activeElement === dialog) submitButton?.focus();
}

function showCreateUserSuccess(modal, form, user, temporaryPassword) {
  const formView = document.getElementById("create-user-form-view");
  const successView = document.getElementById("create-user-success-view");
  const successUsername = document.getElementById("created-user-username");
  const successRole = document.getElementById("created-user-role");
  const temporaryPasswordOutput = document.getElementById(
    "created-user-temporary-password",
  );
  const successCloseButton = modal.querySelector(
    "[data-create-user-success-close]",
  );

  setCreateUserSubmitting(modal, form, false);
  if (successUsername) {
    successUsername.textContent = user.username || "—";
  }
  if (successRole) {
    successRole.textContent = formatRole(user.role);
  }
  if (temporaryPasswordOutput) {
    temporaryPasswordOutput.textContent = temporaryPassword;
  }
  if (formView) formView.hidden = true;
  if (successView) successView.hidden = false;
  successCloseButton?.focus();
}

function showCreateUserError(message) {
  const errorMessage = document.getElementById("create-user-error");
  if (!errorMessage) return;

  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function clearCreateUserError() {
  const errorMessage = document.getElementById("create-user-error");
  if (!errorMessage) return;

  errorMessage.textContent = "";
  errorMessage.hidden = true;
  document
    .querySelectorAll("#create-user-form input, #create-user-form select")
    .forEach((control) => control.removeAttribute("aria-invalid"));
}

async function loadUsersList(host) {
  if (!userManagementActive || pendingUserWrites.size > 0) return;
  const tableBody = document.getElementById("users-table-body");
  const countBadge = document.getElementById("users-count-badge");
  if (!tableBody) return;
  const generation = ++usersListGeneration;
  usersListController?.abort();
  const controller = new window.AbortController();
  usersListController = controller;
  const refreshButton = document.getElementById("refresh-users-button");
  if (refreshButton) refreshButton.disabled = true;

  try {
    const { response: res, data } = await window.aegironAuthRequest.requestJson(`http://${host}:3000/api/auth/users`, {
      method: "GET",
      credentials: "include",
      signal: controller.signal,
    });
    if (generation !== usersListGeneration || !userManagementActive
        || !userManagementResponseAllowed(res)) return;

    if (!res.ok) {
      const message = data?.error?.message;
      const detail = typeof message === "string" && message.trim()
        ? message
        : res.statusText || `Request failed (${res.status}).`;
      renderUsersTableMessage(tableBody, `Failed to load users: ${detail}`);
      return;
    }

    const users = data.users || [];

    if (countBadge) {
      countBadge.textContent = `${users.length} Users`;
    }

    if (users.length === 0) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="${USER_TABLE_COLUMN_COUNT}" class="user-table-empty">No users found in the system.</td>
        </tr>
      `;
      return;
    }

    tableBody.innerHTML = users.map((user) => {
      const displayName =
        user.displayName && user.displayName.trim()
          ? escapeHtml(user.displayName)
          : "-";
      const username = escapeHtml(user.username);
      const email =
        user.email && String(user.email).trim()
          ? escapeHtml(user.email)
          : "—";
      const role = escapeHtml(user.role || "user").toLowerCase();
      const createdAtFormatted = user.createdAt ? formatDate(user.createdAt) : "-";
      const mustChangeClass = user.mustChangePassword
        ? "status-flag-yes"
        : "status-flag-no";
      const mustChangeText = user.mustChangePassword ? "Yes (Required)" : "No";
      const isActive = user.isActive !== false;
      const statusText = isActive ? "ACTIVE" : "DISABLED";
      const statusClass = isActive
        ? "user-status-active"
        : "user-status-disabled";
      const isCurrentRoot = user.id === authenticatedRootUserId;
      const actionLabel = isActive ? "Disable" : "Enable";
      const writeBlocked = pendingUserWrites.has(user.id) || uncertainUserWrites.has(user.id);
      const actionDisabled = (isCurrentRoot && isActive) || writeBlocked;
      const actionTitle = actionDisabled
        ? "You cannot disable your own account."
        : `${actionLabel} ${user.username || "user"}`;
      const resetDisabled = isCurrentRoot || writeBlocked;
      const resetTitle = resetDisabled
        ? "You cannot reset your own password."
        : `Reset password for ${user.username || "user"}`;
      const deleteDisabled = isCurrentRoot || role === "root" || writeBlocked;
      const deleteTitle = isCurrentRoot || role === "root"
        ? "ROOT accounts cannot be deleted."
        : writeBlocked ? "The previous change must be reconciled before another action."
          : `Delete ${user.username || "user"}`;

      return `
        <tr>
          <td><strong>${username}</strong></td>
          <td>${displayName}</td>
          <td>${email}</td>
          <td><span class="role-badge role-badge-${role}">${role}</span></td>
          <td><span class="status-flag ${mustChangeClass}">${mustChangeText}</span></td>
          <td><span class="user-status ${statusClass}" data-user-status>${statusText}</span></td>
          <td>${createdAtFormatted}</td>
          <td>
            <div class="user-action-group">
              <button
                class="user-status-action"
                type="button"
                data-user-status-action
                data-user-id="${escapeHtml(user.id)}"
                data-user-active="${isActive}"
                title="${escapeHtml(actionTitle)}"
                ${actionDisabled ? "disabled" : ""}
              >
                ${actionLabel}
              </button>
              <button
                class="user-reset-action"
                type="button"
                data-user-reset-action
                data-user-id="${escapeHtml(user.id)}"
                title="${escapeHtml(resetTitle)}"
                ${resetDisabled ? "disabled" : ""}
              >
                Reset Password
              </button>
              <button
                class="user-delete-action"
                type="button"
                data-user-delete-action
                data-user-role="${role}"
                data-user-id="${escapeHtml(user.id)}"
                data-username="${username}"
                title="${escapeHtml(deleteTitle)}"
                ${deleteDisabled ? "disabled" : ""}
              >
                Delete
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  } catch (err) {
    if (generation !== usersListGeneration || err?.name === "AbortError") return;
    renderUsersTableMessage(tableBody, "The user list could not be loaded. Check the connection and select Refresh users.");
  } finally {
    if (generation === usersListGeneration && refreshButton) refreshButton.disabled = false;
  }
}

function renderUsersTableMessage(tableBody, message) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = USER_TABLE_COLUMN_COUNT;
  cell.className = "user-table-empty";
  cell.textContent = message;
  row.appendChild(cell);
  tableBody.replaceChildren(row);
}

function setupUserStatusActions(host) {
  const tableBody = document.getElementById("users-table-body");
  if (!tableBody || tableBody.dataset.statusActionsBound === "true") {
    return;
  }

  tableBody.dataset.statusActionsBound = "true";
  tableBody.addEventListener("click", (event) => {
    const resetButton = event.target.closest("[data-user-reset-action]");
    if (resetButton) {
      if (!resetButton.disabled) {
        handleResetPassword(host, resetButton);
      }
      return;
    }

    const button = event.target.closest("[data-user-status-action]");
    if (!button || button.disabled) {
      return;
    }

    const isActive = button.dataset.userActive === "true";
    if (isActive && button.dataset.confirming !== "true") {
      button.dataset.confirming = "true";
      button.dataset.originalLabel = button.textContent;
      button.textContent = "Confirm disable";
      return;
    }
    if (isActive) {
      button.dataset.confirming = "false";
    }
    updateUserStatus(host, button, !isActive);
  });
}

function setupUserDeleteActions(host) {
  const tableBody = document.getElementById("users-table-body");
  if (!tableBody || tableBody.dataset.deleteActionsBound === "true") {
    return;
  }

  tableBody.dataset.deleteActionsBound = "true";
  tableBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-user-delete-action]");
    if (!button || button.disabled) {
      return;
    }
    if (button.dataset.confirming !== "true") {
      button.dataset.confirming = "true";
      button.dataset.originalLabel = button.textContent;
      button.textContent = "Confirm delete";
      return;
    }
    deleteUser(host, button);
  });
}

function setupResetPasswordModal() {
  const modal = document.getElementById("reset-password-modal");
  if (!modal || modal.dataset.bound === "true") {
    return;
  }

  modal.dataset.bound = "true";
  const closeModal = () => {
    if (activeUserDialog()?.modal !== modal) return;
    closeUserDialog(modal);
    clearResetPasswordState(modal);
  };

  modal
    .querySelectorAll("[data-reset-password-close]")
    .forEach((button) => button.addEventListener("click", closeModal));
  modal
    .querySelector("[data-reset-password-dismiss]")
    ?.addEventListener("click", closeModal);
  modal
    .querySelector("#reset-password-copy-button")
    ?.addEventListener("click", copyResetPassword);
}

function clearResetPasswordState(modal) {
  credentialDialogGeneration++;
  const username = modal.querySelector("#reset-user-username");
  const temporaryPassword = modal.querySelector(
    "#reset-user-temporary-password",
  );
  const copyButton = modal.querySelector("#reset-password-copy-button");
  const copyFeedback = modal.querySelector("#reset-password-copy-feedback");

  if (username) username.textContent = "—";
  if (temporaryPassword) temporaryPassword.textContent = "";
  if (copyButton) {
    copyButton.disabled = false;
    copyButton.textContent = "Copy";
  }
  if (copyFeedback) copyFeedback.textContent = "";
}

function showResetPasswordSuccess(user, temporaryPassword, trigger) {
  const modal = document.getElementById("reset-password-modal");
  if (!modal) return;

  const username = modal.querySelector("#reset-user-username");
  const temporaryPasswordOutput = modal.querySelector(
    "#reset-user-temporary-password",
  );

  clearResetPasswordState(modal);
  if (username) username.textContent = user.username || "—";
  if (temporaryPasswordOutput) {
    temporaryPasswordOutput.textContent = temporaryPassword;
  }
  const closeButton = modal.querySelector("[data-reset-password-close]");
  openUserDialog(modal, trigger, closeButton, () => closeButton?.click());
}

async function copyResetPassword() {
  const temporaryPasswordOutput = document.getElementById(
    "reset-user-temporary-password",
  );
  let temporaryPassword = temporaryPasswordOutput?.textContent;
  const epoch = userManagementEpoch;
  const dialogGeneration = credentialDialogGeneration;
  const copyFeedback = document.getElementById("reset-password-copy-feedback");

  if (!temporaryPassword || !temporaryPasswordOutput) return;

  let copied = false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      const copying = navigator.clipboard.writeText(temporaryPassword);
      temporaryPassword = "";
      await copying;
      copied = true;
    } catch (_error) {
      copied = false;
    }
  }

  temporaryPassword = "";
  if (!isCurrentUserManagement(epoch) || dialogGeneration !== credentialDialogGeneration) return;

  if (!copied) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(temporaryPasswordOutput);
    selection?.removeAllRanges();
    selection?.addRange(range);
    try {
      copied = document.execCommand("copy");
    } catch (_error) {
      copied = false;
    }
    selection?.removeAllRanges();
  }

  if (copyFeedback) {
    copyFeedback.textContent = copied
      ? "Copied."
      : "Copy is unavailable in this browser.";
  }
}

async function handleResetPassword(host, button) {
  const userId = button.dataset.userId;
  if (!userManagementActive) return;
  const epoch = userManagementEpoch;
  const controller = new window.AbortController();
  if (pendingUserWrites.has(userId) || uncertainUserWrites.has(userId)) return;
  if (
    !window.confirm("Are you sure you want to reset this user's password?")
  ) {
    return;
  }

  const row = button.closest("tr");
  userManagementControllers.add(controller);
  beginUserWrite(userId);
  let resetCompleted = false;

  row?.querySelectorAll("button").forEach((actionButton) => {
    actionButton.disabled = true;
  });
  button.textContent = "Resetting...";
  row?.setAttribute("aria-busy", "true");

  let result;
  try {
    result = await window.aegironAuthRequest.requestJson(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}/reset-password`,
      {
        method: "POST",
        credentials: "include",
        signal: controller.signal,
      },
    );
    const { response, data } = result;
    if (!isCurrentUserManagement(epoch)) return;
    if (response.status === 401 || response.status === 403) pendingUserWrites.delete(userId);
    if (!userManagementResponseAllowed(response, window.aegironAuthRequest.errorMessage(data, "This action is not permitted."))) return;
    if (response.status >= 500) throw Object.assign(new Error("Unconfirmed reset"), { outcomeUnknown: true });

    if (!response.ok) {
      showUserManagementFeedback(
        window.aegironAuthRequest.errorMessage(data, "Password reset could not be completed."),
        "error",
      );
      return;
    }

    if (
      !data.user ||
      data.user.mustChangePassword !== true ||
      typeof data.temporaryPassword !== "string" ||
      data.temporaryPassword.length === 0
    ) {
      throw Object.assign(new Error("Incomplete reset result"), { outcomeUnknown: true });
    }

    showResetPasswordSuccess(data.user, data.temporaryPassword, button);
    showUserManagementFeedback(
      data.message || "Password reset successfully.",
      "success",
    );
    resetCompleted = true;
  } catch (error) {
    if (!isCurrentUserManagement(epoch)) return;
    if (error?.outcomeUnknown) uncertainUserWrites.add(userId);
    showUserManagementFeedback(
      error?.outcomeUnknown
        ? "Password reset could not be confirmed. Do not repeat it: the generated password may have been lost with the response. Refresh users and reconcile this account before reloading for a deliberate new change."
        : "Cannot connect to the server. Check the connection and refresh users.",
      "error",
    );
  } finally {
    if (result?.data) delete result.data.temporaryPassword;
    result = undefined;
    userManagementControllers.delete(controller);
    if (!isCurrentUserManagement(epoch)) return;
    finishUserWrite(userId);
    row?.removeAttribute("aria-busy");
    restoreUserActionButtons(row);
    if (resetCompleted) {
      button.textContent = "Reset Password";
    }
    // A read-only refresh can replace this row while its write is pending.
    if (row?.isConnected === false) await loadUsersList(host);
  }
}

function restoreUserActionButtons(row) {
  if (!row) return;

  const statusButton = row.querySelector("[data-user-status-action]");
  const resetButton = row.querySelector("[data-user-reset-action]");
  const deleteButton = row.querySelector("[data-user-delete-action]");
  const userId = resetButton?.dataset.userId || statusButton?.dataset.userId || deleteButton?.dataset.userId;
  const writeBlocked = pendingUserWrites.has(userId) || uncertainUserWrites.has(userId);
  if (statusButton) {
    statusButton.disabled =
      writeBlocked || (statusButton.dataset.userActive === "true" &&
      statusButton.dataset.userId === authenticatedRootUserId);
    if (statusButton.dataset.confirming === "true") {
      statusButton.textContent = statusButton.dataset.originalLabel || "Disable";
      statusButton.dataset.confirming = "false";
    }
  }
  if (resetButton) {
    resetButton.disabled = writeBlocked || resetButton.dataset.userId === authenticatedRootUserId;
    resetButton.textContent = uncertainUserWrites.has(userId) ? "Result Unconfirmed" : "Reset Password";
  }
  if (deleteButton) {
    deleteButton.disabled = writeBlocked || deleteButton.dataset.userId === authenticatedRootUserId || deleteButton.dataset.userRole === "root";
    deleteButton.textContent = uncertainUserWrites.has(userId) ? "Result Unconfirmed" : deleteButton.dataset.originalLabel || "Delete";
    deleteButton.dataset.confirming = "false";
  }
}

async function deleteUser(host, button) {
  const row = button.closest("tr");
  const userId = button.dataset.userId;
  if (!userManagementActive || userId === authenticatedRootUserId
      || button.dataset.userRole === "root"
      || pendingUserWrites.has(userId) || uncertainUserWrites.has(userId)) return;
  const epoch = userManagementEpoch;
  const controller = new window.AbortController();
  userManagementControllers.add(controller);
  beginUserWrite(userId);
  row?.querySelectorAll("button").forEach((action) => { action.disabled = true; });
  button.textContent = "Deleting...";
  row?.setAttribute("aria-busy", "true");
  let deleted = false;
  try {
    const { response, data } = await window.aegironAuthRequest.requestJson(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}`,
      { method: "DELETE", credentials: "include", signal: controller.signal },
    );
    if (!isCurrentUserManagement(epoch)) return;
    if (response.status === 401 || response.status === 403) pendingUserWrites.delete(userId);
    if (!userManagementResponseAllowed(response, window.aegironAuthRequest.errorMessage(data, "This action is not permitted."))) return;
    if (response.status >= 500) throw Object.assign(new Error("Unconfirmed deletion"), { outcomeUnknown: true });
    if (!response.ok) {
      showUserManagementFeedback(window.aegironAuthRequest.errorMessage(data, "User could not be deleted."), "error");
      return;
    }
    if (typeof data.message !== "string" || !data.message.trim()) {
      throw Object.assign(new Error("Incomplete deletion result"), { outcomeUnknown: true });
    }
    deleted = true;
    row?.remove();
    showUserManagementFeedback("User deleted. Historical records are retained according to the retention policy.", "success");
  } catch (error) {
    if (!isCurrentUserManagement(epoch)) return;
    if (error?.outcomeUnknown) uncertainUserWrites.add(userId);
    showUserManagementFeedback(error?.outcomeUnknown
      ? "Deletion could not be confirmed. Do not repeat it. Refresh users to reconcile this account before a deliberate new change."
      : "Cannot connect to the server. Check the connection and refresh users.", "error");
  } finally {
    userManagementControllers.delete(controller);
    if (!isCurrentUserManagement(epoch)) return;
    finishUserWrite(userId);
    row?.removeAttribute("aria-busy");
    restoreUserActionButtons(row);
    if (deleted || row?.isConnected === false) await loadUsersList(host);
  }
}

async function updateUserStatus(host, button, requestedIsActive) {
  const row = button.closest("tr");
  const userId = button.dataset.userId;
  if (!userManagementActive) return;
  const epoch = userManagementEpoch;
  const controller = new window.AbortController();
  if (pendingUserWrites.has(userId) || uncertainUserWrites.has(userId)) return;
  userManagementControllers.add(controller);
  beginUserWrite(userId);
  const originalIsActive = button.dataset.userActive === "true";
  let statusUpdated = false;

  button.disabled = true;
  button.textContent = requestedIsActive ? "Enabling..." : "Disabling...";
  row?.setAttribute("aria-busy", "true");

  let result;
  try {
    result = await window.aegironAuthRequest.requestJson(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ isActive: requestedIsActive }),
      },
    );
    const { response, data } = result;
    if (!isCurrentUserManagement(epoch)) return;
    if (response.status === 401 || response.status === 403) pendingUserWrites.delete(userId);
    if (!userManagementResponseAllowed(response, window.aegironAuthRequest.errorMessage(data, "This action is not permitted."))) return;
    if (response.status >= 500) throw Object.assign(new Error("Unconfirmed status change"), { outcomeUnknown: true });

    if (!response.ok) {
      showUserManagementFeedback(
        window.aegironAuthRequest.errorMessage(data, "User status could not be updated."),
        "error",
      );
      return;
    }

    if (typeof data?.user?.isActive !== "boolean") {
      throw Object.assign(new Error("Incomplete status result"), { outcomeUnknown: true });
    }

    applyUserStatusToRow(row, button, data.user.isActive);
    showUserManagementFeedback(
      data.message ||
        (data.user.isActive
          ? "User enabled successfully."
          : "User disabled successfully."),
      "success",
    );
    statusUpdated = true;
  } catch (error) {
    if (!isCurrentUserManagement(epoch)) return;
    if (error?.outcomeUnknown) uncertainUserWrites.add(userId);
    showUserManagementFeedback(
      error?.outcomeUnknown
        ? "The account change could not be confirmed. Refresh users to verify the current status before reloading for a deliberate new change."
        : "Cannot connect to the server. Check the connection and refresh users.",
      "error",
    );
  } finally {
    if (result?.data) delete result.data.temporaryPassword;
    result = undefined;
    userManagementControllers.delete(controller);
    if (!isCurrentUserManagement(epoch)) return;
    finishUserWrite(userId);
    row?.removeAttribute("aria-busy");
    if (!statusUpdated) {
      button.disabled = uncertainUserWrites.has(userId);
      button.dataset.userActive = String(originalIsActive);
      button.textContent = originalIsActive ? "Disable" : "Enable";
    }
    restoreUserActionButtons(row);
    if (row?.isConnected === false) await loadUsersList(host);
  }
}

function applyUserStatusToRow(row, button, isActive) {
  if (!row) return;

  const status = row.querySelector("[data-user-status]");
  if (status) {
    status.textContent = isActive ? "ACTIVE" : "DISABLED";
    status.classList.toggle("user-status-active", isActive);
    status.classList.toggle("user-status-disabled", !isActive);
  }

  button.dataset.userActive = String(isActive);
  button.textContent = isActive ? "Disable" : "Enable";
  button.title =
    isActive && button.dataset.userId === authenticatedRootUserId
      ? "You cannot disable your own account."
      : `${isActive ? "Disable" : "Enable"} user`;
  button.disabled = isActive && button.dataset.userId === authenticatedRootUserId;
}

function showUserManagementFeedback(message, type) {
  const feedback = document.getElementById("user-management-feedback");
  if (!feedback) return;

  feedback.textContent = message;
  feedback.hidden = false;
  feedback.classList.toggle("is-error", type === "error");
  feedback.classList.toggle("is-success", type === "success");
}

function formatRole(role) {
  const normalizedRole = String(role || "").toLowerCase();
  if (!normalizedRole) return "—";
  return normalizedRole.charAt(0).toUpperCase() + normalizedRole.slice(1);
}

function formatDate(isoString) {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return String(isoString);
    return date.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch (_error) {
    return String(isoString);
  }
}

function escapeHtml(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
