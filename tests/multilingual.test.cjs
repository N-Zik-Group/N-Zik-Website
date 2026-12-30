const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const script = fs.readFileSync(path.join(root, "js/multilingual.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const supported = [...html.matchAll(/<button\b[^>]*\bdata-locale="([^"]+)"/g)].map((match) => match[1]);

function create(browserLanguage = "en", savedLanguage = null, elements = [], environment = {}) {
  const storage = new Map(savedLanguage ? [["language", savedLanguage]] : []);
  const Multilingual = vm.runInNewContext(`${script}; Multilingual;`, {
    window: {},
    navigator: { language: browserLanguage },
    localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    document: { createElement: (tagName) => ({ tagName }), body: { getElementsByTagName: () => elements, querySelectorAll: () => [] } },
    ...environment,
  });
  return { loader: new Multilingual(supported), storage };
}

test("regional browser languages resolve to an existing catalog", () => {
  const cases = {
    "fr-FR": "fr", "pt-BR": "pt-rBR", "pt-Latn-BR": "pt-rBR", "pt-PT": "pt",
    "nb-NO": "no", "nn-NO": "no", "no-NO": "no",
    zh: "zh-rCN", "zh-CN": "zh-rCN", "zh-Hans": "zh-rCN",
    "zh-TW": "zh-rTW", "zh-Hant": "zh-rTW", "zh-HK": "zh-rTW",
    "zh-Hans-TW": "zh-rCN", "zh-Hant-CN": "zh-rTW", "zh_MO": "zh-rTW",
    "SR_latn_cs": "sr-rCS", "pt_LATN_br": "pt-rBR", "pt-PT-x-br": "pt",
    "sr-Latn-RS": "sr-rCS", "sr-CS": "sr-rCS", "sr-Cyrl-RS": "sr", "sr-Cyrl-CS": "sr",
    "in-ID": "id", "iw-IL": "he", "unknown-XX": "en",
  };
  for (const [browser, expected] of Object.entries(cases)) {
    const { loader } = create(browser);
    assert.equal(loader.language, expected, browser);
    assert.ok(fs.existsSync(path.join(root, `localization/translations/${loader.language}`)), browser);
  }
});

test("saved language preferences migrate and take priority", () => {
  for (const [saved, expected] of [["zh", "zh-rCN"], ["in", "id"], ["zh-TW", "zh-rTW"], ["pt-rBR", "pt-rBR"], ["eu", "en"]]) {
    const { loader, storage } = create("fr-FR", saved);
    assert.equal(loader.language, expected);
    assert.equal(storage.get("language"), expected);
  }
});

test("each language option keeps its regional variant", () => {
  assert.equal(supported.length, 48);
  assert.equal(new Set(supported).size, 48);
  for (const locale of supported) {
    assert.equal(create("fr", locale).loader.language, locale);
  }
});

test("catalog escapes are decoded exactly once", () => {
  const { loader } = create();
  assert.equal(loader._decode("a\\nb\\tc\\'d\\\"e"), "a\nb\tc'd\"e");
  assert.equal(loader._decode("\\\\n\\\\t\\\\'\\\\\""), "\\n\\t\\'\\\"");
  assert.equal(loader._decode("\\\\\\n"), "\\\n");
  assert.equal(loader._decode("\\q\\u0020\\"), "\\q\\u0020\\");
});

test("localized elements fall back to English when translations are partial", () => {
  const elements = ["feature_glass_title", "feature_modern_ui_title"].map((key) => ({
    getAttribute: (attribute) => attribute === "name" ? key : null,
    replaceChildren(...nodes) { this.nodes = nodes; },
    setAttribute(attribute, value) { this[attribute] = value; },
  }));
  const { loader } = create("fr", null, elements);
  loader.defaultValues = { feature_glass_title: "Glass\nBETA", feature_modern_ui_title: "Modern UI" };
  loader.selectedValues = { feature_modern_ui_title: "<img src=x onerror=alert(1)>Interface moderne" };
  loader.updateDom();
  assert.deepEqual(elements[0].nodes, ["Glass", { tagName: "br" }, "BETA"]);
  assert.deepEqual(elements[1].nodes, ["<img src=x onerror=alert(1)>Interface moderne"]);
  assert.equal(elements[0].lang, "en");
  assert.equal(elements[0].dir, "ltr");
  assert.equal(elements[1].lang, "fr");
  loader.selectedValues = { feature_glass_title: "   ", feature_modern_ui_title: "  " };
  loader.updateDom();
  assert.deepEqual(elements[1].nodes, ["Modern UI"]);
  assert.equal(elements[1].lang, "en");
});

test("the companion description requires one playback slot and keeps the language of each part", () => {
  const name = "download_companion_description";
  const playback = "download_companion_playback";
  const element = {
    textContent: "Static playback requirements",
    getAttribute: (key) => ({ name, "data-i18n-playback": playback })[key],
    setAttribute(key, value) { this[key] = value; },
    replaceChildren(...nodes) { this.nodes = nodes; },
  };
  const document = {
    body: { getElementsByTagName: () => [element], querySelectorAll: () => [] },
    createElement: (tagName) => ({ tagName, replaceChildren(...nodes) { this.nodes = nodes; } }),
  };
  const { loader } = create("fr", null, [], { document });
  loader.captureHtmlFallbacks();
  loader.selectedValues = { [name]: "Ancien message" };
  loader.updateDom();
  assert.deepEqual(element.nodes, ["Static playback requirements"]);
  loader.defaultValues = { [name]: "Pair first. {playback}", [playback]: "Linux requires VLC or Flatpak." };
  for (const old of ["Ancien message", "{playback} et {playback}"]) {
    loader.selectedValues = { [name]: old };
    loader.updateDom();
    assert.equal(element.lang, "en");
    assert.equal(element.nodes[0], "Pair first. ");
    assert.deepEqual(element.nodes[1].nodes, ["Linux requires VLC or Flatpak."]);
  }
  loader.selectedValues = { [name]: "{playback} Associez votre téléphone." };
  loader.updateDom();
  assert.equal(element.lang, "fr");
  assert.equal(element.nodes[1].lang, "en");
  assert.equal(element.nodes[2], " Associez votre téléphone.");
  loader.selectedValues[playback] = "VLC sur Linux, sauf avec Flatpak.";
  loader.updateDom();
  assert.equal(element.nodes[1].lang, "fr");
  assert.deepEqual(element.nodes[1].nodes, [loader.selectedValues[playback]]);
});

const badgeScript = fs.readFileSync(path.join(root, "js/compatibility.js"), "utf8");

function publication() {
  const common = { compileSdk: 37, targetSdk: 37, maxSdk: null, stack: ["Kotlin", "Jetpack Compose", "Media3"] };
  return {
    schema: 1,
    mobile: {
      release: { ...common, minSdk: 24, android: "7.0", tag: "v8.7.3", commit: "a".repeat(40) },
      main: { ...common, minSdk: 26, android: "8.0" },
    },
    desktop: {
      platforms: "Windows 10/11 · Linux x64", phone: "Android", linuxPlayer: "VLC",
      bundledPackage: "Flatpak", stack: ["Kotlin", "Compose Desktop", "VLC"],
    },
  };
}

function badgePage(fetch) {
  const groups = Array.from(html.matchAll(/<div class="project-badges" hidden>([\s\S]+?)<\/div>/g),
    () => ({ hidden: true, previousElementSibling: { hidden: false } }));
  const elements = [...html.matchAll(/<span(?: name="([^"]+)")? data-value="([^"]+)">([^<]*)<\/span>/g)]
    .map(([, key, value, textContent]) => ({
      dataset: { value }, textContent, parentElement: {},
      getAttribute: (attribute) => attribute === "name" ? key : null,
      replaceChildren(text) { this.textContent = text; },
      setAttribute(attribute, value) { this[attribute] = value; },
    }));
  const { loader } = create("fr", null, elements);
  loader.captureHtmlFallbacks();
  const document = { querySelectorAll: (selector) => selector === ".project-badges" ? groups : elements };
  const script = badgeScript + "\nProjectBadges;";
  const badges = vm.runInNewContext(script, { document, fetch, AbortSignal });
  const values = (field) => elements.filter((el) => el.dataset.value === field).map((el) => el.textContent);
  const links = (field) => elements.filter((el) => el.dataset.value === field).map((el) => el.parentElement.href);
  return { badges, loader, groups, values, elements, links };
}

test("all badge groups update from one validated release and preserve per-key language fallback", async () => {
  let count = 0;
  const data = publication();
  const page = badgePage(async (url, options) => {
    count++;
    assert.equal(url, "https://raw.githubusercontent.com/N-Zik-Group/N-Zik/main/assets/stats/compatibility.json");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    return { ok: true, text: () => JSON.stringify(data) };
  });
  const { badges, loader, groups, values, elements } = page;
  loader.selectedValues = { download_release_label: "Version {tag}", download_companion_phone: "Téléphone {platform} associé" };
  await badges.load(loader);
  assert.equal(groups.length, 5);
  assert.ok(groups.every((group) => !group.hidden && group.previousElementSibling.hidden));
  assert.deepEqual(values("tag"), Array(3).fill("Version v8.7.3"));
  assert.deepEqual(values("releaseMinimum"), Array(3).fill("Min. Android 7.0 (API 24)"));
  assert.deepEqual(values("mainMinimum"), Array(3).fill("Min. Android 8.0 (API 26)"));
  assert.deepEqual(values("releaseTarget"), ["API 37"]);
  const source = "https://github.com/N-Zik-Group/N-Zik/blob/" + data.mobile.release.commit;
  assert.deepEqual(page.links("releaseMinimum"), Array(3).fill(source + "/gradle/libs.versions.toml"));
  assert.deepEqual(page.links("releaseTarget"), [source + "/gradle/libs.versions.toml"]);
  assert.deepEqual(page.links("releaseMax"), [source + "/ComposeN-Zik/build.gradle.kts"]);
  assert.deepEqual(values("mainMax"), ["None declared"]);
  assert.deepEqual(values("phone"), Array(2).fill("Téléphone Android associé"));
  assert.deepEqual(values("platforms"), Array(2).fill("Windows 10/11 · Linux x64"));
  assert.deepEqual(values("desktopStack"), Array(2).fill(data.desktop.stack.join(" · ")));
  loader.language = "ar";
  loader.selectedValues = { download_release_label: "الإصدار {tag}", download_android_minimum: "Missing placeholder" };
  loader.updateDom();
  assert.deepEqual(values("tag"), Array(3).fill("الإصدار \u2066v8.7.3\u2069"));
  assert.deepEqual(values("phone"), Array(2).fill("Paired Android phone"));
  assert.deepEqual(values("mainMinimum"), Array(3).fill("Min. Android 8.0 (API 26)"));
  const tag = elements.find((el) => el.dataset.value === "tag");
  const minimum = elements.find((el) => el.dataset.value === "mainMinimum");
  assert.deepEqual([tag.lang, tag.dir, minimum.lang, minimum.dir], ["ar", "rtl", "en", "ltr"]);
  assert.equal(count, 1);
});

test("a later release may change its minimum, target and maximum independently of main", async () => {
  const data = publication();
  Object.assign(data.mobile.release, { tag: "v9.1", minSdk: 29, android: "10", maxSdk: 35, targetSdk: 34 });
  data.mobile.release.commit = "b".repeat(40);
  const { badges, loader, values, links } = badgePage(async () => ({ ok: true, text: () => JSON.stringify(data) }));
  await badges.load(loader);
  assert.deepEqual(values("tag"), Array(3).fill("Release v9.1"));
  assert.deepEqual(values("releaseMinimum"), Array(3).fill("Min. Android 10 (API 29)"));
  assert.deepEqual(values("mainMinimum"), Array(3).fill("Min. Android 8.0 (API 26)"));
  assert.deepEqual(values("releaseTarget"), ["API 34"]);
  const source = "https://github.com/N-Zik-Group/N-Zik/blob/" + data.mobile.release.commit;
  assert.deepEqual(links("releaseMinimum"), Array(3).fill(source + "/gradle/libs.versions.toml"));
  assert.deepEqual(links("releaseTarget"), [source + "/gradle/libs.versions.toml"]);
  assert.deepEqual(links("releaseMax"), [source + "/ComposeN-Zik/build.gradle.kts"]);
  assert.deepEqual(values("releaseMax"), ["35"]);
  assert.deepEqual(values("mainMax"), ["None declared"]);
});

test("offline, incomplete or malformed data keeps the static requirements links visible", async () => {
  const fallbackLinks = [...html.matchAll(/<a href="([^"]+)" name="download_release_requirements">/g)];
  const snapshot = "https://github.com/N-Zik-Group/N-Zik/blob/main/assets/stats/compatibility.json";
  assert.deepEqual(fallbackLinks.map(([, href]) => href), Array(3).fill(snapshot));
  const badCommit = publication();
  badCommit.mobile.release.commit = "../main";
  const invalid = publication();
  invalid.mobile.main.maxSdk = 1;
  const untrusted = publication();
  untrusted.desktop.stack.push("<script>");
  for (const fetch of [
    async () => { throw new Error("offline"); },
    async () => ({ ok: false }),
    ...[invalid, untrusted, badCommit, {}, null].map((data) => async () => ({ ok: true, text: () => JSON.stringify(data) })),
  ]) {
    const { badges, loader, groups } = badgePage(fetch);
    await badges.load(loader);
    loader.updateDom();
    assert.ok(groups.every((group) => group.hidden && !group.previousElementSibling.hidden));
  }
});

test("loading catalogs preserves partial translations and the English fallback", async () => {
  const requested = [];
  const rootAttrs = new Map();
  const imgAttrs = new Map([["data-i18n-alt", "feature_glass_title"]]);
  const image = { getAttribute: (name) => imgAttrs.get(name), setAttribute: (name, value) => imgAttrs.set(name, value) };
  const catalogues = {
    "localization/source/strings_home.xml": { hero_description: "English home" },
    "localization/source/strings_features.xml": { feature_glass_title: "English Glass" },
    "localization/source/strings_download.xml": { download_title: "English download" },
    "localization/source/strings_footer.xml": { footer_repository: "English repository" },
    "localization/translations/fr/strings_home.xml": { hero_description: "Accueil français" },
    "localization/translations/fr/strings_features.xml": { feature_glass_title: "Verre" },
    "localization/translations/fr/strings_download.xml": { download_title: "Téléchargement français" },
  };
  const { loader } = create("fr", null, [image], {
    document: { body: { getElementsByTagName: () => [image], querySelectorAll: () => [] }, documentElement: { setAttribute: (name, value) => rootAttrs.set(name, value) } },
    fetch: async (file) => {
      requested.push(file);
      return { ok: file in catalogues, status: file in catalogues ? 200 : 404, text: async () => file };
    },
    DOMParser: class {
      parseFromString(file) {
        return {
          querySelector: () => null,
          getElementsByTagName: () => Object.entries(catalogues[file]).map(([key, value]) => ({
            getAttribute: (name) => {
              if (name === "name") return key;
              return name === "translatable" && file.startsWith("localization/source/") && key === "feature_glass_title" ? "false" : null;
            },
            textContent: value,
          })),
        };
      }
    },
  });
  await loader.loadStrings("fr");
  assert.equal(loader.getString("hero_description"), "Accueil français");
  assert.equal(loader.getString("feature_glass_title"), "English Glass");
  assert.equal(loader.getString("download_title"), "Téléchargement français");
  assert.equal(loader.getString("footer_repository"), "English repository");
  assert.equal(requested.length, 12);
  assert.equal(rootAttrs.get("lang"), "fr");
  assert.equal(rootAttrs.get("dir"), "ltr");
  assert.equal(imgAttrs.get("alt"), "English Glass");
  assert.equal(imgAttrs.get("lang"), "en");
  await loader.loadStrings("fr");
  assert.equal(loader.getString("feature_glass_title"), "English Glass");
  assert.equal(requested.filter((file) => file.startsWith("localization/source/")).length, 4);
  await loader.loadStrings("ar");
  assert.equal(rootAttrs.get("dir"), "rtl");
  await loader.loadStrings("fr");
  assert.equal(rootAttrs.get("dir"), "ltr");
  const requestsBeforeEnglish = requested.length;
  await loader.loadStrings("en");
  assert.equal(loader.getString("hero_description"), "English home");
  assert.equal(rootAttrs.get("lang"), "en");
  assert.equal(requested.length, requestsBeforeEnglish);
});

test("English export copies use the current source while matching words in mixed catalogs keep their locale", async () => {
  const current = {
    feature_compatibility_description: "Support for Wear OS is planned.",
    feature_playlists_title: "Playlist Management.",
    hero_n_zik_banner_alt: "N-Zik Banner",
    navigation_modern_ui_label: "Modern UI",
    footer_repository: "Repository",
    hero_description: "An open-source app.",
  };
  const englishExport = {
    ...current,
    feature_compatibility_description: "(Later Wear OS).",
    feature_playlists_title: "Playlists Management.",
  };
  const catalogs = {
    source: current,
    "translations/en": englishExport,
    "translations/ba": englishExport,
    "translations/ar": { ...englishExport, hero_description: "تطبيق مفتوح المصدر." },
    "translations/de": { ...englishExport, hero_description: "Eine Open-Source-App." },
  };
  let releaseBashkir;
  const bashkirPending = new Promise((resolve) => { releaseBashkir = resolve; });
  let delayBashkir = false;
  let referenceAvailable = true;
  const environment = {
    fetch: async (file) => {
      const [, catalog, name] = file.match(/^localization\/(.+)\/([^/]+)$/);
      if (delayBashkir && catalog === "translations/ba") await bashkirPending;
      const exists = catalog in catalogs && (catalog !== "translations/en" || referenceAvailable || name !== "strings_footer.xml");
      return { ok: exists, status: exists ? 200 : 404, text: async () => JSON.stringify(name === "strings_home.xml" ? catalogs[catalog] : {}) };
    },
    DOMParser: class {
      parseFromString(json) {
        return {
          querySelector: () => null,
          getElementsByTagName: () => Object.entries(JSON.parse(json)).map(([name, textContent]) => ({
            getAttribute: (attribute) => attribute === "name" ? name : null,
            textContent,
          })),
        };
      }
    },
  };
  const { loader } = create("en", null, [], environment);
  await loader.loadStrings("ba");
  assert.equal(loader.getString("feature_compatibility_description"), current.feature_compatibility_description);
  assert.equal(loader.getString("feature_playlists_title"), current.feature_playlists_title);
  assert.equal(loader.stringLanguage("footer_repository"), "en");

  await loader.loadStrings("ar");
  assert.equal(loader.stringLanguage("hero_n_zik_banner_alt"), "en");
  assert.equal(loader.stringLanguage("navigation_modern_ui_label"), "en");
  assert.equal(loader.getString("hero_description"), catalogs["translations/ar"].hero_description);
  assert.equal(loader.stringLanguage("hero_description"), "ar");

  delayBashkir = true;
  const staleLoad = loader.loadStrings("ba");
  assert.equal(loader.language, "ar");
  assert.equal(loader.stringLanguage("hero_description"), "ar");
  assert.equal(await loader.loadStrings("de"), true);
  releaseBashkir();
  assert.equal(await staleLoad, false);
  assert.equal(loader.language, "de");
  assert.equal(loader.stringLanguage("footer_repository"), "de");
  assert.equal(loader.stringLanguage("navigation_modern_ui_label"), "de");
  assert.equal(loader.getString("feature_playlists_title"), current.feature_playlists_title);

  referenceAvailable = false;
  const { loader: partialReference } = create("en", null, [], environment);
  await partialReference.loadStrings("ba");
  assert.equal(partialReference.stringLanguage("footer_repository"), "ba");
  assert.equal(partialReference.getString("feature_playlists_title"), current.feature_playlists_title);
  referenceAvailable = true;
  await partialReference.loadStrings("ba");
  assert.equal(partialReference.stringLanguage("footer_repository"), "en");
});

test("accessible names retain the language and direction of fallback text", () => {
  function element(attrs) {
    return {
      getAttribute: (key) => attrs[key],
      setAttribute: (key, value) => { attrs[key] = value; },
      replaceChildren(...nodes) { this.textContent = nodes.join(""); },
    };
  }
  const action = element({ name: "navigation_change_language" });
  const heading = element({ name: "feature_lyrics_title" });
  const video = element({ "aria-labelledby": "demo-lyrics-title" });
  const group = element({ "aria-labelledby": "demo-lyrics-title" });
  const image = { ...element({ "data-i18n-alt": "feature_lyrics_title" }), matches: (selector) => selector.startsWith("img") };
  const imageLink = { ...element({}), childElementCount: 1, firstElementChild: image, textContent: " " };
  const textLink = { ...element({}), childElementCount: 1, firstElementChild: image, textContent: "العربية" };
  const badgeLabel = element({ name: "download_get_it_on_github" });
  const badge = { matches: (selector) => selector === ".localized-badge", lastElementChild: badgeLabel };
  const badgeLink = { ...element({}), childElementCount: 1, firstElementChild: badge, textContent: "Get it on GitHub" };
  const footer = {};
  const header = {};
  const elements = {
    langOption: { children: [{ dataset: { locale: "ar" }, textContent: "العربية", lang: "ar" }] },
    footerLangText: footer,
    headerLangText: header,
    "demo-lyrics-title": heading,
  };
  const { loader } = create("ar", null, [], {
    document: {
      getElementById: (id) => elements[id],
      body: {
        getElementsByTagName: () => [action, video, group, heading, imageLink, image, textLink, badgeLabel],
        querySelectorAll: (selector) => selector.startsWith("video") ? [video, group] : [imageLink, textLink, badgeLink],
      },
    },
  });
  loader.defaultValues = {
    navigation_change_language: "Change language",
    feature_lyrics_title: "Advanced Lyrics Support.",
    download_get_it_on_github: "Get it on GitHub",
  };
  loader.updateDom();
  loader.updateLanguageLabels();
  assert.equal(action.textContent, "Change language");
  assert.equal(action.getAttribute("lang"), "en");
  assert.equal(heading.getAttribute("dir"), "ltr");
  assert.equal(video.getAttribute("lang"), "en");
  assert.equal(group.getAttribute("lang"), "en");
  assert.equal(imageLink.getAttribute("lang"), "en");
  assert.equal(textLink.getAttribute("lang"), undefined);
  assert.equal(badgeLabel.textContent, "Get it on GitHub");
  assert.equal(badgeLink.getAttribute("lang"), "en");
  assert.equal(footer.textContent, "العربية");
  assert.equal(footer.lang, "ar");
  assert.equal(header.lang, "ar");
});

test("known English copies get English metadata while shared brand wording keeps its locale", () => {
  const createElement = (attrs) => ({
    attrs,
    getAttribute(key) { return this.attrs[key]; },
    setAttribute(key, value) { this.attrs[key] = value; },
    replaceChildren(...nodes) { this.textContent = nodes.join(""); },
  });
  const hero = createElement({ name: "hero_description" });
  const songRecognition = createElement({ "data-i18n-alt": "feature_song_recognition_alt" });
  const carousel = createElement({ role: "group", "data-i18n-aria-label": "feature_glass_previews_label" });
  const arrow = createElement({ "data-i18n-aria-label": "feature_previous_glass_preview_label" });
  const brand = createElement({ name: "download_companion_platforms" });
  const badge = createElement({ name: "download_launched_on_devglobe" });
  const features = createElement({ name: "navigation_features_label" });
  const { loader } = create("ar", null, [hero, songRecognition, carousel, arrow, brand, badge, features]);
  loader.defaultValues = {
    hero_description: "N-Zik is a multilingual, open-source Android app.",
    feature_song_recognition_alt: "Song Recognition",
    feature_glass_previews_label: "Glass previews",
    feature_previous_glass_preview_label: "Previous Glass preview",
    download_companion_platforms: "N-Zik Desktop Compagnon · Windows & Linux",
    download_launched_on_devglobe: "N-Zik launched on DevGlobe",
    navigation_features_label: "Features",
  };
  loader.selectedValues = { ...loader.defaultValues, download_launched_on_devglobe: "Launched on DevGlobe" };

  loader.updateDom();
  assert.equal(hero.textContent, loader.defaultValues.hero_description);
  assert.equal(hero.attrs.lang, "en");
  assert.equal(hero.attrs.dir, "ltr");
  assert.equal(songRecognition.attrs.alt, "Song Recognition");
  assert.equal(songRecognition.attrs.lang, "en");
  assert.equal(songRecognition.attrs.dir, "ltr");
  assert.equal(carousel.attrs.lang, "en");
  assert.equal(carousel.attrs.dir, undefined);
  assert.equal(arrow.attrs.lang, "en");
  assert.equal(arrow.attrs.dir, undefined);
  assert.equal(brand.textContent, loader.defaultValues.download_companion_platforms);
  assert.equal(brand.attrs.lang, "ar");
  assert.equal(brand.attrs.dir, "rtl");
  assert.equal(badge.textContent, "N-Zik launched on DevGlobe");
  assert.equal(badge.attrs.lang, "en");
  assert.equal(features.attrs.lang, "en");
  assert.equal(features.attrs.dir, "ltr");

  loader.selectedValues.hero_description = "وصف التطبيق";
  loader.selectedValues.download_launched_on_devglobe = "تم إطلاقه على DevGlobe";
  loader.updateDom();
  assert.equal(hero.textContent, "وصف التطبيق");
  assert.equal(hero.attrs.lang, "ar");
  assert.equal(hero.attrs.dir, "rtl");
  assert.equal(badge.textContent, "تم إطلاقه على DevGlobe");
  assert.equal(badge.attrs.lang, "ar");
});


test("known English wording variants fall back only in their catalog and key", () => {
  const read = (catalog, name) => fs.readFileSync(path.join(root, "localization", catalog, "strings_features.xml"), "utf8")
    .match(new RegExp(`<string name="${name}">([^<]*)</string>`))[1];
  const cases = [
    ["ja", "feature_home_with_glass_enabled_alt", "alt", "feature_compatibility_title"],
    ["nl", "feature_offline_caching_title", "name", "feature_compatibility_title"],
  ];
  for (const [locale, key, attribute, translatedKey] of cases) {
    const attrs = attribute === "alt" ? { "data-i18n-alt": key } : { name: key };
    const element = {
      getAttribute: (name) => attrs[name],
      setAttribute: (name, value) => { attrs[name] = value; },
      replaceChildren(...nodes) { this.textContent = nodes.join(""); },
    };
    const { loader } = create(locale, null, [element]);
    const source = read("source", key);
    const variant = read(`translations/${locale}`, key);
    const translated = read(`translations/${locale}`, translatedKey);
    assert.notEqual(variant, source);
    loader.defaultValues = { [key]: source, [translatedKey]: read("source", translatedKey) };
    loader.selectedValues = { [key]: variant, [translatedKey]: translated };

    loader.updateDom();
    assert.equal(attribute === "alt" ? attrs.alt : element.textContent, source);
    assert.equal(attrs.lang, "en");
    assert.equal(attrs.dir, "ltr");
    assert.equal(loader.getString(translatedKey), translated);
    assert.equal(loader.stringLanguage(translatedKey), locale);

    loader.language = "de";
    assert.equal(loader.getString(key), variant);
    assert.equal(loader.stringLanguage(key), "de");
  }
});

test("Cyrillic text in the Serbian Latin catalog retains its script metadata", () => {
  const { loader } = create("sr-Latn");
  loader.defaultValues = { navigation_profiles_label: "Profiles", navigation_home_label: "Home" };
  loader.selectedValues = {
    feature_profiles_title: "Више профила.",
    navigation_profiles_label: "Profiles",
    navigation_home_label: "Home",
    navigation_settings_label: "Podešavanja",
  };

  assert.equal(loader.stringLanguage("feature_profiles_title"), "sr-Cyrl");
  assert.equal(loader.stringLanguage("navigation_profiles_label"), "en");
  assert.equal(loader.stringLanguage("navigation_home_label"), "en");
  assert.equal(loader.stringLanguage("navigation_settings_label"), "sr-Latn");
});

test("an unavailable source catalog restores the HTML fallback after a language change", async () => {
  const title = {
    attrs: { name: "feature_modern_ui_title" },
    textContent: "Modern UI",
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; },
    replaceChildren(...nodes) { this.textContent = nodes.join(""); },
  };
  const image = {
    attrs: { "data-i18n-alt": "feature_classic_player_alt", alt: "Classic player" },
    getAttribute(name) { return this.attrs[name]; },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
  const { loader } = create("en", null, [title, image], {
    console: { warn() {} },
    fetch: async (file) => {
      const translated = file === "localization/translations/fr/strings_features.xml";
      const failed = file === "localization/source/strings_features.xml";
      return {
        ok: translated || (!failed && file.startsWith("localization/source/")),
        status: failed ? 500 : translated ? 200 : 404,
        text: async () => translated ? "fr" : "",
      };
    },
    DOMParser: class {
      parseFromString(body) {
        const values = body === "fr"
          ? { feature_modern_ui_title: "Interface moderne", feature_classic_player_alt: "Lecteur classique" }
          : {};
        return {
          querySelector: () => null,
          getElementsByTagName: () => Object.entries(values).map(([key, value]) => ({
            getAttribute: (name) => name === "name" ? key : null,
            textContent: value,
          })),
        };
      }
    },
  });
  await loader.loadStrings("fr");
  assert.equal(title.textContent, "Interface moderne");
  assert.equal(image.attrs.alt, "Lecteur classique");
  await loader.loadStrings("en");
  assert.equal(title.textContent, "Modern UI");
  assert.equal(title.attrs.lang, "en");
  assert.equal(image.attrs.alt, "Classic player");
  assert.equal(image.attrs.lang, "en");
});


test("language selection works without local storage", async () => {
  const fail = () => { throw new Error("Storage disabled"); };
  const { loader } = create("fr-FR", null, [], {
    localStorage: { getItem: fail, setItem: fail },
    LoadingScreen: { unload() {}, loaded() {} },
  });
  assert.equal(loader.language, "fr");
  loader.closeLanguageMenu = () => {};
  loader.loadStrings = async (lang) => {
    loader.loadVersion++;
    loader.language = lang;
    return true;
  };
  loader.updateLanguageLabels = () => {};
  await loader.changeLang({ dataset: { locale: "ar" } });
  assert.equal(loader.language, "ar");
  assert.equal(loader.constructor.readPreference("language"), "ar");
});

test("language trigger metadata follows the action while the visible autonym retains its language", () => {
  const option = { dataset: { locale: "fa" }, lang: "fa", textContent: "Persian" };
  const trigger = () => ({ setAttribute(key, value) { this[key] = value; } });
  const elements = { langOption: { children: [option] }, headerLangText: {}, footerLangText: {},
    globe: trigger(), langSelect: trigger() };
  const { loader } = create("fa", null, [], { document: { getElementById: (id) => elements[id] } });
  loader.defaultValues = { navigation_change_language: "Change language" };

  loader.updateLanguageLabels();
  assert.equal(elements.globe.lang, "en");
  assert.equal(elements.langSelect.lang, "en");
  assert.equal(elements.headerLangText.lang, "fa");
  assert.equal(elements.footerLangText.lang, "fa");
  assert.equal(elements.globe.dir, undefined);

  loader.selectedValues = { navigation_change_language: "Localized action" };
  loader.updateLanguageLabels();
  assert.equal(elements.globe.lang, "fa");
  assert.equal(elements.langSelect.lang, "fa");
});

test("the mobile header language picker uses the viewport overlay", () => {
  const border = {};
  const option = { dataset: { locale: "en" }, focus() {} };
  const options = { children: [option], style: {} };
  const body = { classList: { add() {}, remove() {} }, appendChild(child) { child.parent = this; } };
  const desktop = { appendChild(child) { child.parent = this; } };
  const trigger = { id: "globe", parentElement: desktop, setAttribute() {} };
  let mobile = true;
  const { loader } = create("en", null, [], {
    window: { matchMedia: () => ({ matches: mobile }) },
    document: { body, getElementById: (id) => id === "langBorder" ? border : options },
  });
  const event = { target: { closest: (selector) => selector === "#globe, #langSelect" ? trigger : null } };

  loader.langEvent(event);
  assert.equal(border.parent, body);
  loader.closeLanguageMenu();
  mobile = false;
  loader.langEvent(event);
  assert.equal(border.parent, desktop);
});

test("an earlier loading-screen fade cannot hide a new language load", () => {
  const additionalScript = fs.readFileSync(path.join(root, "js/additional.js"), "utf8");
  const overlay = { style: {} };
  const timers = new Map();
  let nextTimer = 0;
  const LoadingScreen = vm.runInNewContext(
    additionalScript.split("function updateThemeIcon")[0] + "; LoadingScreen;",
    {
      document: { querySelector: () => overlay },
      setTimeout(callback) { timers.set(++nextTimer, callback); return nextTimer; },
      clearTimeout(timer) { timers.delete(timer); },
    },
  );
  LoadingScreen.loaded();
  LoadingScreen.unload();
  for (const callback of timers.values()) callback();
  assert.equal(overlay.style.display, "flex");
  LoadingScreen.loaded();
  for (const callback of timers.values()) callback();
  assert.equal(overlay.style.display, "none");
});
