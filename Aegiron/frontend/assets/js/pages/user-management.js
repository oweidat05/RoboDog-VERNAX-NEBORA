const ALLOWED_CREATE_ROLES = Object.freeze([
  "ADMIN",
  "OPERATOR",
  "VIEWER",
]);
const USER_TABLE_COLUMN_COUNT = 8;
let authenticatedRootUserId = "";

document.addEventListener("DOMContentLoaded", async () => {
  const host = window.location.hostname || "127.0.0.1";

  try {
    const pageAccess = window.AegironPageAccess;
    if (!pageAccess?.ready) {
      window.location.replace("index.html");
      return;
    }

    const accessResult = await pageAccess.ready;
    if (!accessResult.allowed || !accessResult.user) {
      return;
    }

    authenticatedRootUserId = accessResult.user.id || "";
    setupCreateUserModal(host);
    setupResetPasswordModal();
    setupUserStatusActions(host);
    setupUserDeleteActions(host);
    await loadUsersList(host);
  } catch (_error) {
    window.location.replace("index.html");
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

    const previouslyFocusedElement = modal._previouslyFocusedElement;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    clearCreateUserState(modal, form);

    if (
      previouslyFocusedElement &&
      typeof previouslyFocusedElement.focus === "function"
    ) {
      previouslyFocusedElement.focus();
    }
    modal._previouslyFocusedElement = null;
  };

  const openModal = () => {
    modal._previouslyFocusedElement = document.activeElement;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    clearCreateUserState(modal, form);

    const usernameInput = document.getElementById("create-user-username");
    usernameInput?.focus();
  };

  openButton.addEventListener("click", openModal);
  closeButton?.addEventListener("click", closeModal);
  cancelButton?.addEventListener("click", closeModal);
  successCloseButton?.addEventListener("click", closeModal);
  backdrop?.addEventListener("click", closeModal);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) {
      closeModal();
    }
  });

  form.addEventListener("submit", (event) => {
    handleCreateUserSubmit(event, host, modal, form);
  });
}

function clearCreateUserState(modal, form) {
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

  clearCreateUserError();
  setCreateUserSubmitting(modal, form, true);

  try {
    const response = await fetch(`http://${host}:3000/api/auth/users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        username: values.username,
        displayName: values.displayName,
        email: values.email || undefined,
        role: values.role,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showCreateUserError(
        data?.error?.message ||
          "User could not be created. Please review the details and try again.",
      );
      setCreateUserSubmitting(modal, form, false);
      return;
    }

    if (
      !data.user ||
      typeof data.temporaryPassword !== "string" ||
      data.temporaryPassword.length === 0
    ) {
      showCreateUserError("The server returned an incomplete user creation result.");
      setCreateUserSubmitting(modal, form, false);
      return;
    }

    await loadUsersList(host);
    showCreateUserSuccess(modal, form, data.user, data.temporaryPassword);
  } catch (_error) {
    showCreateUserError(
      "Cannot connect to the server. Please try again when the backend is available.",
    );
    setCreateUserSubmitting(modal, form, false);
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
  const tableBody = document.getElementById("users-table-body");
  const countBadge = document.getElementById("users-count-badge");
  if (!tableBody) return;

  try {
    const res = await fetch(`http://${host}:3000/api/auth/users`, {
      method: "GET",
      credentials: "include",
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      tableBody.innerHTML = `
        <tr>
          <td colspan="${USER_TABLE_COLUMN_COUNT}" class="user-table-empty">
            Failed to load users: ${errData.error?.message || res.statusText}
          </td>
        </tr>
      `;
      return;
    }

    const data = await res.json();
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
      const actionDisabled = isCurrentRoot && isActive;
      const actionTitle = actionDisabled
        ? "You cannot disable your own account."
        : `${actionLabel} ${user.username || "user"}`;
      const resetDisabled = isCurrentRoot;
      const resetTitle = resetDisabled
        ? "You cannot reset your own password."
        : `Reset password for ${user.username || "user"}`;
      const deleteDisabled = isCurrentRoot || role === "root";
      const deleteTitle = deleteDisabled
        ? "ROOT accounts cannot be deleted."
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
    console.error("Error loading users list:", err);
    tableBody.innerHTML = `
      <tr>
        <td colspan="${USER_TABLE_COLUMN_COUNT}" class="user-table-empty">
          Network or server error while fetching users list.
        </td>
      </tr>
    `;
  }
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
    const previouslyFocusedElement = modal._previouslyFocusedElement;
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    clearResetPasswordState(modal);

    if (
      previouslyFocusedElement &&
      typeof previouslyFocusedElement.focus === "function"
    ) {
      previouslyFocusedElement.focus();
    }
    modal._previouslyFocusedElement = null;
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

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) {
      closeModal();
    }
  });
}

function clearResetPasswordState(modal) {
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

function showResetPasswordSuccess(user, temporaryPassword) {
  const modal = document.getElementById("reset-password-modal");
  if (!modal) return;

  const username = modal.querySelector("#reset-user-username");
  const temporaryPasswordOutput = modal.querySelector(
    "#reset-user-temporary-password",
  );

  modal._previouslyFocusedElement = document.activeElement;
  clearResetPasswordState(modal);
  if (username) username.textContent = user.username || "—";
  if (temporaryPasswordOutput) {
    temporaryPasswordOutput.textContent = temporaryPassword;
  }
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  modal.querySelector("[data-reset-password-close]")?.focus();
}

async function copyResetPassword() {
  const temporaryPasswordOutput = document.getElementById(
    "reset-user-temporary-password",
  );
  const temporaryPassword = temporaryPasswordOutput?.textContent;
  const copyFeedback = document.getElementById("reset-password-copy-feedback");

  if (!temporaryPassword || !temporaryPasswordOutput) return;

  let copied = false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      copied = true;
    } catch (_error) {
      copied = false;
    }
  }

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
  if (
    !window.confirm("Are you sure you want to reset this user's password?")
  ) {
    return;
  }

  const row = button.closest("tr");
  const userId = button.dataset.userId;
  let resetCompleted = false;

  row?.querySelectorAll("button").forEach((actionButton) => {
    actionButton.disabled = true;
  });
  button.textContent = "Resetting...";
  row?.setAttribute("aria-busy", "true");

  try {
    const response = await fetch(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}/reset-password`,
      {
        method: "POST",
        credentials: "include",
      },
    );
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showUserManagementFeedback(
        data?.error?.message || "Password reset could not be completed.",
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
      showUserManagementFeedback(
        "The server returned an incomplete password reset result.",
        "error",
      );
      return;
    }

    showResetPasswordSuccess(data.user, data.temporaryPassword);
    showUserManagementFeedback(
      data.message || "Password reset successfully.",
      "success",
    );
    resetCompleted = true;
  } catch (_error) {
    showUserManagementFeedback(
      "Cannot connect to the server. Please try again when the backend is available.",
      "error",
    );
  } finally {
    row?.removeAttribute("aria-busy");
    restoreUserActionButtons(row);
    if (resetCompleted) {
      button.textContent = "Reset Password";
    }
  }
}

function restoreUserActionButtons(row) {
  if (!row) return;

  const statusButton = row.querySelector("[data-user-status-action]");
  const resetButton = row.querySelector("[data-user-reset-action]");
  const deleteButton = row.querySelector("[data-user-delete-action]");
  if (statusButton) {
    statusButton.disabled =
      statusButton.dataset.userActive === "true" &&
      statusButton.dataset.userId === authenticatedRootUserId;
    if (statusButton.dataset.confirming === "true") {
      statusButton.textContent =
        statusButton.dataset.originalLabel || "Disable";
      statusButton.dataset.confirming = "false";
    }
  }
  if (resetButton) {
    resetButton.disabled = resetButton.dataset.userId === authenticatedRootUserId;
    resetButton.textContent = "Reset Password";
  }
  if (deleteButton) {
    deleteButton.disabled = deleteButton.dataset.userId === authenticatedRootUserId;
    deleteButton.textContent = deleteButton.dataset.originalLabel || "Delete";
    deleteButton.dataset.confirming = "false";
  }
}

async function deleteUser(host, button) {
  const row = button.closest("tr");
  const userId = button.dataset.userId;
  button.disabled = true;
  button.textContent = "Deleting...";
  row?.setAttribute("aria-busy", "true");

  try {
    const response = await fetch(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
        credentials: "include",
      },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showUserManagementFeedback(
        data?.error?.message || "User could not be deleted.",
        "error",
      );
      restoreUserActionButtons(row);
      return;
    }
    row?.remove();
    showUserManagementFeedback(
      data.message || "User deleted. Residual history is purged after 3 days.",
      "success",
    );
    await loadUsersList(host);
  } catch (_error) {
    showUserManagementFeedback(
      "Cannot connect to the server. Please try again when the backend is available.",
      "error",
    );
    restoreUserActionButtons(row);
  } finally {
    row?.removeAttribute("aria-busy");
  }
}

async function updateUserStatus(host, button, requestedIsActive) {
  const row = button.closest("tr");
  const userId = button.dataset.userId;
  const originalIsActive = button.dataset.userActive === "true";
  let statusUpdated = false;

  button.disabled = true;
  button.textContent = requestedIsActive ? "Enabling..." : "Disabling...";
  row?.setAttribute("aria-busy", "true");

  try {
    const response = await fetch(
      `http://${host}:3000/api/auth/users/${encodeURIComponent(userId)}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ isActive: requestedIsActive }),
      },
    );
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showUserManagementFeedback(
        data?.error?.message || "User status could not be updated.",
        "error",
      );
      return;
    }

    if (typeof data?.user?.isActive !== "boolean") {
      showUserManagementFeedback(
        "The server returned an incomplete status update.",
        "error",
      );
      return;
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
  } catch (_error) {
    showUserManagementFeedback(
      "Cannot connect to the server. Please try again when the backend is available.",
      "error",
    );
  } finally {
    row?.removeAttribute("aria-busy");
    if (!statusUpdated) {
      button.disabled = false;
      button.dataset.userActive = String(originalIsActive);
      button.textContent = originalIsActive ? "Disable" : "Enable";
    }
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
