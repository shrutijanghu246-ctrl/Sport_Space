# SportSpace

A real-time sports community platform for NIT Kurukshetra. Teams get a feed, a team chat, training logs, a diet tracker, exercise lists, achievements and notifications in one place.

## Live

- Frontend: https://sport-space-frontend.onrender.com
- Backend API: https://sport-space.onrender.com

Hosted on the Render free tier, so the first load can take 30 to 60 seconds.

## Features

- **Sign up with email OTP.** Register with name, email, password, sport and gender. A one-time code is emailed to verify the account (sent through Brevo).
- **Roles and titles.** Member, Vice Captain, Captain, Coach and Admin. Leadership titles are never self-picked. An admin assigns them from the profile page.
  - Rules: a captain needs gender saved, one boys captain, one girls captain and one coach per team.
- **Teams.** Browse teams, join or leave a team. Captains, vice captains, coaches and admins can add and remove members.
- **Feed.** Quick posts (visible to everyone) and private Training Logs (drill, duration, what you learned) for your team. Like and comment on posts. Delete your own posts and comments. Leaders and admin can delete others.
- **Team chat.** Real-time chat with Socket.io. Delete a message for me or for everyone.
- **Notifications.** Real-time bell for new team posts. Notifications clear when read.
- **Achievements.** Team achievements (added by captains, vice captains, coaches and admin) and personal achievements (added by each athlete).
- **Public profiles.** Shareable athlete profile with achievements and posts.
- **Diet tracker.** Log meals with calories, protein, carbs and fats. Food name autocomplete from a seeded food database. Captains, vice captains, coaches and admin can view a team member's diet logs.
- **Exercises.** A sport-specific exercise list per team, managed by leaders and admin.
- **Admin.** Can open any team's page, feed, chat and exercises from the Teams page. Can chat in any team, add exercises, add and remove members, delete posts and comments, and assign titles. Admin cannot like, comment or post.

## Tech stack

**Backend:** Node.js, Express 5, MongoDB with Mongoose, Socket.io, JWT with bcryptjs, cookie-parser, CORS, Brevo email API.

**Frontend:** React 19 with Vite, React Router, Axios, Socket.io-client, Framer Motion, Lucide and React Icons, CSS Modules.

## Project structure

```
Sport_Space/
├── backend/
│   ├── config/         # Database connection
│   ├── controllers/    # auth, team, post, message, notification, diet, exercise, food
│   ├── middleware/     # Auth, role checks, id validation
│   ├── models/         # User, Team, Post, Message, Notification, DietLog, Exercise, Food
│   ├── routes/         # API routes
│   ├── utils/          # Email, seed scripts, socket access
│   └── server.js       # Entry point
└── frontend/
    └── src/
        ├── components/ # Navbar, NotificationBell, PostCard, NoTeam
        ├── context/    # Auth and Socket context
        ├── pages/      # Home, Feed, Teams, Chat, Achievements, Diet, Exercises, Profile
        └── utils/      # Axios instance, role names
```

## Local setup

### Backend

```bash
cd backend
npm install
```

Create `backend/.env` with:

```
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_secret
BREVO_API_KEY=your_brevo_api_key
BREVO_SENDER_EMAIL=your_verified_sender_email
PORT=8080
```

Then:

```bash
npm run seed:teams   # optional, creates the default teams
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

The app runs at http://localhost:5173 (already allowed by the backend CORS list).

## Built by

**Shruti Janghu**, Civil Engineering, NIT Kurukshetra. Vice Captain, Girls Athletics Team.

[GitHub](https://github.com/shrutijanghu246-ctrl) | [LinkedIn](https://www.linkedin.com/in/shruti-janghu-930644379)
