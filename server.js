import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve, extname, isAbsolute } from "node:path";
import { createBilling } from "./billing.mjs";
import { startRollingBackups } from "./scripts/rolling-backup.mjs";

const root = import.meta.dirname;
const production = process.env.NODE_ENV === "production";
const configuredOrigin = process.env.NEXBIZOS_ORIGIN;
if (
  production &&
  (!configuredOrigin ||
    new URL(configuredOrigin).protocol !== "https:" ||
    new URL(configuredOrigin).origin !== configuredOrigin)
) {
  throw new Error(
    "Set NEXBIZOS_ORIGIN to the exact HTTPS origin before starting production.",
  );
}
const secureCookie = production || process.env.NEXBIZOS_SECURE_COOKIE === "1";
const brand = JSON.parse(readFileSync(resolve(root, "brand/brand.json")));
const configuredDataDir = process.env.NEXBIZOS_DATA_DIR;
if (production && (!configuredDataDir || !isAbsolute(configuredDataDir))) {
  throw new Error("Set NEXBIZOS_DATA_DIR to an absolute path on persistent storage before starting production.");
}
const dataDir = configuredDataDir || resolve(root, ".data");
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(resolve(dataDir, "nexbizos.sqlite"));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
CREATE TABLE IF NOT EXISTS businesses(id TEXT PRIMARY KEY,name TEXT NOT NULL,currency TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,tenant TEXT NOT NULL REFERENCES businesses(id),email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,type TEXT NOT NULL,data TEXT NOT NULL,created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS records_scope ON records(tenant,type);
CREATE TABLE IF NOT EXISTS movements(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,product TEXT NOT NULL,quantity INTEGER NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS movements_scope ON movements(tenant,product);
CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,account TEXT NOT NULL,amount INTEGER NOT NULL,source TEXT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests(tenant TEXT NOT NULL,key TEXT NOT NULL,path TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(tenant,key));
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,tenant TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created TEXT NOT NULL);
`);
if (
  !db
    .prepare("PRAGMA table_info(users)")
    .all()
    .some((column) => column.name === "disabled")
) {
  db.exec("ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0");
}
const now = () => new Date().toISOString();
const billing = createBilling({ db, origin: configuredOrigin, production });
const stopBackups = production
  ? startRollingBackups(resolve(dataDir, "nexbizos.sqlite"), process.env.NEXBIZOS_BACKUP_DIR || resolve(dataDir, "../nexbizos-backups"))
  : () => {};
const id = () => randomUUID();
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const text = (value, label, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    fail(`Enter a valid ${label}.`);
  return value.trim();
};
const integer = (value, label, min = 0, max = 1_000_000_000) => {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    fail(`Enter a valid ${label}.`);
  return value;
};
function productBarcode(value) {
  if (value === undefined || value === "") return "";
  const code = text(value, "barcode", 80);
  if (/[\x00-\x1f\x7f]/.test(code))
    fail("Barcode contains an unsupported character.");
  return code;
}
function checkProductCodes(tenant, sku, barcode, except) {
  const codes = [sku, barcode]
    .filter(Boolean)
    .map((code) => code.toLowerCase());
  const duplicate = rows(tenant, "product").some(
    (product) =>
      product.id !== except &&
      [product.sku, product.barcode]
        .filter(Boolean)
        .some((code) => codes.includes(code.toLowerCase())),
  );
  if (duplicate)
    fail("This SKU or barcode already belongs to another product.");
}
function hash(password) {
  text(password, "password", 200);
  if (password.length < 12) fail("Use a password with at least 12 characters.");
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
function validPassword(password, stored) {
  if (typeof password !== "string" || password.length > 200) return false;
  const [salt, key] = stored.split(":");
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(key, "hex"),
  );
}
function transaction(work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function rows(tenant, type) {
  return db
    .prepare(
      "SELECT * FROM records WHERE tenant=? AND type=? ORDER BY created DESC,rowid DESC",
    )
    .all(tenant, type)
    .map((row) => ({
      ...JSON.parse(row.data),
      id: row.id,
      created: row.created,
    }));
}
function record(tenant, type, key) {
  text(key, "record identifier", 100);
  const row = db
    .prepare("SELECT * FROM records WHERE tenant=? AND type=? AND id=?")
    .get(tenant, type, key);
  if (!row) fail("Record was not found.", 404);
  return { ...JSON.parse(row.data), id: row.id, created: row.created };
}
function save(tenant, type, data, key = id()) {
  db.prepare("INSERT INTO records VALUES(?,?,?,?,?)").run(
    key,
    tenant,
    type,
    JSON.stringify(data),
    now(),
  );
  return key;
}
function update(tenant, type, key, data) {
  db.prepare(
    "UPDATE records SET data=? WHERE tenant=? AND type=? AND id=?",
  ).run(JSON.stringify(data), tenant, type, key);
}
function stock(tenant, product) {
  return db
    .prepare(
      "SELECT COALESCE(SUM(quantity),0) AS quantity FROM movements WHERE tenant=? AND product=?",
    )
    .get(tenant, product).quantity;
}
function allocatedValue(value, quantity, totalQuantity) {
  return Number(
    (BigInt(value) * BigInt(quantity) * 2n + BigInt(totalQuantity)) /
      (2n * BigInt(totalQuantity)),
  );
}
function saleBalance(tenant, sale) {
  if (sale.status === "returned") return 0;
  const collected = rows(tenant, "payment")
    .filter((payment) => payment.sale === sale.id)
    .reduce((sum, payment) => sum + payment.amount, 0);
  return (
    sale.total -
    (sale.returnedTotal || 0) -
    sale.paid -
    collected +
    (sale.refunded || 0)
  );
}
function move(tenant, product, quantity, source) {
  db.prepare("INSERT INTO movements VALUES(?,?,?,?,?,?)").run(
    id(),
    tenant,
    product,
    quantity,
    source,
    now(),
  );
}
function post(tenant, source, entries) {
  if (entries.some(([, amount]) => !Number.isSafeInteger(amount)))
    fail("Transaction exceeds the supported monetary precision.");
  if (entries.reduce((sum, [, amount]) => sum + amount, 0) !== 0)
    fail("Unbalanced journal.");
  for (const [account, amount] of entries)
    db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?)").run(
      id(),
      tenant,
      account,
      amount,
      source,
      now(),
    );
}
function audit(user, action, target) {
  db.prepare("INSERT INTO audit VALUES(?,?,?,?,?,?)").run(
    id(),
    user.tenant,
    user.id,
    action,
    target,
    now(),
  );
}
function authorize(user, roles) {
  if (!roles.includes(user.role))
    fail("Your role does not permit this action.", 403);
}
function session(user, res) {
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    token,
    user.id,
    Date.now() + 86400000,
  );
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  res.setHeader(
    "Set-Cookie",
    `nexbizos_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secureCookie ? "; Secure" : ""}`,
  );
}
function snapshot(user) {
  const tenant = user.tenant;
  const business = db
    .prepare("SELECT * FROM businesses WHERE id=?")
    .get(tenant);
  const products = rows(tenant, "product").map((product) => ({
    ...product,
    stock: stock(tenant, product.id),
  }));
  const sales = rows(tenant, "sale");
  const customers = rows(tenant, "customer");
  const payments = rows(tenant, "payment");
  const expenses = rows(tenant, "expense");
  const purchases = rows(tenant, "purchase");
  const accounts = db
    .prepare(
      "SELECT account,SUM(amount) AS balance FROM ledger WHERE tenant=? GROUP BY account",
    )
    .all(tenant);
  if (user.role === "cashier") {
    for (const product of products) {
      delete product.cost;
      delete product.value;
      delete product.supplier;
    }
    for (const sale of sales) {
      for (const item of sale.items) {
        delete item.cost;
        delete item.costTotal;
        delete item.returnedCost;
      }
    }
  }
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    billing: billing.status(user),
    business,
    products,
    sales,
    customers,
    payments,
    expenses: user.role === "cashier" ? [] : expenses,
    purchases: user.role === "cashier" ? [] : purchases,
    tasks: rows(tenant, "task"),
    accounts:
      user.role === "cashier"
        ? accounts.filter((account) =>
            ["sales", "receivables"].includes(account.account),
          )
        : accounts,
    adjustments: user.role === "cashier" ? [] : rows(tenant, "adjustment"),
    returns: user.role === "cashier" ? [] : rows(tenant, "return"),
    movements: db
      .prepare(
        "SELECT product,quantity,source,created FROM movements WHERE tenant=? ORDER BY rowid DESC LIMIT 100",
      )
      .all(tenant),
    team:
      user.role === "owner"
        ? db
            .prepare(
              "SELECT id,name,email,role,disabled FROM users WHERE tenant=?",
            )
            .all(tenant)
        : [],
    audit: ["owner", "manager"].includes(user.role)
      ? db
          .prepare(
            "SELECT a.*,u.name AS actor_name FROM audit a JOIN users u ON a.actor=u.id WHERE a.tenant=? ORDER BY a.rowid DESC LIMIT 100",
          )
          .all(tenant)
      : [],
  };
}
const attempts = new Map();
function mutate(user, path, body) {
  const t = user.tenant;
  if (path === "/api/products/update") {
    authorize(user, ["owner", "manager"]);
    const product = record(t, "product", body.id);
    if (body.revision !== (product.revision || 0))
      fail(
        "This product has changed. Refresh and review the latest values.",
        409,
      );
    const sku = text(body.sku, "SKU", 60);
    const barcode = productBarcode(body.barcode ?? product.barcode);
    checkProductCodes(t, sku, barcode, product.id);
    update(t, "product", product.id, {
      ...product,
      name: text(body.name, "product name"),
      sku,
      barcode,
      price: integer(body.price, "price"),
      reorder: integer(body.reorder, "reorder level"),
      supplier: String(body.supplier || "").slice(0, 200),
      archived: Boolean(body.archived),
      revision: (product.revision || 0) + 1,
    });
    audit(user, "Updated product", product.id);
    return { id: product.id };
  }
  if (path === "/api/stock/count") {
    authorize(user, ["owner", "manager"]);
    const product = record(t, "product", body.product);
    const available = stock(t, product.id);
    if (integer(body.expected, "previous stock count") !== available)
      fail(
        "Stock has changed since you opened this count. Refresh and count again.",
        409,
      );
    const counted = integer(body.counted, "counted stock", 0, 1000000);
    const difference = counted - available;
    if (difference === 0) fail("The counted quantity already matches stock.");
    const reason = text(body.reason, "adjustment reason", 500);
    const value = product.value ?? available * product.cost;
    const change =
      difference > 0
        ? difference * product.cost
        : -allocatedValue(value, -difference, available);
    const key = save(t, "adjustment", {
      product: product.id,
      name: product.name,
      before: available,
      counted,
      difference,
      value: change,
      reason,
    });
    move(t, product.id, difference, key);
    post(t, key, [
      ["inventory", change],
      ["inventory_adjustments", -change],
    ]);
    update(t, "product", product.id, {
      ...product,
      value: value + change,
      revision: (product.revision || 0) + 1,
    });
    audit(user, "Reconciled stock count", key);
    return { id: key };
  }
  if (path === "/api/products") {
    authorize(user, ["owner", "manager"]);
    const sku = text(body.sku, "SKU", 60);
    const barcode = productBarcode(body.barcode);
    checkProductCodes(t, sku, barcode);
    const quantity = integer(body.quantity, "opening stock", 0, 1000000);
    const cost = integer(body.cost, "cost");
    const product = {
      name: text(body.name, "product name"),
      sku,
      barcode,
      price: integer(body.price, "price"),
      cost,
      value: quantity * cost,
      reorder: integer(body.reorder, "reorder level"),
      supplier: String(body.supplier || "").slice(0, 200),
    };
    const key = save(t, "product", product);
    if (quantity) {
      move(t, key, quantity, key);
      post(t, key, [
        ["inventory", quantity * product.cost],
        ["equity", -quantity * product.cost],
      ]);
    }
    audit(user, "Created product", product.name);
    return { id: key };
  }
  if (path === "/api/customers") {
    authorize(user, ["owner", "manager", "cashier"]);
    const key = save(t, "customer", {
      name: text(body.name, "customer name"),
      email: String(body.email || "").slice(0, 200),
      phone: String(body.phone || "").slice(0, 60),
    });
    audit(user, "Created customer", body.name);
    return { id: key };
  }
  if (path === "/api/customers/update") {
    authorize(user, ["owner", "manager", "cashier"]);
    const customer = record(t, "customer", body.id);
    if (body.revision !== (customer.revision || 0))
      fail("This customer record has changed. Refresh before editing.", 409);
    update(t, "customer", customer.id, {
      ...customer,
      name: text(body.name, "customer name"),
      email: String(body.email || "").slice(0, 200),
      phone: String(body.phone || "").slice(0, 60),
      revision: (customer.revision || 0) + 1,
    });
    audit(user, "Updated customer", customer.id);
    return { id: customer.id };
  }
  if (path === "/api/sales") {
    authorize(user, ["owner", "manager", "cashier"]);
    if (
      !Array.isArray(body.items) ||
      !body.items.length ||
      body.items.length > 100
    )
      fail("Add at least one product.");
    if (new Set(body.items.map((i) => i?.product)).size !== body.items.length)
      fail("Combine duplicate items.");
    const items = body.items.map((item) => {
      if (!item || typeof item !== "object") fail("Enter a valid sale item.");
      const p = record(t, "product", item.product);
      if (p.archived) fail(`${p.name} is archived and cannot be sold.`);
      const quantity = integer(item.quantity, "quantity", 1, 100000);
      if (stock(t, p.id) < quantity) fail(`Insufficient stock for ${p.name}.`);
      const available = stock(t, p.id);
      const value = p.value ?? available * p.cost;
      const costTotal = allocatedValue(value, quantity, available);
      return {
        product: p.id,
        name: p.name,
        sku: p.sku,
        quantity,
        price: p.price,
        cost: p.cost,
        costTotal,
      };
    });
    const total = items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    if (!Number.isSafeInteger(total))
      fail("This sale exceeds the supported monetary precision.");
    const paid = integer(body.paid, "payment amount", 0, total);
    const tendered = integer(
      body.tendered ?? paid,
      "amount tendered",
      paid,
      Number.MAX_SAFE_INTEGER,
    );
    if (paid < total && tendered !== paid)
      fail("Change is available only when the full sale is paid.");
    const customer = body.customer
      ? record(t, "customer", body.customer).id
      : null;
    if (paid < total && !customer)
      fail("Choose a customer for a sale on credit.");
    const key = save(t, "sale", {
      items,
      total,
      paid,
      tendered,
      change: tendered - paid,
      customer,
      status: "completed",
    });
    const cost = items.reduce((sum, item) => sum + item.costTotal, 0);
    for (const item of items) {
      const product = record(t, "product", item.product);
      const value = product.value ?? stock(t, product.id) * product.cost;
      move(t, item.product, -item.quantity, key);
      update(t, "product", product.id, {
        ...product,
        value: value - item.costTotal,
        revision: (product.revision || 0) + 1,
      });
    }
    post(t, key, [
      ["cash", paid],
      ["receivables", total - paid],
      ["sales", -total],
      ["cost_of_sales", cost],
      ["inventory", -cost],
    ]);
    audit(user, "Completed sale", key);
    return { id: key };
  }
  if (path === "/api/returns") {
    authorize(user, ["owner", "manager"]);
    const sale = record(t, "sale", body.sale);
    if (sale.status === "returned")
      fail("This sale has already been returned.");
    const selected =
      body.items ??
      sale.items
        .filter((item) => item.quantity > (item.returned || 0))
        .map((item) => ({
          product: item.product,
          quantity: item.quantity - (item.returned || 0),
        }));
    if (
      !Array.isArray(selected) ||
      !selected.length ||
      selected.length > sale.items.length
    )
      fail("Choose items to return.");
    if (new Set(selected.map((item) => item?.product)).size !== selected.length)
      fail("Combine duplicate return items.");
    const returned = selected.map((selection) => {
      const item = sale.items.find(
        (item) => item.product === selection?.product,
      );
      if (!item) fail("The selected product does not belong to this sale.");
      const remaining = item.quantity - (item.returned || 0);
      const quantity = integer(
        selection.quantity,
        "return quantity",
        1,
        remaining,
      );
      const costRemaining =
        (item.costTotal ?? item.cost * item.quantity) -
        (item.returnedCost || 0);
      return {
        product: item.product,
        name: item.name,
        quantity,
        price: item.price,
        costTotal: allocatedValue(costRemaining, quantity, remaining),
      };
    });
    const total = returned.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0,
    );
    const credit = Math.min(saleBalance(t, sale), total);
    const refund = total - credit;
    const reason = body.items
      ? text(body.reason, "return reason", 500)
      : "Full sale return";
    const key = save(t, "return", {
      sale: sale.id,
      items: returned,
      total,
      refund,
      credit,
      reason,
    });
    for (const item of returned) {
      const product = record(t, "product", item.product);
      const value = product.value ?? stock(t, product.id) * product.cost;
      move(t, item.product, item.quantity, key);
      const restored = value + item.costTotal;
      update(t, "product", product.id, {
        ...product,
        value: restored,
        cost: Math.round(restored / stock(t, product.id)),
        revision: (product.revision || 0) + 1,
      });
      const sold = sale.items.find((sold) => sold.product === item.product);
      sold.returned = (sold.returned || 0) + item.quantity;
      sold.returnedCost = (sold.returnedCost || 0) + item.costTotal;
    }
    const cost = returned.reduce((sum, item) => sum + item.costTotal, 0);
    post(t, key, [
      ["cash", -refund],
      ["receivables", -credit],
      ["sales", total],
      ["cost_of_sales", -cost],
      ["inventory", cost],
    ]);
    const complete = sale.items.every(
      (item) => item.returned === item.quantity,
    );
    update(t, "sale", sale.id, {
      ...sale,
      returnedTotal: (sale.returnedTotal || 0) + total,
      refunded: (sale.refunded || 0) + refund,
      status: complete ? "returned" : "partially_returned",
    });
    audit(user, complete ? "Returned sale" : "Partially returned sale", key);
    return { id: sale.id, returnId: key, refund, credit };
  }
  if (path === "/api/payments") {
    authorize(user, ["owner", "manager", "cashier"]);
    const sale = record(t, "sale", body.sale);
    if (sale.status === "returned") fail("This sale is returned.");
    const amount = integer(body.amount, "payment", 1, saleBalance(t, sale));
    const key = save(t, "payment", { sale: sale.id, amount });
    post(t, key, [
      ["cash", amount],
      ["receivables", -amount],
    ]);
    audit(user, "Collected payment", sale.id);
    return { id: key };
  }
  if (path === "/api/purchases") {
    authorize(user, ["owner", "manager"]);
    const p = record(t, "product", body.product);
    const key = save(t, "purchase", {
      product: p.id,
      name: p.name,
      quantity: integer(body.quantity, "quantity", 1, 100000),
      cost: integer(body.cost, "unit cost"),
      supplier: text(body.supplier, "supplier"),
      status: "draft",
    });
    audit(user, "Drafted purchase", key);
    return { id: key };
  }
  if (path === "/api/purchases/approve") {
    authorize(user, ["owner"]);
    const purchase = record(t, "purchase", body.id);
    if (purchase.status !== "draft") fail("Only a draft can be approved.");
    update(t, "purchase", purchase.id, {
      ...purchase,
      status: "approved",
      approver: user.id,
    });
    audit(user, "Approved purchase", purchase.id);
    return { id: purchase.id };
  }
  if (path === "/api/purchases/receive") {
    authorize(user, ["owner", "manager"]);
    const purchase = record(t, "purchase", body.id);
    if (purchase.status !== "approved")
      fail("The owner must approve this purchase first.");
    move(t, purchase.product, purchase.quantity, purchase.id);
    const total = purchase.quantity * purchase.cost;
    post(t, purchase.id, [
      ["inventory", total],
      ["cash", -total],
    ]);
    // Weighted cost preserves inventory valuation after a differently priced receipt.
    const product = record(t, "product", purchase.product);
    const quantity = stock(t, product.id);
    const oldQuantity = quantity - purchase.quantity;
    const value = (product.value ?? oldQuantity * product.cost) + total;
    update(t, "product", product.id, {
      ...product,
      value,
      cost: Math.round(value / quantity),
      revision: (product.revision || 0) + 1,
    });
    update(t, "purchase", purchase.id, { ...purchase, status: "received" });
    audit(user, "Received and paid purchase", purchase.id);
    return { id: purchase.id };
  }
  if (path === "/api/expenses") {
    authorize(user, ["owner", "manager"]);
    const amount = integer(body.amount, "amount", 1);
    const key = save(t, "expense", {
      description: text(body.description, "description"),
      amount,
    });
    post(t, key, [
      ["expenses", amount],
      ["cash", -amount],
    ]);
    audit(user, "Recorded expense", body.description);
    return { id: key };
  }
  if (path === "/api/tasks") {
    authorize(user, ["owner", "manager"]);
    const key = save(t, "task", {
      title: text(body.title, "task"),
      status: "open",
      due: String(body.due || "").slice(0, 10),
    });
    audit(user, "Created task", body.title);
    return { id: key };
  }
  if (path === "/api/tasks/complete") {
    authorize(user, ["owner", "manager"]);
    const task = record(t, "task", body.id);
    update(t, "task", task.id, { ...task, status: "done" });
    audit(user, "Completed task", task.title);
    return { id: task.id };
  }
  if (path === "/api/team") {
    authorize(user, ["owner"]);
    if (!["manager", "cashier"].includes(body.role))
      fail("Choose manager or cashier.");
    const key = id();
    db.prepare(
      "INSERT INTO users(id,tenant,email,name,password,role) VALUES(?,?,?,?,?,?)",
    ).run(
      key,
      t,
      email(body.email),
      text(body.name, "name"),
      hash(body.password),
      body.role,
    );
    audit(user, "Added team member", body.name);
    return { id: key };
  }
  if (path === "/api/team/disable") {
    authorize(user, ["owner"]);
    const member = db
      .prepare("SELECT id,role FROM users WHERE tenant=? AND id=?")
      .get(t, text(body.id, "member"));
    if (!member) fail("Team member was not found.", 404);
    if (member.role === "owner")
      fail("The workspace owner must remain active.");
    db.prepare("UPDATE users SET disabled=1 WHERE tenant=? AND id=?").run(
      t,
      member.id,
    );
    db.prepare("DELETE FROM sessions WHERE user_id=?").run(member.id);
    audit(user, "Disabled team member", member.id);
    return { id: member.id };
  }
  fail("This operation was not found.", 404);
}
function email(value) {
  const result = text(value, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail("Enter a valid email.");
  return result;
}
async function rawBodyOf(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100000) fail("Request is too large.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function bodyOf(req) {
  const raw = await rawBodyOf(req);
  let body;
  try {
    body = JSON.parse(raw.toString("utf8") || "{}");
  } catch {
    fail("Invalid JSON request.");
  }
  if (!body || Array.isArray(body) || typeof body !== "object")
    fail("Expected a JSON object.");
  return body;
}
export const server = http.createServer(async (req, res) => {
  const send = (value, status = 200, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(JSON.stringify(value));
  };
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  if (production)
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  try {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    if (path === "/healthz" && req.method === "GET") {
      res.setHeader("Cache-Control", "no-store");
      db.prepare("SELECT id FROM businesses LIMIT 1").get();
      send({ status: "ok" });
      return;
    }
    if (!path.startsWith("/api/")) {
      if (req.method !== "GET") fail("Method not allowed.", 405);
      res.setHeader("Cache-Control", "no-cache");
      if (path === "/manifest.webmanifest") {
        send(
          {
            id: "/",
            name: brand.name,
            short_name: brand.name,
            description: brand.primaryTagline,
            start_url: "/?mode=pos",
            scope: "/",
            display: "standalone",
            background_color: brand.colours.cloudWhite,
            theme_color: brand.colours.midnightNavy,
            lang: "en",
            icons: [
              {
                src: "/icons/app-icon-192.png",
                sizes: "192x192",
                type: "image/png",
                purpose: "any",
              },
              {
                src: "/icons/app-icon-512.png",
                sizes: "512x512",
                type: "image/png",
                purpose: "any",
              },
              {
                src: "/icons/app-icon-maskable-512.png",
                sizes: "512x512",
                type: "image/png",
                purpose: "maskable",
              },
            ],
            shortcuts: [
              { name: "Point of sale", url: "/?mode=pos" },
              { name: "Business overview", url: "/" },
            ],
          },
          200,
          "application/manifest+json",
        );
        return;
      }
      const assets = {
        "/": "web/index.html",
        "/app.js": "web/app.js",
        "/style.css": "web/style.css",
        "/favicon.svg": "brand/assets/favicon.svg",
        "/logo.svg": "brand/assets/nexbizos-lockup.svg",
        "/sw.js": "web/sw.js",
        "/receipt.js": "web/receipt.js",
        "/icons/app-icon-192.png": "brand/assets/app-icon-192.png",
        "/icons/app-icon-512.png": "brand/assets/app-icon-512.png",
        "/icons/app-icon-maskable-512.png":
          "brand/assets/app-icon-maskable-512.png",
        "/icons/apple-touch-icon.png": "brand/assets/apple-touch-icon.png",
      };
      if (!assets[path]) fail("Page was not found.", 404);
      const types = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".png": "image/png",
      };
      res.writeHead(200, { "Content-Type": types[extname(assets[path])] });
      res.end(readFileSync(resolve(root, assets[path])));
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (path === "/api/billing/webhook" && req.method === "POST") {
      send(await billing.webhook(await rawBodyOf(req), req.headers["x-paystack-signature"]));
      return;
    }
    const allowedOrigin = configuredOrigin || `http://${req.headers.host}`;
    if (req.headers.origin && req.headers.origin !== allowedOrigin)
      fail("Origin rejected.", 403);
    if (req.method === "POST" && req.headers["sec-fetch-site"] === "cross-site")
      fail("Cross-site request rejected.", 403);
    if (
      req.method === "POST" &&
      !req.headers["content-type"]?.startsWith("application/json")
    )
      fail("JSON content type required.", 415);
    if (path === "/api/brand") {
      send(JSON.parse(readFileSync(resolve(root, "brand/brand.json"))));
      return;
    }
    if (
      req.method === "POST" &&
      ["/api/register", "/api/login"].includes(path)
    ) {
      const address = req.socket.remoteAddress;
      const rate = attempts.get(address) || {
        count: 0,
        until: Date.now() + 60000,
      };
      if (rate.until < Date.now()) {
        rate.count = 0;
        rate.until = Date.now() + 60000;
      }
      attempts.set(address, rate);
      if (++rate.count > 30)
        fail("Too many attempts. Try again in a minute.", 429);
      const body = await bodyOf(req);
      if (path === "/api/register") {
        if (process.env.NEXBIZOS_ALLOW_REGISTRATION === "0")
          fail(
            "Workspace registration is closed. Contact the administrator.",
            403,
          );
        const user = transaction(() => {
          const tenant = id();
          const key = id();
          const currency = body.currency || "NGN";
          if (!["NGN", "USD", "GBP", "EUR", "GHS", "KES"].includes(currency))
            fail("Choose a supported currency.");
          db.prepare("INSERT INTO businesses VALUES(?,?,?)").run(
            tenant,
            text(body.business, "business name"),
            currency,
          );
          billing.enroll(tenant);
          db.prepare(
            "INSERT INTO users(id,tenant,email,name,password,role) VALUES(?,?,?,?,?,?)",
          ).run(
            key,
            tenant,
            email(body.email),
            text(body.name, "name"),
            hash(body.password),
            "owner",
          );
          return db.prepare("SELECT * FROM users WHERE id=?").get(key);
        });
        session(user, res);
        send({ ok: true });
        return;
      }
      const user = db
        .prepare("SELECT * FROM users WHERE email=?")
        .get(email(body.email));
      if (
        !user ||
        user.disabled ||
        !validPassword(body.password, user.password)
      )
        fail("Email or password is incorrect.", 401);
      session(user, res);
      send({ ok: true });
      return;
    }
    const token = /(?:^|;\s*)nexbizos_session=([a-f0-9]+)/.exec(
      req.headers.cookie || "",
    )?.[1];
    const user = db
      .prepare(
        "SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.disabled=0",
      )
      .get(token || "", Date.now());
    if (!user) fail("Sign in to continue.", 401);
    if (path === "/api/billing" && req.method === "GET") {
      send({ billing: billing.status(user) });
      return;
    }
    if (req.method === "POST" && ["/api/billing/checkout", "/api/billing/verify", "/api/billing/manage"].includes(path)) {
      const body = await bodyOf(req);
      if (path.endsWith("/checkout")) send(await billing.checkout(user));
      else if (path.endsWith("/manage")) send(await billing.manage(user));
      else send(await billing.verify(body.reference, user));
      return;
    }
    const entitlement = billing.status(user);
    if (!entitlement.active && !["/api/logout", "/api/password"].includes(path)) {
      send({ error: "Your access has expired. Subscribe to continue.", billing: entitlement }, 402);
      return;
    }
    if (path === "/api/state" && req.method === "GET") {
      send(snapshot(user));
      return;
    }
    if (path === "/api/export" && req.method === "GET") {
      authorize(user, ["owner"]);
      send({
        ...snapshot(user),
        ledger: db
          .prepare("SELECT * FROM ledger WHERE tenant=?")
          .all(user.tenant),
        movements: db
          .prepare("SELECT * FROM movements WHERE tenant=?")
          .all(user.tenant),
        exported: now(),
      });
      return;
    }
    if (path === "/api/logout" && req.method === "POST") {
      db.prepare("DELETE FROM sessions WHERE token=?").run(token);
      res.setHeader(
        "Set-Cookie",
        "nexbizos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
      );
      send({ ok: true });
      return;
    }
    if (path === "/api/password" && req.method === "POST") {
      const body = await bodyOf(req);
      if (!validPassword(body.currentPassword, user.password))
        fail("Your current password is incorrect.", 403);
      const password = hash(body.password);
      transaction(() => {
        db.prepare("UPDATE users SET password=? WHERE id=? AND tenant=?").run(
          password,
          user.id,
          user.tenant,
        );
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
        audit(user, "Changed password", user.id);
        session(user, res);
      });
      send({ ok: true });
      return;
    }
    if (req.method !== "POST") fail("Operation was not found.", 404);
    const body = await bodyOf(req);
    const key = text(req.headers["idempotency-key"], "request key", 100);
    const result = transaction(() => {
      const prior = db
        .prepare("SELECT * FROM requests WHERE tenant=? AND key=?")
        .get(user.tenant, key);
      if (prior) {
        if (prior.path !== path + JSON.stringify(body))
          fail("Request key was reused with different data.", 409);
        return JSON.parse(prior.result);
      }
      const value = mutate(user, path, body);
      db.prepare("INSERT INTO requests VALUES(?,?,?,?)").run(
        user.tenant,
        key,
        path + JSON.stringify(body),
        JSON.stringify(value),
      );
      return value;
    });
    send(result);
  } catch (error) {
    if (
      error.code?.startsWith("ERR_SQLITE_CONSTRAINT") ||
      error.errcode === 2067 ||
      error.errcode === 1555
    )
      send({ error: "That email or record already exists." }, 409);
    else
      send(
        {
          error: error.status
            ? error.message
            : "The operation could not be completed.",
        },
        error.status || 500,
      );
    if (!error.status) console.error(error);
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
const pruneAttempts = setInterval(() => {
  for (const [address, rate] of attempts)
    if (rate.until < Date.now()) attempts.delete(address);
}, 60000);
pruneAttempts.unref();
function shutdown() {
  stopBackups();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
server.listen(
  Number(process.env.PORT || 3100),
  process.env.HOST || "127.0.0.1",
  () =>
    console.log(
      `NEXBIZOS is running at http://127.0.0.1:${server.address().port}`,
    ),
);
