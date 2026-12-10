import { sequelize } from "../config/database";

export const ensurePurchaseTables = async () => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS purchase_receipts (
      id SERIAL PRIMARY KEY,
      type VARCHAR(20) NOT NULL,
      supplier_name VARCHAR(160) NOT NULL,
      ruc VARCHAR(11),
      document_number VARCHAR(40),
      issued_at DATE NOT NULL,
      total DECIMAL(12, 2) NOT NULL DEFAULT 0,
      image_path VARCHAR(512),
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TIMESTAMP WITH TIME ZONE,
      updated_at TIMESTAMP WITH TIME ZONE
    )
  `);
  await sequelize.query(
    `ALTER TABLE purchase_receipts ALTER COLUMN image_path TYPE VARCHAR(512)`
  );
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS purchase_receipt_items (
      id SERIAL PRIMARY KEY,
      purchase_receipt_id INTEGER NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
      ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
      quantity DECIMAL(12, 3) NOT NULL,
      unit VARCHAR(10) NOT NULL,
      price_unit VARCHAR(10) NOT NULL,
      unit_price DECIMAL(12, 4) NOT NULL,
      line_total DECIMAL(12, 2) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE,
      updated_at TIMESTAMP WITH TIME ZONE
    )
  `);
  await sequelize.query(
    `ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS purchase_receipt_id INTEGER`
  );
  await sequelize.query(
    `ALTER TABLE purchase_receipts ALTER COLUMN document_number DROP NOT NULL`
  ).catch(() => undefined);
  await sequelize.query(`DROP INDEX IF EXISTS purchase_receipts_unique`);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS purchase_receipts_unique
    ON purchase_receipts (
      type,
      document_number,
      COALESCE(ruc, ''),
      lower(supplier_name)
    )
    WHERE document_number IS NOT NULL AND btrim(document_number) <> ''
  `);
};
