import { Op } from "sequelize";
import { AppError } from "../../middlewares/errorHandler";
import {
  Dish,
  Order,
  OrderDetail,
  OrderTable,
  Table,
} from "../../models";
import {
  getDefaultMarkupPercent,
  getDishCostDetail,
  listDishCosts,
  setDefaultMarkupPercent,
} from "../../helpers/dishCost";
import { dishLabel } from "./reports.labels";

export const listDishCostsController = async () => {
  const [dishes, default_markup_percent] = await Promise.all([
    listDishCosts(),
    getDefaultMarkupPercent(),
  ]);
  return { default_markup_percent, dishes };
};

export const getDishCostController = async (dishId: number) => {
  const [detail, default_markup_percent] = await Promise.all([
    getDishCostDetail(dishId),
    getDefaultMarkupPercent(),
  ]);
  if (!detail) throw new AppError("Plato no encontrado", 404);
  return { default_markup_percent, dish: detail };
};

export const updateDefaultMarkupController = async (percent?: number) => {
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 0) {
    throw new AppError("El porcentaje de incremento debe ser 0 o más");
  }
  const default_markup_percent = await setDefaultMarkupPercent(value);
  const dishes = await listDishCosts();
  return { default_markup_percent, dishes };
};

export const updateDishMarkupController = async (
  dishId: number,
  percent: number | null | undefined
) => {
  const dish = await Dish.findByPk(dishId);
  if (!dish) throw new AppError("Plato no encontrado", 404);

  if (percent === null || percent === undefined) {
    dish.markup_percent = null;
  } else {
    const value = Number(percent);
    if (!Number.isFinite(value) || value < 0) {
      throw new AppError("El porcentaje de incremento debe ser 0 o más");
    }
    dish.markup_percent = value;
  }
  await dish.save();
  return getDishCostController(dishId);
};

export const listReportStatsController = async () => {
  const [costs, details, tableRows] = await Promise.all([
    listDishCosts(),
    OrderDetail.findAll({
      where: { charged: true },
      include: [
        {
          model: Order,
          as: "order",
          required: true,
          where: { status: { [Op.in]: ["confirmado", "cerrado"] } },
          attributes: ["id", "status", "modality"],
        },
        {
          model: Dish,
          as: "dish",
          required: false,
          attributes: ["id", "name", "presentation"],
        },
      ],
    }),
    OrderTable.findAll({
      include: [
        {
          model: Order,
          as: "order",
          required: true,
          where: {
            status: { [Op.in]: ["confirmado", "cerrado"] },
            modality: "mesa",
          },
          attributes: ["id"],
        },
        {
          model: Table,
          as: "table",
          required: true,
          attributes: ["id", "number"],
        },
      ],
    }),
  ]);

  const costByDish = new Map(costs.map((item) => [item.dish_id, item]));
  const sold = new Map<
    number,
    {
      dish_id: number;
      name: string;
      quantity: number;
      sales: number;
      prep_cost: number;
      profit: number;
    }
  >();

  for (const detail of details) {
    const dish = detail.get("dish") as Dish | undefined;
    const cost = costByDish.get(detail.dish_id);
    const quantity = Number(detail.quantity);
    const sales = Number(detail.unit_price) * quantity;
    const unitCost = cost?.prep_cost || 0;
    const current = sold.get(detail.dish_id) || {
      dish_id: detail.dish_id,
      name: dish
        ? dishLabel(dish)
        : cost
          ? dishLabel(cost)
          : `Plato ${detail.dish_id}`,
      quantity: 0,
      sales: 0,
      prep_cost: 0,
      profit: 0,
    };
    current.quantity += quantity;
    current.sales += sales;
    current.prep_cost += unitCost * quantity;
    current.profit += sales - unitCost * quantity;
    sold.set(detail.dish_id, current);
  }

  const byProfit = [...sold.values()]
    .sort((a, b) => b.profit - a.profit)
    .slice(0, 12)
    .map((item) => ({
      ...item,
      sales: Math.round(item.sales * 100) / 100,
      prep_cost: Math.round(item.prep_cost * 100) / 100,
      profit: Math.round(item.profit * 100) / 100,
    }));

  const bySold = [...sold.values()]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 12)
    .map((item) => ({
      dish_id: item.dish_id,
      name: item.name,
      quantity: item.quantity,
      sales: Math.round(item.sales * 100) / 100,
    }));

  const tableUse = new Map<number, { table_id: number; number: number; orders: number }>();
  for (const row of tableRows) {
    const table = row.get("table") as Table | undefined;
    if (!table) continue;
    const current = tableUse.get(table.id) || {
      table_id: table.id,
      number: table.number,
      orders: 0,
    };
    current.orders += 1;
    tableUse.set(table.id, current);
  }

  const byTables = [...tableUse.values()]
    .sort((a, b) => b.orders - a.orders || a.number - b.number)
    .slice(0, 12)
    .map((item) => ({
      table_id: item.table_id,
      label: `Mesa ${String(item.number).padStart(2, "0")}`,
      orders: item.orders,
    }));

  const totals = [...sold.values()].reduce(
    (acc, item) => {
      acc.quantity += item.quantity;
      acc.sales += item.sales;
      acc.prep_cost += item.prep_cost;
      acc.profit += item.profit;
      return acc;
    },
    { quantity: 0, sales: 0, prep_cost: 0, profit: 0 }
  );

  return {
    totals: {
      quantity: totals.quantity,
      sales: Math.round(totals.sales * 100) / 100,
      prep_cost: Math.round(totals.prep_cost * 100) / 100,
      profit: Math.round(totals.profit * 100) / 100,
    },
    by_profit: byProfit,
    by_sold: bySold,
    by_tables: byTables,
  };
};
