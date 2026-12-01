const identityInput = document.getElementById("operator-username");
const passwordInput = document.getElementById("operator-password");
const passwordToggle = document.querySelector(".password-toggle");
const passwordToggleIcon = document.querySelector(".password-toggle-icon");
const loginForm = document.getElementById("operator-login-form");
const loginButton = loginForm.querySelector(".login-button");

let errorBanner = document.getElementById("login-error-message");
if (!errorBanner) {
  errorBanner = document.createElement("div");
  errorBanner.id = "login-error-message";
  errorBanner.style.cssText =
    "display: none; color: #ff6b6b; background: rgba(255, 107, 107, 0.12); border: 1px solid rgba(255, 107, 107, 0.3); border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; font-size: 13px; text-align: center; font-weight: 500;";
  loginForm.insertBefore(errorBanner, loginButton);
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.style.display = "block";
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.style.display = "none";
}

function togglePasswordVisibility() {
  const isPasswordHidden = passwordInput.type === "password";
  if (isPasswordHidden) {
    passwordInput.type = "text";
    passwordToggleIcon.src = "assets/icons/login/eye-off.svg";
    passwordToggle.setAttribute("aria-label", "Hide password");
  } else {
    passwordInput.type = "password";
    passwordToggleIcon.src = "assets/icons/login/eye.svg";
    passwordToggle.setAttribute("aria-label", "Show password");
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  clearError();

  const username = identityInput?.value?.trim() || "";
  const password = passwordInput?.value || "";

  if (!username || !password) {
    showError("Please enter both username and password.");
    return;
  }

  const originalButtonHtml = loginButton.innerHTML;
  loginButton.disabled = true;
  loginButton.style.opacity = "0.7";
  loginButton.style.cursor = "wait";
  loginButton.innerHTML = "<span>Logging in...</span>";

  try {
    const host = window.location.hostname || "127.0.0.1";
    const response = await fetch(`http://${host}:3000/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify({ username, password }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errorMsg =
        data?.error?.message ||
        "Login failed. Please check your credentials.";
      showError(errorMsg);
      loginButton.disabled = false;
      loginButton.style.opacity = "1";
      loginButton.style.cursor = "pointer";
      loginButton.innerHTML = originalButtonHtml;
      return;
    }

    loginButton.innerHTML = "<span>Redirecting...</span>";
    const walkTrust = sessionStorage.getItem("aegiron.walkTrust") === "1";
    window.location.href =
      data?.user?.mustChangePassword === true
        ? "change-password.html"
        : walkTrust
          ? "telemetry.html?walk=1"
          : "dashboard.html";
  } catch (error) {
    console.error("Login network error:", error);
    showError("Cannot connect to server (port 3000). Please ensure backend is running.");
    loginButton.disabled = false;
    loginButton.style.opacity = "1";
    loginButton.style.cursor = "pointer";
    loginButton.innerHTML = originalButtonHtml;
  }
}

loginForm.addEventListener("submit", handleLoginSubmit);
passwordToggle.addEventListener("click", togglePasswordVisibility);

async function runLabWalkthrough() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("walk") !== "1") {
    return;
  }
  sessionStorage.setItem("aegiron.walkTrust", "1");
  identityInput.value = "root";
  passwordInput.value = "RootPassword123!";
  errorBanner.style.cssText +=
    ";color:#9ec4e8;background:rgba(22,139,255,0.12);border-color:rgba(22,139,255,0.35);";
  showError("Lab walkthrough: signing in as ROOT, then checking device trust…");
  await new Promise((resolve) => window.setTimeout(resolve, 1600));
  loginForm.requestSubmit();
}

void runLabWalkthrough();
