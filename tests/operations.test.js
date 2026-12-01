import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("partial returns, stock counts, archived products and restricted cashier reads", async () => {
  const directory = mkdtempSync(join(tmpdir(), "nexbizos-operations-"));
  const child = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: "0", NEXBIZOS_DATA_DIR: directory },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Server startup timed out")),
      10000,
    );
    child.stdout.on("data", (chunk) => {
      const match = /127.0.0.1:(\d+)/.exec(chunk.toString());
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  let cookie = "";
  async function call(path, body, actor = cookie, key = crypto.randomUUID()) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: actor,
        "Idempotency-Key": key,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
    };
  }
  function okay(result) {
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  }
  const snapshot = async () => okay(await call("/api/state"));
  const account = (state, name) =>
    state.accounts.find((account) => account.account === name)?.balance || 0;
  try {
    const registered = await call("/api/register", {
      business: "Operations test",
      name: "Owner",
      email: "owner@operations.test",
      password: "Operations test phrase",
    });
    okay(registered);
    cookie = registered.cookie;
    const product = okay(
      await call("/api/products", {
        name: "Original item",
        sku: "OPS-1",
        price: 1000,
        cost: 601,
        quantity: 5,
        reorder: 2,
      }),
    );
    const customer = okay(
      await call("/api/customers", { name: "Original customer" }),
    );
    const sale = okay(
      await call("/api/sales", {
        items: [{ product: product.id, quantity: 3 }],
        customer: customer.id,
        paid: 1000,
      }),
    );

    const firstReturn = okay(
      await call("/api/returns", {
        sale: sale.id,
        items: [{ product: product.id, quantity: 1 }],
        reason: "Wrong size",
      }),
    );
    assert.equal(firstReturn.credit, 1000);
    assert.equal(firstReturn.refund, 0);
    let state = await snapshot();
    assert.equal(state.products[0].stock, 3);
    assert.equal(state.sales[0].status, "partially_returned");
    assert.equal(account(state, "receivables"), 1000);
    assert.equal(account(state, "inventory"), 1803);
    okay(await call("/api/payments", { sale: sale.id, amount: 1000 }));
    const secondReturn = okay(
      await call("/api/returns", {
        sale: sale.id,
        items: [{ product: product.id, quantity: 1 }],
        reason: "Second item returned",
      }),
    );
    assert.equal(secondReturn.credit, 0);
    assert.equal(secondReturn.refund, 1000);
    assert.equal(
      (
        await call("/api/returns", {
          sale: sale.id,
          items: [{ product: product.id, quantity: 2 }],
          reason: "Excess return",
        })
      ).status,
      400,
    );
    const requestKey = crypto.randomUUID();
    const finalBody = {
      sale: sale.id,
      items: [{ product: product.id, quantity: 1 }],
      reason: "Final item returned",
    };
    const finalReturn = okay(
      await call("/api/returns", finalBody, cookie, requestKey),
    );
    assert.equal(
      okay(await call("/api/returns", finalBody, cookie, requestKey)).returnId,
      finalReturn.returnId,
    );
    state = await snapshot();
    assert.equal(state.products[0].stock, 5);
    assert.equal(state.sales[0].status, "returned");
    assert.equal(state.returns.length, 3);
    assert.equal(account(state, "receivables"), 0);
    assert.equal(account(state, "cash"), 0);
    assert.equal(account(state, "sales"), 0);
    assert.equal(account(state, "inventory"), 3005);

    const edit = {
      id: product.id,
      revision: state.products[0].revision,
      name: "Renamed item",
      sku: "OPS-1",
      price: 1200,
      reorder: 4,
      supplier: "Supplier",
      archived: false,
    };
    okay(await call("/api/products/update", edit));
    assert.equal((await call("/api/products/update", edit)).status, 409);
    assert.equal((await snapshot()).sales[0].items[0].price, 1000);
    okay(
      await call("/api/customers/update", {
        id: customer.id,
        revision: 0,
        name: "Updated customer",
        email: "customer@example.test",
        phone: "12345",
      }),
    );
    assert.equal(
      (
        await call("/api/customers/update", {
          id: customer.id,
          revision: 0,
          name: "Stale edit",
        })
      ).status,
      409,
    );

    okay(
      await call("/api/stock/count", {
        product: product.id,
        expected: 5,
        counted: 3,
        reason: "Two damaged units",
      }),
    );
    assert.equal(
      (
        await call("/api/stock/count", {
          product: product.id,
          expected: 5,
          counted: 2,
          reason: "Stale count",
        })
      ).status,
      409,
    );
    okay(
      await call("/api/stock/count", {
        product: product.id,
        expected: 3,
        counted: 4,
        reason: "Located missing unit",
      }),
    );
    state = await snapshot();
    assert.equal(state.products[0].stock, 4);
    assert.equal(state.adjustments.length, 2);
    assert.equal(state.products[0].value, account(state, "inventory"));
    assert.equal(
      state.accounts.reduce((sum, account) => sum + account.balance, 0),
      0,
    );
    okay(
      await call("/api/products/update", {
        ...edit,
        revision: state.products[0].revision,
        archived: true,
      }),
    );
    assert.equal(
      (
        await call("/api/sales", {
          items: [{ product: product.id, quantity: 1 }],
          paid: 1200,
        })
      ).status,
      400,
    );

    okay(
      await call("/api/expenses", {
        description: "Private expense",
        amount: 100,
      }),
    );
    okay(
      await call("/api/purchases", {
        product: product.id,
        quantity: 1,
        cost: 601,
        supplier: "Private supplier",
      }),
    );
    okay(
      await call("/api/team", {
        name: "Cashier",
        email: "cashier@operations.test",
        password: "Cashier operations phrase",
        role: "cashier",
      }),
    );
    const cashierLogin = await call("/api/login", {
      email: "cashier@operations.test",
      password: "Cashier operations phrase",
    });
    okay(cashierLogin);
    const cashierState = okay(
      await call("/api/state", undefined, cashierLogin.cookie),
    );
    assert.deepEqual(cashierState.expenses, []);
    assert.deepEqual(cashierState.purchases, []);
    assert.deepEqual(cashierState.adjustments, []);
    assert.ok(!Object.hasOwn(cashierState.products[0], "cost"));
    assert.ok(!Object.hasOwn(cashierState.products[0], "value"));
    assert.ok(!Object.hasOwn(cashierState.sales[0].items[0], "costTotal"));
    assert.ok(
      cashierState.accounts.every((account) =>
        ["sales", "receivables"].includes(account.account),
      ),
    );
    assert.equal(
      (
        await call(
          "/api/stock/count",
          { product: product.id, expected: 4, counted: 0, reason: "Denied" },
          cashierLogin.cookie,
        )
      ).status,
      403,
    );
    const scannedProduct = okay(
      await call("/api/products", {
        name: "Scanned item",
        sku: "SCAN-NEW",
        barcode: "0012345678905",
        price: 1000,
        cost: 400,
        quantity: 3,
        reorder: 1,
      }),
    );
    assert.equal(
      (
        await call("/api/products", {
          name: "Duplicate code",
          sku: "0012345678905",
          price: 1000,
          cost: 0,
          quantity: 0,
          reorder: 0,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("/api/products", {
          name: "Duplicate barcode",
          sku: "OTHER",
          barcode: "scan-new",
          price: 1000,
          cost: 0,
          quantity: 0,
          reorder: 0,
        })
      ).status,
      400,
    );
    const scanSale = okay(
      await call("/api/sales", {
        items: [{ product: scannedProduct.id, quantity: 1 }],
        paid: 1000,
        tendered: 1500,
      }),
    );
    const afterScan = await snapshot();
    const storedSale = afterScan.sales.find((sale) => sale.id === scanSale.id);
    assert.equal(storedSale.change, 500);
    assert.equal(storedSale.tendered, 1500);
    assert.equal(storedSale.items[0].sku, "SCAN-NEW");
    assert.equal(
      (
        await call("/api/sales", {
          items: [{ product: scannedProduct.id, quantity: 1 }],
          customer: customer.id,
          paid: 500,
          tendered: 1500,
        })
      ).status,
      400,
    );
  } finally {
    const stopped = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await stopped;
    rmSync(directory, { recursive: true, force: true });
  }
});
