const DietLog = require("../models/DietLog");
const User = require("../models/User");

//log diet (athlete logs their own diet)
const createDietLog = async (req, res) => {
  try {
    if (!req.user.team) {
      return res.status(403).json({ message: "You need to join a team first" });
    }
    const { date, meals, notes } = req.body;

    for (const meal of meals) {
      for (const field of ["calories", "protein", "carbs", "fats"]) {
        if (meal[field] === undefined || meal[field] === null) continue;
        const value = Number(meal[field]);
        if (!Number.isFinite(value) || value < 0) {
          return res.status(400).json({
            message: "Nutrient values must be valid non-negative numbers",
          });
        }
        meal[field] = value;
      }
    }

    const totalCalories = meals.reduce(
      (sum, meal) => sum + (meal.calories || 0),
      0,
    );

    const log = await DietLog.create({
      athlete: req.user._id,
      team: req.user.team,
      date,
      meals,
      totalCalories,
      notes,
    });

    res.status(201).json({ message: "Diet log created!", log });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//get my diet logs
const getMyDietLogs = async (req, res) => {
  try {
    const logs = await DietLog.find({ athlete: req.user._id })
      .populate("athlete", "name sport profilePic")
      .sort({ date: -1 })
      .limit(30);

    res.status(200).json({ logs });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//get team memeber's diet logs(captain/coach only)
const getMemberDietLogs = async (req, res) => {
  try {
    const athlete = await User.findById(req.params.athleteId).select("team");
    if (!athlete) {
      return res.status(404).json({ message: "Athlete not found" });
    }
    if (
      req.user.role !== "admin" &&
      (!req.user.team ||
        !athlete.team ||
        String(athlete.team) !== String(req.user.team))
    ) {
      return res
        .status(403)
        .json({ message: "You can only view your own team's diet logs" });
    }
    const logs = await DietLog.find({ athlete: req.params.athleteId })
      .populate("athlete", "name sport profilePic")
      .sort({ date: -1 })
      .limit(30);

    res.status(200).json({ logs });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete diet log(own only)
const deleteDietLog = async (req, res) => {
  try {
    const log = await DietLog.findById(req.params.id);

    if (!log) {
      return res.status(404).json({ message: "Log not found" });
    }

    if (log.athlete.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Not allowed" });
    }

    await log.deleteOne();
    res.status(200).json({ message: "Diet log deleted!" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

module.exports = {
  createDietLog,
  getMyDietLogs,
  getMemberDietLogs,
  deleteDietLog,
};
