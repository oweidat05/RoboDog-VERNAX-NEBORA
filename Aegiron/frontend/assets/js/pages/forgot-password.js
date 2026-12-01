(() => {
  const form = document.getElementById("forgot-password-form");
  const emailInput = document.getElementById("account-email");
  const submitButton = document.getElementById("forgot-password-submit");
  const submitLabel = document.getElementById("forgot-password-submit-label");
  const loadingLabel = document.getElementById("forgot-password-loading");
  const errorMessage = document.getElementById("forgot-password-error");
  const successMessage = document.getElementById("forgot-password-success");
  const apiHost = window.location.hostname || "127.0.0.1";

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

  async function handleSubmit(event) {
    event.preventDefault();
    errorMessage.hidden = true;
    successMessage.hidden = true;

    const email = emailInput.value.trim();
    if (!email || !email.includes("@")) {
      showError("Please enter a valid account email.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(apiUrl("/api/auth/forgot-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        showError(
          data?.error?.message ||
            "The reset request could not be processed. Please try again.",
        );
        return;
      }

      showSuccess(
        data.message ||
          "If an account with that email exists, a password reset link has been sent.",
      );
      emailInput.value = "";
    } catch (_error) {
      showError("Cannot connect to server (port 3000). Please try again.");
    } finally {
      setLoading(false);
    }
  }

  form.addEventListener("submit", handleSubmit);

  async function runLabWalkthrough() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("walk") !== "1") {
      return;
    }
    emailInput.value = "admin@aegiron.local";
    showSuccess("Lab walkthrough: requesting a real SMTP reset for admin@aegiron.local");
    await new Promise((resolve) => window.setTimeout(resolve, 1400));
    form.requestSubmit();
  }

  void runLabWalkthrough();
})();
