(() => {
  const form = document.getElementById("forgot-password-form");
  const emailInput = document.getElementById("account-email");
  const submitButton = document.getElementById("forgot-password-submit");
  const submitLabel = document.getElementById("forgot-password-submit-label");
  const loadingLabel = document.getElementById("forgot-password-loading");
  const errorMessage = document.getElementById("forgot-password-error");
  const successMessage = document.getElementById("forgot-password-success");
  const host = window.location.hostname || "127.0.0.1";
  let active = true;
  let epoch = 0;
  let pending = false;
  let unconfirmed = false;
  let controller;

  function clearFeedback() {
    for (const message of [errorMessage, successMessage]) {
      message.textContent = "";
      message.hidden = true;
    }
  }
  function setLoading(loading) {
    submitButton.disabled = loading || unconfirmed;
    submitButton.setAttribute("aria-busy", String(loading));
    submitLabel.hidden = loading;
    loadingLabel.hidden = !loading;
  }
  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  window.addEventListener("pagehide", () => {
    active = false;
    epoch++;
    if (pending) unconfirmed = true;
    controller?.abort();
    pending = false;
    emailInput.value = "";
    clearFeedback();
    setLoading(false);
  });
  window.addEventListener("pageshow", () => {
    active = true;
    if (unconfirmed) showError("The previous request could not be confirmed. Check your inbox before requesting another link.");
    setLoading(false);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!active || pending || unconfirmed) return;
    clearFeedback();
    const email = emailInput.value.trim();
    if (!email || !email.includes("@") || email.length > 254) {
      showError("Please enter a valid account email.");
      return;
    }
    pending = true;
    controller = new window.AbortController();
    const requestEpoch = epoch;
    setLoading(true);
    try {
      const { response, data } = await window.aegironAuthRequest.requestJson(
        `http://${host}:3000/api/auth/forgot-password`, {
          method: "POST", credentials: "omit", signal: controller.signal,
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
        },
      );
      if (!active || requestEpoch !== epoch) return;
      if (response.status >= 500) throw Object.assign(new Error("Unconfirmed request"), { outcomeUnknown: true });
      if (!response.ok) {
        showError(window.aegironAuthRequest.errorMessage(data, "The reset request could not be processed."));
        return;
      }
      if (typeof data.message !== "string" || !data.message.trim()) {
        throw Object.assign(new Error("Incomplete reset response"), { outcomeUnknown: true });
      }
      successMessage.textContent = data.message;
      successMessage.hidden = false;
      emailInput.value = "";
    } catch (error) {
      if (!active || requestEpoch !== epoch) return;
      unconfirmed = error?.outcomeUnknown === true;
      showError(unconfirmed
        ? "The request could not be confirmed. Check your inbox before deliberately requesting a new link."
        : "The request could not be sent. Check your connection.");
    } finally {
      if (active && requestEpoch === epoch) {
        pending = false;
        controller = undefined;
        setLoading(false);
      }
    }
  });
})();
