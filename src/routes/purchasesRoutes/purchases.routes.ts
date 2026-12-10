import { Router } from "express";
import { authMiddleware } from "../../middlewares/authMiddleware";
import { requireRoles } from "../../middlewares/roleMiddleware";
import {
  createPurchaseHandler,
  getPurchaseHandler,
  getPurchaseImageHandler,
  listPurchasesHandler,
} from "../../handlers/purchases/purchases.handlers";

const router = Router();

router.use(authMiddleware);
router.use(requireRoles("admin"));

router.get("/", listPurchasesHandler);
router.post("/", createPurchaseHandler);
router.get("/:id/image", getPurchaseImageHandler);
router.get("/:id", getPurchaseHandler);

export default router;
