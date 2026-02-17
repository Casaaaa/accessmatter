const form = document.querySelector("#analyze-form");
const scoreEl = document.querySelector("#score");
const scoreRangeEl = document.querySelector("#score-range");
const detailsEl = document.querySelector("#details");
const resultEl = document.querySelector("#result");
const testedEl = document.querySelector("#tested");
const coverageEl = document.querySelector("#coverage");
const proxyToggle = document.querySelector("#use-proxy");
const showAllToggle = document.querySelector("#show-all");
const useHtmlToggle = document.querySelector("#use-html");
const htmlInput = document.querySelector("#html-input");
const urlInput = document.querySelector("#url");

const RGAA_CRITERIA_URL = "https://accessibilite.numerique.gouv.fr/methode/criteres-et-tests/";
const APP_PROXY_PATH = "/api/fetch";
const PROXY_BUILDERS = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://r.jina.ai/http://${stripProtocol(url)}`,
];

const heuristicRules = [
  {
    id: "title",
    label: "Titre de page present",
    match: (criterion) => /titre de page/i.test(criterion.label),
    run: (doc) => {
      const title = doc.querySelector("title");
      return {
        total: 1,
        pass: title && title.textContent.trim().length > 0 ? 1 : 0,
        note: title ? title.textContent.trim().slice(0, 80) : "Aucun titre",
      };
    },
  },
  {
    id: "lang",
    label: "Langue par defaut declaree",
    match: (criterion) => /langue.*par defaut|langue principale/i.test(normalize(criterion.label)),
    run: (doc) => {
      const lang = doc.documentElement.getAttribute("lang");
      return {
        total: 1,
        pass: lang && lang.trim().length > 0 ? 1 : 0,
        note: lang || "Non defini",
      };
    },
  },
  {
    id: "images",
    label: "Images avec alternative textuelle",
    match: (criterion) => /image.*alternative/i.test(normalize(criterion.label)),
    run: (doc) => {
      const imgs = [...doc.querySelectorAll("img")];
      const informative = imgs.filter((img) => !img.hasAttribute("role") || img.getAttribute("role") !== "presentation");
      const total = informative.length || 1;
      const pass = informative.filter((img) => {
        const alt = img.getAttribute("alt");
        return alt !== null && alt.trim().length > 0;
      }).length;
      return {
        total,
        pass,
        note: `${pass}/${total} images avec alt`,
      };
    },
  },
  {
    id: "links",
    label: "Liens avec intitule",
    match: (criterion) => /lien.*intitule|nom du lien|intitule de lien/i.test(normalize(criterion.label)),
    run: (doc) => {
      const links = [...doc.querySelectorAll("a")].filter((a) => a.getAttribute("href"));
      const total = links.length || 1;
      const pass = links.filter((link) => hasAccessibleName(link)).length;
      return {
        total,
        pass,
        note: `${pass}/${total} liens nommes`,
      };
    },
  },
  {
    id: "buttons",
    label: "Boutons avec label",
    match: (criterion) => /bouton.*intitule|bouton.*nom/i.test(normalize(criterion.label)),
    run: (doc) => {
      const buttons = [...doc.querySelectorAll("button, input[type='button'], input[type='submit']")];
      const total = buttons.length || 1;
      const pass = buttons.filter((btn) => hasAccessibleName(btn)).length;
      return {
        total,
        pass,
        note: `${pass}/${total} boutons nommes`,
      };
    },
  },
  {
    id: "forms",
    label: "Champs de formulaire etiquetes",
    match: (criterion) => /champ.*etiquet|formulaire.*etiquet|label/i.test(normalize(criterion.label)),
    run: (doc) => {
      const fields = [...doc.querySelectorAll("input, select, textarea")].filter((field) => {
        const type = field.getAttribute("type");
        return type !== "hidden" && type !== "submit" && type !== "button";
      });
      const total = fields.length || 1;
      const pass = fields.filter((field) => hasLabel(field, doc)).length;
      return {
        total,
        pass,
        note: `${pass}/${total} champs etiquetes`,
      };
    },
  },
  {
    id: "headings",
    label: "Structure de titres coherente",
    match: (criterion) => /structure.*titres|hierarchie.*titres/i.test(normalize(criterion.label)),
    run: (doc) => {
      const headings = [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")];
      if (headings.length === 0) {
        return { total: 1, pass: 0, note: "Aucun titre" };
      }
      let lastLevel = 0;
      let skips = 0;
      headings.forEach((h) => {
        const level = Number(h.tagName.slice(1));
        if (lastLevel && level > lastLevel + 1) {
          skips += 1;
        }
        lastLevel = level;
      });
      const total = 1;
      const pass = skips === 0 ? 1 : 0;
      return { total, pass, note: skips === 0 ? "Pas de saut" : `${skips} saut(s)` };
    },
  },
  {
    id: "lists",
    label: "Listes semantiques",
    match: (criterion) => /liste.*(ul|ol)|liste.*semantique/i.test(normalize(criterion.label)),
    run: (doc) => {
      const listItems = [...doc.querySelectorAll("li")];
      const total = listItems.length || 1;
      const pass = listItems.filter((li) => li.closest("ul, ol") !== null).length;
      return {
        total,
        pass,
        note: `${pass}/${total} items dans ul/ol`,
      };
    },
  },
  {
    id: "landmarks",
    label: "Zones de contenu",
    match: (criterion) => /zone.*contenu|zone.*navigation|region|landmark/i.test(normalize(criterion.label)),
    run: (doc) => {
      const landmarks = ["header", "main", "footer", "nav", "aside"].filter((tag) => doc.querySelector(tag));
      return {
        total: 1,
        pass: landmarks.length > 0 ? 1 : 0,
        note: landmarks.length ? `${landmarks.join(", ")}` : "Aucun landmark",
      };
    },
  },
  {
    id: "skip-link",
    label: "Lien d'evitement vers le contenu",
    match: (criterion) => /lien.*evitement|aller au contenu|aller.*contenu/i.test(normalize(criterion.label)),
    run: (doc) => {
      const links = [...doc.querySelectorAll("a[href^='#']")];
      const candidates = links.filter((a) => hasAccessibleName(a));
      const pass = candidates.some((a) => {
        const target = a.getAttribute("href")?.slice(1);
        return target && doc.getElementById(target);
      });
      return { total: 1, pass: pass ? 1 : 0, note: pass ? "Lien d'evitement detecte" : "Non detecte" };
    },
  },
  {
    id: "focusable-role",
    label: "Elements custom focusables",
    match: (criterion) => /focus|clavier|tab/i.test(normalize(criterion.label)),
    run: (doc) => {
      const roleButtons = [...doc.querySelectorAll("[role='button'], [role='link']")];
      const total = roleButtons.length || 1;
      const pass = roleButtons.filter((el) => el.hasAttribute("tabindex") || el.tagName === "BUTTON" || el.tagName === "A").length;
      return { total, pass, note: `${pass}/${total} roles avec tabindex` };
    },
  },
  {
    id: "aria-expanded",
    label: "ARIA pour composants ouvrants",
    match: (criterion) => /aria|etat.*ouvert|deplie/i.test(normalize(criterion.label)),
    run: (doc) => {
      const controls = [...doc.querySelectorAll("[aria-controls]")];
      const total = controls.length || 1;
      const pass = controls.filter((el) => el.hasAttribute("aria-expanded")).length;
      return { total, pass, note: `${pass}/${total} avec aria-expanded` };
    },
  },
  {
    id: "required",
    label: "Champs obligatoires identifies",
    match: (criterion) => /obligatoire|erreur|saisie|formulaire/i.test(normalize(criterion.label)),
    run: (doc) => {
      const required = [...doc.querySelectorAll("[required], [aria-required='true']")];
      const total = required.length || 1;
      const pass = required.filter((field) => hasLabel(field, doc)).length;
      return { total, pass, note: `${pass}/${total} champs obligatoires etiquetes` };
    },
  },
  {
    id: "contrast-inline",
    label: "Contraste (styles inline)",
    match: (criterion) => /contraste|couleur|lisibilite/i.test(normalize(criterion.label)),
    run: (doc) => {
      const styled = [...doc.querySelectorAll("[style]")].filter((el) => /color|background-color/.test(el.getAttribute("style")));
      const samples = styled.slice(0, 30);
      const total = samples.length || 1;
      let pass = 0;
      samples.forEach((el) => {
        const { color, background } = extractInlineColors(el.getAttribute("style"));
        if (!color || !background) return;
        const ratio = contrastRatio(color, background);
        if (ratio >= 4.5) pass += 1;
      });
      return { total, pass, note: `${pass}/${total} echantillons >= 4.5` };
    },
  },
];

let cachedCriteria = null;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const url = new FormData(form).get("url");
  const htmlValue = htmlInput.value.trim();
  if (!url && !htmlValue) return;

  setLoading(true);
  try {
    const criteria = await getCriteriaList();
    const html = htmlValue || (await fetchHtml(url, proxyToggle.checked));
    const doc = new DOMParser().parseFromString(html, "text/html");
    const evaluated = evaluateCriteria(doc, criteria);
    renderResults(url || "HTML colle", evaluated);
  } catch (error) {
    renderError(error);
  } finally {
    setLoading(false);
  }
});

showAllToggle.addEventListener("change", () => {
  if (resultEl.hidden || !cachedCriteria) return;
  renderCriteriaDetails(cachedCriteria);
});

useHtmlToggle.addEventListener("change", () => {
  const useHtml = useHtmlToggle.checked;
  htmlInput.hidden = !useHtml;
  urlInput.disabled = useHtml;
  urlInput.required = !useHtml;
  if (useHtml) {
    urlInput.value = "";
  }
});

async function fetchHtml(url, useProxy) {
  if (!useProxy) {
    return await fetchWithTimeout(url);
  }
  if (canUseAppProxy()) {
    try {
      return await fetchViaAppProxy(url);
    } catch (_error) {
      // Fall back to public proxies when the Netlify Function is unavailable.
    }
  }
  const errors = [];
  for (const build of PROXY_BUILDERS) {
    const target = build(url);
    try {
      return await fetchWithTimeout(target);
    } catch (error) {
      errors.push(error);
    }
  }
  throw new Error("Chargement impossible via proxy (site bloque ou CORS)");
}

async function getCriteriaList() {
  if (cachedCriteria) return cachedCriteria;
  const html = await fetchHtml(RGAA_CRITERIA_URL, true);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const headings = [...doc.querySelectorAll("h3")];
  const criteria = headings
    .map((h) => parseCriterion(h.textContent))
    .filter(Boolean);

  if (criteria.length === 0) {
    throw new Error("Impossible de recuperer la liste RGAA");
  }

  cachedCriteria = criteria;
  return criteria;
}

function parseCriterion(text) {
  const full = (text || "").replace(/\s+/g, " ").trim();
  const direct = full.match(/^(\d+\.\d+)\s+(.*)\s+Crit[èe]re\s+\1$/i);
  if (direct) {
    return { id: direct[1], label: direct[2].trim() };
  }
  const fallback = full.match(/^(.*)\s+Crit[èe]re\s+(\d+\.\d+)$/i);
  if (fallback) {
    return { id: fallback[2], label: fallback[1].trim() };
  }
  return null;
}

function evaluateCriteria(doc, criteria) {
  return criteria.map((criterion) => {
    const rule = heuristicRules.find((candidate) => candidate.match(criterion));
    if (!rule) {
      return { ...criterion, status: "untested", rule: null, result: null };
    }

    const result = rule.run(doc);
    const ratio = result.total > 0 ? result.pass / result.total : 0;
    const status = ratio >= 0.8 ? "pass" : ratio >= 0.4 ? "partial" : "fail";
    return {
      ...criterion,
      status,
      ratio,
      rule,
      result,
    };
  });
}

function renderResults(targetLabel, evaluated) {
  cachedCriteria = evaluated;
  const total = evaluated.length;
  const tested = evaluated.filter((item) => item.status !== "untested");
  const sumRatios = tested.reduce((sum, item) => sum + (item.ratio ?? 0), 0);

  const minScore = total > 0 ? Math.round((sumRatios / total) * 100) : 0;
  const maxScore = total > 0 ? Math.round(((sumRatios + (total - tested.length)) / total) * 100) : 0;
  const autoScore = tested.length > 0 ? Math.round((sumRatios / tested.length) * 100) : 0;

  scoreEl.textContent = `${autoScore}%`;
  scoreRangeEl.textContent = `Fourchette probable: ${minScore}% - ${maxScore}%`;
  testedEl.textContent = `Analyse de ${targetLabel} (${total} criteres RGAA 4.1.2)`;
  coverageEl.textContent = `Couverture auto RGAA: ${tested.length}/${total} criteres | Score auto: ${autoScore}%`;

  renderCriteriaDetails(evaluated);
  resultEl.hidden = false;
}

function renderCriteriaDetails(evaluated) {
  const showAll = showAllToggle.checked;
  detailsEl.innerHTML = "";

  evaluated
    .filter((item) => showAll || item.status !== "untested")
    .forEach((item) => {
      const detail = document.createElement("div");
      detail.className = "detail";

      const badge = document.createElement("span");
      badge.className = "badge";
      if (item.status === "pass") badge.classList.add("good");
      if (item.status === "fail") badge.classList.add("bad");
      if (item.status === "partial") badge.classList.add("warn");
      if (item.status === "untested") badge.classList.add("warn");

      const label =
        item.status === "pass" ? "OK" : item.status === "partial" ? "Partiel" : item.status === "fail" ? "A revoir" : "Non teste";
      badge.textContent = label;

      const note = item.result?.note ? ` — ${item.result.note}` : "";
      detail.innerHTML = `
        <div>
          <strong>${item.id} ${item.label}</strong>
          <p class="muted">${item.rule ? `Auto: ${item.rule.label}${note}` : "Test manuel requis"}</p>
        </div>
      `;
      detail.appendChild(badge);
      detailsEl.appendChild(detail);
    });
}

function renderError(error) {
  scoreEl.textContent = "--%";
  scoreRangeEl.textContent = "";
  testedEl.textContent = `Erreur: ${error.message}`;
  coverageEl.textContent = "";
  detailsEl.innerHTML = "";
  resultEl.hidden = false;
}

function setLoading(isLoading) {
  const button = document.querySelector("#analyze");
  button.disabled = isLoading;
  button.textContent = isLoading ? "Analyse..." : "Analyser";
}

function canUseAppProxy() {
  return window.location.protocol === "https:" || window.location.hostname === "localhost";
}

async function fetchViaAppProxy(url) {
  const endpoint = `${APP_PROXY_PATH}?url=${encodeURIComponent(url)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(endpoint, { method: "GET", signal: controller.signal });
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error("Fonction Netlify absente: deploie via Git ou Netlify CLI (pas Netlify Drop)");
      }
      throw new Error(`Proxy Netlify indisponible (${response.status})`);
    }
    return await response.text();
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Temps de chargement depasse");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithTimeout(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { method: "GET", signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Chargement impossible (${response.status})`);
    }
    return await response.text();
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Temps de chargement depasse");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function hasAccessibleName(node) {
  const text = node.textContent && node.textContent.trim();
  const aria = node.getAttribute && node.getAttribute("aria-label");
  const labelledBy = node.getAttribute && node.getAttribute("aria-labelledby");
  const title = node.getAttribute && node.getAttribute("title");
  return Boolean(text || aria || labelledBy || title);
}

function hasLabel(field, doc) {
  const id = field.getAttribute("id");
  if (id && doc.querySelector(`label[for='${CSS.escape(id)}']`)) {
    return true;
  }
  if (field.closest("label")) {
    return true;
  }
  const aria = field.getAttribute("aria-label");
  const labelledBy = field.getAttribute("aria-labelledby");
  return Boolean(aria || labelledBy);
}

function normalize(text) {
  return (text || "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function stripProtocol(url) {
  return (url || "").replace(/^https?:\/\//i, "");
}

function extractInlineColors(styleText) {
  const colorMatch = styleText.match(/color\s*:\s*([^;]+)/i);
  const bgMatch = styleText.match(/background-color\s*:\s*([^;]+)/i);
  return {
    color: colorMatch ? parseColor(colorMatch[1]) : null,
    background: bgMatch ? parseColor(bgMatch[1]) : null,
  };
}

function parseColor(input) {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      return hex.split("").map((c) => parseInt(c + c, 16));
    }
    if (hex.length === 6) {
      return [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)].map((c) => parseInt(c, 16));
    }
  }
  const rgb = value.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const parts = rgb[1].split(",").map((p) => parseFloat(p.trim()));
    return parts.slice(0, 3).map((v) => Math.max(0, Math.min(255, v)));
  }
  return null;
}

function contrastRatio(rgbA, rgbB) {
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function relativeLuminance([r, g, b]) {
  const transform = (v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  const [rs, gs, bs] = [transform(r), transform(g), transform(b)];
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}
