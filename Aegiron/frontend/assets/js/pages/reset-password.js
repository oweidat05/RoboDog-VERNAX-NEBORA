(() => {
  const form = document.getElementById("reset-password-form");
  const newPasswordInput = document.getElementById("new-password");
  const confirmPasswordInput = document.getElementById("confirm-password");
  const submitButton = document.getElementById("reset-password-submit");
  const submitLabel = document.getElementById("reset-password-submit-label");
  const loadingLabel = document.getElementById("reset-password-loading");
  const errorMessage = document.getElementById("reset-password-error");
  const successMessage = document.getElementById("reset-password-success");
  const apiHost = window.location.hostname || "127.0.0.1";

  const token = new URLSearchParams(window.location.search).get("token") || "";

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

  if (!token) {
    showError("This reset link is missing or invalid. Request a new one.");
    form.querySelectorAll("input, button").forEach((el) => {
      el.disabled = true;
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    errorMessage.hidden = true;
    successMessage.hidden = true;

    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    if (!token) {
      showError("This reset link is missing or invalid. Request a new one.");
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
    try {
      const response = await fetch(apiUrl("/api/auth/reset-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        showError(
          data?.error?.message ||
            "The password could not be reset. Request a new link.",
        );
        return;
      }

      showSuccess(
        data.message ||
          "Password reset successfully. Redirecting to login...",
      );
      form.querySelectorAll("input, button").forEach((el) => {
        el.disabled = true;
      });
      window.setTimeout(() => {
        window.location.replace("index.html");
      }, 900);
    } catch (_error) {
      showError("Cannot connect to server (port 3000). Please try again.");
    } finally {
      if (successMessage.hidden) {
        setLoading(false);
      }
    }
  }

  form.addEventListener("submit", handleSubmit);
})();
