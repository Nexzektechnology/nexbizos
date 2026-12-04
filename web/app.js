import {
  receiptDefaults,
  receiptPresets,
  normalizeReceiptConfig,
  receiptPrintStyles,
  renderReceipt,
} from "./receipt.js";
const app = document.querySelector("#app");
const modal = document.querySelector("#modal");
let state;
let billingState;
let billingBusy = false;
let expiryTimer;
let page =
  new URLSearchParams(location.search).get("mode") === "pos"
    ? "commerce"
    : "overview";
let cart = [];
let brand;
let checkout = { customer: "", received: null };
let basketOwner = "";
let installPrompt;
let serverAvailable = true;
let terminalMode = new URLSearchParams(location.search).get("mode") === "pos";
let receiptConfig = { ...receiptDefaults };
try {
  terminalMode ||= localStorage.getItem("nexbizos-terminal") === "1";
} catch {
  /* Device storage can be unavailable in restricted browser modes. */
}
function saveBasket() {
  if (!state) return;
  try {
    sessionStorage.setItem(
      `nexbizos-basket:${basketOwner}`,
      JSON.stringify({ cart, checkout }),
    );
  } catch {}
}
function clearBasket() {
  cart = [];
  checkout = { customer: "", received: null };
  try {
    sessionStorage.removeItem(`nexbizos-basket:${basketOwner}`);
  } catch {}
}
function connectionStatus() {
  const banner = document.querySelector("#connection-status");
  if (banner) {
    banner.hidden = serverAvailable;
    banner.textContent =
      "Connection lost. Keep this window open. Your basket is saved for this session. Reconnect before completing a sale.";
  }
  const submit = document.querySelector("#checkout [type=submit]");
  if (submit) submit.disabled = !serverAvailable || !cart.length;
}
async function checkConnection() {
  try {
    serverAvailable = (
      await fetch("/healthz", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      })
    ).ok;
  } catch {
    serverAvailable = false;
  }
  connectionStatus();
  return serverAvailable;
}
function addToBasket(product) {
  const item = cart.find((item) => item.product === product.id);
  if ((item?.quantity || 0) >= product.stock) {
    notice("All available units are already in your basket.");
    return;
  }
  if (item) item.quantity++;
  else cart.push({ product: product.id, quantity: 1 });
  saveBasket();
  render();
}
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (value) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: state?.business.currency || "NGN",
    maximumFractionDigits: 2,
  }).format((value || 0) / 100);
const date = (value) =>
  new Date(value).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const short = (value) => value.slice(0, 8).toUpperCase();
const balance = (account) =>
  state.accounts.find((a) => a.account === account)?.balance || 0;
const canManage = () => ["owner", "manager"].includes(state.user.role);
const owner = () => state.user.role === "owner";
const netSale = (sale) =>
  sale.status === "returned" ? 0 : sale.total - (sale.returnedTotal || 0);
const outstanding = (sale) =>
  sale.status === "returned"
    ? 0
    : netSale(sale) -
      sale.paid -
      state.payments
        .filter((p) => p.sale === sale.id)
        .reduce((sum, p) => sum + p.amount, 0) +
      (sale.refunded || 0);
const customerName = (key) =>
  state.customers.find((c) => c.id === key)?.name || "Walk-in customer";
const button = (label, action, style = "") =>
  `<button class="button ${style}" data-action="${action}">${label}</button>`;
function notice(message) {
  const target = document.querySelector("#notice");
  target.textContent = message;
  target.style.display = "block";
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => (target.style.display = "none"), 5000);
}
async function api(path, data) {
  if (data !== undefined && !serverAvailable && !(await checkConnection()))
    throw new Error("Reconnect to NEXBIZOS before saving this action.");
  const options =
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(data),
        };
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    serverAvailable = false;
    connectionStatus();
    throw new Error(
      "Cannot reach NEXBIZOS. Check your connection and try again. For the local installation, open Start NEXBIZOS in the project folder.",
    );
  }
  const result = await response.json();
  serverAvailable = true;
  connectionStatus();
  if (response.status === 402 && result.billing) {
    billingState = result.billing;
    state = null;
    modal.close();
    showBilling();
  }
  if (response.status === 401 && state) {
    modal.close();
    state = null;
    clearBasket();
    page = "overview";
    auth();
    notice("Your session has ended. Sign in to continue.");
  }
  if (!response.ok)
    throw Object.assign(new Error(result.error || "Request failed."), {
      status: response.status,
    });
  return result;
}
async function refresh() {
  state = await api("/api/state");
  billingState = state.billing;
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(() => refresh().catch(() => {}), Math.min(2147483647, Math.max(1000, billingState.accessUntil - Date.now() + 100)));
  const identity = `${state.business.id}:${state.user.id}`;
  if (basketOwner !== identity) {
    basketOwner = identity;
    try {
      receiptConfig = normalizeReceiptConfig(
        JSON.parse(
          localStorage.getItem(`nexbizos-receipt:${state.business.id}`),
        ) || {},
      );
    } catch {
      receiptConfig = { ...receiptDefaults };
    }
    cart = [];
    checkout = { customer: "", received: null };
    try {
      const draft = JSON.parse(
        sessionStorage.getItem(`nexbizos-basket:${identity}`),
      );
      if (Array.isArray(draft?.cart))
        cart = draft.cart.filter(
          (item) =>
            state.products.some(
              (product) => product.id === item.product && !product.archived,
            ) &&
            Number.isInteger(item.quantity) &&
            item.quantity > 0,
        );
      if (draft?.checkout && typeof draft.checkout === "object")
        checkout = {
          customer: String(draft.checkout.customer || ""),
          received:
            typeof draft.checkout.received === "string"
              ? draft.checkout.received
              : null,
        };
    } catch {}
  }
  cart = cart.filter((item) =>
    state.products.some(
      (product) => product.id === item.product && !product.archived,
    ),
  );
  if (
    checkout.customer &&
    !state.customers.some((customer) => customer.id === checkout.customer)
  )
    checkout.customer = "";
  render();
}
function brandMark() {
  return `<div class="brand"><img src="/favicon.svg" alt="">${escape(brand.name)}</div>`;
}
function field(label, name, type = "text", value = "", extra = "") {
  return `<label class="field">${label}<input name="${name}" type="${type}" value="${escape(value)}" ${extra}></label>`;
}
function select(label, name, options) {
  return `<label class="field">${label}<select name="${name}">${options}</select></label>`;
}
function option(value, label) {
  return `<option value="${escape(value)}">${escape(label)}</option>`;
}
function billingCard() {
  const b = billingState;
  const message = b.status === "paid" ? `Paid access until ${date(b.paidUntil)}.` : b.status === "trial" ? `Your free trial ends ${new Date(b.trialEnd).toLocaleString()}.` : "Your trial or paid period has ended. Subscribe to reopen your workspace.";
  return `<section class="card billing-card"><span class="pill ${b.active ? "green" : ""}">${escape(b.status === "trial" ? "7-day free trial" : b.status === "paid" ? "Subscription active" : "Subscription required")}</span><h2>₦10,000 <small>/ month</small></h2><p>${escape(message)}</p><p>Monthly card payments are processed securely by Paystack. Subscribing starts your paid month immediately. Cancel future renewals through Manage subscription; access continues until your paid period ends.</p>${b.canManage ? `<div class="form-actions">${b.status !== "paid" && b.configured ? button("Subscribe with Paystack", "subscribe") : ""}${b.hasSubscription || b.status === "paid" ? button("Manage subscription", "manage-subscription", "secondary") : ""}${b.pendingReference ? button("I have paid — check payment", "verify-payment", "secondary") : ""}${button("Refresh status", "billing-refresh", "secondary")}</div>${!b.configured ? '<p class="form-error">Payment activation is pending. Please contact NEXBIZOS support.</p>' : ""}` : "<p>Ask your workspace owner to manage the subscription.</p>"}<p class="footer-note">Your business records are retained when access expires. No card details are stored in NEXBIZOS.</p><p id="billing-message" role="status"></p></section>`;
}
function showBilling() {
  app.innerHTML = `<div class="billing-page">${brandMark()}<h1>Your NEXBIZOS subscription</h1>${billingCard()}<div class="form-actions">${billingState.active && state ? button("Back to workspace", "billing-back", "secondary") : ""}${button("Sign out", "logout", "quiet")}</div></div>`;
}
async function billingAction(name) {
  if (billingBusy) return;
  billingBusy = true;
  const buttons = [...app.querySelectorAll("button")];
  buttons.forEach(button => button.disabled = true);
  try {
    if (name === "subscribe" || name === "manage-subscription") {
      const result = await api(name === "subscribe" ? "/api/billing/checkout" : "/api/billing/manage", {});
      location.assign(result.url);
    } else {
      if (name === "verify-payment") {
        const ref = new URLSearchParams(location.search).get("reference") || billingState.pendingReference;
        await api("/api/billing/verify", { reference: ref });
        history.replaceState({}, "", location.pathname);
      }
      await refresh();
    }
  } catch (error) {
    const target = document.querySelector("#billing-message");
    if (target) target.textContent = error.message;
    else if (error.status !== 402) notice(error.message);
  } finally {
    billingBusy = false;
    buttons.forEach(button => button.disabled = false);
  }
}
function auth(register = false) {
  app.innerHTML = `<div class="auth"><section class="auth-story">${brandMark()}<h1>Your entire business.<br>One intelligent system.</h1><p>Bring your sales, stock, customers and cash flow together. Make your next business decision with clarity.</p><div class="auth-footer">SELL. MANAGE. AUTOMATE. GROW.<br><br>${escape(brand.endorsement)}</div></section><section class="auth-form"><h2>${register ? "Create your workspace" : "Welcome back"}</h2><p class="muted">${register ? "Try NEXBIZOS free for 7 days. Then ₦10,000/month through Paystack. No card is required for the trial." : "Sign in to your business workspace."}</p><form id="auth-form">${register ? field("Business name", "business", "text", "", 'required autocomplete="organization"') + field("Your name", "name", "text", "", 'required autocomplete="name"') : ""}${field("Email address", "email", "email", "", 'required autocomplete="username"')}${field("Password", "password", "password", "", 'required minlength="12" maxlength="200" autocomplete="' + (register ? "new-password" : "current-password") + '"')}${register ? select("Business currency", "currency", ["NGN", "USD", "GBP", "EUR", "GHS", "KES"].map((c) => option(c, c)).join("")) + "<small>Currency is fixed for this workspace so existing transactions stay consistent.</small>" : ""}<p class="form-error" role="alert"></p><button class="button" type="submit">${register ? "Create workspace" : "Sign in"}</button></form><div class="switch">${register ? "Already have a workspace?" : "New to NEXBIZOS?"} <button class="button quiet" data-action="${register ? "login" : "register"}">${register ? "Sign in" : "Create a workspace"}</button></div></section></div>`;
  document.querySelector("#auth-form").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector("[type=submit]");
    submit.disabled = true;
    try {
      await api(
        register ? "/api/register" : "/api/login",
        Object.fromEntries(new FormData(form)),
      );
      await refresh();
    } catch (error) {
      form.querySelector(".form-error").textContent = error.message;
      submit.disabled = false;
    }
  };
}
const navigation = [
  ["overview", "◫", "Overview"],
  ["commerce", "▣", "Point of sale"],
  ["sales", "≡", "Sales & orders"],
  ["inventory", "▦", "Inventory"],
  ["customers", "◎", "Customers"],
  ["finance", "◷", "Finance"],
  ["purchases", "▤", "Purchasing"],
  ["intelligence", "✧", "Intelligence"],
  ["operations", "☷", "Operations"],
  ["team", "♙", "Team"],
  ["audit", "⌁", "Activity log"],
  ["settings", "⚙", "Settings"],
];
function render() {
  const visible = navigation.filter(
    ([key]) => !(["team", "audit", "purchases"].includes(key) && !canManage()),
  );
  app.innerHTML = `<div class="layout ${terminalMode ? "terminal-mode" : ""}"><aside class="sidebar">${brandMark()}<div class="nav-label">WORKSPACE</div><nav>${visible.map(([key, icon, label]) => `<button class="nav-button ${key === page ? "active" : ""}" data-page="${key}"><span class="nav-icon" aria-hidden="true">${icon}</span>${label}</button>`).join("")}</nav><div class="sidebar-bottom">${escape(brand.endorsement)}<br><span class="muted">Business workspace</span></div></aside><div><header class="topbar"><button class="mobile-menu" data-action="menu" aria-label="Toggle navigation">☰</button><div class="business-title">${escape(state.business.name)}</div><div class="account"><span class="avatar">${escape(state.user.name.slice(0, 1).toUpperCase())}</span><div>${escape(state.user.name)}<br><small>${escape(state.user.role)}</small></div>${button(terminalMode ? "Workspace" : "Terminal mode", "terminal", "secondary")}${button("Sign out", "logout", "quiet")}</div></header><div id="connection-status" class="connection-banner" role="status" hidden></div><div class="billing-banner"><span>${billingState.status === "trial" ? `Free trial ends ${date(billingState.trialEnd)}` : `Subscription paid until ${date(billingState.paidUntil)}`}</span>${button("Subscription", "billing", "secondary")}</div><main class="content" id="main">${views[page]()}</main></div></div>`;
  connectionStatus();
}
function heading(title, subtitle, action = "") {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;
}
function stat(label, value, note) {
  return `<div class="card"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-note">${note}</div></div>`;
}
function table(headers, rows, empty = "Your records will appear here.") {
  return rows.length
    ? `<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<div class="empty"><h3>Ready when you are</h3>${empty}</div>`;
}
function saleRows(sales) {
  return sales.map((s) => [
    short(s.id),
    escape(customerName(s.customer)),
    date(s.created),
    money(netSale(s)),
    `<span class="pill ${s.status === "returned" ? "" : "green"}">${s.status === "returned" ? "Returned" : s.status === "partially_returned" ? "Partly returned" : outstanding(s) > 0 ? "Credit" : "Paid"}</span>`,
    button("View", `receipt:${s.id}`, "secondary"),
  ]);
}
function lowProducts() {
  return state.products.filter((p) => !p.archived && p.stock <= p.reorder);
}
function chart() {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setDate(day.getDate() - 6 + index);
    return day;
  });
  const values = days.map((day) =>
    state.sales
      .filter((s) => new Date(s.created).toDateString() === day.toDateString())
      .reduce((sum, s) => sum + netSale(s), 0),
  );
  const max = Math.max(...values, 1);
  return `<div class="chart">${days.map((day, index) => `<div class="chart-col"><div class="bar" style="height:${Math.max(2, Math.round((values[index] / max) * 145))}px" title="${escape(money(values[index]))}"></div><span>${day.toLocaleDateString("en", { weekday: "short" })}</span></div>`).join("")}</div><p class="chart-note">Last 7 days · ${money(values.reduce((a, b) => a + b, 0))} completed sales</p>`;
}
const views = {
  overview() {
    return (
      heading(
        `Hello, ${escape(state.user.name.split(" ")[0])}`,
        new Date().toLocaleDateString("en", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        }),
        button("+ New sale", "new-sale"),
      ) +
      (!state.products.length
        ? `<section class="onboarding"><h2>Make this workspace yours</h2><p>Add your first product and opening stock, then record a sale. Every transaction connects to inventory and finance.</p>${canManage() ? button("Add your first product", "product") : ""}${button("Add a customer", "customer", "secondary")}</section>`
        : "") +
      `<div class="stats">${stat("Net sales", money(-balance("sales")), "All time · after returns")}${canManage() ? stat("Cash movement", money(balance("cash")), "Recorded receipts less cash outflows") : stat("Products", state.products.filter((p) => !p.archived).length, "Active products in your workspace")}${stat("Receivables", money(balance("receivables")), "Outstanding customer balances")}${stat("Products to restock", lowProducts().length, "At or below the reorder level")}</div><div class="grid-two"><section class="card"><div class="card-head"><h2>Sales performance</h2><span class="pill">This week</span></div>${chart()}</section><section class="insight"><div class="card-head"><h2>✧ Business intelligence</h2></div><p>${lowProducts().length ? `${lowProducts().length} products have reached their reorder level.` : "Stock levels are above the configured reorder thresholds."}</p><p>${state.sales.filter((s) => outstanding(s) > 0).length} sales have outstanding balances.</p>${button("Review insights", "intelligence", "secondary")}</section></div><section class="card table-card"><div class="card-head"><h2>Recent sales</h2>${button("View all", "sales", "quiet")}</div>${table(["Order", "Customer", "Date", "Total", "Status", ""], saleRows(state.sales.slice(0, 5)), "Complete your first sale from Point of sale.")}</section>`
    );
  },
  inventory() {
    const headers = [
      "Product",
      "SKU",
      "Unit price",
      ...(canManage() ? ["Unit cost"] : []),
      "In stock",
      "Status",
      ...(canManage() ? ["Actions"] : []),
    ];
    const products = state.products.map((product) => [
      escape(product.name),
      escape(product.sku),
      money(product.price),
      ...(canManage() ? [money(product.cost)] : []),
      product.stock,
      `<span class="pill ${product.archived ? "" : product.stock <= product.reorder ? "amber" : "green"}">${product.archived ? "Archived" : product.stock <= product.reorder ? "Restock" : "In stock"}</span>`,
      ...(canManage()
        ? [
            `<div class="row-actions">${button("Edit", `product-edit:${product.id}`, "secondary")}${button("Count", `stock-count:${product.id}`, "secondary")}</div>`,
          ]
        : []),
    ]);
    const movements = state.movements.map((movement) => [
      date(movement.created),
      escape(
        state.products.find((product) => product.id === movement.product)
          ?.name || "Product",
      ),
      movement.quantity > 0 ? `+${movement.quantity}` : movement.quantity,
      short(movement.source),
    ]);
    return (
      heading(
        "Inventory",
        "Track stock, reconcile counts and maintain your product catalog.",
        canManage() ? button("+ Add product", "product") : "",
      ) +
      `<div class="toolbar"><input class="search" data-search placeholder="Search products or SKU" aria-label="Search products"></div>
      <section class="card table-card">${table(headers, products, "Add products with their price, cost and opening quantity.")}</section>
      <section class="card table-card section-space"><div class="card-head"><h2>Stock movement history</h2><small>Latest 100 movements</small></div>${table(["Date", "Product", "Quantity", "Reference"], movements)}</section>`
    );
  },
  customers() {
    return (
      heading(
        "Customers",
        "A shared customer record for every sale and payment.",
        button("+ Add customer", "customer"),
      ) +
      `<section class="card table-card">${table(
        ["Name", "Email", "Phone", "Net purchases", "Outstanding", ""],
        state.customers.map((c) => {
          const sales = state.sales.filter(
            (s) => s.customer === c.id && s.status !== "returned",
          );
          return [
            escape(c.name),
            escape(c.email || "—"),
            escape(c.phone || "—"),
            money(sales.reduce((sum, s) => sum + netSale(s), 0)),
            money(sales.reduce((sum, s) => sum + outstanding(s), 0)),
            button("Edit", `customer-edit:${c.id}`, "secondary"),
          ];
        }),
        "Add a customer to start tracking purchase history and credit sales.",
      )}</section>`
    );
  },
  sales() {
    return (
      heading(
        "Sales & orders",
        "Review receipts, customer credit and item returns.",
        button("+ New sale", "new-sale"),
      ) +
      `<section class="card table-card"><div class="toolbar table-toolbar"><input class="search" data-search placeholder="Find an order or customer" aria-label="Search sales"></div>${table(["Order", "Customer", "Date", "Net total", "Status", ""], saleRows(state.sales))}</section>`
    );
  },
  commerce() {
    const total = cart.reduce(
      (sum, item) =>
        sum +
        state.products.find((p) => p.id === item.product).price * item.quantity,
      0,
    );
    return (
      heading(
        "Point of sale",
        "Scan a barcode, choose products and complete your sale.",
      ) +
      `<div class="pos"><section><form id="scan-form" class="scanner-bar"><label class="sr-only" for="barcode-input">Scan barcode or enter SKU</label><input id="barcode-input" name="code" placeholder="Scan barcode or enter SKU" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" required><button class="button" type="submit">Add item</button></form><div class="toolbar"><input class="search" data-search placeholder="Find a product" aria-label="Find a product"></div><div class="products">${
        state.products
          .filter((p) => !p.archived)
          .map(
            (p) =>
              `<button class="product-button" data-product="${p.id}" ${p.stock === 0 ? "disabled" : ""}><span class="product-icon">${escape(p.name.slice(0, 2).toUpperCase())}</span><strong>${escape(p.name)}</strong>${money(p.price)}<br><small>${p.stock} available · ${escape(p.sku)}</small></button>`,
          )
          .join("") || '<div class="empty">Add products to start selling.</div>'
      }</div></section><section class="card checkout-card"><div class="card-head"><h2>Current sale</h2><span class="pill">${cart.length} items</span></div>${
        cart
          .map((item) => {
            const p = state.products.find((p) => p.id === item.product);
            return `<div class="cart-line"><div><strong>${escape(p.name)}</strong><br><small>${money(p.price)}</small></div><input aria-label="Quantity for ${escape(p.name)}" type="number" min="1" max="${p.stock}" value="${item.quantity}" data-quantity="${p.id}"><button class="button quiet" aria-label="Remove ${escape(p.name)}" data-action="remove:${p.id}">×</button></div>`;
          })
          .join("") || '<p class="muted">Your basket is empty.</p>'
      }<div class="cart-total"><span>Total</span>${money(total)}</div><form id="checkout">${select("Customer", "customer", option("", "Walk-in customer") + state.customers.map((c) => `<option value="${c.id}" ${checkout.customer === c.id ? "selected" : ""}>${escape(c.name)}</option>`).join(""))}${field("Cash received", "paid", "number", checkout.received ?? total / 100, 'required min="0" step="0.01" inputmode="decimal"')}<div id="change-preview" class="change-preview" aria-live="polite">Change ${money(Math.max(0, Math.round(Number(checkout.received ?? total / 100) * 100) - total))}</div><small>Record cash received. Choose a customer for any unpaid balance.</small><p class="form-error" role="alert"></p><button class="button full" type="submit" ${cart.length ? "" : "disabled"}>Complete sale</button></form></section></div>`
    );
  },
  finance() {
    const receivables = state.sales.filter((s) => outstanding(s) > 0);
    return (
      heading(
        "Finance",
        "Cash movements and a balanced transaction ledger.",
        canManage() ? button("+ Record expense", "expense") : "",
      ) +
      `<div class="stats">${stat("Net sales", money(-balance("sales")), "After returned sales")}${canManage() ? stat("Gross profit", money(-balance("sales") - balance("cost_of_sales")), "Sales less recorded cost of goods") + stat("Operating expenses", money(balance("expenses")), "Recorded cash expenses") : ""}${stat("Receivables", money(balance("receivables")), "Customer credit remaining")}</div><div class="grid-two"><section class="card table-card"><div class="card-head"><h2>Outstanding sales</h2></div>${table(
        ["Sale", "Customer", "Balance", ""],
        receivables.map((s) => [
          short(s.id),
          escape(customerName(s.customer)),
          money(outstanding(s)),
          button("Collect", `payment:${s.id}`, "secondary"),
        ]),
      )}</section><section class="card"><h2>${canManage() ? "Account balances" : "Customer credit"}</h2><div class="metric-list">${state.accounts.map((a) => `<div><span>${escape(a.account.replaceAll("_", " "))}</span><strong>${money(a.balance)}</strong></div>`).join("") || '<p class="muted">Accounts appear with your first transaction.</p>'}</div><p class="footer-note">Debit balances are positive. Credit balances are negative. Purchases are recorded as paid on receipt. Tax and bank integrations await configuration.</p>${owner() ? button("Export business records", "export", "secondary") : ""}</section></div><section class="card table-card"><div class="card-head"><h2>Expenses</h2></div>${table(
        ["Description", "Date", "Amount"],
        state.expenses.map((e) => [
          escape(e.description),
          date(e.created),
          money(e.amount),
        ]),
      )}</section>`
    );
  },
  purchases() {
    return (
      heading(
        "Purchasing",
        "Draft, approve and receive stock from your suppliers.",
        canManage() ? button("+ Draft purchase", "purchase") : "",
      ) +
      `<section class="card table-card">${table(
        ["Product", "Supplier", "Quantity", "Total", "Status", "Action"],
        state.purchases.map((p) => [
          escape(p.name),
          escape(p.supplier),
          p.quantity,
          money(p.quantity * p.cost),
          `<span class="pill ${p.status === "received" ? "green" : "amber"}">${p.status}</span>`,
          p.status === "draft" && owner()
            ? button("Approve", `approve:${p.id}`, "secondary")
            : p.status === "approved" && canManage()
              ? button("Receive & pay", `receive:${p.id}`)
              : "—",
        ]),
        "Draft a purchase order to replenish stock. The owner approves before receipt.",
      )}</section><p class="footer-note">Receiving a purchase increases stock and records a cash payment for the approved total.</p>`
    );
  },
  intelligence() {
    return (
      heading(
        "NEXBIZOS Intelligence",
        "Recommendations calculated from your current business records.",
      ) +
      `<section class="insight"><h2>✧ What needs your attention</h2><p>Stock recommendations use your configured reorder levels. Customer balances use completed sales and recorded payments.</p>${
        lowProducts()
          .map(
            (p) =>
              `<div class="insight-row"><div><strong>${escape(p.name)} needs a stock review</strong><p>${p.stock} available · reorder level ${p.reorder}. Suggested order ${Math.max(1, p.reorder * 2 - p.stock)} units.</p></div>${canManage() ? button("Draft purchase", `restock:${p.id}`, "secondary") : ""}</div>`,
          )
          .join("") ||
        '<div class="insight-row">No products are at their reorder level.</div>'
      }<div class="insight-row"><div><strong>${money(balance("receivables"))} outstanding</strong><p>${state.sales.filter((s) => outstanding(s) > 0).length} completed sales require payment follow-up.</p></div>${button("Review balances", "finance", "secondary")}</div></section><section class="card"><h2>Business Autopilot</h2><p>Read → Analyse → Recommend → Draft → Approve → Execute</p><p class="muted">Drafts are saved for review. Owners approve purchases, and an authorized owner or manager records receipt and payment. Every stage appears in your activity log.</p></section>`
    );
  },
  operations() {
    return (
      heading(
        "Operations",
        "Keep track of the work that moves your business forward.",
        canManage() ? button("+ Create task", "task") : "",
      ) +
      `<section class="card">${state.tasks.map((t) => `<div class="task"><div><strong>${escape(t.title)}</strong><p><span class="pill ${t.status === "done" ? "green" : "amber"}">${t.status}</span> ${t.due ? "Due " + escape(t.due) : ""}</p></div>${t.status === "open" && canManage() ? button("Mark complete", `taskdone:${t.id}`, "secondary") : ""}</div>`).join("") || '<div class="empty">Create your first operational task.</div>'}</section>`
    );
  },
  team() {
    return (
      heading(
        "Team",
        "Give each person an individual login and a defined role.",
        owner() ? button("+ Add member", "member") : "",
      ) +
      `<section class="card table-card">${table(
        ["Name", "Email", "Role", "Access"],
        state.team.map((u) => [
          escape(u.name),
          escape(u.email),
          `<span class="pill">${escape(u.role)}</span>`,
          u.disabled
            ? "Disabled"
            : u.role === "owner"
              ? "Owner"
              : button("Disable", `disable:${u.id}`, "danger"),
        ]),
        "Only the workspace owner can view and manage team accounts.",
      )}</section><p class="footer-note">Owners manage approvals and team accounts. Managers handle products, purchasing, expenses and tasks. Cashiers record sales, customers and payments. Cashiers can read sales, customers and stock. Purchase costs, expenses and full account balances are limited to owners and managers.</p>`
    );
  },
  settings() {
    return (
      heading("Settings", "Manage your account and workspace information.") +
      `<section class="card"><h2>Your account</h2><p>${escape(state.user.name)}<br>${escape(state.user.email)}</p>${button("Change password", "password", "secondary")}<p class="footer-note">Changing your password signs out your other sessions.</p></section>` +
      billingCard() + deviceSettings()
    );
  },
  audit() {
    return (
      heading(
        "Activity log",
        "A traceable history of changes in this workspace.",
      ) +
      `<section class="card table-card">${table(
        ["Time", "Person", "Action", "Record"],
        state.audit.map((a) => [
          new Date(a.created).toLocaleString(),
          escape(a.actor_name),
          escape(a.action),
          escape(a.target.length > 38 ? short(a.target) : a.target),
        ]),
      )}</section>`
    );
  },
};
function openForm(title, fields, submit, handler, description = "") {
  delete modal.dataset.receipt;
  document.querySelector("#modal-content").innerHTML =
    `<div class="dialog-head"><h2>${title}</h2><button class="button quiet" data-action="close" aria-label="Close dialog">×</button></div>${description ? `<p class="muted">${escape(description)}</p>` : ""}<form id="record-form">${fields}<p class="form-error" role="alert"></p><div class="form-actions">${button("Cancel", "close", "secondary")}<button type="submit" class="button">${submit}</button></div></form>`;
  modal.showModal();
  document.querySelector("#record-form").onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector("[type=submit]");
    submit.disabled = true;
    try {
      await handler(Object.fromEntries(new FormData(form)));
      modal.close();
      await refresh();
      notice("Saved successfully.");
    } catch (error) {
      form.querySelector(".form-error").textContent = error.message;
      submit.disabled = false;
    }
  };
}
function purchaseForm(product) {
  const options = state.products
    .filter((p) => !p.archived)
    .map(
      (p) =>
        `<option value="${p.id}" ${product?.id === p.id ? "selected" : ""}>${escape(p.name)}</option>`,
    )
    .join("");
  openForm(
    "Draft purchase",
    select("Product", "product", options) +
      field(
        "Supplier",
        "supplier",
        "text",
        product?.supplier || "",
        "required",
      ) +
      `<div class="row">${field("Quantity", "quantity", "number", product ? Math.max(1, product.reorder * 2 - product.stock) : 1, 'required min="1" step="1"')}${field("Unit cost", "cost", "number", (product?.cost || 0) / 100, 'required min="0" step="0.01"')}</div>`,
    "Save draft",
    (body) =>
      api("/api/purchases", {
        ...body,
        quantity: Number(body.quantity),
        cost: Math.round(Number(body.cost) * 100),
      }),
    "The owner must approve this draft before stock is received and a payment is recorded.",
  );
}
function receipt(key) {
  modal.dataset.receipt = "true";
  const sale = state.sales.find((s) => s.id === key);
  const returned =
    sale.returnedTotal ?? (sale.status === "returned" ? sale.total : 0);
  const refunded =
    sale.refunded ??
    (sale.status === "returned"
      ? sale.paid +
        state.payments
          .filter((payment) => payment.sale === sale.id)
          .reduce((sum, payment) => sum + payment.amount, 0)
      : 0);
  const history = state.returns.filter((entry) => entry.sale === sale.id);
  applyReceiptStyles();
  document.querySelector("#modal-content").innerHTML =
    `<div class="dialog-head"><h2>Sale receipt</h2><button class="button quiet" data-action="close" aria-label="Close receipt">×</button></div>${renderReceipt({ sale, business: state.business, customer: customerName(sale.customer), outstanding: outstanding(sale), refunded, returns: history, config: receiptConfig })}<div class="form-actions">${sale.status !== "returned" && canManage() ? button("Return items", `return:${sale.id}`, "danger") : ""}${button("Print receipt", "print", "secondary")}</div>`;
  modal.showModal();
}
function returnForm(key) {
  const sale = state.sales.find((sale) => sale.id === key);
  const available = sale.items.filter(
    (item) => item.quantity > (item.returned || 0),
  );
  modal.close();
  const inputs = available
    .map((item) =>
      field(
        `${escape(item.name)} · ${money(item.price)} each · ${item.quantity - (item.returned || 0)} returnable`,
        item.product,
        "number",
        0,
        `required min="0" max="${item.quantity - (item.returned || 0)}" step="1"`,
      ),
    )
    .join("");
  openForm(
    "Return items",
    inputs +
      field(
        "Reason for return",
        "reason",
        "text",
        "",
        'required maxlength="500"',
      ) +
      '<div class="return-preview" role="status"></div>',
    "Confirm return",
    (body) => {
      const items = available
        .map((item) => ({
          product: item.product,
          quantity: Number(body[item.product]),
        }))
        .filter((item) => item.quantity > 0);
      return api("/api/returns", { sale: key, items, reason: body.reason });
    },
    "Enter the quantities received back. The return first reduces the outstanding balance, then refunds any excess payment. Confirm the goods and refund before saving.",
  );
  const form = document.querySelector("#record-form");
  const preview = () => {
    const values = new FormData(form);
    const total = available.reduce(
      (sum, item) =>
        sum + Math.max(0, Number(values.get(item.product)) || 0) * item.price,
      0,
    );
    const credit = Math.min(outstanding(sale), total);
    form.querySelector(".return-preview").textContent =
      `Return value ${money(total)} · Credit reduction ${money(credit)} · Cash refund ${money(total - credit)}`;
  };
  form.addEventListener("input", preview);
  preview();
}
function editProduct(key) {
  const product = state.products.find((product) => product.id === key);
  const inputs =
    field("Product name", "name", "text", product.name, "required") +
    field("SKU", "sku", "text", product.sku, 'required maxlength="60"') +
    field(
      "Barcode (optional)",
      "barcode",
      "text",
      product.barcode || "",
      'maxlength="80"',
    ) +
    `<div class="row">${field("Selling price", "price", "number", product.price / 100, 'required min="0" step="0.01"')}${field("Reorder level", "reorder", "number", product.reorder, 'required min="0" step="1"')}</div>` +
    field("Supplier (optional)", "supplier", "text", product.supplier) +
    select(
      "Catalog status",
      "archived",
      `<option value="0" ${product.archived ? "" : "selected"}>Active</option><option value="1" ${product.archived ? "selected" : ""}>Archived</option>`,
    );
  openForm(
    "Edit product",
    inputs,
    "Save changes",
    (body) =>
      api("/api/products/update", {
        ...body,
        id: key,
        revision: product.revision || 0,
        price: Math.round(Number(body.price) * 100),
        reorder: Number(body.reorder),
        archived: body.archived === "1",
      }),
    "Price updates apply to future sales. Stock is reconciled through a count, and stock value follows purchasing and recorded movements.",
  );
}
function stockCount(key) {
  const product = state.products.find((product) => product.id === key);
  openForm(
    "Reconcile stock",
    field(
      "Counted quantity",
      "counted",
      "number",
      product.stock,
      'required min="0" max="1000000" step="1"',
    ) + field("Reason", "reason", "text", "", 'required maxlength="500"'),
    "Save stock count",
    (body) =>
      api("/api/stock/count", {
        product: key,
        expected: product.stock,
        counted: Number(body.counted),
        reason: body.reason,
      }),
    `${product.name} currently has ${product.stock} units recorded. Enter the physical count. The adjustment and inventory value change will be recorded together.`,
  );
}
async function confirmed(title, description, path, body) {
  openForm(title, "", "Confirm", () => api(path, body), description);
}
async function action(value) {
  const [name, key] = value.split(":");
  if (["subscribe", "manage-subscription", "verify-payment", "billing-refresh"].includes(name)) return billingAction(name);
  if (name === "billing") { billingState = (await api("/api/billing")).billing; showBilling(); return; }
  if (name === "billing-back") { await refresh(); return; }
  if (name === "terminal") {
    terminalMode = !terminalMode;
    try {
      localStorage.setItem("nexbizos-terminal", terminalMode ? "1" : "0");
    } catch {}
    if (terminalMode) page = "commerce";
    render();
    return;
  }
  if (name === "receipt-preview") {
    const form = document.querySelector("#device-form");
    const values = Object.fromEntries(new FormData(form));
    for (const key of ["showLogo", "showCustomer", "showSku", "showReturns"])
      values[key] = form.elements[key].checked;
    const config = normalizeReceiptConfig(values);
    applyReceiptStyles(config);
    modal.dataset.receipt = "true";
    const sample = {
      id: "SAMPLE01",
      created: new Date().toISOString(),
      status: "completed",
      total: 250000,
      paid: 250000,
      tendered: 300000,
      change: 50000,
      items: [
        { name: "Sample item", sku: "SAMPLE-001", quantity: 2, price: 125000 },
      ],
    };
    document.querySelector("#modal-content").innerHTML =
      `<div class="dialog-head"><h2>Receipt preview</h2><button class="button quiet" data-action="close" aria-label="Close preview">×</button></div>${renderReceipt({ sale: sample, business: state.business, customer: "Sample customer", outstanding: 0, refunded: 0, config, preview: true })}`;
    modal.showModal();
    return;
  }
  if (name === "install") {
    if (!installPrompt) {
      notice(
        "Use your browser menu to install NEXBIZOS or add it to your home screen.",
      );
      return;
    }
    const prompt = installPrompt;
    installPrompt = null;
    await prompt.prompt();
    if (state) render();
    return;
  }
  if (name === "register" || name === "login") {
    auth(name === "register");
    return;
  }
  if (name === "close") {
    modal.close();
    return;
  }
  if (name === "menu") {
    document.querySelector(".sidebar").classList.toggle("open");
    return;
  }
  if (name === "logout") {
    await api("/api/logout", {});
    clearTimeout(expiryTimer);
    clearBasket();
    state = null;
    basketOwner = "";
    page = "overview";
    auth();
    return;
  }
  if (name === "new-sale") {
    page = "commerce";
    render();
    return;
  }
  if (views[name]) {
    page = name;
    render();
    return;
  }
  if (name === "remove") {
    cart = cart.filter((i) => i.product !== key);
    saveBasket();
    render();
    return;
  }
  if (name === "receipt") {
    receipt(key);
    return;
  }
  if (name === "print") {
    applyReceiptStyles();
    window.print();
    return;
  }
  if (name === "return") {
    returnForm(key);
    return;
  }
  if (name === "product-edit") {
    editProduct(key);
    return;
  }
  if (name === "stock-count") {
    stockCount(key);
    return;
  }
  if (name === "customer-edit") {
    const customer = state.customers.find((customer) => customer.id === key);
    openForm(
      "Edit customer",
      field("Name", "name", "text", customer.name, "required") +
        field("Email (optional)", "email", "email", customer.email) +
        field("Phone (optional)", "phone", "tel", customer.phone),
      "Save customer",
      (body) =>
        api("/api/customers/update", {
          ...body,
          id: key,
          revision: customer.revision || 0,
        }),
    );
    return;
  }
  if (name === "approve") {
    await confirmed(
      "Approve purchase",
      "Approve the saved quantities, supplier and unit cost. Review the order total in Purchasing before continuing.",
      "/api/purchases/approve",
      { id: key },
    );
    return;
  }
  if (name === "receive") {
    const p = state.purchases.find((p) => p.id === key);
    await confirmed(
      "Receive & pay",
      `Confirm receipt of ${p.quantity} units of ${p.name} and payment of ${money(p.cost * p.quantity)} to ${p.supplier}.`,
      "/api/purchases/receive",
      { id: key },
    );
    return;
  }
  if (name === "taskdone") {
    await api("/api/tasks/complete", { id: key });
    await refresh();
    return;
  }
  if (name === "disable") {
    await confirmed(
      "Disable team member",
      "This member will be signed out and will lose access to this workspace.",
      "/api/team/disable",
      { id: key },
    );
    return;
  }
  if (name === "password")
    openForm(
      "Change password",
      field(
        "Current password",
        "currentPassword",
        "password",
        "",
        'required autocomplete="current-password"',
      ) +
        field(
          "New password",
          "password",
          "password",
          "",
          'required minlength="12" maxlength="200" autocomplete="new-password"',
        ),
      "Change password",
      (body) => api("/api/password", body),
    );
  if (name === "export") {
    const data = await api("/api/export");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "nexbizos-business-records.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (name === "product")
    openForm(
      "Add product",
      field("Product name", "name", "text", "", "required") +
        field("SKU", "sku", "text", "", 'required maxlength="60"') +
        field("Barcode (optional)", "barcode", "text", "", 'maxlength="80"') +
        `<div class="row">${field("Selling price", "price", "number", 0, 'required min="0" step="0.01"')}${field("Unit cost", "cost", "number", 0, 'required min="0" step="0.01"')}</div><div class="row">${field("Opening stock", "quantity", "number", 0, 'required min="0" step="1"')}${field("Reorder level", "reorder", "number", 5, 'required min="0" step="1"')}</div>` +
        field("Supplier (optional)", "supplier"),
      "Create product",
      (body) =>
        api("/api/products", {
          ...body,
          price: Math.round(Number(body.price) * 100),
          cost: Math.round(Number(body.cost) * 100),
          quantity: Number(body.quantity),
          reorder: Number(body.reorder),
        }),
    );
  if (name === "customer")
    openForm(
      "Add customer",
      field("Name", "name", "text", "", "required") +
        field("Email (optional)", "email", "email") +
        field("Phone (optional)", "phone", "tel"),
      "Save customer",
      (body) => api("/api/customers", body),
    );
  if (name === "expense")
    openForm(
      "Record expense",
      field("Description", "description", "text", "", "required") +
        field(
          "Amount paid",
          "amount",
          "number",
          "",
          'required min="0.01" step="0.01"',
        ),
      "Record expense",
      (body) =>
        api("/api/expenses", {
          ...body,
          amount: Math.round(Number(body.amount) * 100),
        }),
    );
  if (name === "task")
    openForm(
      "Create task",
      field("Task", "title", "text", "", "required") +
        field("Due date (optional)", "due", "date"),
      "Create task",
      (body) => api("/api/tasks", body),
    );
  if (name === "member")
    openForm(
      "Add team member",
      field("Name", "name", "text", "", "required") +
        field("Email", "email", "email", "", "required") +
        select(
          "Role",
          "role",
          option("cashier", "Cashier") + option("manager", "Manager"),
        ) +
        field(
          "Initial password",
          "password",
          "password",
          "",
          'required minlength="12" autocomplete="new-password"',
        ),
      "Create account",
      (body) => api("/api/team", body),
      "Share the initial credentials securely with the intended team member.",
    );
  if (name === "purchase" || name === "restock")
    purchaseForm(key ? state.products.find((p) => p.id === key) : null);
  if (name === "payment") {
    const sale = state.sales.find((s) => s.id === key);
    openForm(
      "Collect payment",
      field(
        "Amount received",
        "amount",
        "number",
        outstanding(sale) / 100,
        `required min="0.01" max="${outstanding(sale) / 100}" step="0.01"`,
      ),
      "Record payment",
      (body) =>
        api("/api/payments", {
          sale: key,
          amount: Math.round(Number(body.amount) * 100),
        }),
    );
  }
}
document.addEventListener("click", async (event) => {
  const nav = event.target.closest("[data-page]");
  if (nav) {
    page = nav.dataset.page;
    render();
    return;
  }
  const product = event.target.closest("[data-product]");
  if (product) {
    addToBasket(state.products.find((p) => p.id === product.dataset.product));
    return;
  }
  const target = event.target.closest("[data-action]");
  if (target) {
    event.preventDefault();
    try {
      await action(target.dataset.action);
    } catch (error) {
      notice(error.message);
    }
  }
});
document.addEventListener("input", (event) => {
  if (event.target.closest("#checkout")) {
    checkout.customer = document.querySelector(
      "#checkout [name=customer]",
    ).value;
    checkout.received = document.querySelector("#checkout [name=paid]").value;
    saveBasket();
    const total = cart.reduce(
      (sum, item) =>
        sum +
        state.products.find((product) => product.id === item.product).price *
          item.quantity,
      0,
    );
    document.querySelector("#change-preview").textContent =
      `Change ${money(Math.max(0, Math.round(Number(checkout.received) * 100) - total))}`;
  }
  if (event.target.matches("[data-search]")) {
    const term = event.target.value.toLowerCase();
    document
      .querySelectorAll("tbody tr,.product-button")
      .forEach(
        (row) => (row.hidden = !row.textContent.toLowerCase().includes(term)),
      );
  }
});
document.addEventListener("change", (event) => {
  if (event.target.matches("#checkout [name=customer]")) {
    checkout.customer = event.target.value;
    saveBasket();
  }
  if (event.target.dataset.quantity) {
    const item = cart.find((i) => i.product === event.target.dataset.quantity);
    const p = state.products.find((p) => p.id === item.product);
    item.quantity = Math.min(
      p.stock,
      Math.max(1, Math.trunc(Number(event.target.value) || 1)),
    );
    saveBasket();
    render();
  }
});
document.addEventListener("submit", async (event) => {
  if (event.target.id === "scan-form") {
    event.preventDefault();
    const code = new FormData(event.target).get("code").trim().toLowerCase();
    const matches = state.products.filter(
      (product) =>
        !product.archived &&
        [product.sku, product.barcode]
          .filter(Boolean)
          .some((value) => value.toLowerCase() === code),
    );
    if (matches.length !== 1) {
      notice(
        matches.length
          ? "This code matches more than one product. Review the catalog."
          : "No active product matches that barcode or SKU.",
      );
      return;
    }
    addToBasket(matches[0]);
    document.querySelector("#barcode-input")?.focus();
    return;
  }
  if (event.target.id === "device-form") {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.target));
    for (const name of ["showLogo", "showCustomer", "showSku", "showReturns"])
      values[name] = event.target.elements[name].checked;
    receiptConfig = normalizeReceiptConfig(values);
    try {
      localStorage.setItem(
        `nexbizos-receipt:${state.business.id}`,
        JSON.stringify(receiptConfig),
      );
    } catch {}
    applyReceiptStyles();
    notice("Receipt configuration saved for this business on this device.");
    return;
  }
  if (event.target.id !== "checkout") return;
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(form));
    const result = await api("/api/sales", {
      items: cart,
      ...body,
      paid: Math.min(
        cart.reduce(
          (sum, item) =>
            sum +
            state.products.find((product) => product.id === item.product)
              .price *
              item.quantity,
          0,
        ),
        Math.round(Number(body.paid) * 100),
      ),
      tendered: Math.round(Number(body.paid) * 100),
    });
    clearBasket();
    await refresh();
    receipt(result.id);
    notice("Sale completed. Stock and finance updated.");
  } catch (error) {
    form.querySelector(".form-error").textContent = error.message;
    submit.disabled = false;
  }
});
function deviceSettings() {
  const config = receiptConfig;
  const formats = Object.entries(receiptPresets)
    .map(
      ([key, preset]) =>
        `<option value="${key}" ${config.format === key ? "selected" : ""}>${escape(preset.name)}</option>`,
    )
    .join("");
  const check = (key, label) =>
    `<label class="check-field"><input type="checkbox" name="${key}" ${config[key] ? "checked" : ""}>${label}</label>`;
  return `<section class="card section-space"><h2>POS device setup</h2><p>Use a USB or Bluetooth scanner in keyboard mode with an Enter suffix. Scan into the barcode field in Point of sale.</p>${button(terminalMode ? "Use full workspace" : "Use terminal mode", "terminal", "secondary")}</section><section class="card section-space"><h2>Receipt configuration</h2><p>These settings apply to this business on this device.</p><form id="device-form">${select("Paper format", "format", formats)}${select("Sheet orientation", "orientation", `<option value="portrait" ${config.orientation === "portrait" ? "selected" : ""}>Portrait</option><option value="landscape" ${config.orientation === "landscape" ? "selected" : ""}>Landscape</option>`)}<div class="row">${field("Custom width (mm)", "width", "number", config.width, 'min="40" max="300" step="0.1"')}${field("Custom height (mm, 0 for roll)", "height", "number", config.height, 'min="0" max="1200" step="0.1"')}</div><div class="row">${field("Margins (mm)", "margin", "number", config.margin, 'min="0" max="30" step="0.1"')}${field("Text size (pt)", "fontSize", "number", config.fontSize, 'min="8" max="20" step="0.5"')}</div>${field("Receipt business name (optional)", "heading", "text", config.heading, 'maxlength="500"')}${field("Business address (optional)", "address", "text", config.address, 'maxlength="500"')}${field("Contact details (optional)", "contact", "text", config.contact, 'maxlength="500"')}${field("Tax registration label (optional)", "taxId", "text", config.taxId, 'maxlength="500"')}${field("Footer message", "footer", "text", config.footer, 'maxlength="500"')}<div class="receipt-options">${check("showLogo", "Show NEXBIZOS logo")}${check("showCustomer", "Show customer")}${check("showSku", "Show SKU")}${check("showReturns", "Show return history")}</div><div class="form-actions">${button("Preview receipt", "receipt-preview", "secondary")}<button type="submit" class="button">Save receipt configuration</button></div></form><p class="footer-note">Custom dimensions apply to Custom paper. Select the matching paper in your printer driver and turn off browser headers and footers. Printer drivers control available paper sizes and finishing.</p></section><section class="card section-space"><h2>Install on Android or Windows</h2><p>In Chrome on Android or Edge on Windows, choose Install app from the browser menu. On iPhone or iPad, use Share, then Add to Home Screen.</p>${button("Install app", "install", "secondary")}<p class="footer-note">Use the hosted HTTPS address on other devices. Sales require a connection to your business server.</p></section>`;
}
function applyReceiptStyles(config = receiptConfig) {
  let style = document.querySelector("#receipt-print-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "receipt-print-style";
    document.head.append(style);
  }
  style.textContent = receiptPrintStyles(config);
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  notice("NEXBIZOS installed.");
});
window.addEventListener("online", checkConnection);
window.addEventListener("offline", checkConnection);
setInterval(checkConnection, 30000);
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
try {
  brand = await api("/api/brand");
  if (new URLSearchParams(location.search).get("billing") === "return") {
    billingState = (await api("/api/billing")).billing;
    showBilling();
    await billingAction("verify-payment");
  } else {
  await refresh();
  }
} catch (error) {
  if (error.status === 401) auth();
  else if (error.status !== 402)
    app.innerHTML = `<div class="error-screen"><h1>Workspace unavailable</h1><p>${escape(error.message)}</p><button class="button" data-action="reload">Try again</button></div>`;
}
document.addEventListener("click", (event) => {
  if (event.target.dataset.action === "reload") location.reload();
});
