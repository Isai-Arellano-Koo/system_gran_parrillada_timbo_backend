// Historias evaluadas: HU17 (Comprobantes de compra y entradas) y HU23 (Costeo, WAC y ganancias)

import type { Server } from "node:http";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

dotenv.config({ quiet: true });
dotenv.config({ path: ".env.test", quiet: true });

const TEST_PORT = Number(process.env.TEST_PORT_S4 || process.env.TEST_PORT || 3102);
const BASE_URL = `http://localhost:${TEST_PORT}`;

type ApiResult<T = any> = { status: number; data: T };
type Tokens = { admin: string; mesero: string; cocinero: string; cajero: string };

const appDatabaseUrl = process.env.DATABASE_URL || "";
const testDatabaseUrl = process.env.TEST_DATABASE_URL || "";

const sameDatabase = (left: string, right: string) => {
  const a = new URL(left);
  const b = new URL(right);
  return a.host === b.host && a.pathname === b.pathname;
};

const useTestDatabase = () => {
  if (!testDatabaseUrl) throw new Error("Falta TEST_DATABASE_URL en .env.test");
  if (appDatabaseUrl && sameDatabase(appDatabaseUrl, testDatabaseUrl)) {
    throw new Error("TEST_DATABASE_URL apunta a la misma base que DATABASE_URL");
  }
  const parsed = new URL(testDatabaseUrl);
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DB_HOST = parsed.hostname;
  process.env.DB_PORT = parsed.port || "5432";
  process.env.DB_NAME = parsed.pathname.replace(/^\//, "");
  process.env.DB_USER = decodeURIComponent(parsed.username);
  process.env.DB_PASSWORD = decodeURIComponent(parsed.password);
  process.env.DB_SSL = parsed.hostname === "localhost" ? "false" : "true";
  process.env.DB_SYNC = "false";
  process.env.NODE_ENV = "test";
};

async function request<T = any>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

let server: Server;
let tokens: Tokens;
let meatId: number;
let potatoId: number;
let dishId: number;
let purchaseId: number;

const prepareSchemaAndSeed = async () => {
  const { sequelize } = await import("../src/config/database");
  const { User, Category, Dish, Ingredient, RecipeItem } = await import("../src/models/index");
  const { hashPassword } = await import("../src/helpers/password");

  await sequelize.authenticate();
  await sequelize.query("SET lock_timeout = '8s'");
  await sequelize.query("SET statement_timeout = '60s'");
  await sequelize.query("DROP SCHEMA IF EXISTS public CASCADE");
  await sequelize.query("CREATE SCHEMA public");
  await sequelize.query("GRANT ALL ON SCHEMA public TO CURRENT_USER");
  await sequelize.query("GRANT ALL ON SCHEMA public TO public");
  await sequelize.sync();

  const users = [
    { name: "Administrador", username: "admin", email: "admin@timbo.com", password: "admin123", role: "admin" as const },
    { name: "Mesero Demo", username: "mesero", email: "mesero@timbo.com", password: "mesero123", role: "mesero" as const },
    { name: "Cocinero Demo", username: "cocinero", email: "cocinero@timbo.com", password: "cocinero123", role: "cocinero" as const },
    { name: "Cajero Demo", username: "cajero", email: "cajero@timbo.com", password: "cajero123", role: "cajero" as const },
  ];

  for (const item of users) {
    await User.create({
      name: item.name,
      username: item.username,
      email: item.email,
      password_hash: await hashPassword(item.password),
      role: item.role,
      is_active: true,
      email_verified: true,
    });
  }

  const category = await Category.create({ name: "Parrillas", description: "Cortes a la brasa", is_active: true });

  // Ingrediente en gramos con precio por kilogramo (para probar conversión g <-> kg)
  const meat = await Ingredient.create({
    name: "Bife angosto",
    unit: "g",
    price_unit: "kg",
    stock_current: 0,
    stock_minimum: 1000,
    estimated_unit_price: 42.0,
    is_active: true,
  });
  meatId = meat.id;

  // Ingrediente en kg con precio por kg
  const potato = await Ingredient.create({
    name: "Papa amarilla",
    unit: "kg",
    price_unit: "kg",
    stock_current: 0,
    stock_minimum: 5,
    estimated_unit_price: 6.0,
    is_active: true,
  });
  potatoId = potato.id;

  const dish = await Dish.create({
    category_id: category.id,
    name: "Bife a la Parrilla",
    description: "Corte de 250g con papas",
    price: 48.0,
    is_active: true,
  });
  dishId = dish.id;

  // Receta: 250 g de bife + 0.5 kg de papa
  await RecipeItem.bulkCreate([
    { dish_id: dish.id, ingredient_id: meat.id, quantity: 250 },
    { dish_id: dish.id, ingredient_id: potato.id, quantity: 0.5 },
  ]);
};

beforeAll(async () => {
  useTestDatabase();
  await prepareSchemaAndSeed();

  const { default: app } = await import("../src/app");
  await new Promise<void>((resolve) => {
    server = app.listen(TEST_PORT, () => resolve());
  });

  const login = async (email: string, password: string) => {
    const r = await request("POST", "/api/auth/login", { body: { email, password } });
    expect(r.status).toBe(200);
    expect(r.data.accessToken).toBeTruthy();
    return r.data.accessToken as string;
  };

  tokens = {
    admin: await login("admin@timbo.com", "admin123"),
    mesero: await login("mesero@timbo.com", "mesero123"),
    cocinero: await login("cocinero@timbo.com", "cocinero123"),
    cajero: await login("cajero@timbo.com", "cajero123"),
  };
}, 120000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  const { sequelize } = await import("../src/config/database");
  await sequelize.close();
});

describe("Sprint 4 - HU17 Comprobantes de compra e inventario", () => {
  it("S4-BE-01: bloquea acceso a /api/purchases para roles no admin (403) y sin token (401)", async () => {
    const noAuth = await request("GET", "/api/purchases");
    expect(noAuth.status).toBe(401);

    for (const token of [tokens.mesero, tokens.cocinero, tokens.cajero]) {
      const res = await request("GET", "/api/purchases", { token });
      expect(res.status).toBe(403);
    }
  });

  it("S4-BE-02: registra una compra válida, calcula el total y genera movimientos de entrada en inventario", async () => {
    // 2000 g (2 kg) de bife a S/ 40/kg = S/ 80.00
    // 10 kg de papa a S/ 5/kg = S/ 50.00
    // Total esperado: S/ 130.00
    const res = await request("POST", "/api/purchases", {
      token: tokens.admin,
      body: {
        type: "factura",
        supplier_name: "Carnes del Sur SAC",
        ruc: "20512345678",
        document_number: "F001-000101",
        issued_at: "2026-12-09",
        items: [
          { ingredient_id: meatId, quantity: 2000, unit_price: 40 },
          { ingredient_id: potatoId, quantity: 10, unit_price: 5 },
        ],
      },
    });

    expect(res.status).toBe(201);
    expect(Number(res.data.total)).toBeCloseTo(130, 2);
    expect(res.data.items).toHaveLength(2);
    purchaseId = res.data.id;

    // Verificar que se generaron movimientos de entrada y subió el stock
    const inv = await request("GET", "/api/catalog/ingredients", { token: tokens.admin });
    expect(inv.status).toBe(200);
    const meat = inv.data.find((i: any) => i.id === meatId);
    const potato = inv.data.find((i: any) => i.id === potatoId);
    expect(Number(meat.stock_current)).toBeCloseTo(2000, 2);
    expect(Number(potato.stock_current)).toBeCloseTo(10, 2);

    const moves = await request("GET", "/api/inventory/movements?type=entrada", { token: tokens.admin });
    expect(moves.status).toBe(200);
    expect(moves.data.length).toBeGreaterThanOrEqual(2);
  });

  it("S4-BE-03: rechaza comprobante duplicado (mismo tipo y número de documento)", async () => {
    const dup = await request("POST", "/api/purchases", {
      token: tokens.admin,
      body: {
        type: "factura",
        supplier_name: "Carnes del Sur SAC",
        ruc: "20512345678",
        document_number: "F001-000101",
        issued_at: "2026-12-09",
        items: [{ ingredient_id: potatoId, quantity: 5, unit_price: 5 }],
      },
    });
    expect([400, 409]).toContain(dup.status);
  });

  it("S4-BE-04: consulta listado y detalle de comprobante de compra", async () => {
    const list = await request("GET", "/api/purchases", { token: tokens.admin });
    expect(list.status).toBe(200);
    expect(list.data.some((p: any) => p.id === purchaseId)).toBe(true);

    const detail = await request("GET", `/api/purchases/${purchaseId}`, { token: tokens.admin });
    expect(detail.status).toBe(200);
    expect(detail.data.document_number).toBe("F001-000101");
    expect(detail.data.items).toHaveLength(2);
  });
});

describe("Sprint 4 - HU23 Costeo (WAC), conversiones y ganancias", () => {
  it("S4-BE-05: bloquea acceso a /api/reports/costs y /api/reports/stats para roles no admin", async () => {
    const noAuth = await request("GET", "/api/reports/costs");
    expect(noAuth.status).toBe(401);

    for (const token of [tokens.mesero, tokens.cocinero, tokens.cajero]) {
      const r1 = await request("GET", "/api/reports/costs", { token });
      expect(r1.status).toBe(403);
      const r2 = await request("GET", "/api/reports/stats", { token });
      expect(r2.status).toBe(403);
    }
  });

  it("S4-BE-06: calcula costo promedio ponderado (WAC) con segunda compra y convierte g -> kg", async () => {
    // Segunda compra: 2000 g (2 kg) de bife a S/ 60/kg
    // WAC esperado de bife: (2*40 + 2*60) / (2+2) = 50.00 / kg
    // Receta bife: 250 g = 0.25 kg * 50.00 = S/ 12.50
    // Papa: 10 kg a S/ 5/kg => WAC = 5.00 / kg; receta 0.5 kg = S/ 2.50
    // Costo total del plato = 12.50 + 2.50 = S/ 15.00
    // Precio de venta = S/ 48.00 => Ganancia estimada = S/ 33.00
    const buy2 = await request("POST", "/api/purchases", {
      token: tokens.admin,
      body: {
        type: "boleta",
        supplier_name: "Carnes Premium EIRL",
        document_number: "B001-000202",
        issued_at: "2026-12-10",
        items: [{ ingredient_id: meatId, quantity: 2000, unit_price: 60 }],
      },
    });
    expect(buy2.status).toBe(201);

    const res = await request("GET", `/api/reports/costs/${dishId}`, { token: tokens.admin });
    expect(res.status).toBe(200);

    const dish = res.data.dish;
    expect(dish.dish_id).toBe(dishId);
    expect(Number(dish.prep_cost)).toBeCloseTo(15.0, 2);
    expect(Number(dish.sale_price)).toBeCloseTo(48.0, 2);
    expect(Number(dish.margin)).toBeCloseTo(33.0, 2);

    const lines = dish.ingredients || dish.lines || [];
    const meatItem = lines.find((i: any) => i.ingredient_id === meatId);
    expect(Number(meatItem.unit_cost)).toBeCloseTo(50.0, 2);
    expect(Number(meatItem.line_cost)).toBeCloseTo(12.5, 2);
  });

  it("S4-BE-07: lista costos de todos los platos y devuelve estadísticas generales", async () => {
    const costs = await request("GET", "/api/reports/costs", { token: tokens.admin });
    expect(costs.status).toBe(200);
    expect(Array.isArray(costs.data.dishes)).toBe(true);
    expect(costs.data.dishes.some((d: any) => d.dish_id === dishId)).toBe(true);

    const stats = await request("GET", "/api/reports/stats", { token: tokens.admin });
    expect(stats.status).toBe(200);
    expect(stats.data).toBeTruthy();
  });
});
