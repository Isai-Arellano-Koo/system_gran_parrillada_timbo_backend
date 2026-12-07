import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
  ForeignKey,
} from "sequelize";
import { sequelize } from "../config/database";
import type { MeasurementUnit, PriceUnit } from "../types/enums";

export class PurchaseReceiptItem extends Model<
  InferAttributes<PurchaseReceiptItem>,
  InferCreationAttributes<PurchaseReceiptItem>
> {
  declare id: CreationOptional<number>;
  declare purchase_receipt_id: ForeignKey<number>;
  declare ingredient_id: ForeignKey<number>;
  declare quantity: number;
  declare unit: MeasurementUnit;
  declare price_unit: PriceUnit;
  declare unit_price: number;
  declare line_total: number;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

PurchaseReceiptItem.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    purchase_receipt_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    ingredient_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    quantity: {
      type: DataTypes.DECIMAL(12, 3),
      allowNull: false,
    },
    unit: {
      type: DataTypes.STRING(10),
      allowNull: false,
    },
    price_unit: {
      type: DataTypes.STRING(10),
      allowNull: false,
    },
    unit_price: {
      type: DataTypes.DECIMAL(12, 4),
      allowNull: false,
    },
    line_total: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
    },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "purchase_receipt_items",
    modelName: "PurchaseReceiptItem",
  }
);
