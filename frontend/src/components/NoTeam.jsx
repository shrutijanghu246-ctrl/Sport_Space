import { useNavigate } from "react-router-dom";
import { Users } from "lucide-react";
import styles from "./NoTeam.module.css";
import { useAuth } from "../context/AuthContext";

function NoTeam({ message = "Join a team to see updates from it." }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  return (
    <div className={styles.box}>
      <div className={styles.icon}>
        <Users size={28} />
      </div>
      <p className={styles.title}>
        {user?.role === "admin"
          ? "Open a team to view it"
          : "You haven't joined a team yet"}
      </p>
      <p className={styles.text}>
        {user?.role === "admin"
          ? "Open any team from the Teams page and you can see and manage it."
          : message}
      </p>
      <button onClick={() => navigate("/teams")} className={styles.btn}>
        Browse Teams
      </button>
    </div>
  );
}

export default NoTeam;
