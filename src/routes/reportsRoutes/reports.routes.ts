import { Router } from "express";
import { authMiddleware } from "../../middlewares/authMiddleware";
import { requireRoles } from "../../middlewares/roleMiddleware";
import {
  getDishCostHandler,
  listDishCostsHandler,
  listReportStatsHandler,
  updateDefaultMarkupHandler,
  updateDishMarkupHandler,
} from "../../handlers/reports/reports.handlers";

const router = Router();

router.use(authMiddleware);
router.use(requireRoles("admin"));

router.get("/costs", listDishCostsHandler);
router.get("/costs/:dishId", getDishCostHandler);
router.patch("/markup", updateDefaultMarkupHandler);
router.patch("/costs/:dishId/markup", updateDishMarkupHandler);
router.get("/stats", listReportStatsHandler);

export default router;
