import { QueryTypes } from "sequelize";
import { sequelize } from "../config/database";
import { AppSetting, Ingredient, InventoryMovement } from "../models";
import { ESTIMATED_PRICES } from "./estimatedPrices";
import { defaultPriceUnit } from "./units";
import type { MeasurementUnit } from "../types/enums";

export const DEFAULT_MARKUP_KEY = "default_markup_percent";
export const DEFAULT_MARKUP_PERCENT = 100;

export const applyEstimatedPrices = async () => {
  const ingredients = await Ingredient.findAll();
  const byName = new Map(
    ingredients.map((item) => [item.name.trim().toLowerCase(), item])
  );

  for (const row of ESTIMATED_PRICES) {
    const ingredient = byName.get(row.name.trim().toLowerCase());
    if (!ingredient) continue;
    const current = Number(ingredient.estimated_price);
    let changed = false;
    if (!Number.isFinite(current) || current <= 0) {
      ingredient.estimated_price = row.price;
      ingredient.price_unit = row.unit;
      changed = true;
    }
    if (changed) await ingredient.save();
  }

  for (const ingredient of ingredients) {
    if (!ingredient.price_unit) {
      ingredient.price_unit = defaultPriceUnit(
        ingredient.unit as MeasurementUnit
      );
      await ingredient.save();
    }
  }

  const priced = await Ingredient.findAll();
  const priceById = new Map(
    priced.map((item) => [item.id, Number(item.estimated_price)])
  );

  const entries = await InventoryMovement.findAll({
    where: { type: "entrada" },
  });
  for (const entry of entries) {
    if (entry.unit_price != null && Number(entry.unit_price) > 0) continue;
    const estimated = priceById.get(entry.ingredient_id) || 0;
    if (estimated <= 0) continue;
    entry.unit_price = estimated;
    await entry.save();
  }

  const existing = await AppSetting.findByPk(DEFAULT_MARKUP_KEY);
  if (!existing) {
    await AppSetting.create({
      key: DEFAULT_MARKUP_KEY,
      value: String(DEFAULT_MARKUP_PERCENT),
    });
  }
};

export const ensureCostColumns = async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key VARCHAR(80) PRIMARY KEY,
      value VARCHAR(255) NOT NULL
    )
  `);
  await sequelize.query(
    `ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS estimated_price DECIMAL(12, 4) NOT NULL DEFAULT 0`
  );
  await sequelize.query(
    `ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS price_unit VARCHAR(10) NOT NULL DEFAULT 'kg'`
  );
  await sequelize.query(
    `ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS unit_price DECIMAL(12, 4)`
  );
  await sequelize.query(
    `ALTER TABLE dishes ADD COLUMN IF NOT EXISTS markup_percent DECIMAL(8, 2)`
  );

  const missingPriceUnit = await sequelize.query<{ id: number; unit: string }>(
    `SELECT id, unit FROM ingredients WHERE price_unit IS NULL OR price_unit = ''`,
    { type: QueryTypes.SELECT }
  );
  for (const row of missingPriceUnit) {
    const unit =
      row.unit === "ml" || row.unit === "lt"
        ? "lt"
        : row.unit === "unidad"
          ? "unidad"
          : "kg";
    await sequelize.query(
      `UPDATE ingredients SET price_unit = :unit WHERE id = :id`,
      { replacements: { unit, id: row.id } }
    );
  }
};
