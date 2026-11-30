const msg = document.getElementById("msg");
document.getElementById("allow").addEventListener("click", async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    msg.textContent = "Done. Closing this tab…";
    setTimeout(() => window.close(), 900);
  } catch (err) {
    msg.textContent = `Not allowed (${err.name}). Use the mic icon in the address bar to allow it, then try again.`;
  }
});
