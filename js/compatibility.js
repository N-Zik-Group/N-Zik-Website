class ProjectBadges {
  static endpoint = "https://raw.githubusercontent.com/N-Zik-Group/N-Zik/main/assets/stats/compatibility.json";

  static values(snapshot) {
    const valid = (condition) => {
      if (!condition) throw new Error("Invalid compatibility snapshot");
    };
    const number = (value) => Number.isSafeInteger(value) && value > 0;
    const label = (value) => {
      valid(typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9. /+·-]{0,80}$/.test(value));
      return value;
    };
    const stack = (items) => {
      valid(Array.isArray(items) && items.length > 0 && items.length <= 8);
      return items.map(label).join(" · ");
    };
    const { mobile, desktop } = snapshot;
    valid(snapshot.schema === 1 && /^v?[0-9]{1,6}(?:\.[0-9]{1,6}){1,3}$/.test(mobile.release.tag));
    valid(typeof mobile.release.commit === "string" && /^[a-f0-9]{40}$/.test(mobile.release.commit));
    const values = {
      tag: { tag: label(mobile.release.tag) },
      releaseCommit: mobile.release.commit,
      mobileStack: stack(mobile.main.stack),
      platforms: label(desktop.platforms),
      phone: { platform: label(desktop.phone) },
      audio: { player: label(desktop.linuxPlayer), package: label(desktop.bundledPackage) },
      desktopStack: stack(desktop.stack),
    };
    for (const source of ["release", "main"]) {
      const { minSdk, targetSdk, compileSdk, maxSdk, android } = mobile[source];
      valid(number(minSdk) && number(targetSdk) && number(compileSdk) && minSdk <= targetSdk && targetSdk <= compileSdk);
      valid(maxSdk === null || (number(maxSdk) && maxSdk >= minSdk));
      valid(android === null || (typeof android === "string" && /^[0-9]+(?:\.[0-9]+)?L?$/.test(android)));
      const api = "API " + minSdk;
      values[source + "Minimum"] = { android: android ? "Android " + android + " (" + api + ")" : "Android " + api };
      values[source + "Target"] = { level: String(targetSdk) };
      values[source + "Max"] = maxSdk === null ? {} : String(maxSdk);
    }
    return values;
  }

  static render(loader, values) {
    const updates = [];
    for (const el of document.querySelectorAll(".project-badges [data-value]")) {
      const data = values[el.dataset.value];
      let language = "en";
      let text = data;
      if (typeof data !== "string") {
        const name = el.getAttribute("name");
        const tokens = Object.keys(data).map((key) => "{" + key + "}").sort().join();
        const translation = loader.getString(name);
        const intact = (translation.match(/\{[^{}]*\}/g) || []).sort().join() === tokens;
        language = intact ? loader.stringLanguage(name) : "en";
        const template = intact ? translation : loader.defaultValues[name];
        const rtl = loader.directionFor(language) === "rtl";
        text = template.replace(/\{(\w+)\}/g, (_, key) => rtl ? "\u2066" + data[key] + "\u2069" : data[key]);
      }
      updates.push({ el, text, language });
    }
    for (const { el, text, language } of updates) {
      el.textContent = text;
      el.setAttribute("lang", language);
      el.setAttribute("dir", loader.directionFor(language));
      if (el.dataset.value.startsWith("release")) {
        const path = el.dataset.value === "releaseMax" ? "ComposeN-Zik/build.gradle.kts" : "gradle/libs.versions.toml";
        el.parentElement.href = "https://github.com/N-Zik-Group/N-Zik/blob/" + values.releaseCommit + "/" + path;
      }
    }
    for (const group of document.querySelectorAll(".project-badges")) {
      group.hidden = false;
      group.previousElementSibling.hidden = true;
    }
  }

  static async load(loader) {
    try {
      const response = await fetch(ProjectBadges.endpoint, {
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return;
      const text = await response.text();
      if (text.length > 65536) return;
      const values = ProjectBadges.values(JSON.parse(text));
      ProjectBadges.render(loader, values);
      loader.renderBadges = () => ProjectBadges.render(loader, values);
    } catch {
      // The static requirements links remain usable without a valid publication.
    }
  }
}
