const Post = require("../models/Post");
const Notification = require("../models/Notification");
const Team = require("../models/Team");
const { emitUserEvent } = require("../utils/socketAccess");

//create post or log
const createPost = async (req, res) => {
  try {
    if (!req.user.team) {
      return res.status(403).json({ message: "You need to join a team first" });
    }
    const { type, content, isPublic, logDetails } = req.body;

    const postIsPublic = type === "log" ? false : isPublic;

    const post = await Post.create({
      author: req.user._id,
      team: req.user.team,
      type,
      content,
      isPublic: postIsPublic,
      logDetails: type === "log" ? logDetails : undefined,
    });

    await post.populate("author", "name profilePic sport");

    if (type === "post") {
      const team = await Team.findById(req.user.team);
      const io = req.app.get("io");

      const recipientIds = team.members.filter(
        (memberId) => memberId.toString() !== req.user._id.toString(),
      );

      const notifications = await Promise.all(
        recipientIds.map((recipientId) =>
          Notification.create({
            recipient: recipientId,
            sender: req.user._id,
            type: "new_post",
            message: `${req.user.name} shared a new post`,
            relatedPost: post._id,
          }),
        ),
      );

      await Promise.all(
        notifications.map((notif) =>
          emitUserEvent(
            io,
            notif.recipient.toString(),
            "newNotification",
            notif,
            team._id.toString(),
          ),
        ),
      );
    }

    res.status(201).json({ message: "Post created successfully", post });
  } catch (err) {
    console.error("❌ CREATE POST ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//get team feed (members only - shows both posts and logs)
const getTeamFeed = async (req, res) => {
  try {
    if (
      req.user.role !== "admin" &&
      String(req.user.team) !== req.params.teamId
    ) {
      return res
        .status(403)
        .json({ message: "You are not a member of this team" });
    }

    console.log("📋 Fetching team feed for teamId:", req.params.teamId);
    const posts = await Post.find({ team: req.params.teamId })
      .populate("author", "name profilePic sport")
      .populate("comments.author", "name profilePic")
      .sort({ createdAt: -1 }); //newest first

    console.log("✅ Team feed fetched:", posts.length, "posts");
    res.status(200).json({ posts });
  } catch (err) {
    console.error("❌ GET TEAM FEED ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//get public feed(no login needed - only public posts, no logs)
const getPublicFeed = async (req, res) => {
  try {
    console.log("📋 Fetching public feed");
    const posts = await Post.find({ isPublic: true, type: "post" })
      .populate("author", "name sport profilePic")
      .sort({ createdAt: -1 })
      .limit(20); //only latest 20 shows

    console.log("✅ Public feed fetched:", posts.length, "posts");
    res.status(200).json({ posts });
  } catch (err) {
    console.error("❌ GET PUBLIC FEED ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//like / unlike post
const toggleLike = async (req, res) => {
  try {
    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const isPublicPost = post.type === "post" && post.isPublic;
    if (!isPublicPost && req.user.team?.toString() !== post.team.toString()) {
      return res
        .status(403)
        .json({ message: "This post is only visible to its team" });
    }

    const userId = req.user._id.toString();
    const alreadyLiked = post.likes.some((id) => id.toString() === userId);

    if (alreadyLiked) {
      //unlike
      post.likes = post.likes.filter((id) => id.toString() !== userId);
    } else {
      //like
      post.likes.push(req.user._id);
    }

    await post.save();
    res.status(200).json({
      message: alreadyLiked ? "Unliked" : "Liked",
      likes: post.likes.length,
    });
  } catch (err) {
    console.error("❌ TOGGLE LIKE ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//add comment
const addComment = async (req, res) => {
  try {
    const { text } = req.body;
    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const isPublicPost = post.type === "post" && post.isPublic;
    if (!isPublicPost && req.user.team?.toString() !== post.team.toString()) {
      return res
        .status(403)
        .json({ message: "This post is only visible to its team" });
    }

    post.comments.push({
      author: req.user._id,
      text,
    });

    await post.save();
    await post.populate("comments.author", "name profilePic");

    res.status(201).json({ message: "Comment added", comments: post.comments });
  } catch (err) {
    console.error("❌ ADD COMMENT ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete post (only author or captain/admin)
const deletePost = async (req, res) => {
  try {
    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const isAuthor = post.author.toString() === req.user._id.toString();
    const isPrivileged =
      ["captain", "vice_captain", "coach", "admin"].includes(req.user.role) &&
      (req.user.role === "admin" ||
        req.user.team?.toString() === post.team.toString());

    if (!isAuthor && !isPrivileged) {
      return res
        .status(403)
        .json({ message: "Not allowed to delete this post" });
    }

    await post.deleteOne();
    res.status(200).json({ message: "Post deleted successfully" });
  } catch (err) {
    console.error("❌ DELETE POST ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

//delete a comment (comment author, post author, or captain/vice captain/coach/admin)
const deleteComment = async (req, res) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    const comment = post.comments.id(req.params.commentId);
    if (!comment) {
      return res.status(404).json({ message: "Comment not found" });
    }

    const userId = req.user._id.toString();
    const isCommentAuthor = comment.author?.toString() === userId;
    const isPostAuthor = post.author.toString() === userId;
    const isPrivileged =
      ["captain", "vice_captain", "coach", "admin"].includes(req.user.role) &&
      (req.user.role === "admin" ||
        req.user.team?.toString() === post.team.toString());

    if (!isCommentAuthor && !isPostAuthor && !isPrivileged) {
      return res
        .status(403)
        .json({ message: "Not allowed to delete this comment" });
    }

    post.comments.pull(req.params.commentId);
    await post.save();

    res.status(200).json({ message: "Comment deleted" });
  } catch (err) {
    console.error("❌ DELETE COMMENT ERROR:", err.message, err.stack);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

module.exports = {
  createPost,
  getTeamFeed,
  getPublicFeed,
  toggleLike,
  addComment,
  deletePost,
  deleteComment,
};
