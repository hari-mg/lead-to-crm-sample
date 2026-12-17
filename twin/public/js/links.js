// The three external links do not exist yet. Fill them in here at launch; until then each one says so instead of going nowhere.
export const LINKS = { "case-study": "", code: "", video: "" };
const NAMES = { "case-study": "The case study", code: "The code", video: "The walkthrough video" };
export function initLinks(toast) {
  for (const a of document.querySelectorAll("a[data-link]")) {
    const key = a.dataset.link;
    if (LINKS[key]) { a.href = LINKS[key]; a.target = "_blank"; a.rel = "noopener noreferrer"; continue; }
    a.addEventListener("click", (e) => { e.preventDefault(); toast(`${NAMES[key]} will be linked here when the sample is published.`); });
  }
}
