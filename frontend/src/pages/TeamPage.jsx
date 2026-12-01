import { useState, useEffect } from "react";
import axiosInstance from "../utils/axios";
import { useAuth } from "../context/AuthContext";
import { useNavigate, useParams } from "react-router-dom";
import { Users, Crown, Trophy, Dumbbell } from "lucide-react";
import styles from "./TeamPage.module.css";
import { formatRole } from "../utils/formatRole";
import NoTeam from "../components/NoTeam";

function TeamPage() {
  const { user: authUser, login } = useAuth();
  const { teamId } = useParams();
  const user = { ...authUser, team: teamId || authUser?.team };
  const navigate = useNavigate();
  const [team, setTeam] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [addMsg, setAddMsg] = useState("");

  useEffect(() => {
    const fetchTeam = async () => {
      try {
        const res = await axiosInstance.get(`/teams/${user.team}`);
        setTeam(res.data.team);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    if (user?.team) fetchTeam();
  }, [user?.team]);
  const handleLeave = async () => {
    if (!window.confirm("Leave this team? Your seat will open up.")) return;
    try {
      await axiosInstance.post(`/teams/${user.team}/leave`);
      const res = await axiosInstance.get("/auth/me");
      login(res.data.user);
      navigate("/teams");
    } catch (err) {
      console.error(err);
    }
  };

  const rank = { member: 0, vice_captain: 1, captain: 2, coach: 3, admin: 4 };
  const canRemove = (member) =>
    member._id !== user._id &&
    (user.role === "admin" || rank[user.role] > rank[member.role]);

  const handleRemove = async (member) => {
    if (!window.confirm(`Remove ${member.name} from the team?`)) return;
    try {
      await axiosInstance.delete(`/teams/${user.team}/remove-member`, {
        data: { userId: member._id },
      });
      const res = await axiosInstance.get(`/teams/${user.team}`);
      setTeam(res.data.team);
    } catch (err) {
      window.alert(err.response?.data?.message || "Could not remove member");
    }
  };

  const canManage = ["captain", "vice_captain", "coach", "admin"].includes(
    user?.role,
  );

  const handleSearch = async (e) => {
    e.preventDefault();
    setAddMsg("");
    try {
      const res = await axiosInstance.get(
        `/teams/${user.team}/candidates?q=${encodeURIComponent(searchText)}`,
      );
      setCandidates(res.data.users);
      if (res.data.users.length === 0) setAddMsg("No teamless users found");
    } catch (err) {
      setCandidates([]);
      setAddMsg(err.response?.data?.message || "Could not search");
    }
  };

  const handleAdd = async (candidate) => {
    try {
      await axiosInstance.post(`/teams/${user.team}/add-member`, {
        userId: candidate._id,
      });
      const res = await axiosInstance.get(`/teams/${user.team}`);
      setTeam(res.data.team);
      setCandidates((prev) => prev.filter((c) => c._id !== candidate._id));
      setAddMsg(`${candidate.name} added`);
    } catch (err) {
      setAddMsg(err.response?.data?.message || "Could not add member");
    }
  };

  if (!user?.team) return <NoTeam message="Join a team to view its page." />;

  if (loading) return <div className={styles.loading}>Loading team...</div>;
  if (!team) return <div className={styles.loading}>No team found!</div>;

  return (
    <div className={styles.container}>
      {/* Team Header */}
      <div className={styles.teamHeader}>
        <div className={styles.teamAvatar}>
          <Dumbbell size={32} />
        </div>
        <div>
          <h2 className={styles.teamName}>{team.name}</h2>
          <p className={styles.teamSport}>{team.sport}</p>
          {team.description && (
            <p className={styles.teamDesc}>{team.description}</p>
          )}
        </div>
        <button
          onClick={handleLeave}
          hidden={user.role === "admin"}
          style={{
            marginLeft: "auto",
            background: "none",
            border: "1px solid #ef4444",
            color: "#ef4444",
            borderRadius: "6px",
            padding: "0.4rem 0.9rem",
            cursor: "pointer",
          }}
        >
          Leave Team
        </button>
      </div>

      {/* Leadership */}
      {(team.captain?.boys || team.captain?.girls || team.coach) && (
        <div className={styles.section}>
          <p className={styles.sectionTitle}>
            <Crown size={16} color="#f59e0b" />
            Leadership
          </p>
          <div className={styles.leadershipRow}>
            {team.captain?.boys && (
              <div
                className={styles.leaderCard}
                onClick={() => navigate(`/profile/${team.captain.boys._id}`)}
              >
                <div className={styles.leaderAvatar}>
                  {team.captain.boys.name?.[0]}
                </div>
                <div>
                  <p className={styles.leaderName}>{team.captain.boys.name}</p>
                  <p className={styles.leaderRole}>Boys Captain</p>
                </div>
              </div>
            )}
            {team.captain?.girls && (
              <div
                className={styles.leaderCard}
                onClick={() => navigate(`/profile/${team.captain.girls._id}`)}
              >
                <div className={styles.leaderAvatar}>
                  {team.captain.girls.name?.[0]}
                </div>
                <div>
                  <p className={styles.leaderName}>{team.captain.girls.name}</p>
                  <p className={styles.leaderRole}>Girls Captain</p>
                </div>
              </div>
            )}
            {team.coach && (
              <div
                className={styles.leaderCard}
                onClick={() => navigate(`/profile/${team.coach._id}`)}
              >
                <div className={`${styles.leaderAvatar} ${styles.coachAvatar}`}>
                  {team.coach.name?.[0]}
                </div>
                <div>
                  <p className={styles.leaderName}>{team.coach.name}</p>
                  <p className={styles.leaderRole}>Coach</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Members */}
      <div className={styles.section}>
        <p className={styles.sectionTitle}>
          <Users size={16} color="#f59e0b" />
          Members ({team.members?.length || 0})
        </p>
        {canManage && (
          <div className={styles.addBox}>
            <form onSubmit={handleSearch} className={styles.searchForm}>
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Add a member: search by name"
                className={styles.searchInput}
              />
              <button type="submit" className={styles.searchBtn}>
                Search
              </button>
            </form>
            {candidates.map((c) => (
              <div key={c._id} className={styles.candidateRow}>
                <span className={styles.candidateName}>
                  {c.name} {c.sport ? `${c.sport}` : ""}
                </span>
                <button className={styles.addBtn} onClick={() => handleAdd(c)}>
                  Add
                </button>
              </div>
            ))}
            {addMsg && <p className={styles.addMsg}>{addMsg}</p>}
          </div>
        )}
        <div className={styles.memberGrid}>
          {team.members?.map((member) => (
            <div
              key={member._id}
              className={styles.memberCard}
              onClick={() => navigate(`/profile/${member._id}`)}
            >
              <div className={styles.memberAvatar}>
                {member.profilePic ? (
                  <img
                    src={member.profilePic}
                    alt=""
                    className={styles.memberAvatarImg}
                  />
                ) : (
                  <span>{member.name?.[0]}</span>
                )}
              </div>
              <div>
                <p className={styles.memberName}>{member.name}</p>
                <p className={styles.memberSport}>{member.sport}</p>
                <p className={styles.memberRole}>{formatRole(member.role)}</p>
              </div>
              {canRemove(member) && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemove(member);
                  }}
                  style={{
                    marginLeft: "auto",
                    background: "none",
                    border: "1px solid #ef4444",
                    color: "#ef4444",
                    borderRadius: "6px",
                    padding: "0.25rem 0.6rem",
                    cursor: "pointer",
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Team Achievements */}
      {team.achievements?.length > 0 && (
        <div className={styles.section}>
          <p className={styles.sectionTitle}>
            <Trophy size={16} color="#f59e0b" />
            Team Achievements
          </p>
          {team.achievements.map((a) => (
            <div key={a._id} className={styles.achievementItem}>
              <span>{a.title}</span>
              <span className={styles.achievementMeta}>
                {a.competition} •{" "}
                {a.date ? new Date(a.date).toLocaleDateString() : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default TeamPage;
