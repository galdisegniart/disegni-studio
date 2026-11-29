(function () {
  var KEY = "disegniLastList";
  var lastPath = null;

  try {
    lastPath = sessionStorage.getItem(KEY);
  } catch (e) {
    lastPath = null;
  }

  if (!lastPath) {
    var ref = document.referrer;
    if (ref) {
      try {
        var url = new URL(ref);
        if (url.origin === window.location.origin) {
          lastPath = url.pathname + (url.hash || "");
        }
      } catch (e) {
        lastPath = null;
      }
    }
  }

  if (lastPath) {
    var clean = lastPath.split("#")[0].split("?")[0];
    if (clean === "/" || clean === "/index.html" || clean === "/he/" || clean === "/he/index.html") {
      lastPath = (clean.indexOf("/he") === 0 ? "/he/" : "/") + "#gallery";
    }
  }

  var isEn = document.documentElement.lang === "en" || document.documentElement.dir !== "rtl";
  var labelText = null;
  if (lastPath && lastPath.indexOf("/collections/originals") !== -1) {
    labelText = isEn ? "Back to Available Originals" : "חזרה למקוריות זמינות";
  } else if (lastPath && lastPath.indexOf("/collections") !== -1) {
    labelText = isEn ? "Back to Shop" : "חזרה לחנות";
  } else if (lastPath && (lastPath.indexOf("#gallery") !== -1 || lastPath === "/" || lastPath === "/he/")) {
    labelText = isEn ? "Back to Gallery" : "חזרה לגלריה";
  }

  document.querySelectorAll(".js-back-link").forEach(function (link) {
    if (lastPath) {
      link.setAttribute("href", lastPath);
    }
    if (labelText) {
      var label = link.querySelector(".js-back-label");
      if (label) label.textContent = labelText;
    }

    link.addEventListener("click", function (e) {
      if (window.history.length > 1 && document.referrer) {
        try {
          var refUrl = new URL(document.referrer);
          if (refUrl.origin === window.location.origin) {
            var p = refUrl.pathname;
            var refIsHome = (p === "/" || p === "/he/" || p === "/index.html" || p === "/he/index.html");
            var refIsList = (p.indexOf("/collections") === 0 || p.indexOf("/portfolio") === 0);
            if (refIsHome || refIsList) {
              e.preventDefault();
              window.history.back();
            }
          }
        } catch (err) {}
      }
    });
  });
})();
