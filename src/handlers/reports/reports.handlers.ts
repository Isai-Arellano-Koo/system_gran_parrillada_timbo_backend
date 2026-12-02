import { Request, Response } from "express";
import { AppError } from "../../middlewares/errorHandler";
import {
  getDishCostController,
  listDishCostsController,
  listReportStatsController,
  updateDefaultMarkupController,
  updateDishMarkupController,
} from "../../controllers/reports/reports.controller";

const handle = async (
  res: Response,
  action: () => Promise<unknown>,
  successStatus = 200
) => {
  try {
    const result = await action();
    return res.status(successStatus).json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        error: true,
        message: error.message,
      });
    }
    console.error(error);
    return res.status(500).json({ error: true, message: "Error interno" });
  }
};

export const listDishCostsHandler = (_req: Request, res: Response) =>
  handle(res, () => listDishCostsController());

export const getDishCostHandler = (req: Request, res: Response) =>
  handle(res, () => getDishCostController(Number(req.params.dishId)));

export const updateDefaultMarkupHandler = (req: Request, res: Response) =>
  handle(res, () => updateDefaultMarkupController(Number(req.body?.percent)));

export const updateDishMarkupHandler = (req: Request, res: Response) => {
  const raw = req.body?.percent;
  const percent =
    raw === null || raw === undefined || raw === "" ? null : Number(raw);
  return handle(res, () =>
    updateDishMarkupController(Number(req.params.dishId), percent)
  );
};

export const listReportStatsHandler = (_req: Request, res: Response) =>
  handle(res, () => listReportStatsController());
