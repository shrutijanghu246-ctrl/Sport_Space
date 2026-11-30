import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import axiosInstance from "../utils/axios";
import { formatRole } from "../utils/formatRole";
import { useAuth } from "../context/AuthContext";
import { SPORTS } from "../data/sports";
import styles from "./PublicProfile.module.css";

const ROLE_OPTIONS = ["member", "captain", "vice_captain", "coach"];

function PublicProfile() {
  const { userId } = useParams();
  const [profileUser, setProfileUser] = useState(null);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editMsg, setEditMsg] = useState("");
  const [roleChoice, setRoleChoice] = useState("");
  const [roleMsg, setRoleMsg] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteMsg, setDeleteMsg] = useState("");
  const [form, setForm] = useState({
    name: "",
    sport: "",
    bio: "",
    profilePic: "",
  });

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await axiosInstance.get(`/auth/profile/${userId}`);
        console.log("profile response:", res.data);
        setProfileUser(res.data.profileUser);
        setPosts(res.data.posts);
      } catch (err) {
        console.error("profile error:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [userId]);

  const isOwn = !!user && String(user._id || user.id) === String(userId);
  const canDelete = isOwn && user?.role !== "admin";

  const startEdit = () => {
    setForm({
      name: profileUser.name || "",
      sport: profileUser.sport || "",
      bio: profileUser.bio || "",
      profilePic: profileUser.profilePic || "",
    });
    setEditMsg("");
    setEditing(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setEditMsg("");
    try {
      const payload = {
        name: form.name,
        bio: form.bio,
        profilePic: form.profilePic,
      };
      if (form.sport) payload.sport = form.sport;
      const res = await axiosInstance.patch("/auth/me/profile", payload);
      login(res.data.user);
      setProfileUser((prev) => ({
        ...prev,
        name: res.data.user.name,
        sport: res.data.user.sport,
        bio: res.data.user.bio,
        profilePic: res.data.user.profilePic,
      }));
      setEditing(false);
    } catch (err) {
      setEditMsg(err.response?.data?.message || "Could not save profile");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className={styles.loading}>Loading profile...</div>;

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      setDeleteMsg("Enter your password to delete your account");
      return;
    }
    try {
      await axiosInstance.delete("/auth/me", {
        data: { password: deletePassword },
      });
      login(null);
      navigate("/login");
    } catch (err) {
      setDeleteMsg(err.response?.data?.message || "Could not delete account");
    }
  };

  if (!profileUser) return <div className={styles.loading}>User not found</div>;
  const canChangeRole =
    user?.role === "admin" && profileUser.role !== "admin" && !isOwn;

  const handleRoleChange = async () => {
    if (!roleChoice) return;
    if (
      !window.confirm(
        `Change ${profileUser.name}'s role to ${formatRole(roleChoice)}?`,
      )
    )
      return;
    setRoleMsg("");
    try {
      await axiosInstance.patch(`/auth/users/${userId}/role`, {
        role: roleChoice,
      });
      setProfileUser((prev) => ({ ...prev, role: roleChoice }));
      setRoleChoice("");
      setRoleMsg("Role updated");
    } catch (err) {
      setRoleMsg(err.response?.data?.message || "Could not change role");
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.profileCard}>
        <div className={styles.glow} />
        <div className={styles.avatarRing}>
          <div className={styles.avatarPlaceholder}>
            {profileUser.profilePic ? (
              <img
                src={profileUser.profilePic}
                alt="profile"
                className={styles.avatarImg}
              />
            ) : (
              <span>{profileUser.name?.[0]?.toUpperCase()}</span>
            )}
          </div>
        </div>
        <div className={styles.profileInfo}>
          <h2 className={styles.name}>{profileUser.name}</h2>
          <div className={styles.metaRow}>
            {profileUser.sport && (
              <span className={styles.sportBadge}>{profileUser.sport}</span>
            )}
            <span className={styles.role}>
              {formatRole(profileUser.role)}
              <span className={styles.dot}>•</span>
              NIT Kurukshetra
            </span>
          </div>
          {profileUser.bio && <p className={styles.bio}>{profileUser.bio}</p>}

          {canChangeRole && (
            <div
              style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}
            >
              <select
                value={roleChoice}
                onChange={(e) => setRoleChoice(e.target.value)}
              >
                <option value="">Change role...</option>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {formatRole(r)}
                  </option>
                ))}
              </select>
              <button onClick={handleRoleChange} disabled={!roleChoice}>
                Save role
              </button>
              {roleMsg && <span>{roleMsg}</span>}
            </div>
          )}
          {isOwn && !editing && (
            <button onClick={startEdit}>Edit profile</button>
          )}
          {isOwn && editing && (
            <form
              onSubmit={handleSave}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.5rem",
                marginTop: "0.75rem",
              }}
            >
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Name"
                maxLength={50}
              />
              <select
                value={form.sport}
                onChange={(e) => setForm({ ...form, sport: e.target.value })}
              >
                <option value="">Select Sport</option>
                {SPORTS.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
              <textarea
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                placeholder="Bio"
                maxLength={300}
                rows={3}
              />
              <input
                value={form.profilePic}
                onChange={(e) =>
                  setForm({ ...form, profilePic: e.target.value })
                }
                placeholder="Picture link (https://...)"
              />
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
              </div>
              {editMsg && <p>{editMsg}</p>}
            </form>
          )}
          {canDelete && editing && (
            <div style={{ marginTop: "1rem" }}>
              {!deleting ? (
                <button
                  type="button"
                  className={styles.btnDanger}
                  onClick={() => setDeleting(true)}
                >
                  {" "}
                  Delete account
                </button>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.5rem",
                  }}
                >
                  <p>
                    This permanently deletes your account, diet logs and
                    notifications. Your posts, comments and messages stay and
                    show as Deleted user. Enter your password to confirm.
                  </p>
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Password"
                  />
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className={styles.btnDanger}
                      onClick={handleDeleteAccount}
                    >
                      {" "}
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={() => {
                        setDeleting(false);
                        setDeletePassword("");
                        setDeleteMsg("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                  {deleteMsg && <p>{deleteMsg}</p>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={styles.statStrip}>
        <div className={styles.statItem}>
          <span className={styles.statValue}>
            {profileUser.achievements?.length || 0}
          </span>
          <span className={styles.statLabel}>Achievements</span>
        </div>
        <div className={styles.statDivider} />
        <div className={styles.statItem}>
          <span className={styles.statValue}>{posts.length}</span>
          <span className={styles.statLabel}>Posts</span>
        </div>
        <div className={styles.statDivider} />
        <div className={styles.statItem}>
          <span className={styles.statValue}>
            {profileUser.team?.name || "—"}
          </span>
          <span className={styles.statLabel}>Team</span>
        </div>
        <div className={styles.statDivider} />
        <div className={styles.statItem}>
          <span className={styles.statValue}>
            {new Date(profileUser.createdAt).toLocaleDateString("en-US", {
              month: "short",
              year: "numeric",
            })}
          </span>
          <span className={styles.statLabel}>Member Since</span>
        </div>
      </div>

      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Achievements</h3>
        {profileUser.achievements?.length > 0 ? (
          profileUser.achievements.map((a) => (
            <div key={a._id} className={styles.achievementItem}>
              <span>{a.title}</span>
              <span className={styles.achievementDate}>
                {a.date ? new Date(a.date).toLocaleDateString() : ""}
              </span>
            </div>
          ))
        ) : (
          <p className={styles.emptyState}>No achievements added yet.</p>
        )}
      </div>

      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Recent Posts</h3>
        {posts.length > 0 ? (
          posts.map((post) => (
            <div key={post._id} className={styles.postCard}>
              <p>{post.content}</p>
              <p className={styles.postDate}>
                {new Date(post.createdAt).toLocaleDateString()}
              </p>
            </div>
          ))
        ) : (
          <p className={styles.emptyState}>No posts yet.</p>
        )}
      </div>
    </div>
  );
}

export default PublicProfile;
