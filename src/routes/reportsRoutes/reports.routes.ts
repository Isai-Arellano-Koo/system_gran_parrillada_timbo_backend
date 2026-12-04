import { Router } from "express";
import { authMiddleware } from "../../middlewares/authMiddleware";
import { requireRoles } from "../../middlewares/roleMiddleware";
import {
  getDishCostHandler,
  listDishCostsHandler,
  listReportStatsHandler,
} from "../../handlers/reports/reports.handlers";

const router = Router();

router.use(authMiddleware);
router.use(requireRoles("admin"));

router.get("/costs", listDishCostsHandler);
router.get("/costs/:dishId", getDishCostHandler);
router.get("/stats", listReportStatsHandler);

export default router;
