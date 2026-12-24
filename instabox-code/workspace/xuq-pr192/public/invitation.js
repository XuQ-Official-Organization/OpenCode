(() => {
  const form = document.getElementById("invitation-accept-form");
  if (!form) return;
  const tokenInput = document.getElementById("invitation-token");
  const notice = document.getElementById("invitation-notice");
  const submit = document.getElementById("invitation-submit");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const token = String(tokenInput.value || "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(token)) {
      notice.textContent = "Enter the complete 64-character invitation token.";
      tokenInput.focus();
      return;
    }
    submit.disabled = true;
    notice.textContent = "Verifying invitation and creating your workspace membership…";
    try {
      const response = await fetch("/cloudflare-auth/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitation_token: token })
      });
      if (response.redirected) {
        window.location.replace(response.url || "/");
        return;
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The invitation could not be accepted.");
      window.location.replace("/");
    } catch (error) {
      notice.textContent = error instanceof Error ? error.message : "The invitation could not be accepted.";
    } finally {
      submit.disabled = false;
    }
  });
})();
