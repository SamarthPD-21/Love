import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import todayRoutes from "./today";
import goalRoutes from "./goals";
import weekRoutes from "./week";
import progressRoutes from "./progress";
import practiceRoutes from "./practice";
import focusRoutes from "./focus";
import noteRoutes from "./notes";

const router = Router();
router.use(authMiddleware);
router.use("/practice", practiceRoutes);
router.use("/", focusRoutes);
router.use("/", noteRoutes);
router.use("/", goalRoutes);
router.use("/", weekRoutes);
router.use("/", progressRoutes);
router.use("/", todayRoutes);

export default router;
