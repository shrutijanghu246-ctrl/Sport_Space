const Message = require("../models/Message");
const { emitTeamEvent } = require("../utils/socketAccess");

const getTeamMessages = async (req, res) => {
  try {
    if (
      req.user.role !== "admin" &&
      String(req.user.team) !== req.params.teamId
    ) {
      return res
        .status(403)
        .json({ message: "You are not a member of this team" });
    }
    const messages = await Message.find({
      team: req.params.teamId,
      deletedFor: { $nin: [req.user._id] }, //hide deleted for me
    })
      .populate("sender", "name profilePic")
      .sort({ createdAt: 1 }); //oldest first for chat

    res.status(200).json({ messages });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete for me
const deleteForMe = async (req, res) => {
  try {
    const result = await Message.updateOne(
      { _id: req.params.id },
      { $addToSet: { deletedFor: req.user._id } },
    );
    if (result.matchedCount === 0) {
      return res.status(404).json({ message: "Message not found" });
    }

    res.status(200).json({ message: "Deleted for you" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete for every one (sender only)
const deleteForEveryone = async (req, res) => {
  try {
    const message = await Message.findById(req.params.id);
    if (!message) return res.status(404).json({ message: "Message not found" });

    if (message.sender.toString() !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ message: "Only sender can delete for everyone" });
    }

    message.deletedForEveryone = true;
    message.text = "This message was deleted";
    await message.save();

    // Emit to everyone in team room
    const io = req.app.get("io");
    await emitTeamEvent(io, message.team.toString(), "messageDeleted", {
      messageId: message._id,
      deletedForEveryone: true,
    });

    res.status(200).json({ message: "Deleted for everyone" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

module.exports = { getTeamMessages, deleteForMe, deleteForEveryone };
