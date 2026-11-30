const Team = require("../models/Team");
const User = require("../models/User");
const { evictUserTeamSockets } = require("../utils/socketAccess");

// management power: admin, same-team vice captain, or seated captain/coach of THIS team
const belongsToTeam = (user, team) =>
  user.role === "admin" ||
  (user.role === "vice_captain" &&
    user.team?.toString() === team._id.toString()) ||
  [team.captain?.boys, team.captain?.girls, team.coach].some(
    (id) => id && id.toString() === user._id.toString(),
  );

//create team
const createTeam = async (req, res) => {
  try {
    const { name, sport, description } = req.body;

    const existingTeam = await Team.findOne({ name });
    if (existingTeam) {
      return res.status(400).json({ message: "Team already exists" });
    }

    const team = await Team.create({ name, sport, description });

    res.status(201).json({ message: "Team created successfully", team });
  } catch (err) {
    console.error("CREATE TEAM ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//CREATE TEAM AND AUTOMATICALLY ADD CAPTAIN
const createTeamAndJoin = async (req, res) => {
  try {
    const { name, sport, description } = req.body;

    const existingTeam = await Team.findOne({ name });
    if (existingTeam) {
      return res.status(400).json({ message: "Team already exists" });
    }

    if (
      req.user.role === "captain" &&
      !["male", "female"].includes(req.user.gender)
    ) {
      return res.status(400).json({
        message: "Save your gender before creating a team as captain",
      });
    }

    if (req.user.team) {
      return res
        .status(409)
        .json({ message: "Leave your current team before creating another" });
    }

    const isCoach = req.user.role === "coach";

    const team = await Team.create({
      name,
      sport,
      description,
      members: [req.user._id],
      ...(isCoach
        ? { coach: req.user._id }
        : req.user.role === "captain"
          ? {
              captain: {
                boys: req.user.gender === "male" ? req.user._id : null,
                girls: req.user.gender === "female" ? req.user._id : null,
              },
            }
          : {}),
    });

    await User.findByIdAndUpdate(req.user._id, { team: team._id });
    await evictUserTeamSockets(req.app.get("io"), req.user._id.toString());
    res.status(201).json({
      message: "Team created successfully and you joined!",
      team,
    });
  } catch (err) {
    console.error("ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//GET ALL TEAMS(public)
const getAllTeams = async (req, res) => {
  try {
    const teams = await Team.find()
      .populate("captain.boys", "name sport")
      .populate("captain.girls", "name sport")
      .populate("coach", "name")
      .select("-members"); //don't expose member list publicly

    console.log("Teams fetched:", teams.length, "teams");
    res.status(200).json({ teams });
  } catch (err) {
    console.error("GET ALL TEAMS ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//get single team(public)
const getTeam = async (req, res) => {
  try {
    const jwt = require("jsonwebtoken");
    console.log("Fetching team:", req.params.id);
    const team = await Team.findById(req.params.id)
      .populate("captain.boys", "name sport profilePic")
      .populate("captain.girls", "name sport profilePic")
      .populate("coach", "name profilePic")
      .populate("members", "name sport profilePic role");

    if (!team) {
      console.log("Team not found:", req.params.id);
      return res.status(404).json({ message: "Team not found" });
    }

    console.log("Team fetched:", team.name);
    let viewer = null;
    try {
      const decoded = jwt.verify(req.cookies?.token, process.env.JWT_SECRET);
      viewer = await User.findById(decoded.id).select("role team");
    } catch {
      viewer = null;
    }

    const responseTeam = team.toObject();
    responseTeam.memberCount = team.members.length;
    if (
      !viewer ||
      (viewer.role !== "admin" && String(viewer.team) !== String(team._id))
    ) {
      delete responseTeam.members;
    }
    res.status(200).json({ team: responseTeam });
  } catch (err) {
    console.error("GET TEAM ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//add member to team(captain only)
const addMember = async (req, res) => {
  try {
    const { userId } = req.body;
    const team = await Team.findById(req.params.id);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (!belongsToTeam(req.user, team)) {
      return res
        .status(403)
        .json({ message: "You can only manage your own team" });
    }

    //check if already a member
    if (team.members.includes(userId)) {
      return res.status(400).json({ message: "User already in team" });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    if (user.team) {
      return res
        .status(409)
        .json({ message: "User already belongs to a team" });
    }

    team.members.push(userId);
    await team.save();

    //also update the user's team field
    await User.findByIdAndUpdate(userId, { team: team._id });
    await evictUserTeamSockets(req.app.get("io"), userId);

    res.status(200).json({ message: "Member added successfully", team });
  } catch (err) {
    console.error("ADD MEMBER ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//remove member
const removeMember = async (req, res) => {
  try {
    const { userId } = req.body;
    const team = await Team.findById(req.params.id);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (!belongsToTeam(req.user, team)) {
      return res
        .status(403)
        .json({ message: "You can only manage your own team" });
    }

    if (!team.members.some((member) => member.toString() === userId)) {
      return res.status(404).json({ message: "User is not in this team" });
    }

    const target = await User.findById(userId, "role");
    const rank = { member: 0, vice_captain: 1, captain: 2, coach: 3, admin: 4 };
    if (
      req.user.role !== "admin" &&
      rank[req.user.role] <= rank[target?.role || "member"]
    ) {
      return res
        .status(403)
        .json({ message: "You cannot remove someone at or above your level" });
    }

    for (const slot of ["boys", "girls"]) {
      if (team.captain?.[slot]?.toString() === userId)
        team.captain[slot] = null;
    }
    if (team.coach?.toString() === userId) team.coach = null;
    team.members = team.members.filter(
      (member) => member.toString() !== userId,
    );
    await team.save();

    await User.updateOne(
      { _id: userId, team: team._id },
      { $set: { team: null, role: "member" } },
    );
    await evictUserTeamSockets(req.app.get("io"), userId);

    res.status(200).json({ message: "Member removed successfully" });
  } catch (err) {
    console.error("REMOVE MEMBER ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//leave your own team (frees captain seat / coach role if held)
const leaveTeam = async (req, res) => {
  try {
    const team = await Team.findById(req.params.id);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    const userId = req.user._id.toString();
    if (req.user.team?.toString() !== team._id.toString()) {
      return res.status(400).json({ message: "You are not in this team" });
    }

    for (const slot of ["boys", "girls"]) {
      if (team.captain?.[slot]?.toString() === userId)
        team.captain[slot] = null;
    }
    if (team.coach?.toString() === userId) team.coach = null;
    team.members = team.members.filter(
      (member) => member.toString() !== userId,
    );
    await team.save();

    await User.updateOne(
      { _id: userId, team: team._id },
      { $set: { team: null } },
    );
    // leaving drops a leadership title back to member (admins keep admin)
    if (!["admin", "member"].includes(req.user.role)) {
      await User.updateOne({ _id: userId }, { $set: { role: "member" } });
    }
    await evictUserTeamSockets(req.app.get("io"), userId);

    res.status(200).json({ message: "Left team successfully" });
  } catch (err) {
    console.error("LEAVE TEAM ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

const joinTeam = async (req, res) => {
  try {
    const team = await Team.findById(req.params.id);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (team.members.includes(req.user._id)) {
      return res.status(400).json({ message: "Already a member!" });
    }

    if (req.user.team && req.user.team.toString() !== team._id.toString()) {
      return res
        .status(409)
        .json({ message: "Leave your current team before joining another" });
    }

    if (
      req.user.role === "captain" &&
      !["male", "female"].includes(req.user.gender)
    ) {
      return res
        .status(400)
        .json({ message: "Save your gender before joining as captain" });
    }

    //handle captain assignment
    if (req.user.role === "captain") {
      if (req.user.gender === "female") {
        if (team.captain.girls) {
          return res
            .status(400)
            .json({ message: "Girls captain sport already taken!" });
        }
        team.captain.girls = req.user._id;
      } else {
        if (team.captain.boys) {
          return res
            .status(400)
            .json({ message: "Boys captain spot already taken!" });
        }
        team.captain.boys = req.user._id;
      }
    }

    if (req.user.role === "coach" && !team.coach) {
      team.coach = req.user._id;
    }

    team.members.push(req.user._id);
    await team.save();

    await User.findByIdAndUpdate(req.user._id, { team: team._id });
    await evictUserTeamSockets(req.app.get("io"), req.user._id.toString());
    res.status(200).json({ message: "Joined team successfully!" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//add team achievements(captain/admin only)
const addAchievement = async (req, res) => {
  try {
    const { title, competition, date } = req.body;
    const team = await Team.findById(req.params.id);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (!belongsToTeam(req.user, team)) {
      return res
        .status(403)
        .json({ message: "You can only manage your own team" });
    }

    team.achievements.push({ title, competition, date });
    await team.save();

    res.status(201).json({ message: "Achievement added successfuly", team });
  } catch (err) {
    console.error("ADD ACHIEVEMENT ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete team achievement (captain/admin only)
const deleteAchievement = async (req, res) => {
  try {
    const team = await Team.findById(req.params.teamId);

    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (!belongsToTeam(req.user, team)) {
      return res
        .status(403)
        .json({ message: "You can only manage your own team" });
    }

    team.achievements = team.achievements.filter(
      (a) => a._id.toString() !== req.params.achievementId,
    );

    await team.save();
    res.status(200).json({ message: "Achievement deleted successfully" });
  } catch (err) {
    console.error("DELETE ACHIEVEMENT ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// search teamless users by name, for adding members (managers of this team only)
const searchCandidates = async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q.length < 2) {
      return res.status(400).json({ message: "Type at least 2 letters" });
    }

    const team = await Team.findById(req.params.id);
    if (!team) {
      return res.status(404).json({ message: "Team not found" });
    }

    if (!belongsToTeam(req.user, team)) {
      return res
        .status(403)
        .json({ message: "You can only manage your own team" });
    }

    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const users = await User.find({
      name: { $regex: escaped, $options: "i" },
      team: null,
      isVerified: true,
      role: { $ne: "admin" },
    })
      .select("name sport")
      .limit(10);

    res.status(200).json({ users });
  } catch (err) {
    console.error("SEARCH CANDIDATES ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

module.exports = {
  createTeam,
  createTeamAndJoin,
  getAllTeams,
  getTeam,
  addMember,
  removeMember,
  addAchievement,
  deleteAchievement,
  leaveTeam,
  joinTeam,
  searchCandidates,
};
