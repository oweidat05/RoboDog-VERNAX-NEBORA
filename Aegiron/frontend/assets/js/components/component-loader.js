(function initializeComponentLoader() {
  const requestTimeoutMs = 10000;
  const labels = { sidebar: "Navigation", "system-meta": "Connection details", "slam-map": "SLAM map" };
  const pending = new WeakSet();

  function showFeedback(container, failed, retrying) {
    const restoreFocus = retrying && container.contains(document.activeElement);
    const feedback = document.createElement("div");
    feedback.className = "component-feedback";
    feedback.setAttribute("role", failed ? "alert" : "status");
    feedback.tabIndex = -1;
    const heading = document.createElement("strong");
    const label = labels[container.dataset.componentName] ?? "This section";
    heading.textContent = failed ? `${label} could not load` : `Loading ${label.toLowerCase()}…`;
    feedback.append(heading);
    if (failed) {
      const message = document.createElement("p");
      message.textContent = "Check your connection, then try again.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "component-retry";
      retry.textContent = "Try again";
      retry.setAttribute("aria-label", `Retry loading ${label.toLowerCase()}`);
      retry.addEventListener("click", () => void loadComponent(container, true));
      feedback.append(message, retry);
    }
    container.replaceChildren(feedback);
    if (restoreFocus) (feedback.querySelector("button") ?? feedback).focus();
  }

  async function loadComponent(container, retrying = false) {
    if (pending.has(container) || container.dataset.componentState === "ready") return;
    pending.add(container);
    container.dataset.componentState = "loading";
    container.setAttribute("aria-busy", "true");
    showFeedback(container, false, retrying);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const response = await fetch(container.dataset.componentSrc, { signal: controller.signal });
      if (!response.ok) throw new Error(`Component request failed: ${response.status}`);
      const markup = await response.text();
      if (!markup.trim()) throw new Error("Component markup is empty.");
      const restoreFocus = retrying && container.contains(document.activeElement);
      container.innerHTML = markup;
      container.dataset.componentState = "ready";
      container.setAttribute("aria-busy", "false");
      container.dispatchEvent(new CustomEvent("component:loaded", {
        bubbles: true, detail: { name: container.dataset.componentName },
      }));
      if (restoreFocus) {
        const focusTarget = container.querySelector("a[href], button:not([disabled]), select:not([disabled]), [tabindex='0']");
        if (focusTarget) focusTarget.focus();
        else { container.tabIndex = -1; container.focus(); }
      }
    } catch (error) {
      container.dataset.componentState = "error";
      container.setAttribute("aria-busy", "false");
      showFeedback(container, true, retrying);
      console.error(`Unable to load component: ${container.dataset.componentSrc}`, error);
    } finally {
      window.clearTimeout(timeoutId);
      pending.delete(container);
    }
  }

  document.querySelectorAll("[data-component-src]").forEach((container) => void loadComponent(container));
})();
