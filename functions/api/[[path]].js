const ADMIN_PASS = "5544";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,x-admin-pass",
  "Content-Type": "application/json"
};

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: CORS });

async function initDb(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, price REAL NOT NULL, desc TEXT DEFAULT '',
      image TEXT DEFAULT '', inStock INTEGER DEFAULT 1,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer TEXT NOT NULL, items TEXT NOT NULL, total REAL NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
  ]);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM products").first();
  if (!n) {
    await db.batch([
      db.prepare("INSERT INTO products (name,price,desc) VALUES (?,?,?)").bind("Mint Gum", 1.20, "Fresh mint, 20 pieces."),
      db.prepare("INSERT INTO products (name,price,desc) VALUES (?,?,?)").bind("Dark Chocolate", 2.50, "70% cocoa bar.")
    ]);
  }
}

export async function onRequest({ request, env }) {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

  const db = env.DB;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "");
  const isAdmin = request.headers.get("x-admin-pass") === ADMIN_PASS;

  try {
    await initDb(db);

    /* ---------- PRODUCTS ---------- */
    if (path === "/products" && request.method === "GET") {
      const { results } = await db.prepare("SELECT * FROM products ORDER BY id DESC").all();
      return json(results);
    }
    if (path === "/products" && request.method === "POST") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const b = await request.json();
      await db.prepare("INSERT INTO products (name,price,desc,image) VALUES (?,?,?,?)")
        .bind(b.name, b.price, b.desc || "", b.image || "").run();
      return json({ ok: true });
    }
    if (path.startsWith("/products/") && request.method === "DELETE") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      await db.prepare("DELETE FROM products WHERE id = ?").bind(path.split("/")[2]).run();
      return json({ ok: true });
    }
    if (path.startsWith("/products/") && path.endsWith("/stock") && request.method === "POST") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const b = await request.json();
      await db.prepare("UPDATE products SET inStock = ? WHERE id = ?")
        .bind(b.inStock ? 1 : 0, path.split("/")[2]).run();
      return json({ ok: true });
    }

    /* ---------- ACCOUNTS ---------- */
    if (path === "/accounts" && request.method === "GET") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const { results } = await db.prepare("SELECT id,name,createdAt FROM accounts ORDER BY id DESC").all();
      return json(results);
    }
    if (path === "/accounts" && request.method === "POST") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const b = await request.json();
      try {
        await db.prepare("INSERT INTO accounts (name,password) VALUES (?,?)")
          .bind(b.name.toLowerCase(), b.password).run();
        return json({ ok: true });
      } catch { return json({ error: "name taken" }, 409); }
    }
    if (path.startsWith("/accounts/") && request.method === "DELETE") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      await db.prepare("DELETE FROM accounts WHERE id = ?").bind(path.split("/")[2]).run();
      return json({ ok: true });
    }
    if (path === "/login" && request.method === "POST") {
      const b = await request.json();
      const row = await db.prepare("SELECT name FROM accounts WHERE name = ? AND password = ?")
        .bind(b.name.toLowerCase(), b.password).first();
      return row ? json({ ok: true, name: row.name }) : json({ error: "invalid" }, 401);
    }

    /* ---------- RECEIPTS ---------- */
    if (path === "/receipts" && request.method === "GET") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const { results } = await db.prepare("SELECT * FROM receipts ORDER BY id DESC").all();
      return json(results.map(r => ({ ...r, items: JSON.parse(r.items) })));
    }
    if (path === "/receipts" && request.method === "POST") {
      const b = await request.json();
      await db.prepare("INSERT INTO receipts (customer,items,total) VALUES (?,?,?)")
        .bind(b.customer, JSON.stringify(b.items), b.total).run();
      return json({ ok: true });
    }
    if (path.startsWith("/receipts/") && request.method === "DELETE") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      await db.prepare("DELETE FROM receipts WHERE id = ?").bind(path.split("/")[2]).run();
      return json({ ok: true });
    }
    if (path === "/receipts" && request.method === "DELETE") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      await db.prepare("DELETE FROM receipts").run();
      return json({ ok: true });
    }

    /* ---------- SETTINGS ---------- */
    if (path === "/settings" && request.method === "GET") {
      const { results } = await db.prepare("SELECT * FROM settings").all();
      const out = {};
      results.forEach(r => out[r.key] = r.value);
      return json(out);
    }
    if (path === "/settings" && request.method === "POST") {
      if (!isAdmin) return json({ error: "unauthorized" }, 401);
      const b = await request.json();
      for (const [k, v] of Object.entries(b)) {
        await db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
          .bind(k, String(v)).run();
      }
      return json({ ok: true });
    }

    return json({ error: "not found" }, 404);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}
