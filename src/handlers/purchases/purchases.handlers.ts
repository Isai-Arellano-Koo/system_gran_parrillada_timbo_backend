import { Request, Response } from "express";
import { AppError } from "../../middlewares/errorHandler";
import {
  createPurchaseController,
  getPurchaseController,
  getPurchaseImageController,
  listPurchasesController,
} from "../../controllers/purchases/purchases.controller";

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

export const listPurchasesHandler = (_req: Request, res: Response) =>
  handle(res, () => listPurchasesController());

export const getPurchaseHandler = (req: Request, res: Response) =>
  handle(res, () => getPurchaseController(Number(req.params.id)));

export const createPurchaseHandler = (req: Request, res: Response) =>
  handle(res, () => createPurchaseController(req.body, req.user!.id), 201);

export const getPurchaseImageHandler = async (req: Request, res: Response) => {
  try {
    const { buffer, mime } = await getPurchaseImageController(
      Number(req.params.id)
    );
    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.send(buffer);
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
