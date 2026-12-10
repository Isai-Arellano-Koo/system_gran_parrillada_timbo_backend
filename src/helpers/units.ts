import type { MeasurementUnit, PriceUnit } from "../types/enums";
import { PRICE_UNITS } from "../types/enums";

const MASS = new Set<MeasurementUnit>(["kg", "g"]);
const VOLUME = new Set<MeasurementUnit>(["lt", "ml"]);

export const defaultPriceUnit = (unit: MeasurementUnit): PriceUnit => {
  if (unit === "lt" || unit === "ml") return "lt";
  if (unit === "unidad") return "unidad";
  return "kg";
};

export const isPriceUnit = (value: string): value is PriceUnit =>
  PRICE_UNITS.includes(value as PriceUnit);

const toBase = (quantity: number, unit: MeasurementUnit | PriceUnit) => {
  if (unit === "kg" || unit === "lt" || unit === "unidad") return quantity;
  if (unit === "g" || unit === "ml") return quantity / 1000;
  return null;
};

export const convertToPriceUnit = (
  quantity: number,
  from: MeasurementUnit,
  to: PriceUnit
): number | null => {
  if (!Number.isFinite(quantity)) return null;
  if (from === "unidad" && to === "unidad") return quantity;
  if (MASS.has(from) && to === "kg") return toBase(quantity, from);
  if (VOLUME.has(from) && to === "lt") return toBase(quantity, from);
  return null;
};

export const priceUnitLabel = (unit: PriceUnit) => {
  if (unit === "lt") return "L";
  if (unit === "unidad") return "unidad";
  return "kg";
};
