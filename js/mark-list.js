try {
  var p = location.pathname;
  if (p === "/" || p === "/index.html" || p === "/he/" || p === "/he/index.html") {
    p = (p.indexOf("/he") === 0 ? "/he/" : "/") + (location.hash || "#gallery");
  } else if (location.hash) {
    p += location.hash;
  }
  sessionStorage.setItem("disegniLastList", p);
} catch (e) {}
