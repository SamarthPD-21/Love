import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import todayRoutes from "./today";
import goalRoutes from "./goals";
import weekRoutes from "./week";
import practiceRoutes from "./practice";
import focusRoutes from "./focus";

const router = Router();
router.use(authMiddleware);
router.use("/practice", practiceRoutes);
router.use("/", focusRoutes);
router.use("/", goalRoutes);
router.use("/", weekRoutes);
router.use("/", todayRoutes);

export default router;
