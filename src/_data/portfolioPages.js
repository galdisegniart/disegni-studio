// Same pattern as productPages.js: one page per gallery category per locale.
const localesLoader = require("./locales.js");
const pagesLoader = require("./pages.js");
const localize = require("../_lib/localize.js");

module.exports = () => {
  const { portfolio } = pagesLoader();
  return localesLoader().flatMap((locale) =>
    localize(portfolio, locale).categories.map((category) => ({ locale, category }))
  );
};
