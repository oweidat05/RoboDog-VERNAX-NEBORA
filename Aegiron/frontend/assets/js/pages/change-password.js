(() => {
  const changePasswordForm = document.getElementById("change-password-form");
  const currentPasswordInput = document.getElementById("current-password");
  const newPasswordInput = document.getElementById("new-password");
  const confirmPasswordInput = document.getElementById("confirm-password");
  const submitButton = document.getElementById("change-password-submit");
  const submitLabel = document.getElementById("change-password-submit-label");
  const loadingLabel = document.getElementById("change-password-loading");
  const errorMessage = document.getElementById("change-password-error");
  const successMessage = document.getElementById("change-password-success");
  const apiHost = window.location.hostname || "127.0.0.1";
  let submitting = false;
  let outcomeUnknown = false;

function apiUrl(path) {
  return `http://${apiHost}:3000${path}`;
}

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  successMessage.hidden = true;
}

function showSuccess(message) {
  successMessage.textContent = message;
  successMessage.hidden = false;
  errorMessage.hidden = true;
}

function setLoading(isLoading) {
  submitButton.disabled = isLoading;
  submitButton.setAttribute("aria-busy", String(isLoading));
  submitLabel.hidden = isLoading;
  loadingLabel.hidden = !isLoading;
}

function setFormDisabled(isDisabled) {
  currentPasswordInput.disabled = isDisabled;
  newPasswordInput.disabled = isDisabled;
  confirmPasswordInput.disabled = isDisabled;
  submitButton.disabled = isDisabled;
}

function clearMessages() {
  errorMessage.textContent = "";
  errorMessage.hidden = true;
  successMessage.textContent = "";
  successMessage.hidden = true;
}

async function confirmPasswordChangeCompleted() {
  const { response, data } = await window.aegironAuthRequest.requestJson(apiUrl("/api/auth/me"), {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });

  return response.ok && data.user?.mustChangePassword === false;
}

async function handleChangePasswordSubmit(event) {
  event.preventDefault();
  if (submitting || outcomeUnknown) return;
  clearMessages();

  const currentPassword = currentPasswordInput.value;
  const newPassword = newPasswordInput.value;
  const confirmPassword = confirmPasswordInput.value;

  if (!currentPassword || !newPassword || !confirmPassword) {
    showError("Please complete all password fields.");
    return;
  }

  if (newPassword.length < 10 || newPassword.length > 128) {
    showError("The new password must be between 10 and 128 characters.");
    return;
  }

  if (newPassword !== confirmPassword) {
    showError("The new password and confirmation do not match.");
    return;
  }

  setLoading(true);
  submitting = true;
  let changeConfirmed = false;

  try {
    const { response, data } = await window.aegironAuthRequest.requestJson(apiUrl("/api/auth/change-password"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({
        currentPassword,
        newPassword,
        confirmPassword,
      }),
    });
    if (response.status >= 500) throw Object.assign(new Error("Unconfirmed password change"), { outcomeUnknown: true });

    if (!response.ok) {
      showError(
        window.aegironAuthRequest.errorMessage(data,
          "The password could not be changed. Please try again."),
      );
      return;
    }

    if (data.user?.mustChangePassword !== false) {
      throw Object.assign(new Error("Incomplete password change result"), { outcomeUnknown: true });
    }
    changeConfirmed = true;

    if (!(await confirmPasswordChangeCompleted())) {
      outcomeUnknown = true;
      showError("The change was accepted, but this session could not be confirmed. Return to sign in before another change.");
      return;
    }

    setFormDisabled(true);
    showSuccess("Password changed successfully. Redirecting to the dashboard...");
    window.setTimeout(() => {
      window.location.replace("dashboard.html");
    }, 700);
  } catch (error) {
    outcomeUnknown = changeConfirmed || error?.outcomeUnknown === true;
    showError(outcomeUnknown
      ? "The password change could not be confirmed. Do not submit it again. Return to sign in to verify the account."
      : "Cannot connect to server (port 3000). Please try again.");
  } finally {
    submitting = false;
    setLoading(false);
    if (outcomeUnknown || !successMessage.hidden) setFormDisabled(true);
  }
}

  changePasswordForm.addEventListener("submit", handleChangePasswordSubmit);
})();
