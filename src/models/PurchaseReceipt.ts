import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
  CreationOptional,
  ForeignKey,
} from "sequelize";
import { sequelize } from "../config/database";
import type { ReceiptType } from "../types/enums";

export class PurchaseReceipt extends Model<
  InferAttributes<PurchaseReceipt>,
  InferCreationAttributes<PurchaseReceipt>
> {
  declare id: CreationOptional<number>;
  declare type: ReceiptType;
  declare supplier_name: string;
  declare ruc: CreationOptional<string | null>;
  declare document_number: CreationOptional<string | null>;
  declare issued_at: string;
  declare total: CreationOptional<number>;
  declare image_path: CreationOptional<string | null>;
  declare user_id: ForeignKey<number>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

PurchaseReceipt.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    type: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    supplier_name: {
      type: DataTypes.STRING(160),
      allowNull: false,
    },
    ruc: {
      type: DataTypes.STRING(11),
      allowNull: true,
    },
    document_number: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    issued_at: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    total: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
    },
    image_path: {
      type: DataTypes.STRING(512),
      allowNull: true,
    },
    user_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "purchase_receipts",
    modelName: "PurchaseReceipt",
  }
);
