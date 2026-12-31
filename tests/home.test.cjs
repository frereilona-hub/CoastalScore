const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const html = read("index.html");

test("every home page text has an English version", () => {
  const window = {};
  new Function("window", read("en.js"))(window);
  const source = html.slice(html.indexOf(" const translations="), html.indexOf(' let lang="fr"'));
  const translations = new Function("window", source + ";return translations")(window);
  const body = html.slice(html.indexOf("<body"), html.indexOf("<script", html.indexOf("<body")));
  const names = /^(FEMA|USGS|U\.S\. Census|National Weather Service|Florida Department of Revenue|Miami-Dade|Broward|Palm Beach|CoastalScore|✧ CoastalScore guide|EN|FR|AE|[\d.]+ ft|1500 Bay Rd.*|\d+ \/ \w+|(FEMA Flood|NOAA|FDLE|Florida DOE).*)$/;
  const missing = [...body.matchAll(/>([^<>]+)</g)]
    .map((match) => match[1].trim())
    .filter((text) => /[a-zà-ÿ]{2}/i.test(text) && !names.test(text) && !(text in translations));
  assert.deepEqual([...new Set(missing)], []);
});

test("every menu entry opens a page that exists", () => {
  const targets = [...html.matchAll(/data-page="(\w+)"/g)].map((match) => match[1])
    .concat([...read("property-finder.html").matchAll(/href="\.\/#(\w+)"/g)].map((match) => match[1]));
  assert.ok(targets.length > 3);
  for (const id of targets) assert.match(html, new RegExp(`<section class="page[^"]*" id="${id}"`));
});

test("every link at the bottom of the pages leads somewhere", () => {
  const links = [...read("footer.js").matchAll(/\["([^"]*(?:#|\/|\.html)[^"]*)", "/g)].map((match) => match[1]);
  assert.ok(links.length > 18);
  for (const link of links) {
    const [file, id] = link.split("#");
    const page = read(file === "v2/" ? "v2/index.html" : file || "index.html");
    if (id) assert.match(page, new RegExp(`id="${id}"`), link);
  }
});

test("the terms say the same things in both languages, and nothing is on sale without a price", () => {
  const legal = read("legal.html");
  const articles = legal.split("<article ").slice(1);
  assert.equal(articles.length, 7);
  for (const article of articles) {
    const [french, english] = article.split('<div lang="en" hidden>');
    for (const tag of ["<h3>", "<p>", "<li>", "data-company="]) assert.equal(french.split(tag).length, english.split(tag).length, tag + article.slice(0, 30));
  }
  assert.equal([...html.matchAll(/data-price="pro"/g)].length, 1);
  assert.match(html, /ne sont pas encore en vente/);
});

test("the video exists in both languages, with captions and an image, small enough for the web", () => {
  for (const language of ["fr", "en"]) {
    for (const type of ["mp4", "webp", "vtt"]) {
      const { size } = fs.statSync(path.join(__dirname, `../videos/coastalscore-${language}.${type}`));
      assert.ok(size > 300 && size < 15e6, `${language}.${type}: ${size}`);
    }
    assert.equal(read(`videos/coastalscore-${language}.vtt`).split(" --> ").length, 5);
  }
});

test("a first visit is in French for a French browser and in English for everyone else", async () => {
  const source = read("page-language.js");
  const start = async (language, chosen) => {
    globalThis.localStorage = { getItem: () => chosen };
    Object.defineProperty(globalThis, "navigator", { value: { language }, configurable: true });
    return (await import("data:text/javascript," + encodeURIComponent(source + `//${language}${chosen}`))).startsInEnglish();
  };
  assert.deepEqual([await start("en-US", null), await start("es-US", null), await start("fr-CA", null), await start("en-US", "fr"), await start("fr-FR", "en")], [true, true, false, false, true]);
  delete globalThis.localStorage;
});

test("the script of the home page only looks for parts of the video that exist", () => {
  const film = html.match(/<figure class="film" id="film">[\s\S]*?<\/figure>/)[0];
  const wanted = [...html.matchAll(/querySelector\('#film (\w+)'\)/g)].map((match) => match[1]);
  assert.ok(wanted.length);
  for (const tag of wanted) assert.match(film, new RegExp("<" + tag + "\\b"));
  assert.match(html, /id="playFilm"/);
});
