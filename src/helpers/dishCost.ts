import { Dish, Ingredient, InventoryMovement, RecipeItem } from "../models";
import type { MeasurementUnit, PriceUnit } from "../types/enums";
import { convertToPriceUnit, defaultPriceUnit } from "./units";

const round2 = (value: number) => Math.round(value * 100) / 100;
const round4 = (value: number) => Math.round(value * 10000) / 10000;

export type IngredientCostSource = "compras" | "estimado" | "sin_precio";

export type IngredientCostState = {
  ingredient_id: number;
  name: string;
  unit: MeasurementUnit;
  price_unit: PriceUnit;
  estimated_price: number;
  unit_cost: number;
  source: IngredientCostSource;
};

export type RecipeCostLine = {
  ingredient_id: number;
  name: string;
  quantity: number;
  unit: MeasurementUnit;
  price_unit: PriceUnit;
  quantity_comparable: number | null;
  unit_cost: number;
  line_cost: number;
  source: IngredientCostSource;
  warning?: string;
};

export type DishCostSummary = {
  dish_id: number;
  name: string;
  presentation: string;
  sale_price: number;
  prep_cost: number;
  margin: number;
  margin_percent: number | null;
  recipe_incomplete: boolean;
};

export type DishCostDetail = DishCostSummary & {
  ingredients: RecipeCostLine[];
};

export const loadIngredientCosts = async () => {
  const [ingredients, entries] = await Promise.all([
    Ingredient.findAll(),
    InventoryMovement.findAll({
      where: { type: "entrada" },
      attributes: ["ingredient_id", "quantity", "unit_price"],
    }),
  ]);

  const totals = new Map<number, { qty: number; amount: number }>();
  const byId = new Map(ingredients.map((item) => [item.id, item]));

  for (const entry of entries) {
    const price = Number(entry.unit_price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const ingredient = byId.get(entry.ingredient_id);
    if (!ingredient) continue;
    const priceUnit = (ingredient.price_unit ||
      defaultPriceUnit(ingredient.unit)) as PriceUnit;
    const comparable = convertToPriceUnit(
      Number(entry.quantity),
      ingredient.unit,
      priceUnit
    );
    if (comparable == null || comparable <= 0) continue;
    const current = totals.get(entry.ingredient_id) || { qty: 0, amount: 0 };
    current.qty += comparable;
    current.amount += comparable * price;
    totals.set(entry.ingredient_id, current);
  }

  const costs = new Map<number, IngredientCostState>();
  for (const ingredient of ingredients) {
    const priceUnit = (ingredient.price_unit ||
      defaultPriceUnit(ingredient.unit)) as PriceUnit;
    const estimated = Number(ingredient.estimated_price) || 0;
    const wac = totals.get(ingredient.id);
    let unitCost = estimated;
    let source: IngredientCostSource = estimated > 0 ? "estimado" : "sin_precio";
    if (wac && wac.qty > 0) {
      unitCost = wac.amount / wac.qty;
      source = "compras";
    }
    costs.set(ingredient.id, {
      ingredient_id: ingredient.id,
      name: ingredient.name,
      unit: ingredient.unit,
      price_unit: priceUnit,
      estimated_price: round4(estimated),
      unit_cost: round4(unitCost),
      source,
    });
  }
  return costs;
};

const summarizeDish = (
  dish: Dish,
  prepCost: number,
  recipeIncomplete: boolean
): DishCostSummary => {
  const sale = round2(Number(dish.price));
  const cost = round2(prepCost);
  const margin = round2(sale - cost);
  const marginPercent =
    cost > 0 ? round2((margin / cost) * 100) : null;
  return {
    dish_id: dish.id,
    name: dish.name,
    presentation: dish.presentation || "",
    sale_price: sale,
    prep_cost: cost,
    margin,
    margin_percent: marginPercent,
    recipe_incomplete: recipeIncomplete,
  };
};

const recipeLinesForDish = (
  dish: Dish,
  costs: Map<number, IngredientCostState>
) => {
  const items = (dish.get("recipe_items") as RecipeItem[] | undefined) || [];
  const lines: RecipeCostLine[] = [];
  let prepCost = 0;
  let recipeIncomplete = items.length === 0;

  for (const item of items) {
    const ingredient =
      (item.get("ingredient") as Ingredient | undefined) || undefined;
    const cost = costs.get(item.ingredient_id);
    const unit = (ingredient?.unit || cost?.unit || "g") as MeasurementUnit;
    const priceUnit = (cost?.price_unit || defaultPriceUnit(unit)) as PriceUnit;
    const quantity = Number(item.quantity);
    const comparable = convertToPriceUnit(quantity, unit, priceUnit);
    const unitCost = cost?.unit_cost || 0;
    let warning: string | undefined;
    let lineCost = 0;
    if (comparable == null) {
      warning = `No se puede convertir ${unit} a ${priceUnit}`;
      recipeIncomplete = true;
    } else if (!cost || cost.source === "sin_precio") {
      warning = "Sin precio de compra ni estimado";
      recipeIncomplete = true;
    } else {
      lineCost = round4(comparable * unitCost);
      prepCost += lineCost;
    }
    lines.push({
      ingredient_id: item.ingredient_id,
      name: ingredient?.name || cost?.name || `Ingrediente ${item.ingredient_id}`,
      quantity,
      unit,
      price_unit: priceUnit,
      quantity_comparable: comparable == null ? null : round4(comparable),
      unit_cost: unitCost,
      line_cost: lineCost,
      source: cost?.source || "sin_precio",
      warning,
    });
  }

  return { lines, prepCost, recipeIncomplete };
};

const dishInclude = [
  {
    model: RecipeItem,
    as: "recipe_items",
    include: [
      {
        model: Ingredient,
        as: "ingredient",
        attributes: ["id", "name", "unit", "estimated_price", "price_unit"],
      },
    ],
  },
];

export const listDishCosts = async (): Promise<DishCostSummary[]> => {
  const [dishes, costs] = await Promise.all([
    Dish.findAll({
      include: dishInclude,
      order: [
        ["name", "ASC"],
        ["presentation", "ASC"],
      ],
    }),
    loadIngredientCosts(),
  ]);

  return dishes.map((dish) => {
    const { prepCost, recipeIncomplete } = recipeLinesForDish(dish, costs);
    return summarizeDish(dish, prepCost, recipeIncomplete);
  });
};

export const getDishCostDetail = async (
  dishId: number
): Promise<DishCostDetail | null> => {
  const dish = await Dish.findByPk(dishId, { include: dishInclude });
  if (!dish) return null;
  const costs = await loadIngredientCosts();
  const { lines, prepCost, recipeIncomplete } = recipeLinesForDish(
    dish,
    costs
  );
  return {
    ...summarizeDish(dish, prepCost, recipeIncomplete),
    ingredients: lines,
  };
};
