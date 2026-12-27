// CMS links are typed without a language ("/collections/"). On a Hebrew page
// they have to stay in Hebrew, so every internal page link gets the /he prefix.
// Pages that exist in one language only are listed here and stay as they are.
const SINGLE_LANGUAGE = /^\/(he|signs|admin[^/]*|originals)(\/|$)|\/booking-calendar\//;

module.exports = function localHref(href, locale) {
  if (locale !== "he" || typeof href !== "string") return href;
  const page = href.split(/[?#]/)[0];
  const isPage = /^\/(?!\/)/.test(page) && page.endsWith("/");
  return isPage && !SINGLE_LANGUAGE.test(page) ? "/he" + href : href;
};
