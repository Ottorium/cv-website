// Photo slots are optional: if an image file isn't there yet, drop its figure
// instead of showing a broken image.
for (const img of document.querySelectorAll("[data-optional] img")) {
  const drop = () => img.closest("[data-optional]").remove();
  if (img.complete && img.naturalWidth === 0) drop();
  else img.addEventListener("error", drop, { once: true });
}

// On narrow screens the timeline scrolls sideways: start at the recent end.
const timeline = document.querySelector(".timeline-scroll");
if (timeline) {
  const toEnd = () => { timeline.scrollLeft = timeline.scrollWidth; };
  toEnd();
  window.addEventListener("load", toEnd, { once: true });
}

// In-page links scroll with JavaScript instead of jumping to "#section", so the
// address bar stays clean. Without JavaScript the plain anchors still work.
const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
document.addEventListener("click", (e) => {
  const link = e.target.closest('a[href^="#"]');
  if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = document.getElementById(link.getAttribute("href").slice(1));
  if (!target || getComputedStyle(target).position === "fixed") return; // e.g. the chess side panel
  e.preventDefault();
  if (target.id === "top") window.scrollTo({ top: 0, behavior: motion() });
  else target.scrollIntoView({ behavior: motion(), block: "start" });
  // move keyboard focus along, without a second jump
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
});
// Arriving with a "#section" link: keep the jump, but tidy the address bar.
if (location.hash) {
  window.addEventListener("load", () => history.replaceState(null, "", location.pathname + location.search), { once: true });
}

// Highlight the section you're in, in the top bar.
const dockLinks = [...document.querySelectorAll(".dock-links a[href^='#']")]
  .map((a) => ({ a, section: document.getElementById(a.getAttribute("href").slice(1)) }))
  .filter(({ section }) => section);
let dockTick = false;
function markCurrent() {
  dockTick = false;
  const line = innerHeight * 0.35;
  const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  let current = null;
  for (const item of dockLinks) {
    if (getComputedStyle(item.section).position === "fixed" || !item.a.offsetParent) continue; // hidden or side panel
    const top = item.section.getBoundingClientRect().top;
    if (top <= line && (!current || top >= current.section.getBoundingClientRect().top)) current = item;
  }
  if (atBottom) current = dockLinks.filter((i) => i.a.offsetParent).at(-1) ?? current;
  for (const item of dockLinks) {
    if (item === current) item.a.setAttribute("aria-current", "true");
    else item.a.removeAttribute("aria-current");
  }
}
addEventListener("scroll", () => { if (!dockTick) { dockTick = true; requestAnimationFrame(markCurrent); } }, { passive: true });
addEventListener("resize", markCurrent);
markCurrent();

// The age in the intro keeps itself current. Only an approximate birthday is
// used for the calculation (1 April 2008); it isn't shown anywhere.
const ageEl = document.querySelector("[data-age]");
if (ageEl) {
  const now = new Date();
  const hadBirthday = now.getMonth() > 3 || (now.getMonth() === 3 && now.getDate() >= 1);
  const age = now.getFullYear() - 2008 - (hadBirthday ? 0 : 1);
  const ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  const teens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = { 2: "twenty", 3: "thirty", 4: "forty" };
  let word = age < 20 ? teens[age - 10] : tens[Math.floor(age / 10)] + (age % 10 ? "-" + ones[age % 10] : "");
  if (word) ageEl.textContent = word[0].toUpperCase() + word.slice(1);
}
