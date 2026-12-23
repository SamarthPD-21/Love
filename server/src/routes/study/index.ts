import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import todayRoutes from "./today";
import practiceRoutes from "./practice";

const router = Router();
router.use(authMiddleware);
router.use("/practice", practiceRoutes);
router.use("/", todayRoutes);

export default router;
