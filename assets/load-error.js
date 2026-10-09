document.getElementById("retry").addEventListener("click", async (event) => {
  event.target.disabled = true;
  try { await window.gwrapDesktop.retry(); } finally { event.target.disabled = false; }
});
