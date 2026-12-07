import { Op } from "sequelize";
import { AppError } from "../../middlewares/errorHandler";
import {
  Category,
  Dish,
  Order,
  OrderDetail,
  OrderTable,
  Table,
  User,
} from "../../models";
import { getDishCostDetail, listDishCosts } from "../../helpers/dishCost";
import { dishLabel } from "./reports.labels";

const MODALITY_LABEL: Record<string, string> = {
  mesa: "Salón",
  delivery: "Delivery",
  para_llevar: "Para llevar",
};

function limaParts(value: Date) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
  const hourText = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Lima",
    hour: "2-digit",
    hour12: false,
  }).format(value);
  return {
    day,
    hour: Number(hourText.slice(0, 2)),
  };
}

function lastDays(count: number) {
  const today = limaParts(new Date()).day;
  const [year, month, day] = today.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day));
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() - (count - 1 - index));
    return date.toISOString().slice(0, 10);
  });
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export const listDishCostsController = async () => {
  return { dishes: await listDishCosts() };
};

export const getDishCostController = async (dishId: number) => {
  const detail = await getDishCostDetail(dishId);
  if (!detail) throw new AppError("Plato no encontrado", 404);
  return { dish: detail };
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
          attributes: ["id", "status", "modality", "confirmed_at", "created_at", "waiter_id"],
          include: [
            {
              model: User,
              as: "waiter",
              required: false,
              attributes: ["id", "name"],
            },
          ],
        },
        {
          model: Dish,
          as: "dish",
          required: false,
          attributes: ["id", "name", "presentation"],
          include: [
            {
              model: Category,
              as: "category",
              required: false,
              attributes: ["id", "name"],
            },
          ],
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
      category: string;
      quantity: number;
      sales: number;
      prep_cost: number;
      profit: number;
    }
  >();
  const byDayMap = new Map<string, { day: string; sales: number; quantity: number; orders: Set<number> }>();
  const byHourMap = new Map<number, { hour: number; sales: number; quantity: number }>();
  const byModalityMap = new Map<
    string,
    { modality: string; label: string; sales: number; quantity: number; orders: Set<number> }
  >();
  const byWaiterMap = new Map<
    number,
    { waiter_id: number; name: string; sales: number; quantity: number; orders: Set<number> }
  >();

  for (const detail of details) {
    const dish = detail.get("dish") as (Dish & { category?: Category | null }) | undefined;
    const order = detail.get("order") as
      | (Order & { waiter?: User | null })
      | undefined;
    const cost = costByDish.get(detail.dish_id);
    const quantity = Number(detail.quantity);
    const sales = Number(detail.unit_price) * quantity;
    const unitCost = cost?.prep_cost || 0;
    const categoryName = dish?.category?.name || "Sin categoría";
    const current = sold.get(detail.dish_id) || {
      dish_id: detail.dish_id,
      name: dish
        ? dishLabel(dish)
        : cost
          ? dishLabel(cost)
          : `Plato ${detail.dish_id}`,
      category: categoryName,
      quantity: 0,
      sales: 0,
      prep_cost: 0,
      profit: 0,
    };
    current.quantity += quantity;
    current.sales += sales;
    current.prep_cost += unitCost * quantity;
    current.profit += sales - unitCost * quantity;
    if (!current.category || current.category === "Sin categoría") {
      current.category = categoryName;
    }
    sold.set(detail.dish_id, current);

    const when = order?.confirmed_at || order?.created_at || new Date();
    const { day, hour } = limaParts(new Date(when));
    const dayRow = byDayMap.get(day) || {
      day,
      sales: 0,
      quantity: 0,
      orders: new Set<number>(),
    };
    dayRow.sales += sales;
    dayRow.quantity += quantity;
    if (order?.id) dayRow.orders.add(order.id);
    byDayMap.set(day, dayRow);

    const hourRow = byHourMap.get(hour) || { hour, sales: 0, quantity: 0 };
    hourRow.sales += sales;
    hourRow.quantity += quantity;
    byHourMap.set(hour, hourRow);

    const modality = order?.modality || "mesa";
    const modalityRow = byModalityMap.get(modality) || {
      modality,
      label: MODALITY_LABEL[modality] || modality,
      sales: 0,
      quantity: 0,
      orders: new Set<number>(),
    };
    modalityRow.sales += sales;
    modalityRow.quantity += quantity;
    if (order?.id) modalityRow.orders.add(order.id);
    byModalityMap.set(modality, modalityRow);

    if (order?.waiter_id) {
      const waiter = order.waiter;
      const waiterRow = byWaiterMap.get(order.waiter_id) || {
        waiter_id: order.waiter_id,
        name: waiter?.name || `Mesero ${order.waiter_id}`,
        sales: 0,
        quantity: 0,
        orders: new Set<number>(),
      };
      waiterRow.sales += sales;
      waiterRow.quantity += quantity;
      waiterRow.orders.add(order.id);
      byWaiterMap.set(order.waiter_id, waiterRow);
    }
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
    .slice(0, 16)
    .map((item) => ({
      table_id: item.table_id,
      label: `Mesa ${String(item.number).padStart(2, "0")}`,
      orders: item.orders,
    }));

  const byCategoryMap = new Map<string, { name: string; sales: number; quantity: number }>();
  for (const item of sold.values()) {
    const current = byCategoryMap.get(item.category) || {
      name: item.category,
      sales: 0,
      quantity: 0,
    };
    current.sales += item.sales;
    current.quantity += item.quantity;
    byCategoryMap.set(item.category, current);
  }

  const withMargin = [...sold.values()]
    .filter((item) => item.prep_cost > 0)
    .map((item) => ({
      dish_id: item.dish_id,
      name: item.name,
      quantity: item.quantity,
      sales: roundMoney(item.sales),
      prep_cost: roundMoney(item.prep_cost),
      profit: roundMoney(item.profit),
      margin_percent: roundMoney((item.profit / item.prep_cost) * 100),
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

  const orderIds = new Set<number>();
  for (const row of byModalityMap.values()) {
    for (const id of row.orders) orderIds.add(id);
  }

  return {
    totals: {
      quantity: totals.quantity,
      sales: roundMoney(totals.sales),
      prep_cost: roundMoney(totals.prep_cost),
      profit: roundMoney(totals.profit),
      orders: orderIds.size,
      margin_percent:
        totals.prep_cost > 0 ? roundMoney((totals.profit / totals.prep_cost) * 100) : 0,
    },
    by_profit: byProfit,
    by_sold: bySold,
    by_tables: byTables,
    by_day: lastDays(14).map((day) => {
      const row = byDayMap.get(day);
      return {
        day,
        sales: roundMoney(row?.sales || 0),
        quantity: row?.quantity || 0,
        orders: row?.orders.size || 0,
      };
    }),
    by_hour: Array.from({ length: 24 }, (_, hour) => {
      const row = byHourMap.get(hour);
      return {
        hour,
        label: `${String(hour).padStart(2, "0")}:00`,
        sales: roundMoney(row?.sales || 0),
        quantity: row?.quantity || 0,
      };
    }),
    by_modality: [...byModalityMap.values()]
      .sort((a, b) => b.sales - a.sales)
      .map((item) => ({
        modality: item.modality,
        label: item.label,
        sales: roundMoney(item.sales),
        quantity: item.quantity,
        orders: item.orders.size,
      })),
    by_category: [...byCategoryMap.values()]
      .sort((a, b) => b.sales - a.sales)
      .map((item) => ({
        name: item.name,
        sales: roundMoney(item.sales),
        quantity: item.quantity,
      })),
    by_waiter: [...byWaiterMap.values()]
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 10)
      .map((item) => ({
        waiter_id: item.waiter_id,
        name: item.name,
        sales: roundMoney(item.sales),
        quantity: item.quantity,
        orders: item.orders.size,
      })),
    by_margin_low: [...withMargin]
      .sort((a, b) => a.margin_percent - b.margin_percent)
      .slice(0, 8),
    by_margin_high: [...withMargin]
      .sort((a, b) => b.margin_percent - a.margin_percent)
      .slice(0, 8),
  };
};
