
const accountsEl = document.getElementById("accounts");
const newNameEl = document.getElementById("new-name");
const newGmailEl = document.getElementById("new-gmail");
const newCalendarEl = document.getElementById("new-calendar");
const addButtonEl = document.getElementById("add-account");

async function loadAccounts() {
  const accounts = await window.manageAccountsApi.list();
  renderAccounts(accounts);
}

function renderAccounts(accounts) {
  if (!accounts.length) {
    accountsEl.className = "empty";
    accountsEl.textContent = "No accounts configured yet.";
    return;
  }

  accountsEl.className = "";
  accountsEl.innerHTML = "";

  for (const account of accounts) {
    const row = document.createElement("div");
    row.className = "account-row";
    row.innerHTML = `
      <input type="text" aria-label="Account name" maxlength="200" value="${escapeHtml(account.name)}" />
      <label><input type="checkbox" ${account.gmailEnabled ? "checked" : ""} /> Gmail</label>
      <label><input type="checkbox" ${account.calendarEnabled ? "checked" : ""} /> Calendar</label>
      <button class="secondary">Save</button>
      <button class="danger">Remove</button>
    `;

    const [nameInput, gmailLabel, calendarLabel, saveButton, removeButton] = row.children;
    saveButton.addEventListener("click", () => run(async () => {
      await window.manageAccountsApi.save({
        id: account.id,
        name: nameInput.value,
        gmailEnabled: gmailLabel.querySelector("input").checked,
        calendarEnabled: calendarLabel.querySelector("input").checked
      });
      await loadAccounts();
    }));

    removeButton.addEventListener("click", () => run(async () => {
      await window.manageAccountsApi.remove(account.id);
      await loadAccounts();
    }));

    accountsEl.appendChild(row);
  }
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

addButtonEl.addEventListener("click", () => run(async () => {
  if (!newNameEl.value.trim()) {
    newNameEl.focus();
    return;
  }

  await window.manageAccountsApi.save({
    name: newNameEl.value,
    gmailEnabled: newGmailEl.checked,
    calendarEnabled: newCalendarEl.checked
  });

  newNameEl.value = "";
  newGmailEl.checked = true;
  newCalendarEl.checked = true;
  await loadAccounts();
}));

let busy = false;
async function run(action) {
  if (busy) return;
  busy = true;
  const status = document.getElementById("status");
  status.textContent = "";
  document.querySelectorAll("button").forEach(button => button.disabled = true);
  try { await action(); }
  catch (error) { status.textContent = error.message || "Something went wrong. Please try again."; }
  finally {
    busy = false;
    document.querySelectorAll("button").forEach(button => button.disabled = false);
  }
}

run(loadAccounts);
