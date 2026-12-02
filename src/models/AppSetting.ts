import {
  DataTypes,
  Model,
  InferAttributes,
  InferCreationAttributes,
} from "sequelize";
import { sequelize } from "../config/database";

export class AppSetting extends Model<
  InferAttributes<AppSetting>,
  InferCreationAttributes<AppSetting>
> {
  declare key: string;
  declare value: string;
}

AppSetting.init(
  {
    key: {
      type: DataTypes.STRING(80),
      primaryKey: true,
    },
    value: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
  },
  {
    sequelize,
    tableName: "app_settings",
    modelName: "AppSetting",
    timestamps: false,
  }
);
