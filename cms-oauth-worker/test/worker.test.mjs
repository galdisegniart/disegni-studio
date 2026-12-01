import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.js";

const ENV = {
  SMARTBEE_TEST_API_BASE: "https://test.smartbee.example/api/v1",
  SMARTBEE_ALLOWED_ORIGINS: "https://disegni.studio",
  SMARTBEE_TEST_ACCESS_KEY: "test-access-key",
  SMARTBEE_TEST_CLIENT_ID: "test-client-id",
  SMARTBEE_TEST_PASSWORD: "test-password",
  SMARTBEE_PROVIDER_USER_TOKEN: "test-provider-token",
  SMARTBEE_API_BASE: "https://smartbee.example/api/v1",
  MAKE_BIT_RECEIPTS_SECRET: "test-bit-receipts-secret",
  SMARTBEE_CLIENT_ID: "live-client-id",
  SMARTBEE_PASSWORD: "live-password",
  SMARTBEE_LIVE_PROVIDER_USER_TOKEN: "live-provider-token",
  DISEGNI_ADMIN_PASSWORD: "simple-admin-password",
  GROW_TEST_ENABLED: "true",
};

function createMockKV() {
  const store = new Map();
  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt < Date.now()) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async put(key, value, options = {}) {
      const expiresAt = options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
      store.set(key, { value, expiresAt });
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true, cursor: "" };
    },
  };
}

const PURCHASE_CATALOG_URL = "https://disegni.studio/purchase-catalog.json";

const TEST_CATALOG = [
  {
    artworkSlug: "orin",
    productType: "poster",
    sizeId: "5x7",
    catalogNumber: "ORIN-POSTER-5X7",
    productName: "Orin – פוסטר 13×18 ס״מ",
    imageUrl: "https://disegni.studio/images/products/mockups/orin/orin-payment.jpg",
    unitPriceILS: 89,
    shippingFirstILS: 45,
    shippingAdditionalILS: 4,
  },
  {
    artworkSlug: "orin",
    productType: "poster",
    sizeId: "20x30",
    catalogNumber: "ORIN-POSTER-20X30",
    productName: "Orin – פוסטר 50×75 ס״מ",
    unitPriceILS: 319,
    shippingFirstILS: 55,
    shippingAdditionalILS: 4,
  },
  {
    artworkSlug: "orin",
    productType: "framed-print",
    sizeId: "8x10",
    catalogNumber: "ORIN-FRAMED-8X10-BLACK",
    productName: "Orin – פוסטר ממוסגר שחור 20×25 ס״מ",
    unitPriceILS: 329,
    shippingFirstILS: 59,
    shippingAdditionalILS: 29,
  },
  {
    artworkSlug: "orin",
    productType: "canvas",
    sizeId: "16x20",
    catalogNumber: "ORIN-CANVAS-16X20",
    productName: "Orin – קנבס מתוח 40×50 ס״מ",
    unitPriceILS: 449,
    shippingFirstILS: 379,
    shippingAdditionalILS: 379,
  },
];

// Installs a fetch mock that serves the (fake) purchase catalog for the
// catalog URL and delegates everything else (the Make webhook call) to
// makeHandler. Returns a restore() to put the real fetch back, and captures
// every non-catalog call for assertions.
function mockGrowFetch(makeHandler, catalog = TEST_CATALOG) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (String(url) === PURCHASE_CATALOG_URL) {
      return Response.json(catalog);
    }
    calls.push({ url, options });
    return makeHandler ? makeHandler(url, options) : Response.json({ url: "https://sandbox.grow.link/test-payment" });
  };
  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
}

function growRequest(overrides = {}) {
  return new Request("https://worker.example/payments/grow/create", {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items: [
        {
          artworkSlug: "orin",
          productType: "poster",
          sizeId: "5x7",
          quantity: 1,
          imageUrl: "https://disegni.studio/images/products/mockups/orin/orin-payment.jpg",
        },
      ],
      customer: {
        fullName: "לקוח בדיקה",
        phone: "0500000000",
        email: "test@example.com",
        address: "כתובת בדיקה",
      },
      ...overrides,
    }),
  });
}

function connectionRequest(accessKey = ENV.SMARTBEE_TEST_ACCESS_KEY) {
  return new Request("https://worker.example/smartbee/connection-test", {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "X-Disegni-Test-Key": accessKey,
    },
  });
}

function receiptRequest(overrides = {}, accessKey = ENV.SMARTBEE_TEST_ACCESS_KEY) {
  return new Request("https://worker.example/smartbee/create-receipt", {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "Content-Type": "application/json",
      "X-Disegni-Test-Key": accessKey,
    },
    body: JSON.stringify({
      artworkSlug: "orin",
      orderId: "GD-20260101-TEST01",
      items: [{ productType: "poster", sizeId: "5x7", quantity: 1 }],
      customer: {
        fullName: "לקוח בדיקה",
        phone: "0500000000",
        email: "test@example.com",
        address: "כתובת בדיקה",
      },
      ...overrides,
    }),
  });
}

function mockSmartBeeCreateFetch(createResponse) {
  return async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({
        token: "private-api-token",
        expirationUtcDate: "2026-08-01T10:00:00Z",
      });
    }
    if (url.endsWith("/Documents/create")) {
      return Response.json(
        createResponse || {
          resultCodeId: 101,
          result: "msg-123",
          validationErrors: {},
        }
      );
    }
    throw new Error(`Unexpected SmartBee URL in test: ${url}`);
  };
}

function bitReceiptRequest(overrides = {}, bearerToken = ENV.MAKE_BIT_RECEIPTS_SECRET) {
  const headers = {
    Origin: "https://disegni.studio",
    "Content-Type": "application/json",
  };
  if (bearerToken !== null) headers.Authorization = `Bearer ${bearerToken}`;
  return new Request("https://worker.example/smartbee/create-bit-receipt-live", {
    method: "POST",
    headers,
    body: JSON.stringify({
      requestId: "BIT-20260805-0001",
      customerName: "לקוחה בדיקה",
      phone: "0500000000",
      email: "customer@example.com",
      amount: 134,
      paymentDate: "2026-08-05T09:30:00+03:00",
      description: "יצירת אמנות",
      bitReference: "BIT-REF-10001",
      ...overrides,
    }),
  });
}

function bitReceiptStatusRequest(
  requestId = "BIT-20260805-0001",
  bearerToken = ENV.MAKE_BIT_RECEIPTS_SECRET
) {
  const headers = { Origin: "https://disegni.studio" };
  if (bearerToken !== null) headers.Authorization = `Bearer ${bearerToken}`;
  return new Request(
    `https://worker.example/smartbee/receipt-status-live?requestId=${encodeURIComponent(requestId)}`,
    { headers }
  );
}

function bitReceiptEnv(kv = createMockKV()) {
  return { ...ENV, ORDERS_KV: kv };
}

test("creates a server-priced Orin checkout request without exposing Make secrets", async () => {
  const mock = mockGrowFetch();

  try {
    const response = await worker.fetch(growRequest(), {
      ...ENV,
      MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
      MAKE_CHECKOUT_API_KEY: "private-make-key",
    });
    const body = await response.json();
    const makeCall = mock.calls[0];
    const payload = JSON.parse(makeCall.options.body);

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.paymentUrl, "https://sandbox.grow.link/test-payment");
    assert.equal(payload.catalogNumber, "ORIN-POSTER-5X7");
    assert.equal(payload.unitPrice, 89);
    assert.equal(payload.shipping, 45);
    assert.equal(payload.total, 134);
    assert.equal(payload.imageUrl, "https://disegni.studio/images/products/mockups/orin/orin-payment.jpg");
    assert.deepEqual(payload.items, [
      {
        catalogNumber: "ORIN-POSTER-5X7",
        productName: "Orin – פוסטר 13×18 ס״מ",
        imageUrl: "https://disegni.studio/images/products/mockups/orin/orin-payment.jpg",
        unitPrice: 89,
        quantity: 1,
        lineTotal: 89,
      },
    ]);
    assert.equal(makeCall.options.headers["x-make-apikey"], "private-make-key");
    assert.equal(JSON.stringify(body).includes("private-make-key"), false);
  } finally {
    mock.restore();
  }
});

test("rejects products outside the approved catalog", async () => {
  const mock = mockGrowFetch();
  try {
    const response = await worker.fetch(
      growRequest({
        items: [{ artworkSlug: "orin", productType: "poster", sizeId: "not-a-size", quantity: 1 }],
      }),
      {
        ...ENV,
        MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
        MAKE_CHECKOUT_API_KEY: "private-make-key",
      }
    );

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      ok: false,
      error: "Product is not available for payment testing",
    });
  } finally {
    mock.restore();
  }
});

test("rejects a product that exists but belongs to a different artwork", async () => {
  const mock = mockGrowFetch();
  try {
    const response = await worker.fetch(
      growRequest({
        items: [{ artworkSlug: "some-other-artwork", productType: "poster", sizeId: "5x7", quantity: 1 }],
      }),
      {
        ...ENV,
        MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
        MAKE_CHECKOUT_API_KEY: "private-make-key",
      }
    );

    assert.equal(response.status, 400);
  } finally {
    mock.restore();
  }
});

test("prices additional items from the same shipping category on the server", async () => {
  const mock = mockGrowFetch();

  try {
    const response = await worker.fetch(
      growRequest({
        items: [{ artworkSlug: "orin", productType: "poster", sizeId: "20x30", quantity: 2 }],
      }),
      {
        ...ENV,
        MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
        MAKE_CHECKOUT_API_KEY: "private-make-key",
      }
    );
    const payload = JSON.parse(mock.calls[0].options.body);

    assert.equal(response.status, 200);
    assert.equal(payload.subtotal, 638);
    assert.equal(payload.shipping, 59);
    assert.equal(payload.total, 697);
  } finally {
    mock.restore();
  }
});

test("adds first-item shipping for each mixed product category", async () => {
  const mock = mockGrowFetch();

  try {
    const response = await worker.fetch(
      growRequest({
        items: [
          { artworkSlug: "orin", productType: "poster", sizeId: "5x7", quantity: 1 },
          { artworkSlug: "orin", productType: "framed-print", sizeId: "8x10", quantity: 1 },
          { artworkSlug: "orin", productType: "canvas", sizeId: "16x20", quantity: 1 },
        ],
      }),
      {
        ...ENV,
        MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
        MAKE_CHECKOUT_API_KEY: "private-make-key",
      }
    );
    const payload = JSON.parse(mock.calls[0].options.body);

    assert.equal(response.status, 200);
    assert.equal(payload.subtotal, 867);
    assert.equal(payload.shipping, 483);
    assert.equal(payload.total, 1350);
    assert.equal(payload.unitPrice, 867);
    assert.equal(payload.quantity, 1);
  } finally {
    mock.restore();
  }
});

test("blocks Grow checkout when the server test flag is not enabled", async () => {
  const response = await worker.fetch(growRequest(), {
    ...ENV,
    GROW_TEST_ENABLED: undefined,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
  });

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "Payment testing is not currently enabled",
  });
});

test("reports whether Grow test checkout is enabled without requiring auth", async () => {
  const enabledResponse = await worker.fetch(
    new Request("https://worker.example/payments/grow/status", {
      headers: { Origin: "https://disegni.studio" },
    }),
    ENV
  );
  assert.deepEqual(await enabledResponse.json(), { ok: true, enabled: true });

  const disabledResponse = await worker.fetch(
    new Request("https://worker.example/payments/grow/status", {
      headers: { Origin: "https://disegni.studio" },
    }),
    { ...ENV, GROW_TEST_ENABLED: undefined }
  );
  assert.deepEqual(await disabledResponse.json(), { ok: true, enabled: false });
});

test("reusing the same idempotency key returns the original order instead of creating a second one", async () => {
  const mock = mockGrowFetch();

  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    ORDERS_KV: createMockKV(),
  };

  try {
    const first = await worker.fetch(growRequest({ idempotencyKey: "same-attempt-1" }), env);
    const firstBody = await first.json();

    const second = await worker.fetch(growRequest({ idempotencyKey: "same-attempt-1" }), env);
    const secondBody = await second.json();

    assert.equal(mock.calls.length, 1, "Make should only be called once for the same idempotency key");
    assert.equal(secondBody.orderId, firstBody.orderId);
    assert.equal(secondBody.paymentUrl, firstBody.paymentUrl);
  } finally {
    mock.restore();
  }
});

test("orders/status returns the stored status without leaking customer details", async () => {
  const mock = mockGrowFetch();

  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    ORDERS_KV: createMockKV(),
  };

  try {
    const createResponse = await worker.fetch(growRequest(), env);
    const { orderId } = await createResponse.json();

    const statusResponse = await worker.fetch(
      new Request(
        `https://worker.example/orders/status?orderId=${encodeURIComponent(orderId)}`,
        { headers: { Origin: "https://disegni.studio" } }
      ),
      env
    );
    const statusBody = await statusResponse.json();

    assert.equal(statusResponse.status, 200);
    assert.equal(statusBody.status, "pending");
    assert.equal(statusBody.orderId, orderId);
    assert.equal(JSON.stringify(statusBody).includes("לקוח בדיקה"), false);
  } finally {
    mock.restore();
  }
});

test("orders/status reports 404 for an unknown order", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/orders/status?orderId=GD-does-not-exist", {
      headers: { Origin: "https://disegni.studio" },
    }),
    { ...ENV, ORDERS_KV: createMockKV() }
  );

  assert.equal(response.status, 404);
});

test("grow/confirm requires the shared secret", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/payments/grow/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: "GD-test", status: "paid" }),
    }),
    { ...ENV, GROW_CONFIRM_SECRET: "make-secret", ORDERS_KV: createMockKV() }
  );

  assert.equal(response.status, 401);
});

test("grow/confirm marks an order paid, and a duplicate notification is a no-op", async () => {
  const mock = mockGrowFetch();

  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    GROW_CONFIRM_SECRET: "make-secret",
    ORDERS_KV: createMockKV(),
  };

  try {
    const createResponse = await worker.fetch(growRequest(), env);
    const { orderId } = await createResponse.json();

    function confirmRequest(status) {
      return new Request("https://worker.example/payments/grow/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Grow-Confirm-Secret": "make-secret",
        },
        body: JSON.stringify({ orderId, status, providerRef: "grow-tx-1" }),
      });
    }

    const first = await worker.fetch(confirmRequest("paid"), env);
    const firstBody = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.status, "paid");
    assert.equal(firstBody.alreadyApplied, undefined);

    const second = await worker.fetch(confirmRequest("paid"), env);
    const secondBody = await second.json();
    assert.equal(second.status, 200);
    assert.equal(secondBody.alreadyApplied, true);

    const statusResponse = await worker.fetch(
      new Request(
        `https://worker.example/orders/status?orderId=${encodeURIComponent(orderId)}`,
        { headers: { Origin: "https://disegni.studio" } }
      ),
      env
    );
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.status, "paid");
  } finally {
    mock.restore();
  }
});

test("serves a no-index connection test page without exposing secrets", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/smartbee/connection-test"),
    ENV
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(html.includes("בדיקת חיבור SmartBee"), true);
  assert.equal(html.includes(ENV.SMARTBEE_TEST_ACCESS_KEY), false);
});

test("rejects a connection test without the private access key", async () => {
  const response = await worker.fetch(connectionRequest("wrong-key"), ENV);

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "Unauthorized" });
});

test("allows the Worker test page to call its own endpoint", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({
        token: "private-api-token",
        expirationUtcDate: "2026-08-01T10:00:00Z",
      });
    }
    return Response.json({
      resultCodeId: 0,
      result: { totalItemCount: 0, page: 1, amountPerPage: 1, items: [] },
      validationErrors: {},
    });
  };

  try {
    const response = await worker.fetch(
      new Request("https://worker.example/smartbee/connection-test", {
        method: "POST",
        headers: {
          Origin: "https://worker.example",
          "X-Disegni-Test-Key": ENV.SMARTBEE_TEST_ACCESS_KEY,
        },
      }),
      ENV
    );

    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("authenticates the API client and SmartBee user without exposing tokens", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({
        token: "private-api-token",
        expirationUtcDate: "2026-08-01T10:00:00Z",
      });
    }
    return Response.json({
      resultCodeId: 0,
      result: { totalItemCount: 0, page: 1, amountPerPage: 1, items: [] },
      validationErrors: {},
    });
  };

  try {
    const response = await worker.fetch(connectionRequest(), ENV);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, {
      ok: true,
      environment: "test",
      apiTokenExpiresAt: "2026-08-01T10:00:00Z",
      providerUserTokenVerified: true,
    });
    assert.equal(calls.length, 2);
    assert.equal(
      calls[1].options.headers.Authorization,
      "Bearer private-api-token"
    );
    assert.equal(JSON.stringify(body).includes("private-api-token"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not expose upstream errors or credentials", async () => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  globalThis.fetch = async () => new Response("Invalid credentials", { status: 400 });
  console.error = () => {};

  try {
    const response = await worker.fetch(connectionRequest(), ENV);
    const body = await response.json();

    assert.equal(response.status, 502);
    assert.deepEqual(body, {
      ok: false,
      error: "SmartBee connection test failed",
      stage: "client_authentication",
      diagnostic: {
        httpStatus: 400,
        resultCodeId: null,
        validationFields: [],
      },
    });
    assert.equal(JSON.stringify(body).includes(ENV.SMARTBEE_TEST_PASSWORD), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }
});

test("serves a no-index receipt test page without exposing secrets", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/smartbee/create-receipt"),
    ENV
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(html.includes("בדיקת הפקת קבלת טסט"), true);
  assert.equal(html.includes(ENV.SMARTBEE_TEST_ACCESS_KEY), false);
});

test("rejects a receipt request without the private access key", async () => {
  const response = await worker.fetch(receiptRequest({}, "wrong-key"), ENV);

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "Unauthorized" });
});

test("rejects receipt items outside the approved Orin variants", async () => {
  const response = await worker.fetch(
    receiptRequest({ items: [{ productType: "poster", sizeId: "not-a-size", quantity: 1 }] }),
    ENV
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "Order is not available for receipt testing",
  });
});

test("rejects a receipt request with an invalid phone number", async () => {
  const response = await worker.fetch(
    receiptRequest({ customer: { fullName: "לקוח", phone: "+972501234567", address: "" } }),
    ENV
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: "Valid customer name and Israeli phone are required",
  });
});

test("creates a VAT-exempt Receipt document request without exposing tokens", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return mockSmartBeeCreateFetch()(url);
  };

  try {
    const response = await worker.fetch(receiptRequest(), ENV);
    const body = await response.json();
    const documentCall = calls.find((call) => call.url.endsWith("/Documents/create"));
    const documentRequest = JSON.parse(documentCall.options.body);

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.orderId, "GD-20260101-TEST01");
    assert.equal(body.apiMessageId, "msg-123");
    assert.equal(body.resultCodeId, 101);
    assert.equal(documentRequest.docType, "Receipt");
    assert.equal(documentRequest.providerUserToken, ENV.SMARTBEE_PROVIDER_USER_TOKEN);
    assert.equal(documentRequest.providerMsgReferenceId, "GD-20260101-TEST01");
    assert.equal(documentRequest.customer.name, "לקוח בדיקה");
    assert.deepEqual(documentRequest.documentItems.paymentItems, [
      {
        catNum: "ORIN-POSTER-5X7",
        description: "Orin – פוסטר 13×18 ס״מ",
        quantity: 1,
        pricePerUnit: 89,
        vatOption: "Free",
      },
      {
        description: "משלוח",
        quantity: 1,
        pricePerUnit: 45,
        vatOption: "Free",
      },
    ]);
    assert.equal(documentRequest.receiptDetails.cashItems[0].sum, 134);
    assert.equal(documentCall.options.headers.Authorization, "Bearer private-api-token");
    assert.equal(JSON.stringify(body).includes("private-api-token"), false);
    assert.equal(JSON.stringify(body).includes(ENV.SMARTBEE_PROVIDER_USER_TOKEN), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("creates a single-line receipt from a total amount, for the Make automation", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return mockSmartBeeCreateFetch()(url);
  };

  try {
    const response = await worker.fetch(
      receiptRequest({ artworkSlug: undefined, items: undefined, totalAmount: 134 }),
      ENV
    );
    const body = await response.json();
    const documentCall = calls.find((call) => call.url.endsWith("/Documents/create"));
    const documentRequest = JSON.parse(documentCall.options.body);

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.deepEqual(documentRequest.documentItems.paymentItems, [
      {
        description: "הזמנה מאתר גל דיסני",
        quantity: 1,
        pricePerUnit: 134,
        vatOption: "Free",
      },
    ]);
    assert.equal(documentRequest.receiptDetails.cashItems[0].sum, 134);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a non-positive total amount from the Make automation", async () => {
  const response = await worker.fetch(
    receiptRequest({ artworkSlug: undefined, items: undefined, totalAmount: 0 }),
    ENV
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: "Invalid total amount" });
});

test("surfaces SmartBee validation errors from receipt creation without a fake success", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockSmartBeeCreateFetch({
    resultCodeId: 96,
    result: null,
    validationErrors: { "customer.address": "Address is required" },
  });

  try {
    const response = await worker.fetch(receiptRequest(), ENV);
    const body = await response.json();

    assert.equal(response.status, 502);
    assert.equal(body.ok, false);
    assert.deepEqual(body.validationFields, ["customer.address"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("checks receipt status by proxying to SmartBee without exposing the access key", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-api-token" });
    }
    return Response.json({
      resultCodeId: 102,
      result: { documentId: "doc-1", linkToOriginal: "https://example.com/doc.pdf" },
    });
  };

  try {
    const response = await worker.fetch(
      new Request("https://worker.example/smartbee/receipt-status?id=msg-123", {
        headers: {
          Origin: "https://disegni.studio",
          "X-Disegni-Test-Key": ENV.SMARTBEE_TEST_ACCESS_KEY,
        },
      }),
      ENV
    );
    const body = await response.json();
    const statusCall = calls.find((call) => call.url.includes("/Documents/msg-123"));

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.result.linkToOriginal, "https://example.com/doc.pdf");
    assert.equal(statusCall.options.method, "GET");
    assert.equal(JSON.stringify(body).includes(ENV.SMARTBEE_TEST_ACCESS_KEY), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects missing Bit Bearer authorization before KV or SmartBee access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  const env = {
    ...ENV,
    ORDERS_KV: {
      async get() { throw new Error("KV must not be read"); },
      async put() { throw new Error("KV must not be written"); },
    },
  };
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("SmartBee must not be called");
  };

  try {
    const createResponse = await worker.fetch(bitReceiptRequest({}, null), env);
    const statusResponse = await worker.fetch(
      bitReceiptStatusRequest("BIT-20260805-0001", null),
      env
    );

    assert.equal(createResponse.status, 401);
    assert.equal(statusResponse.status, 401);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects an incorrect Bit Bearer authorization before KV or SmartBee access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  const env = {
    ...ENV,
    ORDERS_KV: {
      async get() { throw new Error("KV must not be read"); },
      async put() { throw new Error("KV must not be written"); },
    },
  };
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("SmartBee must not be called");
  };

  try {
    const createResponse = await worker.fetch(bitReceiptRequest({}, "wrong-secret"), env);
    const statusResponse = await worker.fetch(
      bitReceiptStatusRequest("BIT-20260805-0001", "wrong-secret"),
      env
    );

    assert.equal(createResponse.status, 401);
    assert.equal(statusResponse.status, 401);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("accepts the configured Bit Bearer authorization", async () => {
  const response = await worker.fetch(
    bitReceiptRequest({ email: undefined }),
    bitReceiptEnv()
  );

  assert.equal(response.status, 400);
});

test("keeps the public Grow test-status route unchanged", async () => {
  const response = await worker.fetch(
    new Request("https://worker.example/payments/grow/status", {
      headers: { Origin: "https://disegni.studio" },
    }),
    ENV
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.enabled, true);
});

test("creates a pending Bit receipt request with a stable id and no email delivery", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const env = bitReceiptEnv();
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    return Response.json({ resultCodeId: 101, result: "bit-msg-1", validationErrors: {} });
  };

  try {
    const response = await worker.fetch(bitReceiptRequest(), env);
    const body = await response.json();
    const documentCall = calls.find((call) => call.url.endsWith("/Documents/create"));
    const documentRequest = JSON.parse(documentCall.options.body);

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.status, "processing");
    assert.equal(body.idempotent, false);
    assert.equal(documentRequest.providerMsgId, "BIT-20260805-0001");
    assert.equal(documentRequest.providerMsgReferenceId, "BIT-20260805-0001");
    assert.equal(documentRequest.comments, "אסמכתת Bit: BIT-REF-10001");
    assert.deepEqual(documentRequest.receiptDetails.otherItems, [
      {
        description: "Bit",
        date: "2026-08-05T12:00:00Z",
        sum: 134,
      },
    ]);
    assert.equal(documentRequest.receiptDetails.cashItems, undefined);
    assert.equal(documentRequest.docDate, undefined);
    assert.equal(documentRequest.creationMetadata, undefined);
    assert.equal(documentRequest.customer.email, "customer@example.com");
    assert.equal(JSON.stringify(body).includes("private-live-token"), false);
    assert.equal(JSON.stringify(body).includes(ENV.SMARTBEE_LIVE_PROVIDER_USER_TOKEN), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a Bit receipt request with a missing required field", async () => {
  const response = await worker.fetch(
    bitReceiptRequest({ email: undefined }),
    bitReceiptEnv()
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Missing required fields");
  assert.deepEqual(body.fields, ["email"]);
});

test("rejects a Bit receipt request with a non-positive amount", async () => {
  const response = await worker.fetch(bitReceiptRequest({ amount: 0 }), bitReceiptEnv());
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Invalid fields");
  assert.deepEqual(body.fields, ["amount"]);
});

test("returns the stored processing result for a duplicate Bit requestId", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const env = bitReceiptEnv();
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    return Response.json({ resultCodeId: 101, result: "bit-msg-duplicate", validationErrors: {} });
  };

  try {
    const first = await worker.fetch(bitReceiptRequest(), env);
    const second = await worker.fetch(bitReceiptRequest(), env);
    const secondBody = await second.json();

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(secondBody.idempotent, true);
    assert.equal(secondBody.status, "processing");
    assert.equal(calls.filter((call) => call.url.endsWith("/Documents/create")).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a Bit reference already assigned to another request", async () => {
  const originalFetch = globalThis.fetch;
  const env = bitReceiptEnv();
  globalThis.fetch = async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    return Response.json({ resultCodeId: 101, result: "bit-msg-reference", validationErrors: {} });
  };

  try {
    const first = await worker.fetch(bitReceiptRequest(), env);
    const second = await worker.fetch(
      bitReceiptRequest({ requestId: "BIT-20260805-0002" }),
      env
    );
    const secondBody = await second.json();

    assert.equal(first.status, 200);
    assert.equal(second.status, 409);
    assert.equal(secondBody.code, "duplicate_bit_reference");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("stores a failed state when SmartBee rejects a Bit receipt", async () => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const kv = createMockKV();
  const env = bitReceiptEnv(kv);
  globalThis.fetch = async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    return Response.json(
      { resultCodeId: 96, result: null, validationErrors: { "receiptDetails.otherItems": "Invalid" } },
      { status: 200 }
    );
  };
  console.error = () => {};

  try {
    const response = await worker.fetch(bitReceiptRequest(), env);
    const body = await response.json();
    const stored = JSON.parse(await kv.get("smartbee-bit:request:BIT-20260805-0001"));

    assert.equal(response.status, 502);
    assert.equal(body.ok, false);
    assert.equal(body.status, "failed");
    assert.deepEqual(body.diagnostic.validationFields, ["receiptDetails.otherItems"]);
    assert.equal(stored.status, "failed");
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }
});

test("updates a pending Bit request with the SmartBee document id and PDF link", async () => {
  const originalFetch = globalThis.fetch;
  const env = bitReceiptEnv();
  globalThis.fetch = async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    if (url.endsWith("/Documents/create")) {
      return Response.json({ resultCodeId: 101, result: "bit-msg-status", validationErrors: {} });
    }
    if (url.endsWith("/Documents/bit-msg-status")) {
      return Response.json({
        resultCodeId: 102,
        result: {
          documentId: "document-bit-1",
          linkToOriginal: "https://documents.example/bit-original.pdf",
          linkToCopy: "https://documents.example/bit-copy.pdf",
        },
        validationErrors: {},
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const creation = await worker.fetch(bitReceiptRequest(), env);
    const status = await worker.fetch(bitReceiptStatusRequest(), env);
    const body = await status.json();

    assert.equal(creation.status, 200);
    assert.equal(status.status, 200);
    assert.equal(body.status, "issued");
    assert.equal(body.documentId, "document-bit-1");
    assert.equal(body.linkToOriginal, "https://documents.example/bit-original.pdf");
    assert.equal(body.linkToCopy, "https://documents.example/bit-copy.pdf");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function adminCancelRequest(orderId, adminKey = "admin-secret") {
  return new Request("https://worker.example/admin/orders/cancel", {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "Content-Type": "application/json",
      "X-Disegni-Admin-Key": adminKey,
    },
    body: JSON.stringify({ orderId }),
  });
}

async function createPaidOrderForTest(env) {
  const mock = mockGrowFetch();
  try {
    const createResponse = await worker.fetch(growRequest(), env);
    const { orderId } = await createResponse.json();

    const confirmResponse = await worker.fetch(
      new Request("https://worker.example/payments/grow/confirm", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Grow-Confirm-Secret": env.GROW_CONFIRM_SECRET,
        },
        body: JSON.stringify({
          orderId,
          status: "paid",
          providerRef: "531811",
          transactionToken: "e997c445a0d35018064c1972ce902388",
        }),
      }),
      env
    );
    assert.equal(confirmResponse.status, 200);
    return orderId;
  } finally {
    mock.restore();
  }
}

test("admin cancel: requires the admin key", async () => {
  const response = await worker.fetch(
    adminCancelRequest("GD-test", "wrong-key"),
    { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() }
  );
  assert.equal(response.status, 401);
});

test("admin cancel: rejects an unknown order", async () => {
  const response = await worker.fetch(
    adminCancelRequest("GD-does-not-exist"),
    {
      ...ENV,
      DISEGNI_ADMIN_KEY: "admin-secret",
      ADMIN_CANCEL_ORDER_WEBHOOK_URL: "https://hook.example/cancel",
      ORDERS_KV: createMockKV(),
    }
  );
  assert.equal(response.status, 404);
});

test("admin cancel: rejects an order that isn't paid", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ADMIN_CANCEL_ORDER_WEBHOOK_URL: "https://hook.example/cancel",
    ORDERS_KV: createMockKV(),
  };
  const mock = mockGrowFetch();
  let orderId;
  try {
    const createResponse = await worker.fetch(growRequest(), env);
    orderId = (await createResponse.json()).orderId;
  } finally {
    mock.restore();
  }

  const response = await worker.fetch(adminCancelRequest(orderId), env);
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.error, /not "paid"/);
});

test("admin cancel: starts a refund for a paid order without changing its status itself", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    GROW_CONFIRM_SECRET: "grow-confirm-secret",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ADMIN_CANCEL_ORDER_WEBHOOK_URL: "https://hook.example/cancel",
    ORDERS_KV: createMockKV(),
  };

  const orderId = await createPaidOrderForTest(env);

  const originalFetch = globalThis.fetch;
  let cancelWebhookCall;
  globalThis.fetch = async (url, options) => {
    cancelWebhookCall = { url, options };
    return new Response(null, { status: 200 });
  };

  try {
    const response = await worker.fetch(adminCancelRequest(orderId), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    const sentPayload = JSON.parse(cancelWebhookCall.options.body);
    assert.equal(sentPayload.orderId, orderId);
    assert.equal(sentPayload.transactionId, "531811");
    assert.equal(sentPayload.transactionToken, "e997c445a0d35018064c1972ce902388");
    assert.equal(sentPayload.refundSum, 134);

    // Status is NOT flipped by this endpoint - only Make's confirmation of the
    // actual refund (via /payments/grow/confirm) does that.
    const statusResponse = await worker.fetch(
      new Request(`https://worker.example/orders/status?orderId=${encodeURIComponent(orderId)}`, {
        headers: { Origin: "https://disegni.studio" },
      }),
      env
    );
    const statusBody = await statusResponse.json();
    assert.equal(statusBody.status, "paid");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

function adminCouponsRequest(path, body, adminKey = "admin-secret") {
  return new Request(`https://worker.example/admin/coupons/${path}`, {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "Content-Type": "application/json",
      "X-Disegni-Admin-Key": adminKey,
    },
    body: JSON.stringify(body),
  });
}

test("coupon admin: requires the admin key to create a coupon", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    adminCouponsRequest("create", { code: "SUMMER10", percentOff: 10 }, "wrong-key"),
    env
  );
  assert.equal(response.status, 401);
});

test("coupon admin: rejects an invalid percent-off value", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    adminCouponsRequest("create", { code: "SUMMER10", percentOff: 150 }),
    env
  );
  assert.equal(response.status, 400);
});

test("coupon admin: creates and lists a coupon", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const createResponse = await worker.fetch(
    adminCouponsRequest("create", { code: "summer10", percentOff: 10 }),
    env
  );
  assert.equal(createResponse.status, 200);
  const createBody = await createResponse.json();
  assert.equal(createBody.coupon.code, "SUMMER10");
  assert.equal(createBody.coupon.usesCount, 0);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/coupons/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.coupons.length, 1);
  assert.equal(listBody.coupons[0].code, "SUMMER10");
});

test("coupon admin: deletes a coupon", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(adminCouponsRequest("create", { code: "SUMMER10", percentOff: 10 }), env);
  const deleteResponse = await worker.fetch(adminCouponsRequest("delete", { code: "SUMMER10" }), env);
  assert.equal(deleteResponse.status, 200);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/coupons/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.coupons.length, 0);
});

test("coupon check: reports an unknown code as invalid without exposing internals", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    new Request("https://worker.example/payments/coupons/check", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "NOPE", phone: "0500000000", subtotal: 100 }),
    }),
    env
  );
  const body = await response.json();
  assert.equal(body.valid, false);
});

test("coupon checkout: applies a percent discount to the order total and the amount actually charged", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ORDERS_KV: createMockKV(),
  };
  await worker.fetch(adminCouponsRequest("create", { code: "SUMMER10", percentOff: 10 }), env);

  const mock = mockGrowFetch();
  let orderId;
  try {
    const response = await worker.fetch(growRequest({ couponCode: "summer10" }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    orderId = body.orderId;

    // subtotal 89, 10% off = 8.9 -> rounds to 9; shipping 45 stays untouched.
    const makeCall = mock.calls[0];
    const sentBody = JSON.parse(makeCall.options.body);
    assert.equal(sentBody.couponCode, "SUMMER10");
    assert.equal(sentBody.discountILS, 9);
    assert.equal(sentBody.unitPrice, 80);
    assert.equal(sentBody.total, 89 - 9 + 45);
  } finally {
    mock.restore();
  }

  const statusResponse = await worker.fetch(
    new Request(`https://worker.example/orders/status?orderId=${encodeURIComponent(orderId)}`, {
      headers: { Origin: "https://disegni.studio" },
    }),
    env
  );
  const statusBody = await statusResponse.json();
  assert.equal(statusBody.total, 89 - 9 + 45);
});

function isoDaysFromNow(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

test("coupon admin: stores an expiry date and returns it when listing", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const expiry = isoDaysFromNow(10);
  const createResponse = await worker.fetch(
    adminCouponsRequest("create", { code: "DSTUDIO15", percentOff: 15, expiresAt: expiry }),
    env
  );
  assert.equal(createResponse.status, 200);
  const createBody = await createResponse.json();
  assert.equal(createBody.coupon.expiresAt, expiry);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/coupons/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.coupons[0].expiresAt, expiry);
});

test("coupon admin: rejects a malformed expiry date", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    adminCouponsRequest("create", { code: "DSTUDIO15", percentOff: 15, expiresAt: "31/08/2026" }),
    env
  );
  assert.equal(response.status, 400);
});

test("coupon admin: treats an omitted expiry as no expiry", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    adminCouponsRequest("create", { code: "FOREVER10", percentOff: 10 }),
    env
  );
  const body = await response.json();
  assert.equal(body.coupon.expiresAt, null);
});

test("coupon check: rejects a coupon whose expiry date has passed", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminCouponsRequest("create", { code: "EXPIRED15", percentOff: 15, expiresAt: isoDaysFromNow(-1) }),
    env
  );
  const response = await worker.fetch(
    new Request("https://worker.example/payments/coupons/check", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "EXPIRED15", subtotal: 500 }),
    }),
    env
  );
  const body = await response.json();
  assert.equal(body.valid, false);
});

test("coupon check: still accepts a coupon on its final valid day", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminCouponsRequest("create", { code: "LASTDAY15", percentOff: 15, expiresAt: isoDaysFromNow(0) }),
    env
  );
  const response = await worker.fetch(
    new Request("https://worker.example/payments/coupons/check", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
      body: JSON.stringify({ code: "LASTDAY15", subtotal: 500 }),
    }),
    env
  );
  const body = await response.json();
  assert.equal(body.valid, true);
  assert.equal(body.percentOff, 15);
});

test("coupon checkout: rejects an expired coupon at real checkout, not just at preview", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ORDERS_KV: createMockKV(),
  };
  await worker.fetch(
    adminCouponsRequest("create", { code: "EXPIRED15", percentOff: 15, expiresAt: isoDaysFromNow(-1) }),
    env
  );
  const mock = mockGrowFetch();
  try {
    const response = await worker.fetch(growRequest({ couponCode: "EXPIRED15" }), env);
    assert.equal(response.status, 400);
  } finally {
    mock.restore();
  }
});

test("coupon checkout: rejects an unknown coupon code instead of silently ignoring it", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    ORDERS_KV: createMockKV(),
  };
  const mock = mockGrowFetch();
  try {
    const response = await worker.fetch(growRequest({ couponCode: "NOPE" }), env);
    assert.equal(response.status, 400);
  } finally {
    mock.restore();
  }
});

test("coupon checkout: blocks reusing the same code twice with the same phone number after payment", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    GROW_CONFIRM_SECRET: "grow-confirm-secret",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ORDERS_KV: createMockKV(),
  };
  await worker.fetch(adminCouponsRequest("create", { code: "SUMMER10", percentOff: 10 }), env);

  const mock = mockGrowFetch();
  let firstOrderId;
  try {
    const first = await worker.fetch(growRequest({ couponCode: "SUMMER10" }), env);
    firstOrderId = (await first.json()).orderId;
  } finally {
    mock.restore();
  }

  await worker.fetch(
    new Request("https://worker.example/payments/grow/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Grow-Confirm-Secret": env.GROW_CONFIRM_SECRET },
      body: JSON.stringify({ orderId: firstOrderId, status: "paid", providerRef: "531811" }),
    }),
    env
  );

  const mock2 = mockGrowFetch();
  try {
    const second = await worker.fetch(growRequest({ couponCode: "SUMMER10" }), env);
    assert.equal(second.status, 400);
    const body = await second.json();
    assert.match(body.error, /כבר נעשה שימוש/);
  } finally {
    mock2.restore();
  }

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/coupons/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.coupons[0].usesCount, 1);
});

test("admin cancel: rejects a second cancel attempt once already refunded", async () => {
  const env = {
    ...ENV,
    MAKE_CHECKOUT_WEBHOOK_URL: "https://hook.example/orin",
    MAKE_CHECKOUT_API_KEY: "private-make-key",
    GROW_CONFIRM_SECRET: "grow-confirm-secret",
    DISEGNI_ADMIN_KEY: "admin-secret",
    ADMIN_CANCEL_ORDER_WEBHOOK_URL: "https://hook.example/cancel",
    ORDERS_KV: createMockKV(),
  };

  const orderId = await createPaidOrderForTest(env);

  // Simulate Make confirming the refund succeeded.
  await worker.fetch(
    new Request("https://worker.example/payments/grow/confirm", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Grow-Confirm-Secret": env.GROW_CONFIRM_SECRET,
      },
      body: JSON.stringify({ orderId, status: "refunded" }),
    }),
    env
  );

  const response = await worker.fetch(adminCancelRequest(orderId), env);
  assert.equal(response.status, 400);
});

function bitIntakeRequest(overrides = {}, bearerToken = "intake-secret") {
  const headers = { Origin: "https://disegni.studio", "Content-Type": "application/json" };
  if (bearerToken !== null) headers.Authorization = `Bearer ${bearerToken}`;
  return new Request("https://worker.example/admin/bit-receipts/intake", {
    method: "POST",
    headers,
    body: JSON.stringify({
      requestId: "BIT-20260805-0001",
      customerName: "לקוחה בדיקה",
      phone: "0500000000",
      email: "customer@example.com",
      amount: 134,
      paymentDate: "2026-08-05T09:30:00+03:00",
      description: "יצירת אמנות",
      bitReference: "BIT-REF-10001",
      ...overrides,
    }),
  });
}

function bitAdminEnv(kv = createMockKV()) {
  return { ...ENV, ORDERS_KV: kv, DISEGNI_ADMIN_KEY: "admin-secret", BIT_RECEIPT_INTAKE_SECRET: "intake-secret" };
}

function bitPublicSubmitRequest(overrides = {}) {
  return new Request("https://worker.example/bit-receipts/submit", {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "לקוחה בדיקה",
      phone: "0500000000",
      email: "customer@example.com",
      amount: 134,
      paymentDate: "2026-08-05",
      description: "טיפול באמנות",
      bitReference: "BIT-REF-PUBLIC-1",
      ...overrides,
    }),
  });
}

test("bit receipt public submit: stores a pending record without any secret", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitPublicSubmitRequest(), env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.status, "pending");
  assert.match(body.requestId, /^BIT-\d+$/);

  const stored = JSON.parse(await env.ORDERS_KV.get(`smartbee-bit:request:${body.requestId}`));
  assert.equal(stored.status, "pending");
  assert.equal(stored.customerName, "לקוחה בדיקה");
  assert.equal(stored.bitReference, "BIT-REF-PUBLIC-1");
  assert.equal(stored.paymentDate, "2026-08-05");
});

test("bit receipt public submit: accepts and normalizes a formatted Israeli phone", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(
    bitPublicSubmitRequest({ phone: "052-527-2773", bitReference: "BIT-REF-PUBLIC-FORMATTED-PHONE" }),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  const stored = JSON.parse(await env.ORDERS_KV.get(`smartbee-bit:request:${body.requestId}`));
  assert.equal(stored.phone, "0525272773");
});

test("bit receipt public submit: rejects a bitReference that was already submitted", async () => {
  const env = bitAdminEnv();
  const first = await worker.fetch(bitPublicSubmitRequest(), env);
  assert.equal(first.status, 200);

  const second = await worker.fetch(bitPublicSubmitRequest({ customerName: "מישהי אחרת" }), env);
  const secondBody = await second.json();

  assert.equal(second.status, 409);
  assert.equal(secondBody.code, "duplicate_bit_reference");
});

test("bit receipt public submit: rejects invalid fields", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitPublicSubmitRequest({ phone: "not-a-phone" }), env);
  assert.equal(response.status, 400);
});

test("bit receipt public submit: rate limits repeated submissions", async () => {
  const env = bitAdminEnv();
  let lastStatus = 0;
  for (let i = 0; i < 7; i++) {
    const response = await worker.fetch(
      bitPublicSubmitRequest({ bitReference: `BIT-REF-PUBLIC-RL-${i}` }),
      env
    );
    lastStatus = response.status;
  }
  assert.equal(lastStatus, 429);
});

test("bit receipt intake: requires the dedicated bearer secret", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitIntakeRequest({}, "wrong-secret"), env);
  assert.equal(response.status, 401);
});

test("bit receipt intake: rejects invalid fields", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitIntakeRequest({ phone: "not-a-phone" }), env);
  assert.equal(response.status, 400);
});

test("bit receipt intake: stores a pending record without contacting SmartBee", async () => {
  const env = bitAdminEnv();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    throw new Error(`Intake must not call SmartBee, but fetched: ${url}`);
  };
  try {
    const response = await worker.fetch(bitIntakeRequest(), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "pending");

    const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
    assert.equal(stored.status, "pending");
    assert.equal(stored.customerName, "לקוחה בדיקה");
    assert.equal(stored.paymentDate, "2026-08-05");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("bit receipt intake: is idempotent for a repeated requestId", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const second = await worker.fetch(bitIntakeRequest({ customerName: "שם אחר לגמרי" }), env);
  const body = await second.json();
  assert.equal(body.idempotent, true);

  const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
  assert.equal(stored.customerName, "לקוחה בדיקה");
});

test("bit receipt intake: rejects a bitReference already used by a different request", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const response = await worker.fetch(
    bitIntakeRequest({ requestId: "BIT-20260805-0002" }),
    env
  );
  assert.equal(response.status, 409);
});

function adminSessionRequest(password = "simple-admin-password") {
  return new Request("https://worker.example/admin/session", {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.25" },
    body: JSON.stringify({ password }),
  });
}

test("admin session: rejects an incorrect password", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(adminSessionRequest("wrong-password"), env);
  assert.equal(response.status, 401);
});

test("admin session: exchanges the password for a signed session accepted by admin routes", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);

  const loginResponse = await worker.fetch(adminSessionRequest(), env);
  const loginBody = await loginResponse.json();
  assert.equal(loginResponse.status, 200);
  assert.equal(loginBody.ok, true);
  assert.equal(typeof loginBody.token, "string");
  assert.ok(loginBody.token.length > 40);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": loginBody.token },
    }),
    env
  );
  assert.equal(listResponse.status, 200);
});

test("admin session: rejects a tampered session token", async () => {
  const env = bitAdminEnv();
  const loginResponse = await worker.fetch(adminSessionRequest(), env);
  const loginBody = await loginResponse.json();
  const tamperedToken = `${loginBody.token.slice(0, -1)}x`;
  const response = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": tamperedToken },
    }),
    env
  );
  assert.equal(response.status, 401);
});

test("admin bit receipts list: requires the admin key", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "wrong-key" },
    }),
    env
  );
  assert.equal(response.status, 401);
});

function bitPrepareRequest(overrides = {}) {
  return new Request("https://worker.example/admin/bit-receipts/prepare", {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
    body: JSON.stringify({
      requestId: "BIT-20260805-0001",
      customerName: "לקוחה בדיקה",
      phone: "0500000000",
      email: "customer@example.com",
      amount: 134,
      paymentDate: "2026-08-05T09:30:00+03:00",
      description: "יצירת אמנות",
      bitReference: "BIT-REF-10001",
      ...overrides,
    }),
  });
}

test("admin bit receipts list: separates pending drafts from recent resolved receipts", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await worker.fetch(bitIntakeRequest({ requestId: "BIT-20260805-0002", bitReference: "BIT-REF-10002" }), env);
  await worker.fetch(bitPrepareRequest(), env);
  await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts/reject", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
      body: JSON.stringify({ requestId: "BIT-20260805-0002" }),
    }),
    env
  );

  const response = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const body = await response.json();
  assert.equal(body.receipts.length, 1);
  assert.equal(body.receipts[0].requestId, "BIT-20260805-0001");
  assert.equal(body.receipts[0].status, "draft");
  assert.equal(body.recentReceipts.length, 1);
  assert.equal(body.recentReceipts[0].requestId, "BIT-20260805-0002");
  assert.equal(body.recentReceipts[0].status, "rejected");
});

test("admin bit receipt prepare: saves corrected fields as a draft without contacting SmartBee", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    throw new Error(`Preparing a draft must not call SmartBee, but fetched: ${url}`);
  };

  try {
    const response = await worker.fetch(bitPrepareRequest({ customerName: "שם מתוקן" }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.status, "draft");

    const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
    assert.equal(stored.status, "draft");
    assert.equal(stored.customerName, "שם מתוקן");
    assert.equal(stored.paymentDate, "2026-08-05");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt approve: rejects a pending request until a draft is saved", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const response = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts/approve", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
      body: JSON.stringify({ requestId: "BIT-20260805-0001" }),
    }),
    env
  );
  assert.equal(response.status, 400);
  const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
  assert.equal(stored.status, "pending");
});

test("admin bit receipt approve: rejects a request that does not exist", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts/approve", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
      body: JSON.stringify({ requestId: "BIT-DOES-NOT-EXIST" }),
    }),
    env
  );
  assert.equal(response.status, 404);
});

test("admin bit receipt approve: creates a live receipt only from the saved draft and requests optional email delivery", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await worker.fetch(bitPrepareRequest({ customerName: "שם מתוקן", sendEmail: true }), env);

  const originalFetch = globalThis.fetch;
  let createBody = null;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    if (url.endsWith("/Documents/create")) {
      createBody = JSON.parse(options.body);
      return Response.json({ resultCodeId: 101, result: "bit-msg-1", validationErrors: {} });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const response = await worker.fetch(
      new Request("https://worker.example/admin/bit-receipts/approve", {
        method: "POST",
        headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
        body: JSON.stringify({ requestId: "BIT-20260805-0001", customerName: "שינוי שלא נשמר" }),
      }),
      env
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.status, "processing");
    assert.equal(createBody.customer.name, "שם מתוקן");
    assert.deepEqual(createBody.creationMetadata, { sendOriginalToCustomer: true });

    const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
    assert.equal(stored.status, "processing");
    assert.equal(stored.customerName, "שם מתוקן");
    assert.equal(stored.sendEmail, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt reject: marks a pending record rejected without contacting SmartBee", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    throw new Error(`Reject must not call SmartBee, but fetched: ${url}`);
  };

  try {
    const response = await worker.fetch(
      new Request("https://worker.example/admin/bit-receipts/reject", {
        method: "POST",
        headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
        body: JSON.stringify({ requestId: "BIT-20260805-0001" }),
      }),
      env
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "rejected");

    const stored = JSON.parse(await env.ORDERS_KV.get("smartbee-bit:request:BIT-20260805-0001"));
    assert.equal(stored.status, "rejected");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt reject: rejects a second attempt on an already-resolved request", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts/reject", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
      body: JSON.stringify({ requestId: "BIT-20260805-0001" }),
    }),
    env
  );
  const second = await worker.fetch(
    new Request("https://worker.example/admin/bit-receipts/reject", {
      method: "POST",
      headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
      body: JSON.stringify({ requestId: "BIT-20260805-0001" }),
    }),
    env
  );
  assert.equal(second.status, 400);
});

function bitCheckStatusRequest(overrides = {}, adminKey = "admin-secret") {
  const headers = { Origin: "https://disegni.studio", "Content-Type": "application/json" };
  if (adminKey !== null) headers["X-Disegni-Admin-Key"] = adminKey;
  return new Request("https://worker.example/admin/bit-receipts/check-status", {
    method: "POST",
    headers,
    body: JSON.stringify({ requestId: "BIT-20260805-0001", ...overrides }),
  });
}

function bitRetryRequest(overrides = {}, adminKey = "admin-secret") {
  const headers = { Origin: "https://disegni.studio", "Content-Type": "application/json" };
  if (adminKey !== null) headers["X-Disegni-Admin-Key"] = adminKey;
  return new Request("https://worker.example/admin/bit-receipts/retry", {
    method: "POST",
    headers,
    body: JSON.stringify({ requestId: "BIT-20260805-0001", ...overrides }),
  });
}

test("admin bit receipt check-status: requires the admin key", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitCheckStatusRequest({}, "wrong-key"), env);
  assert.equal(response.status, 401);
});

test("admin bit receipt check-status: rejects a missing requestId", async () => {
  const env = bitAdminEnv();
  const response = await worker.fetch(bitCheckStatusRequest({ requestId: "" }), env);
  assert.equal(response.status, 400);
});

test("admin bit receipt check-status: polls SmartBee for a processing record without creating a document", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await worker.fetch(bitPrepareRequest(), env);

  const originalFetch = globalThis.fetch;
  const calls = [];
  let allowCreate = true;
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    if (url.endsWith("/Documents/create")) {
      if (!allowCreate) throw new Error("check-status must never call Documents/create");
      return Response.json({ resultCodeId: 101, result: "bit-msg-1", validationErrors: {} });
    }
    return Response.json({ resultCodeId: 101, result: "bit-msg-1", validationErrors: {} });
  };

  try {
    // Approve first so the record is genuinely "processing" with an apiMessageId.
    await worker.fetch(
      new Request("https://worker.example/admin/bit-receipts/approve", {
        method: "POST",
        headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
        body: JSON.stringify({ requestId: "BIT-20260805-0001" }),
      }),
      env
    );
    allowCreate = false;
    calls.length = 0;

    const response = await worker.fetch(bitCheckStatusRequest(), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "processing");
    assert.equal(calls.some((url) => url.endsWith("/Documents/create")), false);
    assert.equal(calls.some((url) => url.endsWith("/Documents/bit-msg-1")), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt check-status: stores a safe diagnostic when SmartBee rejects the lookup", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const key = "smartbee-bit:request:BIT-20260805-0001";
  const pending = JSON.parse(await env.ORDERS_KV.get(key));
  await env.ORDERS_KV.put(key, JSON.stringify({
    ...pending,
    status: "processing",
    apiMessageId: "bit-msg-1",
  }));

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    return Response.json({
      resultCodeId: 99,
      result: "General status error",
      validationErrors: {},
    });
  };

  try {
    const response = await worker.fetch(bitCheckStatusRequest(), env);
    assert.equal(response.status, 502);
    const stored = JSON.parse(await env.ORDERS_KV.get(key));
    assert.equal(stored.status, "processing");
    assert.deepEqual(stored.lastStatusCheckDiagnostic, {
      httpStatus: null,
      resultCodeId: 99,
      validationFields: [],
    });
    assert.deepEqual(stored.lastStatusResponseSummary, {
      resultCodeId: 99,
      result: "General status error",
      validationFields: [],
    });
    assert.ok(stored.lastStatusCheckAt);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt retry: retries a confirmed resultCodeId 99 once with a new provider id and no document date", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const key = "smartbee-bit:request:BIT-20260805-0001";
  const pending = JSON.parse(await env.ORDERS_KV.get(key));
  await env.ORDERS_KV.put(key, JSON.stringify({
    ...pending,
    status: "processing",
    apiMessageId: "failed-msg-1",
    lastStatusResponseSummary: { resultCodeId: 99, result: null, validationFields: [] },
  }));

  const originalFetch = globalThis.fetch;
  let documentRequest;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    if (url.endsWith("/Documents/create")) {
      documentRequest = JSON.parse(options.body);
      return Response.json({ resultCodeId: 101, result: "retry-msg-1", validationErrors: {} });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const response = await worker.fetch(bitRetryRequest(), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "processing");
    assert.equal(documentRequest.providerMsgId, "BIT-20260805-0001-R1");
    assert.equal(documentRequest.providerMsgReferenceId, "BIT-20260805-0001-R1");
    assert.equal(documentRequest.docDate, undefined);
    assert.equal(documentRequest.receiptDetails.otherItems[0].date, "2026-08-05T12:00:00Z");

    const stored = JSON.parse(await env.ORDERS_KV.get(key));
    assert.equal(stored.retryCount, 1);
    assert.equal(stored.apiMessageId, "retry-msg-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt retry: rejects a record without a confirmed asynchronous failure", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const response = await worker.fetch(bitRetryRequest(), env);
  assert.equal(response.status, 409);
});

test("admin bit receipt check-status: returns an issued record without contacting SmartBee", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await env.ORDERS_KV.put(
    "smartbee-bit:request:BIT-20260805-0001",
    JSON.stringify({
      requestId: "BIT-20260805-0001",
      status: "issued",
      apiMessageId: "bit-msg-1",
      documentId: "document-bit-1",
      linkToOriginal: "https://documents.example/bit-original.pdf",
      linkToCopy: "https://documents.example/bit-copy.pdf",
    })
  );

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    throw new Error(`check-status must not contact SmartBee for an already-issued record, fetched: ${url}`);
  };

  try {
    const response = await worker.fetch(bitCheckStatusRequest(), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "issued");
    assert.equal(body.documentId, "document-bit-1");
    assert.equal(body.linkToOriginal, "https://documents.example/bit-original.pdf");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin bit receipt check-status: returns a failed record without contacting SmartBee", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  await env.ORDERS_KV.put(
    "smartbee-bit:request:BIT-20260805-0001",
    JSON.stringify({
      requestId: "BIT-20260805-0001",
      status: "failed",
      apiMessageId: "",
      documentId: "",
    })
  );

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    throw new Error(`check-status must not contact SmartBee for an already-failed record, fetched: ${url}`);
  };

  try {
    const response = await worker.fetch(bitCheckStatusRequest(), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "failed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const BOOKING_AVAILABILITY = {
  maxStartTime: "18:30",
  workshops: {
    "daily-art": {
      windowWeeks: 8,
      rules: [
        { weekday: 0, time: "10:00–12:00" },
        { weekday: 2, time: "10:00–12:00" },
      ],
    },
    "monthly-art": {
      windowWeeks: 8,
      rules: [
        { weekday: 1, time: "18:00–20:00" },
        { weekday: 3, time: "18:00–20:00" },
      ],
    },
    "structured-art": {
      windowWeeks: 8,
      rules: [
        { weekday: 1, time: "18:00–20:00" },
        { weekday: 3, time: "18:00–20:00" },
      ],
    },
    "late-workshop": {
      windowWeeks: 8,
      rules: [{ weekday: 5, time: "19:00–21:00" }],
    },
  },
};

// Local-date ISO, not toISOString - the latter is UTC and can shift the
// weekday, which these rules are matched on.
function isoLocal(date) {
  return (
    date.getFullYear() +
    "-" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(date.getDate()).padStart(2, "0")
  );
}

function nextWeekday(weekday, minDaysAhead = 1) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + minDaysAhead);
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1);
  return isoLocal(d);
}

async function bookingEnv(kv = createMockKV()) {
  // Pre-seeded so fetchBookingAvailability hits the KV cache, not the network.
  await kv.put("booking-availability", JSON.stringify(BOOKING_AVAILABILITY));
  return { ...ENV, ORDERS_KV: kv, DISEGNI_ADMIN_KEY: "admin-secret" };
}

function bookingCreateRequest(overrides = {}) {
  return new Request("https://worker.example/bookings/create", {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
    body: JSON.stringify({
      workshopSlug: "daily-art",
      date: nextWeekday(0),
      time: "10:00–12:00",
      customerName: "לקוחה בדיקה",
      phone: "0500000000",
      email: "customer@example.com",
      ...overrides,
    }),
  });
}

test("booking create: reserves an available slot immediately", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(bookingCreateRequest(), env);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.ok(body.bookingId);
});

test("booking create: rejects a second booking for the same date+time", async () => {
  const env = await bookingEnv();
  const first = await worker.fetch(bookingCreateRequest(), env);
  assert.equal(first.status, 200);

  const second = await worker.fetch(
    bookingCreateRequest({ customerName: "לקוחה אחרת", phone: "0509999999" }),
    env
  );
  const secondBody = await second.json();

  assert.equal(second.status, 409);
  assert.equal(secondBody.error, "slot_taken");
});

test("booking create: blocks the same slot across workshops sharing it", async () => {
  const env = await bookingEnv();
  const monday = nextWeekday(1);

  const first = await worker.fetch(
    bookingCreateRequest({ workshopSlug: "monthly-art", date: monday, time: "18:00–20:00" }),
    env
  );
  assert.equal(first.status, 200);

  const second = await worker.fetch(
    bookingCreateRequest({ workshopSlug: "structured-art", date: monday, time: "18:00–20:00" }),
    env
  );
  assert.equal(second.status, 409);
});

test("booking create: rejects a same-day booking", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(bookingCreateRequest({ date: isoLocal(new Date()) }), env);
  assert.equal(response.status, 400);
});

test("booking create: rejects an invalid phone number", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(bookingCreateRequest({ phone: "not-a-phone" }), env);
  assert.equal(response.status, 400);
});

test("booking create: rejects a weekday the workshop does not run on", async () => {
  const env = await bookingEnv();
  // daily-art runs Sunday/Tuesday only - Wednesday must be refused.
  const response = await worker.fetch(bookingCreateRequest({ date: nextWeekday(3) }), env);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Slot is not available");
});

test("booking create: rejects a time that is not in the workshop's rules", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(bookingCreateRequest({ time: "03:00–05:00" }), env);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Slot is not available");
});

test("booking create: rejects a slot starting after the configured cutoff", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(
    bookingCreateRequest({
      workshopSlug: "late-workshop",
      date: nextWeekday(5),
      time: "19:00–21:00",
    }),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Slot starts too late in the day");
});

test("booking create: rejects an unknown workshop", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(
    bookingCreateRequest({ workshopSlug: "no-such-workshop" }),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Unknown workshop");
});

test("booking create: rejects a date beyond the booking window", async () => {
  const env = await bookingEnv();
  // Window is 8 weeks; reach for a matching weekday well past it.
  const response = await worker.fetch(bookingCreateRequest({ date: nextWeekday(0, 80) }), env);
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.error, "Slot is outside the booking window");
});

test("booking create: rate limits repeated attempts from the same client", async () => {
  const env = await bookingEnv();
  let lastStatus = 0;
  // Each attempt targets a distinct valid slot, so only the limiter can reject.
  for (let i = 0; i < 7; i++) {
    const response = await worker.fetch(
      bookingCreateRequest({ date: nextWeekday(0, 1 + i * 7) }),
      env
    );
    lastStatus = response.status;
  }
  assert.equal(lastStatus, 429);
});

test("booking blocked-dates: lists reserved slots without an admin key", async () => {
  const env = await bookingEnv();
  const monday = nextWeekday(1);
  await worker.fetch(
    bookingCreateRequest({ workshopSlug: "monthly-art", date: monday, time: "18:00–20:00" }),
    env
  );

  const response = await worker.fetch(
    new Request("https://worker.example/bookings/blocked-dates", {
      headers: { Origin: "https://disegni.studio" },
    }),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.blocked, [{ date: monday, time: "18:00–20:00" }]);
});

test("admin bookings list: requires the admin key", async () => {
  const env = await bookingEnv();
  const response = await worker.fetch(
    new Request("https://worker.example/admin/bookings", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "wrong-key" },
    }),
    env
  );
  assert.equal(response.status, 401);
});

test("admin bookings list: returns full booking details", async () => {
  const env = await bookingEnv();
  await worker.fetch(bookingCreateRequest(), env);

  const response = await worker.fetch(
    new Request("https://worker.example/admin/bookings", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.bookings.length, 1);
  assert.equal(body.bookings[0].workshopSlug, "daily-art");
  assert.equal(body.bookings[0].customerName, "לקוחה בדיקה");
});

function adminContactsRequest(path, body, adminKey = "admin-secret") {
  return new Request(`https://worker.example/admin/contacts/${path}`, {
    method: "POST",
    headers: {
      Origin: "https://disegni.studio",
      "Content-Type": "application/json",
      "X-Disegni-Admin-Key": adminKey,
    },
    body: JSON.stringify(body),
  });
}

test("contacts admin: requires the admin key to create a contact", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    adminContactsRequest("create", { firstName: "ישראל", lastName: "ישראלי" }, "wrong-key"),
    env
  );
  assert.equal(response.status, 401);
});

test("contacts admin: rejects a contact missing first/last name", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const response = await worker.fetch(adminContactsRequest("create", { firstName: "ישראל" }), env);
  assert.equal(response.status, 400);
});

test("contacts admin: creates and lists a contact", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const createResponse = await worker.fetch(
    adminContactsRequest("create", {
      firstName: "ישראל",
      lastName: "ישראלי",
      email: "israel@example.com",
      phone: "0501234567",
    }),
    env
  );
  assert.equal(createResponse.status, 200);
  const createBody = await createResponse.json();
  assert.equal(createBody.contact.firstName, "ישראל");
  assert.ok(createBody.contact.id);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/contacts/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.contacts.length, 1);
  assert.equal(listBody.contacts[0].email, "israel@example.com");
});

test("contacts admin: editing an existing contact reuses its id instead of duplicating", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const createResponse = await worker.fetch(
    adminContactsRequest("create", { firstName: "ישראל", lastName: "ישראלי", phone: "0501111111" }),
    env
  );
  const { contact } = await createResponse.json();

  await worker.fetch(
    adminContactsRequest("create", { id: contact.id, firstName: "ישראל", lastName: "ישראלי", phone: "0502222222" }),
    env
  );

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/contacts/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.contacts.length, 1);
  assert.equal(listBody.contacts[0].phone, "0502222222");
});

test("contacts admin: deletes a contact", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  const createResponse = await worker.fetch(
    adminContactsRequest("create", { firstName: "ישראל", lastName: "ישראלי" }),
    env
  );
  const { contact } = await createResponse.json();

  const deleteResponse = await worker.fetch(adminContactsRequest("delete", { id: contact.id }), env);
  assert.equal(deleteResponse.status, 200);

  const listResponse = await worker.fetch(
    new Request("https://worker.example/admin/contacts/list", {
      headers: { Origin: "https://disegni.studio", "X-Disegni-Admin-Key": "admin-secret" },
    }),
    env
  );
  const listBody = await listResponse.json();
  assert.equal(listBody.contacts.length, 0);
});

function extractRequest(description) {
  return new Request("https://worker.example/bit-receipts/extract", {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json" },
    body: JSON.stringify({ description: description }),
  });
}

test("bit receipt extract: never calls out to a third party - matching is local KV only", async () => {
  const env = { ...ENV, ORDERS_KV: createMockKV() };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("extract must not make any outbound fetch calls");
  };

  try {
    const response = await worker.fetch(extractRequest("עבודה עם דוד"), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.matchedContact, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("bit receipt extract: matches a contact by descriptionKeyword and returns only that one record", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", {
      firstName: "דוד",
      lastName: "כהן",
      phone: "0501112222",
      email: "david@example.com",
      serviceType: "טיפול באמנות",
      descriptionKeyword: "דוד",
    }),
    env
  );
  // A second, non-matching contact confirms only the matched one comes back.
  await worker.fetch(
    adminContactsRequest("create", { firstName: "רחל", lastName: "לוי", descriptionKeyword: "רחל" }),
    env
  );

  const response = await worker.fetch(extractRequest("עבודה עם דוד"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.matchedContact, {
    firstName: "דוד",
    lastName: "כהן",
    phone: "0501112222",
    email: "david@example.com",
    serviceType: "טיפול באמנות",
  });
});

test("bit receipt extract: returns no matchedContact when no keyword matches the description", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", { firstName: "דוד", lastName: "כהן", descriptionKeyword: "דוד" }),
    env
  );

  const response = await worker.fetch(extractRequest("משלוח"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact, null);
});

test("bit receipt extract: returns no matchedContact when no description is given", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", { firstName: "דוד", lastName: "כהן", descriptionKeyword: "דוד" }),
    env
  );

  const response = await worker.fetch(extractRequest(""), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact, null);
});

test("bit receipt extract: matches on a single word from a multi-word descriptionKeyword", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", {
      firstName: "יהודית",
      lastName: "פרג'ון",
      serviceType: "טיפול באמנות",
      descriptionKeyword: "עבודה עם דוד",
    }),
    env
  );

  // Real case: the customer only wrote "דוד" (one word of the configured
  // phrase), not the full "עבודה עם דוד" - should still match.
  const response = await worker.fetch(extractRequest("ציור דוד v4"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact.firstName, "יהודית");
  assert.equal(body.matchedContact.serviceType, "טיפול באמנות");
  assert.deepEqual(body.candidates, []);
});

test("bit receipt extract: ignores short connector words when matching by single keyword word", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", {
      firstName: "יהודית",
      lastName: "פרג'ון",
      descriptionKeyword: "עבודה עם דוד",
    }),
    env
  );

  // Text containing only the connector word "עם" (2 letters, filtered
  // out) with nothing else from the keyword should NOT match.
  const response = await worker.fetch(extractRequest("תשלום עם ברכה"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact, null);
});

test("bit receipt extract: two contacts whose keywords share a word return candidates instead of guessing", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", { firstName: "יהודית", lastName: "פרג'ון", descriptionKeyword: "עבודה עם דוד" }),
    env
  );
  await worker.fetch(
    adminContactsRequest("create", { firstName: "משה", lastName: "אבני", descriptionKeyword: "סדנת דוד" }),
    env
  );

  const response = await worker.fetch(extractRequest("ציור דוד v4"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact, null);
  assert.equal(body.candidates.length, 2);
  assert.deepEqual(
    body.candidates.map((c) => c.firstName).sort(),
    ["יהודית", "משה"]
  );
});

test("bit receipt extract: a full keyword-phrase match wins over a same-word collision with another contact's keyword", async () => {
  const env = { ...ENV, DISEGNI_ADMIN_KEY: "admin-secret", ORDERS_KV: createMockKV() };
  await worker.fetch(
    adminContactsRequest("create", {
      firstName: "יהודית",
      lastName: "פרג'ון",
      descriptionKeyword: "עבודה עם דוד",
      serviceType: "טיפול באמנות",
    }),
    env
  );
  await worker.fetch(
    adminContactsRequest("create", { firstName: "משה", lastName: "אבני", descriptionKeyword: "סדנת דוד" }),
    env
  );

  const response = await worker.fetch(extractRequest("תשלום עבור עבודה עם דוד חודש אוגוסט"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.matchedContact.firstName, "יהודית");
  assert.equal(body.matchedContact.serviceType, "טיפול באמנות");
});

// --- Google Calendar busy-period blocking for /bookings/blocked-dates ---
// Reuses BOOKING_AVAILABILITY, nextWeekday and isoLocal from the booking
// tests above - same fixtures, same Israel-local-date discipline.

// Builds a floating-local (no Z suffix) ICS timestamp directly from date/
// time strings, matching what parseIcsDateTime treats as Israel wall-clock
// time - avoids ever constructing a plain `new Date(...)` for this, which
// would reintroduce the exact UTC-vs-Israel ambiguity these tests exist to
// guard against.
function icsDateTime(dateStr, hh, mm) {
  return `${dateStr.replace(/-/g, "")}T${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`;
}

function addDaysToIsoDate(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const next = new Date(y, m - 1, d + days);
  return isoLocal(next);
}

function icsCalendarEnv(ics) {
  return {
    ...ENV,
    ORDERS_KV: createMockKV(),
    GOOGLE_CALENDAR_ICAL_URL: "https://calendar.google.com/calendar/ical/test/private-test-secret/basic.ics",
    __mockIcs: ics,
  };
}

async function fetchBlockedDates(env) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("booking-availability.json")) return Response.json(BOOKING_AVAILABILITY);
    if (String(url).includes("private-test-secret")) return new Response(env.__mockIcs, { status: 200 });
    return new Response("not found", { status: 404 });
  };
  try {
    const response = await worker.fetch(
      new Request("https://worker.example/bookings/blocked-dates", {
        method: "GET",
        headers: { Origin: "https://disegni.studio" },
      }),
      env
    );
    return { status: response.status, body: await response.json() };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("blocked-dates: a one-off Google Calendar event blocks the overlapping workshop slot", async () => {
  // daily-art has a Sunday (weekday 0) 10:00-12:00 slot.
  const dateStr = nextWeekday(0);
  const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:${icsDateTime(dateStr, 10, 30)}
DTEND:${icsDateTime(dateStr, 11, 30)}
SUMMARY:Busy block
END:VEVENT
END:VCALENDAR`;

  const { status, body } = await fetchBlockedDates(icsCalendarEnv(ics));
  assert.equal(status, 200);
  assert.ok(
    body.blocked.some((b) => b.date === dateStr && b.time === "10:00–12:00"),
    `expected ${dateStr} 10:00–12:00 to be blocked, got ${JSON.stringify(body.blocked)}`
  );
});

test("blocked-dates: a recurring weekly Google Calendar event blocks every matching future slot", async () => {
  // monthly-art and structured-art both have a Wednesday (weekday 3) 18:00-20:00 slot.
  const firstOccurrence = nextWeekday(3);
  const secondOccurrence = addDaysToIsoDate(firstOccurrence, 7);
  const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:${icsDateTime(firstOccurrence, 18, 30)}
DTEND:${icsDateTime(firstOccurrence, 19, 30)}
RRULE:FREQ=WEEKLY;BYDAY=WE
SUMMARY:Recurring shift
END:VEVENT
END:VCALENDAR`;

  const { status, body } = await fetchBlockedDates(icsCalendarEnv(ics));
  assert.equal(status, 200);
  assert.ok(body.blocked.some((b) => b.date === firstOccurrence && b.time === "18:00–20:00"));
  assert.ok(body.blocked.some((b) => b.date === secondOccurrence && b.time === "18:00–20:00"));
});

test("blocked-dates: a TRANSPARENT (marked free) calendar event never blocks a slot", async () => {
  const dateStr = nextWeekday(0);
  const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:${icsDateTime(dateStr, 10, 0)}
DTEND:${icsDateTime(dateStr, 11, 0)}
TRANSP:TRANSPARENT
SUMMARY:Free-time reminder
END:VEVENT
END:VCALENDAR`;

  const { status, body } = await fetchBlockedDates(icsCalendarEnv(ics));
  assert.equal(status, 200);
  assert.equal(body.blocked.length, 0);
});

test("blocked-dates: without GOOGLE_CALENDAR_ICAL_URL configured, behavior is unchanged (KV only)", async () => {
  const env = { ...ENV, ORDERS_KV: createMockKV() };
  const response = await worker.fetch(
    new Request("https://worker.example/bookings/blocked-dates", {
      method: "GET",
      headers: { Origin: "https://disegni.studio" },
    }),
    env
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.blocked, []);
});

function bitAdminCall(path, body) {
  return new Request(`https://worker.example${path}`, {
    method: "POST",
    headers: { Origin: "https://disegni.studio", "Content-Type": "application/json", "X-Disegni-Admin-Key": "admin-secret" },
    body: JSON.stringify(body),
  });
}

// Runs the creator's real path (submit, save draft, approve) and returns what SmartBee would receive.
async function issueBitReceipt({ submit = {}, prepare = {} }) {
  const originalFetch = globalThis.fetch;
  const documents = [];
  const env = bitAdminEnv();
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/Login/authenticate")) return Response.json({ token: "test-token" });
    if (url.endsWith("/Documents/create")) documents.push(JSON.parse(options.body));
    return Response.json({ resultCodeId: 101, result: "msg-1", validationErrors: {} });
  };
  try {
    const submitted = await (await worker.fetch(bitPublicSubmitRequest(submit), env)).json();
    const saved = await (await worker.fetch(bitAdminCall("/admin/bit-receipts/prepare", { requestId: submitted.requestId, ...prepare }), env)).json();
    const approved = await worker.fetch(bitAdminCall("/admin/bit-receipts/approve", { requestId: submitted.requestId }), env);
    return { saved, approvedStatus: approved.status, documents, env, requestId: submitted.requestId };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

for (const [label, input, method, comment] of [
  ["a bank transfer chosen at creation", { submit: { paymentMethod: "העברה בנקאית" } }, "העברה בנקאית", "אסמכתת העברה בנקאית: BIT-REF-PUBLIC-1"],
  ["a method corrected to bank transfer in the draft", { prepare: { paymentMethod: "העברה בנקאית" } }, "העברה בנקאית", "אסמכתת העברה בנקאית: BIT-REF-PUBLIC-1"],
  ["a method corrected back to Bit", { submit: { paymentMethod: "העברה בנקאית" }, prepare: { paymentMethod: "Bit" } }, "Bit", "אסמכתת Bit: BIT-REF-PUBLIC-1"],
  ["a request without a method", {}, "Bit", "אסמכתת Bit: BIT-REF-PUBLIC-1"],
]) {
  test(`approved receipt keeps ${label}`, async () => {
    const { saved, approvedStatus, documents, env, requestId } = await issueBitReceipt(input);
    assert.equal(saved.receipt.paymentMethod, method);
    assert.equal(approvedStatus, 200);
    assert.equal(documents.length, 1);
    assert.equal(documents[0].receiptDetails.otherItems[0].description, method);
    assert.equal(documents[0].comments, comment);
    const stored = JSON.parse(await env.ORDERS_KV.get(`smartbee-bit:request:${requestId}`));
    assert.equal(stored.paymentMethod, method);
  });
}

test("an unknown payment method is refused, not turned into Bit", async () => {
  const response = await worker.fetch(bitPublicSubmitRequest({ paymentMethod: "cheque" }), bitAdminEnv());
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.deepEqual(body.fields, ["paymentMethod"]);
});

test("a retried bank transfer stays a bank transfer: retries a confirmed resultCodeId 99 once with a new provider id and no document date", async () => {
  const env = bitAdminEnv();
  await worker.fetch(bitIntakeRequest(), env);
  const key = "smartbee-bit:request:BIT-20260805-0001";
  const pending = JSON.parse(await env.ORDERS_KV.get(key));
  await env.ORDERS_KV.put(key, JSON.stringify({
    ...pending,
    paymentMethod: "העברה בנקאית",
    status: "processing",
    apiMessageId: "failed-msg-1",
    lastStatusResponseSummary: { resultCodeId: 99, result: null, validationFields: [] },
  }));

  const originalFetch = globalThis.fetch;
  let documentRequest;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/Login/authenticate")) {
      return Response.json({ token: "private-live-token" });
    }
    if (url.endsWith("/Documents/create")) {
      documentRequest = JSON.parse(options.body);
      return Response.json({ resultCodeId: 101, result: "retry-msg-1", validationErrors: {} });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const response = await worker.fetch(bitRetryRequest(), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "processing");
    assert.equal(documentRequest.providerMsgId, "BIT-20260805-0001-R1");
    assert.equal(documentRequest.providerMsgReferenceId, "BIT-20260805-0001-R1");
    assert.equal(documentRequest.docDate, undefined);
    assert.equal(documentRequest.receiptDetails.otherItems[0].date, "2026-08-05T12:00:00Z");

    assert.equal(documentRequest.receiptDetails.otherItems[0].description, "העברה בנקאית");
    const stored = JSON.parse(await env.ORDERS_KV.get(key));
    assert.equal(stored.retryCount, 1);
    assert.equal(stored.apiMessageId, "retry-msg-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


const TWO_MEETINGS = "התשלום עבור שתי פגישות: 10.11 ו-17.11";
for (const [label, input, notes] of [
  ["a note written at creation", { submit: { notes: TWO_MEETINGS } }, TWO_MEETINGS],
  ["a note added in the draft", { prepare: { notes: TWO_MEETINGS } }, TWO_MEETINGS],
  ["a note removed in the draft", { submit: { notes: TWO_MEETINGS }, prepare: { notes: "" } }, ""],
  ["no note", {}, ""],
]) {
  test(`approved receipt carries ${label} beside the reference`, async () => {
    const { saved, approvedStatus, documents } = await issueBitReceipt(input);
    assert.equal(approvedStatus, 200);
    assert.equal(saved.receipt.notes, notes);
    assert.equal(documents[0].comments, notes ? `אסמכתת Bit: BIT-REF-PUBLIC-1\n${notes}` : "אסמכתת Bit: BIT-REF-PUBLIC-1");
    assert.equal(documents[0].documentItems.paymentItems[0].description, "טיפול באמנות");
  });
}

test("a note that is too long is refused rather than cut", async () => {
  const response = await worker.fetch(bitPublicSubmitRequest({ notes: "א".repeat(301) }), bitAdminEnv());
  assert.equal(response.status, 400);
  assert.deepEqual((await response.json()).fields, ["notes"]);
});

// Summer and winter clocks, the nights they change, and month and year edges.
for (const day of ["2026-11-04", "2026-11-18", "2026-07-15", "2026-03-27", "2026-10-25", "2026-12-01", "2026-12-31", "2027-01-01"]) {
  test(`the payment date ${day} reaches SmartBee as that day in UTC and in Israel`, async () => {
    const { saved, documents, env, requestId } = await issueBitReceipt({ submit: { paymentDate: day, paymentMethod: "העברה בנקאית" } });
    const sent = documents[0].receiptDetails.otherItems[0].date;
    assert.equal(sent, `${day}T12:00:00Z`);
    assert.equal(new Date(sent).toISOString().slice(0, 10), day);
    assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(sent)), day);
    // What is stored and shown for review stays a plain day.
    assert.equal(saved.receipt.paymentDate, day);
    assert.equal(JSON.parse(await env.ORDERS_KV.get(`smartbee-bit:request:${requestId}`)).paymentDate, day);
  });
}
