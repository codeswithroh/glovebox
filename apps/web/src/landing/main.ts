import "../styles/base.css";
import "./landing.css";

for (const el of document.querySelectorAll<HTMLElement>("[data-copy]")) {
  el.addEventListener("click", async () => {
    await navigator.clipboard.writeText(el.dataset.copy ?? "");
    const label = el.querySelector(".cmd-copy");
    if (label) {
      label.textContent = "copied";
      setTimeout(() => (label.textContent = "copy"), 1500);
    }
  });
}
