(function () {
  var CART_KEY = "disegniCart";
  var CURRENCY_KEY = "disegniCurrency";
  var CUSTOMER_KEY = "disegniCustomer";
  var CART_ORDER_ID_KEY = "disegniCartOrderId";
  var LAST_ORDER_KEY = "disegniLastOrder";
  var GROW_IDEMPOTENCY_KEY = "disegniGrowIdemKey";
  var WORKER_ORIGIN = "https://disegni-cms-oauth.galdisegniart.workers.dev";

  function isEn() {
    return document.documentElement.lang === "en";
  }

  function localePrefix() {
    return isEn() ? "" : "/he";
  }

  function gtagEvent(name, params) {
    if (typeof window.gtag === "function") window.gtag("event", name, params);
  }

  // Cart lines are rendered with textContent (plain strings, no markup),
  // so the direction rule the rest of the site uses is applied to these
  // elements in CSS instead - see the unicode-bidi: plaintext rules in
  // css/style.css. This helper therefore no longer injects any invisible
  // Unicode isolate characters: earlier versions did, which both failed
  // to fix the ordering and leaked stray characters into text the user
  // copied out of the page.
  function bidiIsolate(value) {
    return value == null ? "" : String(value);
  }

  // Set only by a successful /payments/coupons/check call - re-validated for
  // real (including per-customer usage) by the server at actual checkout,
  // so this is purely for showing the customer a live preview.
  var appliedCoupon = null;

  // Whether the Grow sandbox checkout is enabled is decided by the server
  // (a Worker secret, never a public URL parameter), fetched once per page load.
  var growTestEnabled = false;
  function refreshGrowTestFlag() {
    fetch(WORKER_ORIGIN + "/payments/grow/status")
      .then(function (res) {
        return res.json();
      })
      .then(function (data) {
        growTestEnabled = !!(data && data.enabled);
        renderCartPage();
      })
      .catch(function () {
        growTestEnabled = false;
      });
  }

  function getGrowIdempotencyKey() {
    var key = sessionStorage.getItem(GROW_IDEMPOTENCY_KEY);
    if (!key) {
      key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
      sessionStorage.setItem(GROW_IDEMPOTENCY_KEY, key);
    }
    return key;
  }

  function getCart() {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function saveCart(cart) {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateCartBadge();
  }

  function openCartDrawer() {
    var drawer = document.getElementById("cart-drawer");
    var overlay = document.querySelector(".cart-drawer-overlay");
    if (!drawer || !overlay) return;
    renderCartDrawer();
    overlay.hidden = false;
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("cart-drawer-lock");
    var closeButton = drawer.querySelector(".cart-drawer-close");
    if (closeButton) closeButton.focus();
  }

  function closeCartDrawer() {
    var drawer = document.getElementById("cart-drawer");
    var overlay = document.querySelector(".cart-drawer-overlay");
    if (!drawer || !overlay) return;
    overlay.hidden = true;
    drawer.setAttribute("aria-hidden", "true");
    document.body.classList.remove("cart-drawer-lock");
  }

  function renderCartDrawer() {
    var drawer = document.getElementById("cart-drawer");
    if (!drawer) return;
    var cart = getCart();
    var currency = getCurrency();
    var list = drawer.querySelector(".cart-drawer-items");
    var empty = drawer.querySelector(".cart-drawer-empty");
    var footer = drawer.querySelector(".cart-drawer-footer");
    var count = cart.reduce(function (sum, item) { return sum + Number(item.qty || 0); }, 0);
    drawer.querySelector(".cart-drawer-count").textContent = count ? "(" + count + ")" : "";
    list.innerHTML = "";
    empty.hidden = cart.length > 0;
    footer.hidden = cart.length === 0;

    cart.forEach(function (item, index) {
      var line = document.createElement("li");
      var safeSlug = String(item.artworkSlug || "").replace(/[^a-z0-9-]/gi, "");
      var safeImage = String(item.image || "").replace(/[^a-z0-9_+./-]/gi, "");
      var safeQty = Math.max(1, parseInt(item.qty, 10) || 1);
      line.className = "cart-drawer-line";
      line.innerHTML =
        '<a class="cart-drawer-thumb" href="' + itemHref(item, safeSlug) + '">' +
          '<img src="' + safeImage + '" alt="">' +
        '</a>' +
        '<div class="cart-drawer-info">' +
          '<a class="cart-drawer-title" href="' + itemHref(item, safeSlug) + '"></a>' +
          '<span class="cart-drawer-meta"></span>' +
          '<div class="cart-drawer-line-actions">' +
            '<div class="cart-line-qty">' +
              '<button type="button" class="js-qty-minus" data-index="' + index + '" aria-label="' + (isEn() ? "Decrease quantity" : "הפחתת כמות") + '">−</button>' +
              '<span>' + safeQty + '</span>' +
              '<button type="button" class="js-qty-plus" data-index="' + index + '" aria-label="' + (isEn() ? "Increase quantity" : "הוספת כמות") + '">+</button>' +
            '</div>' +
            '<strong class="cart-drawer-line-price"></strong>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="cart-drawer-remove js-remove" data-index="' + index + '" aria-label="' + (isEn() ? "Remove from cart" : "הסרה מהעגלה") + '">×</button>';
      line.querySelector(".cart-drawer-title").textContent = bidiIsolate(item.artworkName);
      line.querySelector(".cart-drawer-meta").textContent = bidiIsolate(
        item.materialName + " · " + sizeLabel(item, currency) +
        (item.frameName ? " · " + item.frameName : "")
      );
      line.querySelector(".cart-drawer-line-price").textContent = formatPrice(item, currency);
      list.appendChild(line);
    });

    if (!cart.length) return;
    var subtotal = cart.reduce(function (sum, item) {
      var price = currency === "USD" ? item.priceUSD : item.priceILS;
      return sum + Number(price || 0) * Number(item.qty || 0);
    }, 0);
    var shipping = hasVariantShipping(cart, currency)
      ? calculateVariantShipping(cart, currency)
      : 0;
    drawer.querySelector(".cart-drawer-subtotal").textContent = formatAmount(subtotal, currency);
    drawer.querySelector(".cart-drawer-shipping").textContent =
      shipping ? formatAmount(shipping, currency) : (isEn() ? "Calculated in cart" : "יחושב בעגלה");
    drawer.querySelector(".cart-drawer-total").textContent =
      shipping ? formatAmount(subtotal + shipping, currency) : formatAmount(subtotal, currency);
  }

  function getCartCatalog() {
    var data = document.getElementById("cart-catalog-data");
    if (!data) return [];
    try {
      return JSON.parse(data.textContent) || [];
    } catch (e) {
      return [];
    }
  }

  function getShippingTable() {
    var data = document.getElementById("cart-shipping-table");
    if (!data) return [];
    try {
      return JSON.parse(data.textContent) || [];
    } catch (e) {
      return [];
    }
  }

  function applyShippingFallback(cart) {
    var table = getShippingTable();
    if (!table.length) return false;
    var changed = false;
    var suffixes = ["ILS", "USD"];
    cart.forEach(function (item) {
      var match = table.find(function (entry) {
        return entry.productType === item.productType && entry.sizeId === item.sizeId;
      });
      if (!match) return;
      suffixes.forEach(function (suffix) {
        ["shippingFirst" + suffix, "shippingAdditional" + suffix].forEach(function (field) {
          if (!Number.isFinite(Number(item[field])) && Number.isFinite(Number(match[field]))) {
            item[field] = match[field];
            changed = true;
          }
        });
      });
    });
    return changed;
  }

  function hydrateCart(cart) {
    var catalog = getCartCatalog();
    if (!catalog.length) return cart;
    var changed = false;
    var fields = [
      "productType",
      "sizeId",
      "labelIn",
      "labelCm",
      "priceILS",
      "priceUSD",
      "shippingFirstILS",
      "shippingAdditionalILS",
      "shippingFirstUSD",
      "shippingAdditionalUSD",
      "catalogNumber",
    ];
    var productTypeNames = isEn()
      ? {
          poster: "Poster",
          "framed-print": "Framed Poster",
          canvas: "Stretched Canvas",
          apparel: "Apparel",
          hoodie: "Hoodie",
          "crop-hoodie": "Crop Hoodie",
          "muscle-shirt": "Muscle Shirt",
          "t-shirt": "T-Shirt",
          sticker: "Sticker",
        }
      : {
          poster: "פוסטר",
          "framed-print": "פוסטר ממוסגר",
          canvas: "קנבס מתוח",
          apparel: "בגד/אביזר",
          hoodie: "הודי",
          "crop-hoodie": "קרופ הודי",
          "muscle-shirt": "מאסל שירט",
          "t-shirt": "חולצה",
          sticker: "מדבקה",
        };

    function normalizeSize(value) {
      var raw = String(value || "").toLowerCase().trim();
      // Dimension sizes (prints/canvas, e.g. 12x16) contain a digit - keep the
      // existing digit-based normalization for those.
      if (/\d/.test(raw)) {
        return raw
          .replace(/[×"'״׳\s]/g, "x")
          .replace(/[^0-9x]/g, "")
          .replace(/x+/g, "x")
          .replace(/^x|x$/g, "");
      }
      // Letter sizes (apparel, e.g. S/M/L/XL) have no digit to key off of -
      // stripping to digits-only would collapse every size to "" and match
      // the wrong variant, so keep the letters instead.
      return raw.replace(/[^a-z]/g, "");
    }

    function legacyProductType(item) {
      if (item.productType) return item.productType;
      var value = String(item.material || "").toLowerCase();
      if (value.indexOf("canvas") !== -1) return "canvas";
      if (value.indexOf("frame") !== -1) return "framed-print";
      if (value.indexOf("paper") !== -1 || value.indexOf("poster") !== -1) return "poster";
      return "";
    }

    cart.forEach(function (item) {
      var club = item.productType === "print-club" && PRINT_CLUB_LINES[item.sizeId];
      if (club && (item.priceILS !== club.price || item.shippingFirstILS !== club.shipping || item.image !== PRINT_CLUB_IMAGE)) {
        item.priceILS = club.price;
        item.shippingFirstILS = item.shippingAdditionalILS = club.shipping;
        item.image = PRINT_CLUB_IMAGE;
        changed = true;
      }

      var artwork = catalog.find(function (entry) {
        return entry.slug === item.artworkSlug;
      });
      if (!artwork) return;

      if (artwork.image && item.image !== artwork.image) {
        item.image = artwork.image;
        changed = true;
      }

      if (artwork.paymentImage && item.paymentImage !== artwork.paymentImage) {
        item.paymentImage = artwork.paymentImage;
        changed = true;
      }

      var variants = artwork.variants || [];
      var expectedType = legacyProductType(item);
      var expectedSize = normalizeSize(item.sizeId || item.labelIn || item.labelCm);
      var variant = variants.find(function (entry) {
        return entry.productType === expectedType &&
          normalizeSize(entry.sizeId) === expectedSize;
      });

      if (!variant && expectedSize) {
        var sizeMatches = variants.filter(function (entry) {
          return normalizeSize(entry.sizeId) === expectedSize ||
            normalizeSize(entry.labelIn) === expectedSize ||
            normalizeSize(entry.labelCm) === expectedSize;
        });
        if (sizeMatches.length === 1) variant = sizeMatches[0];
      }

      if (!variant) {
        var priceMatches = variants.filter(function (entry) {
          return Number(entry.priceILS) === Number(item.priceILS);
        });
        if (priceMatches.length === 1) variant = priceMatches[0];
      }
      if (!variant) return;

      fields.forEach(function (field) {
        if (variant[field] !== undefined && item[field] !== variant[field]) {
          item[field] = variant[field];
          changed = true;
        }
      });

      var materialName = productTypeNames[variant.productType];
      if (materialName && item.materialName !== materialName) {
        item.materialName = materialName;
        changed = true;
      }
    });

    if (applyShippingFallback(cart)) changed = true;

    if (changed) saveCart(cart);
    return cart;
  }

  function getCurrency() {
    return localStorage.getItem(CURRENCY_KEY) === "USD" ? "USD" : "ILS";
  }

  function setCurrency(value) {
    localStorage.setItem(CURRENCY_KEY, value);
  }

  function formatPrice(item, currency) {
    if (currency === "USD") return "$" + item.priceUSD;
    return item.priceILS + " ₪";
  }

  function formatAmount(value, currency) {
    var amount = Math.round(Number(value) * 100) / 100;
    return currency === "USD" ? "$" + amount.toFixed(2) : amount + " ₪";
  }

  function sizeLabel(item, currency) {
    // Apparel has no labelIn/labelCm (those are print dimension labels) -
    // fall back to the plain sizeId (e.g. "M") so the cart line never shows
    // a literal "undefined".
    return (currency === "USD" ? item.labelIn : item.labelCm) || item.sizeId || "";
  }

  function getCustomer() {
    try {
      return JSON.parse(localStorage.getItem(CUSTOMER_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function saveCustomer(customer) {
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(customer));
  }

  function generateOrderId() {
    var d = new Date();
    var pad = function (n) { return String(n).padStart(2, "0"); };
    var stamp = String(d.getFullYear()).slice(-2) + pad(d.getMonth() + 1) + pad(d.getDate());
    var rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return "GD-" + stamp + "-" + rand;
  }

  function getOrCreateOrderId(key) {
    var id = localStorage.getItem(key);
    if (!id) {
      id = generateOrderId();
      localStorage.setItem(key, id);
    }
    return id;
  }

  function clearOrderId(key) {
    localStorage.removeItem(key);
  }

  function saveLastOrder(order) {
    localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
  }

  function customerLinesText(customer) {
    if (isEn()) {
      return (
        "\n\nCustomer details:" +
        "\nName: " + (customer.name || "") +
        "\nPhone: " + (customer.phone || "") +
        (customer.email ? "\nEmail: " + customer.email : "") +
        "\nShipping address: " + (customer.address || "")
      );
    }
    return (
      "\n\nפרטי לקוח:" +
      "\nשם: " + (customer.name || "") +
      "\nטלפון: " + (customer.phone || "") +
      (customer.email ? "\nדוא\"ל: " + customer.email : "") +
      "\nכתובת למשלוח: " + (customer.address || "")
    );
  }

  function updateOriginalWhatsAppLinks() {
    var links = document.querySelectorAll(".js-original-whatsapp");
    if (!links.length) return;
    var customer = getCustomer();
    var waNumber = document.body.dataset.whatsapp || "972552902934";
    links.forEach(function (link) {
      var slug = link.dataset.artworkSlug || "original";
      var price = parseFloat(link.dataset.price || "0");
      var orderId = getOrCreateOrderId("disegniOriginalOrderId:" + slug);

      saveLastOrder({
        orderId: orderId,
        createdAt: new Date().toISOString(),
        kind: "original",
        currency: "ILS",
        items: [{
          artworkSlug: slug,
          artworkName: link.dataset.artworkName || "",
          qty: 1,
          unitPrice: price,
          lineTotal: price,
        }],
        customer: customer,
        subtotal: price,
        shipping: 0,
        total: price,
      });

      var base = link.dataset.baseMessage || "";
      var orderPrefix = isEn() ? "Order number: " : "מספר הזמנה: ";
      var message = orderPrefix + orderId + "\n\n" + base + customerLinesText(customer);
      link.href = "https://wa.me/" + waNumber + "?text=" + encodeURIComponent(message);
    });
  }

  function loadCustomerForm() {
    var form = document.getElementById("cart-customer-form");
    if (!form) return;
    var customer = getCustomer();
    var nameInput = document.getElementById("customer-name");
    var phoneInput = document.getElementById("customer-phone");
    var emailInput = document.getElementById("customer-email");
    var addressInput = document.getElementById("customer-address");
    if (nameInput) nameInput.value = customer.name || "";
    if (phoneInput) phoneInput.value = customer.phone || "";
    if (emailInput) emailInput.value = customer.email || "";
    if (addressInput) addressInput.value = customer.address || "";
    updateOriginalWhatsAppLinks();

    form.addEventListener("input", function () {
      saveCustomer({
        name: nameInput ? nameInput.value : "",
        phone: phoneInput ? phoneInput.value : "",
        email: emailInput ? emailInput.value : "",
        address: addressInput ? addressInput.value : "",
      });
      renderCartPage();
      updateOriginalWhatsAppLinks();
    });
  }

  function updateCartBadge() {
    var count = getCart().reduce(function (sum, item) {
      return sum + item.qty;
    }, 0);
    document.querySelectorAll(".js-cart-count").forEach(function (el) {
      el.textContent = count;
      el.hidden = count === 0;
    });
  }

  // Print Club has its own page, not a /products/ page.
  function itemHref(item, slug) {
    return localePrefix() + (item.productType === "print-club" ? "/print-club/" : "/products/" + slug + "/");
  }

  var PRINT_CLUB_IMAGE = "/images/print-club/cart-collage.webp";

  var PRINT_CLUB_LINES = {
    basic: { name: "בסיסית, 55\u200F₪ למעטפה הראשונה", price: 45, shipping: 10, terms: "תשלום חד פעמי" },
  };

  // Called by the Print Club page. Only Basic is sold online. A second click
  // never raises the quantity.
  window.disegniBuyPrintClub = function (tier) {
    var line = PRINT_CLUB_LINES[tier];
    if (!line) return false;
    setCurrency("ILS");
    saveCart(getCart().filter(function (item) {
      return !(item.productType === "print-club" && item.sizeId === tier);
    }));
    addToCart({
      artworkSlug: "print-club",
      artworkName: "פרינט קלאב",
      productType: "print-club",
      sizeId: tier,
      material: "print-club",
      materialName: line.name,
      labelCm: line.terms,
      image: PRINT_CLUB_IMAGE,
      priceILS: line.price,
      shippingFirstILS: line.shipping,
      shippingAdditionalILS: line.shipping,
      qty: 1,
    });
    window.location.assign("/he/cart/");
    return true;
  };

  function addToCart(item) {
    var cart = getCart();
    var existing = cart.find(function (line) {
      return line.artworkSlug === item.artworkSlug &&
        line.sizeId === item.sizeId &&
        line.material === item.material &&
        (line.frame || "none") === (item.frame || "none");
    });
    if (existing) {
      var nextQty = existing.qty + item.qty;
      Object.keys(item).forEach(function (key) {
        existing[key] = item[key];
      });
      existing.qty = nextQty;
    } else {
      cart.push(item);
    }
    saveCart(cart);
    gtagEvent("add_to_cart", {
      currency: getCurrency(),
      value: (getCurrency() === "USD" ? item.priceUSD : item.priceILS) * item.qty,
      items: [{
        item_id: item.artworkSlug,
        item_name: item.artworkName,
        item_variant: item.materialName,
        price: getCurrency() === "USD" ? item.priceUSD : item.priceILS,
        quantity: item.qty,
      }],
    });
  }

  function removeFromCart(index) {
    var cart = hydrateCart(getCart());
    cart.splice(index, 1);
    saveCart(cart);
    renderCartPage();
    renderCartDrawer();
  }

  function setQty(index, qty) {
    var cart = getCart();
    if (!cart[index]) return;
    if (qty <= 0) {
      removeFromCart(index);
      return;
    }
    cart[index].qty = qty;
    saveCart(cart);
    renderCartPage();
    renderCartDrawer();
  }

  var GROW_ELIGIBLE_PRODUCT_TYPES = [
    "poster",
    "framed-print",
    "canvas",
    "apparel",
    "hoodie",
    "crop-hoodie",
    "muscle-shirt",
    "t-shirt",
    "sticker",
    "print-club",
  ];

  function isGrowTestEligible(cart, currency) {
    if (!growTestEnabled) return false;
    if (currency !== "ILS" || cart.length === 0) return false;
    return cart.every(function (item) {
      return !!item.artworkSlug &&
        GROW_ELIGIBLE_PRODUCT_TYPES.indexOf(item.productType) !== -1 &&
        Number.isInteger(item.qty) &&
        item.qty >= 1 &&
        item.qty <= 10;
    });
  }

  function isFiniteShippingValue(value) {
    return value !== "" && value !== null && value !== undefined && Number.isFinite(Number(value));
  }

  function hasVariantShipping(cart, currency) {
    var suffix = currency === "USD" ? "USD" : "ILS";
    return cart.length > 0 && cart.every(function (item) {
      return isFiniteShippingValue(item["shippingFirst" + suffix]) &&
        isFiniteShippingValue(item["shippingAdditional" + suffix]) &&
        !!item.productType;
    });
  }

  function calculateVariantShipping(cart, currency) {
    var suffix = currency === "USD" ? "USD" : "ILS";
    var groups = {};

    cart.forEach(function (item) {
      var key = item.productType;
      if (!groups[key]) groups[key] = [];
      for (var index = 0; index < item.qty; index += 1) {
        groups[key].push({
          first: Number(item["shippingFirst" + suffix]),
          additional: Number(item["shippingAdditional" + suffix]),
        });
      }
    });

    var total = Object.keys(groups).reduce(function (sum, key) {
      var units = groups[key].sort(function (a, b) {
        return b.first - a.first;
      });
      if (!units.length) return sum;
      return sum + units[0].first + units.slice(1).reduce(function (groupSum, unit) {
        return groupSum + unit.additional;
      }, 0);
    }, 0);

    return Math.round(total * 100) / 100;
  }

  function renderCartPage() {
    var root = document.getElementById("cart-root");
    if (!root) return;
    var cart = hydrateCart(getCart());
    var currency = getCurrency();
    var itemsEl = document.getElementById("cart-items");
    var emptyEl = document.getElementById("cart-empty");
    var summaryEl = document.getElementById("cart-summary");
    var customerForm = document.getElementById("cart-customer-form");

    document.querySelectorAll(".js-currency-toggle").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.currency === currency);
    });

    if (cart.length === 0) {
      itemsEl.innerHTML = "";
      emptyEl.hidden = false;
      summaryEl.hidden = true;
      if (customerForm) customerForm.hidden = true;
      clearOrderId(CART_ORDER_ID_KEY);
      return;
    }
    emptyEl.hidden = true;
    summaryEl.hidden = false;
    if (customerForm) customerForm.hidden = false;

    // Print Club needs an email: the monthly continuation link is sent there.
    var emailField = document.getElementById("customer-email");
    var emailLabel = document.querySelector('label[for="customer-email"]');
    var needsEmail = cart.some(function (item) { return item.productType === "print-club"; });
    if (emailField) emailField.required = needsEmail;
    // Print Club is sold in shekels only and has no sizes to convert.
    var currencyToggle = document.querySelector(".cart-currency-toggle");
    if (currencyToggle) currencyToggle.style.display = needsEmail ? "none" : "";
    if (emailLabel) {
      emailLabel.textContent = needsEmail
        ? (isEn() ? "Email *" : "דוא\"ל *")
        : (isEn() ? "Email (optional)" : "דוא\"ל (לא חובה)");
    }

    itemsEl.innerHTML = "";
    cart.forEach(function (item, index) {
      var li = document.createElement("li");
      li.className = "cart-line";

      var thumbLink = document.createElement("a");
      thumbLink.className = "cart-line-thumb";
      thumbLink.href = itemHref(item, item.artworkSlug);
      thumbLink.setAttribute("aria-label", (isEn() ? "Back to the product page for " : "חזרה לעמוד המוצר ") + item.artworkName);
      var thumb = document.createElement("img");
      thumb.src = item.image || "";
      thumb.alt = "";
      thumbLink.appendChild(thumb);

      var info = document.createElement("div");
      info.className = "cart-line-info";
      var productLink = document.createElement("a");
      productLink.className = "cart-line-title";
      productLink.href = itemHref(item, item.artworkSlug);
      productLink.textContent = bidiIsolate(item.artworkName);
      var span = document.createElement("span");
      span.textContent = bidiIsolate(
        item.materialName + " · " + sizeLabel(item, currency) +
        (item.frameName ? " · " + item.frameName : "")
      );
      info.appendChild(productLink);
      info.appendChild(span);

      var qtyWrap = document.createElement("div");
      qtyWrap.className = "cart-line-qty";
      var minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "js-qty-minus";
      minusBtn.dataset.index = index;
      minusBtn.setAttribute("aria-label", isEn() ? "Decrease quantity" : "הפחתת כמות");
      minusBtn.textContent = "−";
      var qtySpan = document.createElement("span");
      qtySpan.textContent = item.qty;
      var plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "js-qty-plus";
      plusBtn.dataset.index = index;
      plusBtn.setAttribute("aria-label", isEn() ? "Increase quantity" : "הוספת כמות");
      plusBtn.textContent = "+";
      qtyWrap.appendChild(minusBtn);
      qtyWrap.appendChild(qtySpan);
      qtyWrap.appendChild(plusBtn);

      var priceDiv = document.createElement("div");
      priceDiv.className = "cart-line-price";
      priceDiv.textContent = formatPrice(item, currency);

      var removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "cart-line-remove js-remove";
      removeBtn.dataset.index = index;
      removeBtn.setAttribute("aria-label", isEn() ? "Remove from cart" : "הסרה מהעגלה");
      removeBtn.textContent = "✕";

      li.appendChild(thumbLink);
      li.appendChild(info);
      li.appendChild(qtyWrap);
      li.appendChild(priceDiv);
      li.appendChild(removeBtn);
      itemsEl.appendChild(li);
    });

    var subtotal = cart.reduce(function (sum, item) {
      var price = currency === "USD" ? item.priceUSD : item.priceILS;
      return sum + price * item.qty;
    }, 0);

    var shipping = 0;
    var shippingLabel = "";
    if (hasVariantShipping(cart, currency)) {
      shipping = calculateVariantShipping(cart, currency);
      shippingLabel = formatAmount(shipping, currency);
    } else {
      shippingLabel = isEn() ? "Calculated at checkout" : "יחושב בתשלום";
    }

    // Coupons only apply to the real (ILS) Grow checkout, same currency
    // restriction as the checkout button itself.
    var discount = (appliedCoupon && currency === "ILS") ? appliedCoupon.discountILS : 0;
    var total = subtotal - discount + shipping;

    document.getElementById("cart-subtotal").textContent = formatAmount(subtotal, currency);
    document.getElementById("cart-shipping").textContent = shippingLabel;
    document.getElementById("cart-total").textContent = formatAmount(total, currency);

    var discountRow = document.getElementById("cart-discount-row");
    if (discountRow) {
      discountRow.hidden = !discount;
      if (discount) {
        document.getElementById("cart-discount").textContent = "-" + formatAmount(discount, currency);
      }
    }

    var waLines = cart
      .map(function (item) {
        return "- " + item.artworkName + " (" + item.materialName + ", " + sizeLabel(item, currency) +
          (item.frameName ? ", " + item.frameName : "") + ") × " + item.qty;
      })
      .join("\n");
    var customer = getCustomer();
    var orderId = getOrCreateOrderId(CART_ORDER_ID_KEY);

    saveLastOrder({
      orderId: orderId,
      createdAt: new Date().toISOString(),
      kind: "prints",
      currency: currency,
      items: cart.map(function (item) {
        var unitPrice = currency === "USD" ? item.priceUSD : item.priceILS;
        return {
          artworkSlug: item.artworkSlug,
          artworkName: item.artworkName,
          material: item.material,
          materialName: item.materialName,
          productType: item.productType || "",
          catalogNumber: item.catalogNumber || "",
          frame: item.frame || "none",
          frameName: item.frameName || "",
          sizeId: item.sizeId,
          sizeLabel: sizeLabel(item, currency),
          qty: item.qty,
          unitPrice: unitPrice,
          lineTotal: unitPrice * item.qty,
        };
      }),
      customer: customer,
      subtotal: subtotal,
      shipping: shipping,
      total: total,
    });

    var customerLines = customerLinesText(customer);
    var message = isEn()
      ? "Hi Gal, I'd love to order art prints:\n" +
        "Order number: " + orderId + "\n" +
        waLines +
        "\nTotal: " + (currency === "USD" ? "$" + total : total + " ₪") +
        customerLines +
        "\nI made/will make a bank transfer per the details on the site."
      : "שלום גל, אשמח להזמין הדפסים אמנותיים:\n" +
        "מספר הזמנה: " + orderId + "\n" +
        waLines +
        "\nסה\"כ: " + (currency === "USD" ? "$" + total : total + " ₪") +
        customerLines +
        "\nביצעתי/אבצע העברה בנקאית לפרטים באתר.";
    var waBtn = document.getElementById("cart-whatsapp");
    if (waBtn) {
      var waNumber = document.body.dataset.whatsapp || "972552902934";
      waBtn.href = "https://wa.me/" + waNumber + "?text=" + encodeURIComponent(message);
    }
    var growBtn = document.getElementById("cart-grow-checkout");
    var growError = document.getElementById("cart-grow-error");
    var bankNote = document.getElementById("cart-bank-note");
    var bankDetails = document.getElementById("cart-bank-details");
    var growEligible = isGrowTestEligible(cart, currency);
    if (growBtn) growBtn.hidden = !growEligible;
    if (waBtn) waBtn.hidden = growEligible;
    if (bankNote) bankNote.hidden = growEligible;
    if (bankDetails) bankDetails.hidden = growEligible;
    if (growError && !growEligible) {
      growError.hidden = true;
      growError.textContent = "";
    }
  }

  document.addEventListener("click", function (e) {
    var waLink = e.target.closest(".js-whatsapp");
    if (waLink) {
      gtagEvent("whatsapp_click", {
        link_url: waLink.href,
        option: waLink.dataset.option || "",
      });
    }
  });

  document.addEventListener("click", async function (e) {
    var addBtn = e.target.closest(".js-add-to-cart");
    if (addBtn) {
      var wrap = addBtn.closest("[data-artwork-slug]");
      var option = getSelectedProductOption(wrap);
      if (!option || option.disabled || !option.value) return;
      var qtyEl = wrap.querySelector(".js-order-qty");
      var orderQty = qtyEl ? parseInt(qtyEl.textContent, 10) || 1 : 1;
      addToCart(buildCartItemFromDataset(wrap, option.dataset, orderQty));
      openCartDrawer();
      return;
    }

    var headerCart = e.target.closest(".header-cart");
    if (headerCart) {
      e.preventDefault();
      openCartDrawer();
      return;
    }

    if (e.target.closest(".js-cart-drawer-close")) {
      closeCartDrawer();
      return;
    }

    var couponBtn = e.target.closest("#cart-coupon-apply");
    if (couponBtn) {
      var couponInput = document.getElementById("cart-coupon-code");
      var couponMessage = document.getElementById("cart-coupon-message");
      var code = couponInput ? couponInput.value.trim() : "";
      if (!code) return;

      var couponCart = getCart();
      var couponCurrency = getCurrency();
      var couponSubtotal = couponCart.reduce(function (sum, item) {
        var price = couponCurrency === "USD" ? item.priceUSD : item.priceILS;
        return sum + price * item.qty;
      }, 0);

      couponBtn.disabled = true;
      couponBtn.textContent = isEn() ? "Checking..." : "בודק...";

      try {
        var couponResponse = await fetch(WORKER_ORIGIN + "/payments/coupons/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: code,
            phone: (getCustomer().phone || ""),
            subtotal: couponSubtotal,
          }),
        });
        var couponBody = await couponResponse.json();
        if (couponResponse.ok && couponBody.valid) {
          appliedCoupon = {
            code: couponBody.code,
            percentOff: couponBody.percentOff,
            discountILS: couponBody.discountILS,
          };
          if (couponMessage) {
            couponMessage.hidden = false;
            couponMessage.className = "cart-coupon-message is-success";
            couponMessage.textContent = isEn()
              ? "Code applied: " + couponBody.percentOff + "% off"
              : "קוד הופעל: " + couponBody.percentOff + "% הנחה";
          }
        } else {
          appliedCoupon = null;
          if (couponMessage) {
            couponMessage.hidden = false;
            couponMessage.className = "cart-coupon-message is-error";
            couponMessage.textContent = (couponBody && couponBody.error) || (isEn() ? "Invalid coupon code" : "קוד קופון לא תקין");
          }
        }
      } catch (error) {
        appliedCoupon = null;
        if (couponMessage) {
          couponMessage.hidden = false;
          couponMessage.className = "cart-coupon-message is-error";
          couponMessage.textContent = isEn() ? "Network error - please try again" : "שגיאת רשת - נסו שוב";
        }
      }

      couponBtn.disabled = false;
      couponBtn.textContent = isEn() ? "Apply" : "החל";
      renderCartPage();
      return;
    }

    var currencyBtn = e.target.closest(".js-currency-toggle");
    if (currencyBtn) {
      setCurrency(currencyBtn.dataset.currency);
      document.querySelectorAll(".js-currency-toggle").forEach(function (btn) {
        btn.classList.toggle("active", btn.dataset.currency === getCurrency());
      });
      document.querySelectorAll("[data-artwork-slug]").forEach(function (w) {
        // buildOptionCards() below fully rebuilds the card elements, which
        // would silently wipe any multi-select checkmarks - carry the
        // selected values across the rebuild.
        var wasMultiSelect = isMultiSelectMode(w);
        var selectedValues = wasMultiSelect
          ? getMultiSelectedCards(w).map(function (card) { return card.dataset.value; })
          : [];

        if (isPrintfulDriven(w)) populatePrintfulSizes(w);
        else populateSizeOptions(w);
        buildOptionCards(w);
        updateLivePrice(w);
        var cardsContainer = w.querySelector(".print-order-cards");
        var sizeSelect = w.querySelector(".js-size-select");
        if (cardsContainer && sizeSelect) markActiveCard(cardsContainer, sizeSelect.value);

        if (wasMultiSelect && cardsContainer) {
          selectedValues.forEach(function (value) {
            var card = cardsContainer.querySelector('.option-card[data-value="' + value + '"]');
            if (card) card.classList.add("is-multi-selected");
          });
          renderMultiSelectSummary(w);
        }
      });
      renderCartPage();
      return;
    }

    var orderQtyMinus = e.target.closest(".js-order-qty-minus");
    if (orderQtyMinus) {
      var owrap = orderQtyMinus.closest("[data-artwork-slug]");
      var oqtyEl = owrap.querySelector(".js-order-qty");
      oqtyEl.textContent = Math.max(1, (parseInt(oqtyEl.textContent, 10) || 1) - 1);
      updateLivePrice(owrap);
      return;
    }

    var orderQtyPlus = e.target.closest(".js-order-qty-plus");
    if (orderQtyPlus) {
      var pwrap = orderQtyPlus.closest("[data-artwork-slug]");
      var pqtyEl = pwrap.querySelector(".js-order-qty");
      pqtyEl.textContent = (parseInt(pqtyEl.textContent, 10) || 1) + 1;
      updateLivePrice(pwrap);
      return;
    }

    var minusBtn = e.target.closest(".js-qty-minus");
    if (minusBtn) {
      var cart1 = getCart();
      var i1 = parseInt(minusBtn.dataset.index, 10);
      setQty(i1, cart1[i1].qty - 1);
      return;
    }

    var plusBtn = e.target.closest(".js-qty-plus");
    if (plusBtn) {
      var cart2 = getCart();
      var i2 = parseInt(plusBtn.dataset.index, 10);
      setQty(i2, cart2[i2].qty + 1);
      return;
    }

    var removeBtn = e.target.closest(".js-remove");
    if (removeBtn) {
      removeFromCart(parseInt(removeBtn.dataset.index, 10));
      return;
    }

    var growBtn = e.target.closest("#cart-grow-checkout");
    if (growBtn) {
      var growForm = document.getElementById("cart-customer-form");
      if (growForm && !growForm.reportValidity()) return;

      var growCart = getCart();
      if (!isGrowTestEligible(growCart, getCurrency())) return;

      var growCustomer = getCustomer();
      var growError = document.getElementById("cart-grow-error");
      var originalLabel = growBtn.innerHTML;
      growBtn.disabled = true;
      growBtn.textContent = isEn() ? "Creating payment link..." : "יוצר קישור תשלום...";
      if (growError) {
        growError.hidden = true;
        growError.textContent = "";
      }

      gtagEvent("begin_checkout", {
        currency: getCurrency(),
        value: growCart.reduce(function (sum, item) {
          return sum + (getCurrency() === "USD" ? item.priceUSD : item.priceILS) * item.qty;
        }, 0),
        items: growCart.map(function (item) {
          return {
            item_id: item.artworkSlug,
            item_name: item.artworkName,
            item_variant: item.materialName,
            price: getCurrency() === "USD" ? item.priceUSD : item.priceILS,
            quantity: item.qty,
          };
        }),
      });

      try {
        var paymentResponse = await fetch(
          "https://disegni-cms-oauth.galdisegniart.workers.dev/payments/grow/create",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              idempotencyKey: getGrowIdempotencyKey(),
              couponCode: appliedCoupon ? appliedCoupon.code : undefined,
              items: growCart.map(function (item) {
                return {
                  artworkSlug: item.artworkSlug,
                  productType: item.productType,
                  sizeId: item.sizeId,
                  quantity: item.qty,
                  imageUrl: item.paymentImage ? new URL(item.paymentImage, window.location.origin).href : "",
                };
              }),
              customer: {
                fullName: growCustomer.name || "",
                phone: growCustomer.phone || "",
                email: growCustomer.email || "",
                address: growCustomer.address || "",
              },
            }),
          }
        );
        var paymentBody = await paymentResponse.json();
        if (!paymentResponse.ok || !paymentBody.paymentUrl) {
          // The server's error field is itself an English identifier - on
          // Hebrew pages that gets mapped to a friendly Hebrew sentence
          // below; on English pages it's already readable as-is.
          var serverErrorMessages = {
            "Valid customer name and Israeli phone are required": "יש להזין שם מלא וטלפון ישראלי תקין (לדוגמה 0501234567, בלי +972 ובלי מקפים).",
            "Product is not available for payment testing": "המוצר או הכמות שבחרתם אינם זמינים כרגע לבדיקת תשלום.",
            "Payment service is not configured": "שירות התשלום אינו מוגדר כרגע בצד השרת.",
            "Payment service is unavailable": "שירות התשלום אינו זמין כרגע, נסו שוב בעוד רגע.",
            "Payment service rejected the request": "שירות התשלום דחה את הבקשה.",
            "Payment service returned an invalid response": "שירות התשלום החזיר תשובה לא תקינה.",
            "Payment service did not return a valid payment link": "שירות התשלום לא החזיר קישור תשלום תקין.",
            "Payment testing is not currently enabled": "אפשרות התשלום אינה זמינה כרגע.",
            "Too many requests, please try again shortly": "יותר מדי ניסיונות, נסו שוב בעוד כמה דקות.",
          };
          var fallbackError = isEn() ? "Could not create a payment link right now." : "לא ניתן ליצור כרגע קישור תשלום.";
          throw new Error(
            isEn()
              ? (paymentBody && paymentBody.error) || fallbackError
              : (paymentBody && serverErrorMessages[paymentBody.error]) ||
                (paymentBody && paymentBody.error) ||
                fallbackError
          );
        }
        // Grow's redirect back to successUrl doesn't reliably preserve the
        // ?order= query param, so stash it here too as a fallback for the
        // thank-you page to read.
        if (paymentBody.orderId) {
          sessionStorage.setItem("disegniGrowOrderId", paymentBody.orderId);
        }
        window.location.assign(paymentBody.paymentUrl);
      } catch (error) {
        if (growError) {
          growError.textContent = error.message || (isEn() ? "An error occurred while creating the payment." : "אירעה שגיאה ביצירת התשלום.");
          growError.hidden = false;
        }
        growBtn.disabled = false;
        growBtn.innerHTML = originalLabel;
      }
      return;
    }

    var waBtn2 = e.target.closest("#cart-whatsapp, .js-original-whatsapp");
    if (waBtn2) {
      var form = document.getElementById("cart-customer-form");
      if (form && !form.reportValidity()) {
        e.preventDefault();
      }
      return;
    }
  });

  document.addEventListener("change", function (e) {
    if (e.target.classList.contains("js-size-select")) {
      var sizeWrap = e.target.closest("[data-artwork-slug]");
      if (isPrintfulDriven(sizeWrap)) {
        updateLivePrice(sizeWrap);
        notifyProductGallery(sizeWrap);
        return;
      }
    }
    if (e.target.classList.contains("js-style-select")) {
      var swrap = e.target.closest("[data-artwork-slug]");
      if (!swrap) return;
      if (isPrintfulDriven(swrap)) {
        populatePrintfulSizes(swrap);
        updateLivePrice(swrap);
        notifyProductGallery(swrap);
        return;
      }
      populateSizeOptions(swrap);
      var snoteEl = swrap.querySelector(".js-print-order-note");
      if (snoteEl) snoteEl.textContent = "";
      updateLivePrice(swrap);
      return;
    }
    if (!e.target.classList.contains("js-size-select")) return;
    var wrap = e.target.closest("[data-artwork-slug]");
    if (!wrap) return;
    var noteEl = wrap.querySelector(".js-print-order-note");
    var option = e.target.options[e.target.selectedIndex];
    if (noteEl && option) noteEl.textContent = option.dataset.note || "";
    updateLivePrice(wrap);
    notifyProductGallery(wrap);
  });

  function trapFocus(container, e) {
    var focusable = container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeCartDrawer();
    if (e.key === "Tab") {
      var drawer = document.getElementById("cart-drawer");
      if (drawer && drawer.getAttribute("aria-hidden") === "false") {
        trapFocus(drawer, e);
      }
    }
  });

  function isPrintfulDriven(wrap) {
    return !!(wrap && wrap.querySelector(".js-printful-options"));
  }

  function getPrintfulOptions(wrap) {
    var data = wrap.querySelector(".js-printful-options");
    if (!data) return [];
    try {
      return JSON.parse(data.textContent) || [];
    } catch (e) {
      return [];
    }
  }

  function uniqueBy(items, key) {
    var seen = {};
    return items.filter(function (item) {
      var value = item[key];
      if (seen[value]) return false;
      seen[value] = true;
      return true;
    });
  }

  function populatePrintfulTypes(wrap) {
    var select = wrap.querySelector(".js-style-select");
    var previous = select.value;
    var types = uniqueBy(getPrintfulOptions(wrap), "productType");
    var typeOrder = { poster: 0, canvas: 1, "framed-print": 2 };
    types.sort(function (a, b) {
      return typeOrder[a.productType] - typeOrder[b.productType];
    });
    select.innerHTML = '<option value="">בחרו סוג הדפס</option>';
    types.forEach(function (item) {
      var option = document.createElement("option");
      option.value = item.productType;
      option.textContent = item.productTypeName;
      select.appendChild(option);
    });
    select.value = types.some(function (item) { return item.productType === previous; }) ? previous : "";
    select.disabled = false;
    populatePrintfulSizes(wrap);
  }

  function populatePrintfulSizes(wrap) {
    var productType = wrap.querySelector(".js-style-select").value;
    var select = wrap.querySelector(".js-size-select");
    var previous = select.value;
    var currency = getCurrency();
    var variants = getPrintfulOptions(wrap).filter(function (item) {
      return item.productType === productType;
    });
    variants.sort(function (a, b) {
      return parseInt(a.sizeId, 10) - parseInt(b.sizeId, 10);
    });
    select.innerHTML = '<option value="">בחרו גודל</option>';
    variants.forEach(function (item) {
      var option = document.createElement("option");
      option.value = item.productId + ":" + (item.syncVariantId || item.sizeId);
      option.textContent = currency === "USD" ? item.labelIn : item.labelCm;
      option.dataset.material = item.style;
      option.dataset.materialName = item.productTypeName;
      option.dataset.productType = item.productType;
      option.dataset.paymentImage = item.paymentImage || wrap.dataset.paymentImage || "";
      option.dataset.frame = item.frame;
      option.dataset.frameColor = item.frameColor || (item.frame === "framed" ? "black" : "");
      option.dataset.frameName = "";
      option.dataset.sizeId = item.sizeId;
      option.dataset.catalogNumber = item.catalogNumber || "";
      option.dataset.labelIn = item.labelIn;
      option.dataset.labelCm = item.labelCm;
      option.dataset.priceIls = item.priceILS || "";
      option.dataset.priceUsd = item.priceUSD || "";
      option.dataset.shippingFirstIls = item.shippingFirstILS || "";
      option.dataset.shippingAdditionalIls = item.shippingAdditionalILS || "";
      option.dataset.shippingFirstUsd = item.shippingFirstUSD || "";
      option.dataset.shippingAdditionalUsd = item.shippingAdditionalUSD || "";
      option.dataset.productId = item.productId;
      option.dataset.syncVariantId = item.syncVariantId || "";
      select.appendChild(option);
    });
    var matching = variants.some(function (item) {
      return item.productId + ":" + (item.syncVariantId || item.sizeId) === previous;
    });
    select.value = matching ? previous : "";
    select.disabled = !productType;
  }

  function clearGeneratedCards(container) {
    Array.prototype.slice.call(container.querySelectorAll(".option-card[data-value]")).forEach(function (card) {
      card.remove();
    });
  }

  function markActiveCard(container, value) {
    Array.prototype.forEach.call(container.querySelectorAll(".option-card[data-value]"), function (card) {
      var active = card.dataset.value === value;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });
    var wrap = container.closest("[data-artwork-slug]");
    var clearBtn = wrap && wrap.querySelector(".js-clear-selection");
    if (clearBtn) clearBtn.hidden = !value;
  }

  function clearSelection(wrap) {
    var styleSelect = wrap.querySelector(".js-style-select");
    var sizeSelect = wrap.querySelector(".js-size-select");
    if (!styleSelect || !sizeSelect) return;
    styleSelect.value = "";
    sizeSelect.innerHTML = "";
    sizeSelect.disabled = true;
    var cardsContainer = wrap.querySelector(".print-order-cards");
    if (cardsContainer) markActiveCard(cardsContainer, "");
    styleSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function isMultiSelectMode(wrap) {
    return wrap.classList.contains("is-multiselect-active");
  }

  function getMultiSelectedCards(wrap) {
    var container = wrap.querySelector(".print-order-cards");
    return container
      ? Array.prototype.slice.call(container.querySelectorAll(".option-card.is-multi-selected"))
      : [];
  }

  function toggleMultiSelectUI(wrap, active) {
    var qtyField = wrap.querySelector(".print-order-qty-field");
    var addBtn = wrap.querySelector(".js-add-to-cart");
    var priceEl = wrap.querySelector(".print-order-price");
    var summary = wrap.querySelector(".print-order-multiselect-summary");
    if (qtyField) qtyField.hidden = active;
    if (addBtn) addBtn.hidden = active;
    if (priceEl) priceEl.hidden = active;
    if (summary) summary.hidden = !active;
  }

  function renderMultiSelectSummary(wrap) {
    var countEl = wrap.querySelector(".js-multiselect-count");
    var addAllBtn = wrap.querySelector(".js-add-all-to-cart");
    var summary = wrap.querySelector(".print-order-multiselect-summary");
    var clearBtn = wrap.querySelector(".js-clear-selection");
    var cards = getMultiSelectedCards(wrap);
    var currency = getCurrency();
    var total = 0;
    cards.forEach(function (card) {
      var price = currency === "USD" ? parseFloat(card.dataset.priceUsd) : parseFloat(card.dataset.priceIls);
      if (Number.isFinite(price)) total += price;
    });
    if (clearBtn) clearBtn.hidden = cards.length === 0;
    if (countEl) {
      var template = (summary && summary.dataset.template) || '{count} פריטים נבחרו · סה"כ {total}';
      var hint = (summary && summary.dataset.hint) || "";
      var totalText = currency === "USD" ? "$" + total : total + " ₪";
      countEl.textContent = cards.length
        ? template.replace("{count}", cards.length).replace("{total}", totalText)
        : hint;
    }
    if (addAllBtn) addAllBtn.disabled = cards.length === 0;
  }

  // Unified pointer handling (mouse + touch) for "long-press to enter
  // multi-select". Returns a function the card's own click handler calls
  // first: if it returns true, the long-press already handled this
  // interaction and the normal single-select click must be suppressed.
  function attachLongPressToCard(wrap, card, onLongPress) {
    var LONG_PRESS_MS = 500;
    var MOVE_THRESHOLD_PX = 10;
    var timer = null;
    var startX = 0;
    var startY = 0;
    var fired = false;

    function cancelTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    card.addEventListener("pointerdown", function (e) {
      if (isMultiSelectMode(wrap)) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      cancelTimer();
      timer = setTimeout(function () {
        timer = null;
        fired = true;
        onLongPress();
      }, LONG_PRESS_MS);
    });
    card.addEventListener("pointermove", function (e) {
      if (!timer) return;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (Math.sqrt(dx * dx + dy * dy) > MOVE_THRESHOLD_PX) cancelTimer();
    });
    card.addEventListener("pointerup", cancelTimer);
    card.addEventListener("pointercancel", function () {
      cancelTimer();
      fired = false;
    });
    card.addEventListener("contextmenu", function (e) {
      if (timer || fired) e.preventDefault();
    });

    return function wasLongPress() {
      if (fired) {
        fired = false;
        return true;
      }
      return false;
    };
  }

  function toggleMultiSelectCard(wrap, card) {
    var selected = card.classList.toggle("is-multi-selected");
    card.setAttribute("aria-pressed", selected ? "true" : "false");
    renderMultiSelectSummary(wrap);
  }

  function enterMultiSelect(wrap) {
    if (isMultiSelectMode(wrap)) return;
    clearSelection(wrap);
    wrap.classList.add("is-multiselect-active");
    var cardsContainer = wrap.querySelector(".print-order-cards");
    if (cardsContainer) cardsContainer.classList.add("is-multiselect");
    var toggleBtn = wrap.querySelector(".js-toggle-multiselect");
    if (toggleBtn) toggleBtn.classList.add("is-active");
    toggleMultiSelectUI(wrap, true);
    renderMultiSelectSummary(wrap);
  }

  function exitMultiSelect(wrap) {
    if (!isMultiSelectMode(wrap)) return;
    wrap.classList.remove("is-multiselect-active");
    var cardsContainer = wrap.querySelector(".print-order-cards");
    if (cardsContainer) {
      cardsContainer.classList.remove("is-multiselect");
      getMultiSelectedCards(wrap).forEach(function (card) {
        card.classList.remove("is-multi-selected");
        card.setAttribute("aria-pressed", "false");
      });
    }
    var toggleBtn = wrap.querySelector(".js-toggle-multiselect");
    if (toggleBtn) toggleBtn.classList.remove("is-active");
    toggleMultiSelectUI(wrap, false);
  }

  function buildCartItemFromDataset(wrap, dataset, qty) {
    return {
      artworkSlug: wrap.dataset.artworkSlug,
      artworkName: wrap.dataset.artworkName,
      image: wrap.dataset.artworkImage || "",
      paymentImage: dataset.paymentImage || wrap.dataset.paymentImage || "",
      material: dataset.material,
      materialName: dataset.materialName,
      productType: dataset.productType || "",
      frame: dataset.frame || "none",
      frameName: dataset.frameName || "",
      sizeId: dataset.sizeId,
      catalogNumber: dataset.catalogNumber || "",
      labelIn: dataset.labelIn,
      labelCm: dataset.labelCm,
      priceILS: parseFloat(dataset.priceIls),
      priceUSD: parseFloat(dataset.priceUsd),
      shippingFirstILS: parseFloat(dataset.shippingFirstIls),
      shippingAdditionalILS: parseFloat(dataset.shippingAdditionalIls),
      shippingFirstUSD: parseFloat(dataset.shippingFirstUsd),
      shippingAdditionalUSD: parseFloat(dataset.shippingAdditionalUsd),
      qty: qty,
    };
  }

  function selectPrintfulVariant(wrap, item) {
    var styleSelect = wrap.querySelector(".js-style-select");
    var sizeSelect = wrap.querySelector(".js-size-select");
    styleSelect.value = item.productType;
    populatePrintfulSizes(wrap);
    sizeSelect.value = item.productId + ":" + (item.syncVariantId || item.sizeId);
    styleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    sizeSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function selectMaterialVariant(wrap, materialId, sizeValue) {
    var styleSelect = wrap.querySelector(".js-style-select");
    var sizeSelect = wrap.querySelector(".js-size-select");
    styleSelect.value = materialId;
    populateSizeOptions(wrap);
    sizeSelect.value = sizeValue;
    styleSelect.dispatchEvent(new Event("change", { bubbles: true }));
    sizeSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function getOptionThumbnails(wrap) {
    var data = wrap.querySelector(".js-option-thumbnails");
    if (!data) return {};
    try {
      return JSON.parse(data.textContent) || {};
    } catch (e) {
      return {};
    }
  }

  function buildOptionCards(wrap) {
    var container = wrap.querySelector(".print-order-cards");
    if (!container) return;
    clearGeneratedCards(container);
    var currency = getCurrency();
    var typeOrder = { poster: 0, canvas: 1, "framed-print": 2 };
    var thumbnails = getOptionThumbnails(wrap);
    var frag = document.createDocumentFragment();

    if (isPrintfulDriven(wrap)) {
      var options = getPrintfulOptions(wrap).slice().sort(function (a, b) {
        var byType = (typeOrder[a.productType] || 0) - (typeOrder[b.productType] || 0);
        if (byType !== 0) return byType;
        return parseInt(a.sizeId, 10) - parseInt(b.sizeId, 10);
      });
      options.forEach(function (item) {
        var price = currency === "USD" ? item.priceUSD : item.priceILS;
        if (!Number.isFinite(Number(price))) return;
        var value = item.productId + ":" + (item.syncVariantId || item.sizeId);
        var thumb = thumbnails[item.productType] || "";
        var card = document.createElement("button");
        card.type = "button";
        card.className = "option-card";
        card.dataset.value = value;
        card.setAttribute("aria-pressed", "false");
        card.dataset.material = item.style || "";
        card.dataset.materialName = item.productTypeName || "";
        card.dataset.productType = item.productType || "";
        card.dataset.paymentImage = item.paymentImage || wrap.dataset.paymentImage || "";
        card.dataset.frame = item.frame || "";
        card.dataset.frameColor = item.frameColor || (item.frame === "framed" ? "black" : "");
        card.dataset.frameName = "";
        card.dataset.sizeId = item.sizeId || "";
        card.dataset.catalogNumber = item.catalogNumber || "";
        card.dataset.labelIn = item.labelIn || "";
        card.dataset.labelCm = item.labelCm || "";
        card.dataset.priceIls = item.priceILS || "";
        card.dataset.priceUsd = item.priceUSD || "";
        card.dataset.shippingFirstIls = item.shippingFirstILS || "";
        card.dataset.shippingAdditionalIls = item.shippingAdditionalILS || "";
        card.dataset.shippingFirstUsd = item.shippingFirstUSD || "";
        card.dataset.shippingAdditionalUsd = item.shippingAdditionalUSD || "";
        card.innerHTML =
          (thumb ? '<img class="option-card-image" src="' + thumb + '" alt="" loading="lazy">' : '') +
          '<span class="option-card-text">' +
          '<span class="option-card-label">' + item.productTypeName + '</span>' +
          '<span class="option-card-meta">' + (currency === "USD" ? item.labelIn : item.labelCm) + '</span>' +
          '<span class="option-card-price">' + (currency === "USD" ? "$" + price : price + " ₪") + '</span>' +
          '</span>';
        var wasLongPress = attachLongPressToCard(wrap, card, function () {
          enterMultiSelect(wrap);
          toggleMultiSelectCard(wrap, card);
        });
        card.addEventListener("click", function (e) {
          if (wasLongPress()) {
            e.preventDefault();
            return;
          }
          if (isMultiSelectMode(wrap)) {
            toggleMultiSelectCard(wrap, card);
            return;
          }
          selectPrintfulVariant(wrap, item);
          markActiveCard(container, value);
        });
        frag.appendChild(card);
      });
    } else {
      var dataSelect = wrap.querySelector(".js-size-data");
      if (dataSelect) {
        Array.prototype.forEach.call(dataSelect.options, function (opt) {
          if (opt.disabled || !opt.value) return;
          var price = currency === "USD" ? opt.dataset.priceUsd : opt.dataset.priceIls;
          if (!Number.isFinite(Number(price))) return;
          var materialType = opt.dataset.material === "paper" ? "poster" : opt.dataset.material;
          var thumb = thumbnails[materialType] || "";
          var card = document.createElement("button");
          card.type = "button";
          card.className = "option-card";
          card.dataset.value = opt.value;
          card.setAttribute("aria-pressed", "false");
          card.dataset.material = opt.dataset.material || "";
          card.dataset.materialName = opt.dataset.materialName || "";
          card.dataset.productType = opt.dataset.productType || "";
          card.dataset.paymentImage = opt.dataset.paymentImage || wrap.dataset.paymentImage || "";
          card.dataset.sizeId = opt.dataset.sizeId || "";
          card.dataset.labelIn = opt.dataset.labelIn || "";
          card.dataset.labelCm = opt.dataset.labelCm || "";
          card.dataset.priceIls = opt.dataset.priceIls || "";
          card.dataset.priceUsd = opt.dataset.priceUsd || "";
          card.dataset.shippingFirstIls = opt.dataset.shippingFirstIls || "";
          card.dataset.shippingAdditionalIls = opt.dataset.shippingAdditionalIls || "";
          card.dataset.shippingFirstUsd = opt.dataset.shippingFirstUsd || "";
          card.dataset.shippingAdditionalUsd = opt.dataset.shippingAdditionalUsd || "";
          card.innerHTML =
            (thumb ? '<img class="option-card-image" src="' + thumb + '" alt="" loading="lazy">' : '') +
            '<span class="option-card-text">' +
            '<span class="option-card-label">' + opt.dataset.materialName + '</span>' +
            '<span class="option-card-meta">' + (currency === "USD" ? opt.dataset.labelIn : opt.dataset.labelCm) + '</span>' +
            '<span class="option-card-price">' + (currency === "USD" ? "$" + price : price + " ₪") + '</span>' +
            '</span>';
          var wasLongPress = attachLongPressToCard(wrap, card, function () {
            enterMultiSelect(wrap);
            toggleMultiSelectCard(wrap, card);
          });
          card.addEventListener("click", function (e) {
            if (wasLongPress()) {
              e.preventDefault();
              return;
            }
            if (isMultiSelectMode(wrap)) {
              toggleMultiSelectCard(wrap, card);
              return;
            }
            selectMaterialVariant(wrap, opt.dataset.material, opt.value);
            markActiveCard(container, opt.value);
          });
          frag.appendChild(card);
        });
      }
    }

    container.insertBefore(frag, container.firstChild);
  }

  function getSelectedProductOption(wrap) {
    var select = wrap.querySelector(".js-size-select");
    return select && select.options[select.selectedIndex];
  }

  function notifyProductGallery(wrap) {
    var styleSelect = wrap.querySelector(".js-style-select");
    var option = getSelectedProductOption(wrap);

    // Prints use two selects (style + size); apparel has one combined
    // size/type select, so there's no styleSelect to read productType from -
    // fall back to the selected option's own data-product-type instead.
    var productType = styleSelect && styleSelect.value
      ? styleSelect.value
      : (option && option.value ? option.dataset.productType || "" : "");
    if (!productType) return;

    document.dispatchEvent(new CustomEvent("product-options:change", {
      detail: {
        order: wrap,
        productType: productType,
        sizeId: option && option.value ? option.dataset.sizeId || "" : "",
        frameColor: option && option.value ? option.dataset.frameColor || "" : ""
      }
    }));
  }

  document.addEventListener("product-gallery:select", function (event) {
    var detail = event.detail || {};
    var grid = detail.gallery && detail.gallery.closest(".artwork-detail-grid");
    var wrap = grid && grid.querySelector("[data-artwork-slug]");
    if (!wrap || !isPrintfulDriven(wrap) || !detail.productType) return;

    var styleSelect = wrap.querySelector(".js-style-select");
    var sizeSelect = wrap.querySelector(".js-size-select");
    styleSelect.value = detail.productType;
    populatePrintfulSizes(wrap);

    if (detail.sizeId) {
      var matchingOption = Array.prototype.find.call(sizeSelect.options, function (option) {
        var colorMatches = !detail.frameColor ||
          !option.dataset.frameColor ||
          option.dataset.frameColor === detail.frameColor;
        return option.dataset.sizeId === detail.sizeId && colorMatches;
      });
      if (matchingOption) sizeSelect.value = matchingOption.value;
    }

    var cardsContainer = wrap.querySelector(".print-order-cards");
    if (cardsContainer) markActiveCard(cardsContainer, sizeSelect.value);
    updateLivePrice(wrap);
  });

  function populateSizeOptions(wrap) {
    var styleSelect = wrap.querySelector(".js-style-select");
    var sizeSelect = wrap.querySelector(".js-size-select");
    var dataSelect = wrap.querySelector(".js-size-data");
    if (!styleSelect || !sizeSelect || !dataSelect) return;

    var material = styleSelect.value;
    var previousValue = sizeSelect.value;
    sizeSelect.innerHTML = "";

    if (!material) {
      sizeSelect.disabled = true;
      var ph = document.createElement("option");
      ph.value = "";
      ph.textContent = isEn() ? "Choose a style first" : "בחרו סגנון קודם";
      ph.selected = true;
      sizeSelect.appendChild(ph);
      return;
    }

    sizeSelect.disabled = false;
    var placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = isEn() ? "Choose a size" : "בחרו גודל";
    sizeSelect.appendChild(placeholder);

    var currency = getCurrency();
    var matched = false;
    Array.prototype.forEach.call(dataSelect.options, function (opt) {
      if (opt.dataset.material !== material) return;
      var clone = document.createElement("option");
      clone.value = opt.value;
      clone.dataset.material = opt.dataset.material;
      clone.dataset.materialName = opt.dataset.materialName;
      clone.dataset.note = opt.dataset.note;
      clone.dataset.sizeId = opt.dataset.sizeId;
      clone.dataset.labelIn = opt.dataset.labelIn;
      clone.dataset.labelCm = opt.dataset.labelCm;
      clone.dataset.priceIls = opt.dataset.priceIls;
      clone.dataset.priceUsd = opt.dataset.priceUsd;
      clone.dataset.paymentImage = opt.dataset.paymentImage || wrap.dataset.paymentImage || "";
      // Without these the cart records productType "" and NaN shipping, which
      // silently priced shipping at 0 on every non-Printful product page.
      if (opt.dataset.productType) clone.dataset.productType = opt.dataset.productType;
      if (opt.dataset.shippingFirstIls) clone.dataset.shippingFirstIls = opt.dataset.shippingFirstIls;
      if (opt.dataset.shippingAdditionalIls) clone.dataset.shippingAdditionalIls = opt.dataset.shippingAdditionalIls;
      if (opt.dataset.shippingFirstUsd) clone.dataset.shippingFirstUsd = opt.dataset.shippingFirstUsd;
      if (opt.dataset.shippingAdditionalUsd) clone.dataset.shippingAdditionalUsd = opt.dataset.shippingAdditionalUsd;
      if (opt.disabled) clone.disabled = true;
      var label = currency === "USD" ? opt.dataset.labelIn : opt.dataset.labelCm;
      clone.textContent = label + (opt.disabled ? " (אזל)" : "");
      if (opt.value === previousValue) matched = true;
      sizeSelect.appendChild(clone);
    });

    sizeSelect.value = matched ? previousValue : "";
  }

  function updateLivePrice(wrap) {
    var priceEl = wrap.querySelector(".js-live-price");
    var addButton = wrap.querySelector(".js-add-to-cart");
    var option = getSelectedProductOption(wrap);
    if (!priceEl) return;
    if (!option || !option.value) {
      priceEl.textContent = "—";
      if (addButton) addButton.disabled = true;
      return;
    }
    var qtyEl = wrap.querySelector(".js-order-qty");
    var qty = qtyEl ? parseInt(qtyEl.textContent, 10) || 1 : 1;
    var currency = getCurrency();
    var unitPrice = currency === "USD" ? parseFloat(option.dataset.priceUsd) : parseFloat(option.dataset.priceIls);
    if (!Number.isFinite(unitPrice)) {
      priceEl.textContent = "—";
      if (addButton) addButton.disabled = true;
      return;
    }
    var total = unitPrice * qty;
    priceEl.textContent = currency === "USD" ? "$" + total : total + " ₪";
    if (addButton) addButton.disabled = false;
  }

  updateCartBadge();
  document.querySelectorAll(".js-currency-toggle").forEach(function (btn) {
    btn.classList.toggle("active", btn.dataset.currency === getCurrency());
  });
  loadCustomerForm();
  renderCartPage();
  if (document.getElementById("cart-root")) refreshGrowTestFlag();
  renderCartDrawer();
  document.querySelectorAll("[data-artwork-slug]").forEach(function (wrap) {
    if (isPrintfulDriven(wrap)) populatePrintfulTypes(wrap);
    buildOptionCards(wrap);
    updateLivePrice(wrap);
    var clearBtn = wrap.querySelector(".js-clear-selection");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (isMultiSelectMode(wrap)) {
          exitMultiSelect(wrap);
          return;
        }
        clearSelection(wrap);
      });
    }
    var toggleMultiSelectBtn = wrap.querySelector(".js-toggle-multiselect");
    if (toggleMultiSelectBtn) {
      var variantCardCount = wrap.querySelectorAll(".option-card[data-value]").length;
      toggleMultiSelectBtn.hidden = variantCardCount < 2;
      toggleMultiSelectBtn.addEventListener("click", function () {
        if (isMultiSelectMode(wrap)) {
          exitMultiSelect(wrap);
        } else {
          enterMultiSelect(wrap);
        }
      });
    }
    var addAllBtn = wrap.querySelector(".js-add-all-to-cart");
    if (addAllBtn) {
      addAllBtn.addEventListener("click", function () {
        var cards = getMultiSelectedCards(wrap);
        if (!cards.length) return;
        cards.forEach(function (card) {
          addToCart(buildCartItemFromDataset(wrap, card.dataset, 1));
        });
        openCartDrawer();
        exitMultiSelect(wrap);
      });
    }
  });
})();
