(() => {
  const form = document.getElementById("reset-password-form");
  const newPasswordInput = document.getElementById("new-password");
  const confirmPasswordInput = document.getElementById("confirm-password");
  const submitButton = document.getElementById("reset-password-submit");
  const submitLabel = document.getElementById("reset-password-submit-label");
  const loadingLabel = document.getElementById("reset-password-loading");
  const errorMessage = document.getElementById("reset-password-error");
  const successMessage = document.getElementById("reset-password-success");
  const host = window.location.hostname || "127.0.0.1";
  const token = new URLSearchParams(window.location.search).get("token") || "";
  let active = true;
  let epoch = 0;
  let pending = false;
  let unconfirmed = false;
  let completed = false;
  let controller;
  let redirectTimer;

  function clearFeedback() {
    for (const message of [errorMessage, successMessage]) {
      message.textContent = "";
      message.hidden = true;
    }
  }
  function clearPasswords() {
    newPasswordInput.value = "";
    confirmPasswordInput.value = "";
  }
  function setLoading(loading) {
    submitButton.disabled = loading || unconfirmed || completed || !token;
    submitButton.setAttribute("aria-busy", String(loading));
    submitLabel.hidden = loading;
    loadingLabel.hidden = !loading;
  }
  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }
  if (!token) showError("This reset link is missing or invalid. Request a new one.");
  setLoading(false);

  window.addEventListener("pagehide", () => {
    active = false;
    epoch++;
    if (pending) unconfirmed = true;
    controller?.abort();
    pending = false;
    window.clearTimeout(redirectTimer);
    clearPasswords();
    clearFeedback();
    setLoading(false);
  });
  window.addEventListener("pageshow", () => {
    active = true;
    if (unconfirmed) showError("The previous reset could not be confirmed. Try signing in or request a new link.");
    setLoading(false);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!active || pending || unconfirmed || completed) return;
    clearFeedback();
    if (!token) {
      showError("This reset link is missing or invalid. Request a new one.");
      return;
    }
    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmPasswordInput.value;
    if (newPassword.length < 10 || newPassword.length > 128) {
      showError("The new password must be between 10 and 128 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      showError("The new password and confirmation do not match.");
      return;
    }
    pending = true;
    controller = new window.AbortController();
    const requestEpoch = epoch;
    setLoading(true);
    try {
      const { response, data } = await window.aegironAuthRequest.requestJson(
        `http://${host}:3000/api/auth/reset-password`, {
          method: "POST", credentials: "omit", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, newPassword, confirmPassword }),
        },
      );
      if (!active || requestEpoch !== epoch) return;
      if (response.status >= 500) throw Object.assign(new Error("Unconfirmed reset"), { outcomeUnknown: true });
      if (!response.ok) {
        showError(window.aegironAuthRequest.errorMessage(data, "The password could not be reset. Request a new link."));
        return;
      }
      if (typeof data.message !== "string" || !data.message.trim()
          || typeof data.user?.id !== "string" || !data.user.id.trim()) {
        throw Object.assign(new Error("Incomplete reset response"), { outcomeUnknown: true });
      }
      completed = true;
      clearPasswords();
      successMessage.textContent = data.message;
      successMessage.hidden = false;
      redirectTimer = window.setTimeout(() => {
        if (active && requestEpoch === epoch) window.location.replace("index.html");
      }, 900);
    } catch (error) {
      if (!active || requestEpoch !== epoch) return;
      unconfirmed = error?.outcomeUnknown === true;
      clearPasswords();
      showError(unconfirmed
        ? "The reset could not be confirmed. Try signing in or request a new link before another reset."
        : "The reset could not be sent. Check your connection.");
    } finally {
      if (active && requestEpoch === epoch) {
        pending = false;
        controller = undefined;
        setLoading(false);
      }
    }
  });
})();
