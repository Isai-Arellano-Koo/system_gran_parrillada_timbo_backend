import { Request, Response } from "express";
import { AppError } from "../../middlewares/errorHandler";
import {
  getDishCostController,
  listDishCostsController,
  listReportStatsController,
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

export const listReportStatsHandler = (_req: Request, res: Response) =>
  handle(res, () => listReportStatsController());
