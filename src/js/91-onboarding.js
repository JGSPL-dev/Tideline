// The first run: interest picker and the spotlight tour.

function startOnboarding(){
  const dlgO = el("dialog", "fullpage onboard"); dlgO.setAttribute("aria-labelledby", "obTitle");
  const inner = el("div", "ob-inner");
  const h = el("h2", null, "What are you into?"); h.id = "obTitle";
  inner.append(h, el("p", "hint", "Pick a few. We'll make a folder for each, and suggest the right one when you add something. You can change these any time."));
  const chips = el("div", "fb-chips ob-chips");
  const picked = new Set(state.folders);
  INTERESTS.forEach(([name]) => {
    const b = el("button", "chip", name); b.type = "button"; b.setAttribute("aria-pressed", String(picked.has(name)));
    b.onclick = () => { picked.has(name) ? picked.delete(name) : picked.add(name); b.setAttribute("aria-pressed", String(picked.has(name))); next.textContent = picked.size ? `Continue with ${picked.size}` : "Skip"; };
    chips.append(b);
  });
  const next = el("button", "btn primary ob-next", picked.size ? `Continue with ${picked.size}` : "Skip"); next.type = "button";
  next.onclick = () => {
    picked.forEach(n => makeFolder(n));
    store.set("yf.onboarded", true);
    dlgO.close(); dlgO.remove();
    renderFeedList(); renderList();
    startTour();
  };
  inner.append(chips, next); dlgO.append(inner);
  document.body.append(dlgO); dlgO.showModal();
  const first = chips.querySelector("button"); if (first) first.focus();
}
const TOUR = [
  ["#filterBtn", "Your feeds live here", "Add feeds with + ADD. Find words, pick what kind (read, watch, listen, talk), how far back, or tap a category or one feed to see just that."],
  ["#manage", "Settings", "Look, podcasts, videos, feed health and the rest."],
  ["#refresh", "Always up to date", "YourFeed checks each feed on its own schedule. Tap here, or pull the feed down, to check now. The side bar says if anything isn't working."]
];
function startTour(step = 0){
  document.querySelectorAll(".spot,.spot-tip").forEach(n => n.remove());
  if (step >= TOUR.length){ openMenu("add"); setTimeout(() => $("#addInput").focus(), 250); return; }
  const [sel, title, text] = TOUR[step];
  const target = $(sel);
  if (!target || !target.getBoundingClientRect().width){ startTour(step + 1); return; }
  target.scrollIntoView({block: "nearest"});
  const r = target.getBoundingClientRect(), pad = 6;
  const spot = el("div", "spot"); spot.setAttribute("aria-hidden", "true");
  Object.assign(spot.style, {left: (r.left - pad) + "px", top: (r.top - pad) + "px", width: (r.width + pad * 2) + "px", height: (r.height + pad * 2) + "px"});
  const tip = el("div", "spot-tip"); tip.setAttribute("role", "dialog"); tip.setAttribute("aria-label", title);
  tip.append(el("b", null, title), el("p", null, text));
  const row = el("div", "iorow");
  const skip = el("button", "btn", "Skip tour"); skip.type = "button"; skip.onclick = () => startTour(TOUR.length);
  const nx = el("button", "btn primary", step === TOUR.length - 1 ? "Add my first feed" : "Next"); nx.type = "button"; nx.onclick = () => startTour(step + 1);
  row.append(skip, nx); tip.append(el("span", "hint", `${step + 1} of ${TOUR.length}`), row);
  document.body.append(spot, tip);
  const below = r.bottom + 14, w = Math.min(320, innerWidth - 24);
  tip.style.width = w + "px";
  tip.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + "px";
  tip.style.top = (below + 180 < innerHeight ? below : Math.max(12, r.top - 194)) + "px";
  nx.focus();
}
