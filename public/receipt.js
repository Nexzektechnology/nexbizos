export const receiptPresets = {
  thermal58: { name: "58 mm thermal roll", width: 58, height: null, margin: 2 },
  thermal76: { name: "76 mm thermal roll", width: 76, height: null, margin: 2 },
  thermal80: { name: "80 mm thermal roll", width: 80, height: null, margin: 2 },
  a4: { name: "A4", width: 210, height: 297, margin: 12 },
  a5: { name: "A5", width: 148, height: 210, margin: 10 },
  letter: { name: "US Letter", width: 216, height: 279, margin: 12 },
  custom: { name: "Custom paper", width: 80, height: null, margin: 2 },
};

export const receiptDefaults = {
  format: "thermal80",
  width: 80,
  height: 0,
  margin: 2,
  fontSize: 11,
  heading: "",
  address: "",
  contact: "",
  taxId: "",
  footer: "Thank you for your business.",
  showLogo: true,
  showCustomer: true,
  showSku: false,
  showReturns: true,
  orientation: "portrait",
};

export function normalizeReceiptConfig(input = {}) {
  const config = { ...receiptDefaults };
  if (!input || typeof input !== "object") return config;
  if (Object.hasOwn(receiptPresets, input.format)) config.format = input.format;
  if (input.orientation === "landscape") config.orientation = "landscape";
  for (const [key, min, max] of [
    ["width", 40, 300],
    ["height", 0, 1200],
    ["margin", 0, 30],
    ["fontSize", 8, 20],
  ]) {
    const value = Number(input[key]);
    if (Number.isFinite(value) && value >= min && value <= max)
      config[key] = value;
  }
  const paper = receiptPresets[config.format];
  if (config.format !== "custom") {
    config.width = paper.width;
    config.height = paper.height || 0;
    if (config.orientation === "landscape" && config.height)
      [config.width, config.height] = [config.height, config.width];
  }
  config.margin = Math.min(config.margin, (config.width - 30) / 2);
  for (const key of ["heading", "address", "contact", "taxId", "footer"]) {
    if (typeof input[key] === "string") config[key] = input[key].slice(0, 500);
  }
  for (const key of ["showLogo", "showCustomer", "showSku", "showReturns"]) {
    if (typeof input[key] === "boolean") config[key] = input[key];
  }
  return config;
}

export function receiptPrintStyles(input) {
  const config = normalizeReceiptConfig(input);
  const page = config.height ? `${config.width}mm ${config.height}mm` : "auto";
  return `@media print {
    @page {size:${page};margin:${config.margin}mm;}
    dialog[data-receipt="true"] {max-width:none!important;width:${config.width - 2 * config.margin}mm!important;}
    .receipt {font-size:${config.fontSize}pt!important;}
    .receipt .cart-total {font-size:${config.fontSize + 4}pt!important;}
  }`;
}

const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );

export function renderReceipt({
  sale,
  business,
  customer,
  outstanding,
  refunded,
  returns = [],
  config: input,
  preview = false,
}) {
  const config = normalizeReceiptConfig(input);
  const money = (value) =>
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: business.currency,
      maximumFractionDigits: 2,
    }).format((value || 0) / 100);
  const returned =
    sale.returnedTotal ?? (sale.status === "returned" ? sale.total : 0);
  const net = sale.total - returned;
  return `<article class="receipt" style="max-width:${config.width - 2 * config.margin}mm;font-size:${config.fontSize}pt">
    ${preview ? '<p class="receipt-preview-label">Sample receipt · preview only</p>' : ""}
    ${config.showLogo ? '<img class="receipt-logo" src="/logo.svg" alt="NEXBIZOS">' : ""}
    <h3>${escape(config.heading || business.name)}</h3>
    ${config.address ? `<p class="receipt-business-details">${escape(config.address)}</p>` : ""}
    ${config.contact ? `<p class="receipt-business-details">${escape(config.contact)}</p>` : ""}
    ${config.taxId ? `<p>Tax ID ${escape(config.taxId)}</p>` : ""}
    <p>${escape(sale.id.slice(0, 8).toUpperCase())} · ${escape(new Date(sale.created).toLocaleString())}<br>
    ${config.showCustomer ? `${escape(customer)}<br>` : ""}${escape(sale.status.replaceAll("_", " "))}</p>
    ${sale.items
      .map(
        (
          item,
        ) => `<div class="receipt-item"><span>${escape(item.name)} × ${item.quantity}
      ${config.showSku && item.sku ? `<br><small>${escape(item.sku)}</small>` : ""}
      ${item.returned ? `<br><small>${item.returned} returned</small>` : ""}</span><strong>${money(item.price * item.quantity)}</strong></div>`,
      )
      .join("")}
    <div class="metric-list section-space"><div><span>Original total</span><strong>${money(sale.total)}</strong></div>
    ${returned ? `<div><span>Returned value</span><strong>${money(returned)}</strong></div><div><span>Cash refunded</span><strong>${money(refunded)}</strong></div>` : ""}</div>
    <div class="cart-total"><span>Net total</span><strong>${money(net)}</strong></div>
    <p>Cash received ${money(sale.tendered ?? sale.paid)}<br>Change given ${money(sale.change || 0)}<br>
    Paid towards retained items ${money(net - outstanding)}<br>Outstanding ${money(outstanding)}</p>
    ${config.showReturns ? returns.map((entry) => `<p class="return-history"><strong>Return ${escape(entry.id.slice(0, 8).toUpperCase())}</strong> · ${escape(new Date(entry.created).toLocaleDateString())}<br>${escape(entry.reason)}<br>Refund ${money(entry.refund)} · Credit reduced ${money(entry.credit)}</p>`).join("") : ""}
    ${config.footer ? `<p class="receipt-footer">${escape(config.footer)}</p>` : ""}
  </article>`;
}
