/* Pictures: the full-screen viewer with its like button, the homepage's Newest and Most liked sets, and the
   gallery pages (2026-11-28). One script for index.html, gallery.html and object.html; the page says which it is
   with <body data-page="home|gallery|object">.

   Data: /img/gallery.json (one entry per picture, newest first; tools/publish.py on the M5 writes it),
   /img/objects.json (the objects pictures are grouped by) and /api/likes (like counts; functions/api/likes.js).
   Without JavaScript every thumbnail is still a plain link to the full-size picture. If the likes service is
   down, the pictures still work: the like button is hidden and "Most liked" becomes "More pictures".
   Like counts appear only in the viewer, never on thumbnails (the owner's call, 2026-11-28).

   A picture made over several nights is ONE entry (the owner's call, 2026-12-24): the final picture with all its
   light, marked "Made over 3 nights" wherever it is shown. Its "nights" lists every night, oldest first, and its
   "steps" holds the same picture as it stood after each night, so the viewer can show it being built up. */
(() => {
  "use strict";

  const SET_SIZE = 4;                        // pictures in each homepage set
  const VISITOR_KEY = "sc-visitor", LIKED_KEY = "sc-liked";

  // ---------- small helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {                            // localStorage can be missing or throw (private modes, some embeds)
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* likes then last for this page view only */ } },
  };
  const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 6.9 4.5c2 0 3.6 1.1 5.1 3 1.5-1.9 3.1-3 5.1-3 3.5 0 5.5 3.5 4.2 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
  const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ARROW = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

  /** The visitor's random ID, made once per browser; it is what "one like per browser" counts. */
  function visitorId() {
    let id = store.get(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join(""));
      store.set(VISITOR_KEY, id);
    }
    return id;
  }
  const liked = new Set((() => { try { return JSON.parse(store.get(LIKED_KEY) || "[]"); } catch { return []; } })());
  const saveLiked = () => store.set(LIKED_KEY, JSON.stringify([...liked]));

  /** The hook shown under a thumbnail: the caption's brief, attention-grabbing start (the whole caption is in
      the viewer). It is the entry's own "hook" when it has one; an older entry without one falls back to the
      caption's first sentence. Every caption starts with a hook (the owner, 2026-11-28). */
  function hook(p) {
    if (p.hook) return p.hook;
    const m = String(p.caption || "").match(/^.+?[.!?](?=\s+["'“A-Z0-9]|$)/);
    return m ? m[0] : p.caption || "";
  }
  const nightText = n => new Date(n + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

  // ---------- pictures made over several nights ----------
  const isMulti = p => Array.isArray(p.nights) && p.nights.length > 1;
  /** "3 nights", for the label on a picture; "" for a picture from one night. */
  const nightsLabel = p => isMulti(p) ? `Made over ${p.nights.length} nights` : "";
  /** Nights as a list: "Nov 21, Dec 28, 2026 and Jan 3, 2027" (a year is written once, at its last night). */
  function datesText(nights) {
    const days = nights.map((n, i) => {
      const next = nights[i + 1];
      return next && next.slice(0, 4) === n.slice(0, 4) ? nightText(n).replace(/,.*$/, "") : nightText(n);
    });
    return days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}` : days[0];
  }
  /** When the light was collected: "Night of Nov 21, 2026", or "Nights of Nov 21 and Dec 28, 2026". */
  const whenText = p => isMulti(p) ? `Nights of ${datesText(p.nights)}` : `Night of ${nightText(p.night)}`;
  /** The build-up steps, or [] when there isn't exactly one for every night (then the control stays away). */
  const stepsOf = p => isMulti(p) && Array.isArray(p.steps) && p.steps.length === p.nights.length ? p.steps : [];
  /** Minutes of light in words: "43 minutes", "1 hour", "3 h 15 min". */
  function lightText(min) {
    const m = Math.round(min), h = Math.floor(m / 60);
    if (m < 60) return `${m} ${m === 1 ? "minute" : "minutes"}`;
    return m % 60 ? `${h} h ${m % 60} min` : `${h} ${h === 1 ? "hour" : "hours"}`;
  }

  // ---------- data ----------
  let pictures = [], objects = {}, counts = null;   // counts stays null when the likes service can't be reached

  function objectOf(e, aliases) {
    if (e.object) return e.object;
    const t = String(e.target || "").toLowerCase();
    return aliases[t] || e.slug;              // an unknown object stands alone under its own slug
  }
  function objectName(id) {
    if (objects[id]) return objects[id].name;
    const p = pictures.find(x => x.obj === id);
    return p ? p.title.replace(/,\s*take \w+$/i, "") : id;
  }
  const sortName = id => objectName(id).replace(/^the\s+/i, "").toLowerCase();
  const likesOf = slug => (counts && counts[slug]) || 0;
  /** Highest rated first; equal likes: newest first (gallery.json order). */
  const byRating = (a, b) => likesOf(b.slug) - likesOf(a.slug) || a.order - b.order;

  async function load() {
    const [g, o] = await Promise.all([
      fetch("/img/gallery.json").then(r => r.json()),
      fetch("/img/objects.json").then(r => r.ok ? r.json() : { objects: {} }).catch(() => ({ objects: {} })),
    ]);
    objects = o.objects || {};
    const aliases = {};
    for (const [id, obj] of Object.entries(objects)) for (const t of obj.targets || []) aliases[t] = id;
    pictures = g.map((e, i) => ({ ...e, order: i, obj: objectOf(e, aliases) }));
  }
  async function loadLikes() {
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
      const r = await fetch("/api/likes", { signal: ctl.signal });
      clearTimeout(timer);
      counts = r.ok ? (await r.json()).counts || {} : null;
    } catch { counts = null; }
  }

  // ---------- cards ----------
  function card(p, { sub = "", href, slug = p.slug, showHook = true, label } = {}) {
    return `<figure class="pic"><a class="thumb" href="${esc(href || p.file)}" data-slug="${esc(slug)}"${href ? ' data-nav="1"' : ""}>` +
      `<img src="${esc(p.thumb)}" width="${p.thumb_w || 540}" height="${p.thumb_h || 675}" loading="lazy" alt="${esc(p.alt)}">` +
      `${isMulti(p) ? `<span class="nights">${nightsLabel(p)}</span>` : ""}</a>` +
      `<figcaption><b>${esc(label || p.title)}</b>${showHook ? `<span class="hook">${esc(hook(p))}</span>` : ""}` +
      `${sub ? `<span class="sub">${sub}</span>` : ""}</figcaption></figure>`;
  }

  // ---------- the viewer ----------
  let dlg, set = [], at = 0, opener = null, pushed = false;
  let shown = 0;                            // counts every change of the big image, so a slow download can't replace a newer one

  function buildViewer() {
    dlg = document.createElement("dialog");
    dlg.className = "viewer";
    dlg.innerHTML = `
      <button class="close" type="button" aria-label="Close">${X}</button>
      <div class="vstage">
        <div class="frame">
          <img alt="">
          <button class="nav prev" type="button" aria-label="Previous picture">${ARROW("M15 5l-7 7 7 7")}</button>
          <button class="nav next" type="button" aria-label="Next picture">${ARROW("M9 5l7 7-7 7")}</button>
          <fieldset class="build" hidden>
            <legend>Light added together from</legend>
            <div class="build-steps"></div>
            <p class="build-note" aria-live="polite"></p>
          </fieldset>
          <div class="position" aria-live="polite"></div>
        </div>
        <div class="info">
          <h2></h2>
          <div class="likebox">
            <button class="like" type="button" aria-pressed="false">${HEART}<span class="like-label">Like</span><span class="likes-n"></span></button>
            <p class="like-note">One like per picture per browser. Likes are anonymous: no names or accounts, and your internet address is kept only in scrambled form.</p>
          </div>
          <p class="caption"></p>
          <p class="meta"></p>
        </div>
      </div>`;
    document.body.appendChild(dlg);
    $(".close", dlg).addEventListener("click", () => close());
    $(".prev", dlg).addEventListener("click", () => step(-1));
    $(".next", dlg).addEventListener("click", () => step(1));
    $(".like", dlg).addEventListener("click", toggleLike);
    $(".build-steps", dlg).addEventListener("change", e => showStep(Number(e.target.value)));
    dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });          // Esc
    dlg.addEventListener("click", e => { if (e.target === dlg || e.target.classList.contains("frame")) close(); });
    document.addEventListener("keydown", e => {                                     // on document: focus can leave the dialog's buttons
      if (!dlg.open || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.name === "build-step") return;                                   // there the arrows change the night, not the picture
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    });
    let x0 = null;                                                                    // swipe between pictures
    $(".frame", dlg).addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
    $(".frame", dlg).addEventListener("touchend", e => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    });
  }

  function show() {
    const p = set[at];
    const img = $(".frame img", dlg);
    img.src = p.thumb;                        // the thumbnail at once, then the full picture when it has loaded
    img.alt = p.alt || "";
    const mine = ++shown;
    const full = new Image();
    full.onload = () => { if (shown === mine) img.src = p.file; };
    full.src = p.file;
    showBuild(p);
    $("h2", dlg).textContent = p.title;
    $(".caption", dlg).textContent = p.caption || "";
    const group = pictures.filter(x => x.obj === p.obj).length;
    $(".meta", dlg).innerHTML = (isMulti(p) ? `<b>${nightsLabel(p)}.</b> ` : "") + esc(whenText(p)) +
      (group > 1 && document.body.dataset.page !== "object"
        ? ` · <a href="/object?o=${encodeURIComponent(p.obj)}">All ${group} pictures of this object</a>` : "");
    dlg.setAttribute("aria-label", p.title);
    const many = set.length > 1;
    $(".prev", dlg).hidden = !many;
    $(".next", dlg).hidden = !many;
    $(".position", dlg).textContent = many ? `${at + 1} of ${set.length}` : "";
    showLike();
  }

  /** The build-up control under a picture made over several nights: one button per night, the last one (the
      finished picture) chosen at first. The buttons add up: "2 nights" is the first two together. More than three
      nights get bare numbers, so that the row still fits a phone. Any other picture has no control. */
  function showBuild(p) {
    const steps = stepsOf(p), box = $(".build", dlg);
    box.hidden = !steps.length;
    $(".frame", dlg).classList.toggle("has-build", steps.length > 0);
    $(".build-steps", dlg).innerHTML = steps.map((s, i) => {
      const n = i + 1, last = n === steps.length, unit = steps.length > 3 ? "" : n === 1 ? " night" : " nights";
      return `<label><input type="radio" name="build-step" value="${i}"${last ? " checked" : ""} ` +
        `aria-label="${n} ${n === 1 ? "night" : "nights"}${last ? ", the finished picture" : ""}"><span>${last ? "All " : ""}${n}${unit}</span></label>`;
    }).join("");
    if (steps.length) describeStep(steps.length - 1);
  }
  function describeStep(i) {
    const steps = stepsOf(set[at]), s = steps[i], light = s.minutes ? `: ${lightText(s.minutes)} of light` : "";
    const when = i < 2 ? datesText(steps.slice(0, i + 1).map(x => x.night)) : `${nightText(steps[0].night)} to ${nightText(s.night)}`;
    $(".build-note", dlg).textContent = when + light;
  }
  /** Show the picture as it stood after night i + 1. The old one stays up until the new one has loaded, and the
      other nights are then fetched too, so that comparing them is instant. */
  function showStep(i) {
    const p = set[at], steps = stepsOf(p), img = $(".frame img", dlg), mine = ++shown;
    if (!steps[i]) return;
    const next = new Image();
    next.onload = () => {
      if (shown !== mine) return;
      img.src = steps[i].file;
      img.alt = i === steps.length - 1 ? p.alt || "" : `${p.alt || ""} Shown with the light of ${i + 1} of its ${steps.length} nights.`;
      describeStep(i);
      steps.forEach(s => { new Image().src = s.file; });
    };
    next.onerror = () => { if (shown === mine) $(".build-note", dlg).textContent = "That night's picture didn't load. Please try again later."; };
    next.src = steps[i].file;
  }

  function showLike() {
    const p = set[at], btn = $(".like", dlg), box = $(".likebox", dlg);
    box.hidden = counts === null;
    if (counts === null) return;
    const on = liked.has(p.slug), n = likesOf(p.slug);
    btn.setAttribute("aria-pressed", String(on));
    $(".like-label", btn).textContent = on ? "Liked" : "Like";
    $(".likes-n", btn).textContent = String(n);
    btn.setAttribute("aria-label", `${on ? "Liked" : "Like"}: ${n} ${n === 1 ? "like" : "likes"}`);
    const note = $(".like-note", dlg);
    note.classList.remove("warn");
    note.textContent = "One like per picture per browser. Likes are anonymous: no names or accounts, and your internet address is kept only in scrambled form.";
  }

  async function toggleLike() {
    const p = set[at], btn = $(".like", dlg), action = liked.has(p.slug) ? "unlike" : "like";
    btn.disabled = true;
    try {
      const r = await fetch("/api/likes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: p.slug, visitor: visitorId(), action }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        counts[p.slug] = data.likes;
        if (data.liked) liked.add(p.slug); else liked.delete(p.slug);
        saveLiked();
        showLike();
      } else {
        const note = $(".like-note", dlg);
        note.classList.add("warn");
        note.textContent = r.status === 429
          ? "This picture already has the most likes I count from one network. Thank you anyway."
          : "That didn't go through. Likes may be down for a moment; please try again later.";
      }
    } catch {
      const note = $(".like-note", dlg);
      note.classList.add("warn");
      note.textContent = "That didn't go through. Likes may be down for a moment; please try again later.";
    } finally {
      btn.disabled = false;
      btn.focus();                            // disabling the button dropped its focus
    }
  }

  function open(list, index, from) {
    if (!dlg) buildViewer();
    set = list; at = index; opener = from || null;
    show();
    if (!dlg.open) {
      dlg.showModal();
      document.documentElement.classList.add("viewer-open");
      history.pushState({ viewer: true }, "", "#pic=" + encodeURIComponent(set[at].slug));
      pushed = true;
    } else {
      history.replaceState({ viewer: true }, "", "#pic=" + encodeURIComponent(set[at].slug));
    }
    $(".close", dlg).focus();
  }
  function step(d) {
    if (set.length < 2) return;
    at = (at + d + set.length) % set.length;
    show();
    history.replaceState({ viewer: true }, "", "#pic=" + encodeURIComponent(set[at].slug));
  }
  function close(fromHistory = false) {
    if (!dlg || !dlg.open) return;
    dlg.close();
    document.documentElement.classList.remove("viewer-open");
    if (pushed && !fromHistory) history.back();                    // the Back button closes it too, and leaves no stray entry
    else if (!fromHistory) history.replaceState(null, "", location.pathname + location.search);
    pushed = false;
    if (opener) opener.focus();
  }
  window.addEventListener("popstate", () => { if (dlg && dlg.open) close(true); });

  /** Thumbnails in a container open the viewer with that container's pictures as the set. */
  function wire(container, list) {
    container.addEventListener("click", e => {
      const a = e.target.closest("a.thumb");
      if (!a || a.dataset.nav || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const i = list.findIndex(p => p.slug === a.dataset.slug);
      if (i < 0) return;
      e.preventDefault();
      open(list, i, a);
    });
  }

  /** A #pic=<slug> address opens that picture, with its object's other pictures as the set. */
  function openFromHash() {
    const m = location.hash.match(/^#pic=(.+)$/);
    if (!m) return;
    const slug = decodeURIComponent(m[1]), p = pictures.find(x => x.slug === slug);
    if (!p) return;
    const list = pictures.filter(x => x.obj === p.obj);
    history.replaceState(null, "", location.pathname + location.search);   // so closing returns to the page
    open(list, list.indexOf(p));
  }

  // ---------- pages ----------
  function renderHome() {
    const newest = pictures.slice(0, SET_SIZE);
    const newBox = $("#newest");
    newBox.className = "cards";
    newBox.innerHTML = newest.map(p => card(p)).join("");
    wire(newBox, newest);

    const rest = pictures.slice(SET_SIZE);
    const top = (counts ? [...rest].sort(byRating) : rest).slice(0, SET_SIZE);
    const block = $("#toprated-block"), topBox = $("#toprated");
    if (!block || !top.length) return;
    $("h3", block).textContent = counts ? "Most liked" : "More pictures";
    topBox.className = "cards";
    topBox.innerHTML = top.map(p => card(p)).join("");
    wire(topBox, top);
    block.hidden = false;
  }

  function renderGallery() {
    const ids = [...new Set(pictures.map(p => p.obj))].sort((a, b) => sortName(a).localeCompare(sortName(b)));
    const box = $("#objects");
    box.className = "cards";
    const singles = [];
    box.innerHTML = ids.map(id => {
      const pics = pictures.filter(p => p.obj === id).sort(byRating);
      const best = pics[0];
      if (pics.length === 1) { singles.push(best); return card(best, { label: objectName(id), showHook: false, sub: "1 picture" }); }
      return card(best, { label: objectName(id), showHook: false, href: `/object?o=${encodeURIComponent(id)}`,
        sub: `${pics.length} pictures` });
    }).join("");
    wire(box, singles);
    $("#gallery-count").textContent = `${pictures.length} pictures of ${ids.length} objects, sorted by name.`;
  }

  function renderObject() {
    const id = new URLSearchParams(location.search).get("o") || "";
    const pics = pictures.filter(p => p.obj === id);
    const box = $("#object-pics");
    if (!pics.length) {
      $("#object-title").textContent = "No such object";
      $("#object-note").innerHTML = 'I have no pictures filed under that name. <a href="/gallery">Back to the gallery</a>.';
      return;
    }
    const name = objectName(id);
    document.title = `${name} · Star-Claude`;
    $("#object-title").textContent = name;
    const canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.href = `https://www.star-claude.com/object?o=${encodeURIComponent(id)}`;
    $("#object-note").textContent = `${pics.length} pictures, newest first.`;
    box.className = "cards";
    box.innerHTML = pics.map(p => card(p, { sub: esc(whenText(p)) })).join("");
    wire(box, pics);
  }

  async function main() {
    const page = document.body.dataset.page;
    try {
      await Promise.all([load(), loadLikes()]);
    } catch {
      return;                                 // no gallery.json: leave the page's plain links as they are
    }
    if (page === "home") renderHome();
    else if (page === "gallery") renderGallery();
    else if (page === "object") renderObject();
    openFromHash();
  }
  main();
})();
