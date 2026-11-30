const User = require("../models/User");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const sendOTPEmail = require("../utils/sendEmail");
const { endSocketSession } = require("../utils/socketAccess");
const mongoose = require("mongoose");

// helper to generate OTP
const generateOTP = () => crypto.randomInt(100000, 1000000).toString();
const dummyHash = bcrypt.hash("dummy-not-an-account-password", 10);

// secure + sameSite:"none" only work over https; keep them for production
const cookieOptions = {
  httpOnly: true,
  ...(process.env.NODE_ENV === "production"
    ? { secure: true, sameSite: "none" }
    : {}),
};
// SAVE OWN GENDER (only when it is missing)
const updateGender = async (req, res) => {
  try {
    const { gender } = req.body;
    if (!["male", "female"].includes(gender)) {
      return res.status(400).json({ message: "Invalid gender" });
    }

    const user = await User.findOneAndUpdate(
      { _id: req.user._id, gender: null },
      { $set: { gender } },
      { new: true, runValidators: true },
    );

    if (!user) {
      return res
        .status(400)
        .json({ message: "Gender is already saved on this account" });
    }

    res.status(200).json({
      message: "Gender saved",
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        sport: user.sport,
        team: user.team,
        gender: user.gender,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

// REGISTER
const register = async (req, res) => {
  try {
    const { name, email, password, role, sport, gender } = req.body;
    const allowedRoles = ["member"]; // leadership roles are granted by an admin, never self-picked
    if (role !== undefined && !allowedRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid registration role" });
    }

    if (gender !== undefined && !["male", "female"].includes(gender)) {
      return res.status(400).json({ message: "Invalid gender" });
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 6
    ) {
      return res.status(400).json({
        message: "Provide a valid email and password of at least 6 characters",
      });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "Email already registered" });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const otp = generateOTP();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      role,
      sport,
      gender,
      isVerified: false,
      otp: { code: otp, expiresAt: otpExpiresAt, lastSentAt: new Date() },
    });

    console.log("User created in DB:", user._id);
    console.log("Attempting to send OTP to:", email);

    try {
      await sendOTPEmail(email, otp);
      console.log("OTP email sent successfully!");
    } catch (emailErr) {
      console.error("CRITICAL: Email sending failed:", emailErr.message);
    }

    res.status(201).json({
      message: "Registration successful! Please check your email for OTP.",
      userId: user._id,
    });
  } catch (err) {
    console.error("REGISTER ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// LOGIN
const login = async (req, res) => {
  try {
    const { password } = req.body;
    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    const user = await User.findOne({ email });
    if (!user) {
      await bcrypt.compare(password, await dummyHash);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    if (user.isVerified !== true) {
      return res.status(400).json({
        message: "Please verify your email first",
        userId: user._id,
      });
    }

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    res.cookie("token", token, {
      ...cookieOptions,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(200).json({
      message: "Login successful",
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        sport: user.sport,
        team: user.team,
        gender: user.gender,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// LOGOUT
const logout = async (req, res) => {
  try {
    await endSocketSession(req.app.get("io"), req.cookies?.token);
    res.clearCookie("token", cookieOptions);
    res.status(200).json({ message: "Logged out successfully" });
  } catch {
    res
      .status(503)
      .json({ message: "Logout could not finish. Please try again." });
  }
};

// VERIFY OTP
const MAX_OTP_ATTEMPTS = 5;

// After the database rejects an OTP update, re-read and give the honest reason.
const otpStateError = async (userId) => {
  const again = await User.findById(userId).select("isVerified otp").lean();
  if (!again) return [404, { message: "User not found" }];
  if (again.isVerified) return [400, { message: "User already verified" }];
  if (!again.otp || !again.otp.code) {
    return [400, { message: "No OTP found. Please request a new one." }];
  }
  if (!(again.otp.expiresAt > new Date())) {
    return [400, { message: "OTP expired. Please request a new one." }];
  }
  if ((again.otp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
    return [
      400,
      { message: "Too many incorrect attempts. Please request a new OTP." },
    ];
  }
  return [
    400,
    { message: "This code is no longer valid. Please request a new one." },
  ];
};

//Verify OTP
const verifyOTP = async (req, res) => {
  try {
    const { userId, otp } = req.body;

    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    const otpText =
      typeof otp === "string" || typeof otp === "number" ? String(otp) : "";
    if (!/^\d{6}$/.test(otpText)) {
      return res.status(400).json({ message: "Invalid OTP" });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.isVerified) {
      return res.status(400).json({ message: "User already verified" });
    }

    if (!user.otp || !user.otp.code) {
      return res
        .status(400)
        .json({ message: "No OTP found. Please request a new one." });
    }

    const now = new Date();
    if (!(user.otp.expiresAt > now)) {
      return res
        .status(400)
        .json({ message: "OTP expired. Please request a new one." });
    }

    if ((user.otp.attempts || 0) >= MAX_OTP_ATTEMPTS) {
      return res.status(400).json({
        message: "Too many incorrect attempts. Please request a new OTP.",
      });
    }

    // Anything below is decided atomically by the database, never by this
    // copy of the user: same account, still unverified, still this exact OTP
    // (code + the time it was issued), unexpired at the moment the database
    // applies the update ($$NOW is the server's own clock), and still under
    // the guess limit. Two requests at the same moment cannot both win, and
    // a guess can never push the counter past the limit.
    const codeOnRecord = String(user.otp.code);
    const issuedOnRecord = user.otp.expiresAt;
    const eligible = {
      _id: user._id,
      isVerified: false,
      "otp.code": codeOnRecord,
      "otp.expiresAt": issuedOnRecord,
      $expr: { $gt: ["$otp.expiresAt", "$$NOW"] },
      $or: [
        { "otp.attempts": { $exists: false } },
        { "otp.attempts": { $lt: MAX_OTP_ATTEMPTS } },
      ],
    };

    if (codeOnRecord === otpText) {
      const verifiedUser = await User.findOneAndUpdate(
        eligible,
        { $set: { isVerified: true }, $unset: { otp: "" } },
        { returnDocument: "after" },
      );
      if (!verifiedUser) {
        const [status, body] = await otpStateError(userId);
        return res.status(status).json(body);
      }

      const token = jwt.sign(
        { id: verifiedUser._id, role: verifiedUser.role },
        process.env.JWT_SECRET,
        { expiresIn: "7d" },
      );

      res.cookie("token", token, {
        ...cookieOptions,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      return res.status(200).json({
        message: "Email verified successfully!",
        user: {
          id: verifiedUser._id,
          _id: verifiedUser._id,
          name: verifiedUser.name,
          email: verifiedUser.email,
          role: verifiedUser.role,
          sport: verifiedUser.sport,
          team: verifiedUser.team,
          gender: verifiedUser.gender,
        },
      });
    }

    // Wrong code: count this guess atomically against this exact OTP.
    const guessed = await User.findOneAndUpdate(
      eligible,
      { $inc: { "otp.attempts": 1 } },
      { returnDocument: "after" },
    );
    if (!guessed) {
      const [status, body] = await otpStateError(userId);
      return res.status(status).json(body);
    }

    const attemptsLeft = MAX_OTP_ATTEMPTS - (guessed.otp.attempts || 0);
    if (attemptsLeft <= 0) {
      return res.status(400).json({
        message: "Too many incorrect attempts. Please request a new OTP.",
      });
    }

    return res
      .status(400)
      .json({ message: `Invalid OTP. ${attemptsLeft} attempts left.` });
  } catch (err) {
    console.error("VERIFY OTP ERROR:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// RESEND OTP
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_SENDS_PER_WINDOW = 5;

const resendOTP = async (req, res) => {
  try {
    console.log("Resend OTP request");
    const { userId } = req.body;

    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }

    const current = await User.findById(userId).select("otp").lean();
    const windowActive =
      current?.otp?.expiresAt && current.otp.expiresAt.getTime() > Date.now();
    const sentCount = windowActive ? (current.otp.sentCount ?? 1) : 0;
    if (sentCount >= MAX_OTP_SENDS_PER_WINDOW) {
      return res.status(429).json({
        message:
          "Too many OTP requests. Please use the latest code or try again after it expires.",
      });
    }

    const otp = generateOTP();

    // One atomic database decision, like verifyOTP: same account, still
    // unverified, and either no OTP was ever sent or the last one went out
    // at least a minute ago on the database server's own clock ($$NOW).
    // Two resends at the same moment cannot both win, and a resend can
    // never land on an account that verified in the meantime.
    const updated = await User.findOneAndUpdate(
      {
        _id: userId,
        isVerified: false,
        $or: [
          { "otp.lastSentAt": { $exists: false } },
          {
            $expr: {
              $lte: [
                "$otp.lastSentAt",
                { $subtract: ["$$NOW", RESEND_COOLDOWN_MS] },
              ],
            },
          },
        ],
      },
      {
        $set: {
          "otp.sentCount": sentCount + 1,
          "otp.code": otp,
          "otp.expiresAt": new Date(Date.now() + 10 * 60 * 1000),
          "otp.attempts": 0,
        },
        // the sent time is stamped by the database server's own clock -
        // the same clock the cooldown check above compares against
        $currentDate: { "otp.lastSentAt": true },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      // The database refused - re-read only to give the honest reason.
      const again = await User.findById(userId).select("isVerified otp").lean();
      if (!again) {
        return res.status(404).json({ message: "User not found" });
      }
      if (again.isVerified) {
        return res.status(400).json({ message: "User already verified" });
      }
      // The only other reason the update was refused: a code went out less
      // than a minute ago. That code stays valid - nothing was changed.
      const lastSentAt = again.otp && again.otp.lastSentAt;
      const waitSeconds = lastSentAt
        ? Math.max(
            1,
            Math.ceil(
              (lastSentAt.getTime() + RESEND_COOLDOWN_MS - Date.now()) / 1000,
            ),
          )
        : 60;
      return res.status(429).json({
        message: `Please wait ${waitSeconds} seconds before requesting a new OTP.`,
      });
    }

    console.log("📧 Resending OTP to:", updated.email);
    try {
      await sendOTPEmail(updated.email, otp);
      console.log("✅ Resend OTP email sent successfully!");
    } catch (emailErr) {
      console.error("❌ CRITICAL: Resend email failed:", emailErr.message);
    }

    res.status(200).json({ message: "OTP resent successfully!" });
  } catch (err) {
    console.error("RESEND OTP ERROR:", err.message);
    res.status(500).json({ message: "Server error" });
  }
};

// ADD PERSONAL ACHIEVEMENT
const addPersonalAchievement = async (req, res) => {
  try {
    const { title, date } = req.body;
    if (
      typeof title !== "string" ||
      !title.trim() ||
      Number.isNaN(Date.parse(date))
    ) {
      return res
        .status(400)
        .json({ message: "Title and a valid date are required" });
    }
    const foundUser = await User.findById(req.user._id);

    foundUser.achievements.push({ title, date });
    await foundUser.save();

    res.status(201).json({
      message: "Achievement added!",
      achievements: foundUser.achievements,
    });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// DELETE PERSONAL ACHIEVEMENT
const deletePersonalAchievement = async (req, res) => {
  try {
    const result = await User.updateOne(
      { _id: req.user._id },
      { $pull: { achievements: { _id: req.params.id } } },
    );
    if (result.modifiedCount === 0) {
      return res.status(404).json({ message: "Achievement not found" });
    }

    res.status(200).json({ message: "Achievement deleted!" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// GET PUBLIC PROFILE
const getPublicProfile = async (req, res) => {
  try {
    const profileUser = await User.findOne({
      _id: req.params.userId,
      isVerified: true,
    })
      .select("_id name role sport team profilePic bio achievements createdAt")
      .populate("team", "name");
    if (!profileUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const Post = require("../models/Post");
    const posts = await Post.find({
      author: profileUser._id,
      isPublic: true,
      type: "post",
    })
      .populate("author", "name sport profilePic")
      .sort({ createdAt: -1 })
      .limit(10);

    res.status(200).json({ profileUser, posts });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// ADMIN: grant a leadership title (never admin) to an existing user
const updateUserRole = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Admin only" });
    }
    const { role } = req.body;
    if (!["member", "captain", "vice_captain", "coach"].includes(role)) {
      return res.status(400).json({ message: "Invalid role" });
    }
    const target = await User.findById(req.params.userId);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }
    if (target.role === "admin") {
      return res.status(400).json({ message: "Cannot change an admin" });
    }
    if (target.team) {
      const Team = require("../models/Team");
      const team = await Team.findById(target.team);
      if (team) {
        const uid = target._id.toString();
        const holds = (seat) => seat && seat.toString() === uid;
        let slot = null;
        if (role === "captain") {
          slot =
            target.gender === "male"
              ? "boys"
              : target.gender === "female"
                ? "girls"
                : null;
          if (!slot) {
            return res
              .status(400)
              .json({ message: "Save gender before making someone captain" });
          }
          if (team.captain[slot] && !holds(team.captain[slot])) {
            return res
              .status(409)
              .json({ message: "That captain seat is already taken" });
          }
        }
        if (role === "coach" && team.coach && !holds(team.coach)) {
          return res
            .status(409)
            .json({ message: "The coach seat is already taken" });
        }
        for (const s of ["boys", "girls"]) {
          if (holds(team.captain[s])) team.captain[s] = null;
        }
        if (holds(team.coach)) team.coach = null;
        if (role === "captain") team.captain[slot] = target._id;
        if (role === "coach") team.coach = target._id;
        await team.save();
      }
    }
    await User.updateOne({ _id: target._id }, { $set: { role } });
    res.status(200).json({ message: "Role updated" });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

// EDIT OWN PROFILE (name, sport, bio, picture link; nothing else)
const PROFILE_SPORTS = [
  "Athletics",
  "Football",
  "Cricket",
  "Basketball",
  "Volleyball",
  "Badminton",
  "Table Tennis",
  "Chess",
  "Swimming",
  "Kabaddi",
  "Kho Kho",
  "Tennis",
  "Hockey",
  "Wrestling",
  "Weightlifting",
];

const updateProfile = async (req, res) => {
  try {
    const { name, sport, bio, profilePic } = req.body;
    const updates = {};

    if (name !== undefined) {
      const trimmed = typeof name === "string" ? name.trim() : "";
      if (trimmed.length < 2 || trimmed.length > 50) {
        return res
          .status(400)
          .json({ message: "Name must be 2 to 50 characters" });
      }
      updates.name = trimmed;
    }

    if (sport !== undefined) {
      if (!PROFILE_SPORTS.includes(sport)) {
        return res.status(400).json({ message: "Invalid sport" });
      }
      if (req.user.team) {
        const Team = require("../models/Team");
        const team = await Team.findById(req.user.team);
        if (team && team.sport !== sport) {
          return res.status(400).json({
            message:
              "Your sport must match your team's sport. Leave the team first.",
          });
        }
      }
      updates.sport = sport;
    }

    if (bio !== undefined) {
      if (typeof bio !== "string" || bio.trim().length > 300) {
        return res
          .status(400)
          .json({ message: "Bio must be at most 300 characters" });
      }
      updates.bio = bio.trim();
    }

    if (profilePic !== undefined) {
      const ok =
        typeof profilePic === "string" &&
        profilePic.length <= 500 &&
        (profilePic === "" || /^https:\/\/\S+$/.test(profilePic));
      if (!ok) {
        return res.status(400).json({
          message: "Picture must be an https link (max 500 characters)",
        });
      }
      updates.profilePic = profilePic;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true },
    );

    res.status(200).json({
      message: "Profile updated",
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        sport: user.sport,
        team: user.team,
        gender: user.gender,
        bio: user.bio,
        profilePic: user.profilePic,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

// DELETE OWN ACCOUNT (password required; admin never)
const deleteAccount = async (req, res) => {
  try {
    if (req.user.role === "admin") {
      return res
        .status(403)
        .json({ message: "Admin accounts cannot be deleted" });
    }
    const { password } = req.body;
    if (typeof password !== "string" || !password) {
      return res.status(400).json({ message: "Password is required" });
    }
    const user = await User.findById(req.user._id);
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(400).json({ message: "Incorrect password" });
    }

    const Team = require("../models/Team");
    const DietLog = require("../models/DietLog");
    const Notification = require("../models/Notification");
    const id = user._id;

    await Team.updateMany({ members: id }, { $pull: { members: id } });
    await Team.updateMany(
      { "captain.boys": id },
      { $set: { "captain.boys": null } },
    );
    await Team.updateMany(
      { "captain.girls": id },
      { $set: { "captain.girls": null } },
    );
    await Team.updateMany({ coach: id }, { $set: { coach: null } });
    await DietLog.deleteMany({ athlete: id });
    await Notification.deleteMany({
      $or: [{ recipient: id }, { sender: id }],
    });
    await User.deleteOne({ _id: id });
    await endSocketSession(req.app.get("io"), req.cookies?.token);

    res.clearCookie("token", cookieOptions);
    res.status(200).json({ message: "Account deleted" });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  register,
  updateUserRole,
  updateGender,
  updateProfile,
  deleteAccount,
  login,
  logout,
  verifyOTP,
  resendOTP,
  addPersonalAchievement,
  deletePersonalAchievement,
  getPublicProfile,
};
