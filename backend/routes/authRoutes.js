const express = require("express");
const validateObjectId = require("../middleware/validateObjectId");
const router = express.Router();
router.param("id", validateObjectId("id"));
router.param("userId", validateObjectId("userId"));

const {
  updateGender,
  updateProfile,
  register,
  login,
  logout,
  verifyOTP,
  resendOTP,
  getPublicProfile,
  addPersonalAchievement,
  deletePersonalAchievement,
  updateUserRole,
  deleteAccount,
} = require("../controllers/authController");
const { isLoggedIn, authorizeRoles } = require("../middleware/authMiddleware");

router.get("/me", isLoggedIn, (req, res) => {
  res.status(200).json({ user: req.user });
});

router.patch("/me", isLoggedIn, updateGender);
router.patch("/me/profile", isLoggedIn, updateProfile);
router.delete("/me", isLoggedIn, deleteAccount);
router.patch(
  "/users/:userId/role",
  isLoggedIn,
  authorizeRoles("admin"),
  updateUserRole,
);
router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);
router.post("/achievements", isLoggedIn, addPersonalAchievement);
router.delete("/achievements/:id", isLoggedIn, deletePersonalAchievement);
router.get("/profile/:userId", getPublicProfile);
router.post("/verify-otp", verifyOTP);
router.post("/resend-otp", resendOTP);

module.exports = router;
