document.querySelectorAll("[data-scope]").forEach((note) => {
  const title =
    note.dataset.scopeTitle ||
    (note.dataset.scope === "mixed" ? "Mixed page" : "UI-only mock");
  const body = note.dataset.scopeBody || "";
  const href = note.dataset.scopeHref || "capabilities.html";
  note.innerHTML = `
    <p class="scope-note-kicker">${title}</p>
    <p class="scope-note-body">
      ${body}
      <a href="${href}">Full scope table</a>
    </p>
  `;
  note.hidden = false;
});
