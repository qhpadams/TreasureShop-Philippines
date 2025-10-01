// server.js
// TreasureShop Phil. - Simple backend for demo/assignment
// -----------------------------------------------------
// - Uses a JSON file (data.json) as a tiny DB for ease of setup.
// - Provides endpoints used by your frontend: /login, /session, /loans, /logout, /user/:username
// - Uses express-session for session cookies so admin.html's /session check works.
// - WARNING: plaintext passwords in data.json for simplicity. Replace with bcrypt in production.

const express = require("express");
const session = require("express-session");
const bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const DATA_FILE = path.join(__dirname, "data.json");
const PORT = process.env.PORT || 3000;

const app = express();

// Middleware
app.use(bodyParser.json());
app.use(cors()); // if you're testing from another host, adjust as needed

// Static files (your front-end HTML/CSS/JS)
app.use(express.static(path.join(__dirname, 'public')));

// Default route - serve index.html for root URL
   app.get('/', (req, res) => {
       res.sendFile(path.join(__dirname, 'public', 'index.html'));
   });

// Simple session setup
app.use(session({
  secret: "treasureshop-secret-demo", // change this for production
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 } // 1 hour
}));

// Helpers: read/write JSON DB
function readData() {
  const raw = fs.readFileSync(DATA_FILE, "utf8");
  return JSON.parse(raw);
}
function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

// Utility: find user by username (case-sensitive as example)
function findUser(username) {
  const data = readData();
  return data.users.find(u => u.username === username);
}

// -------------------------
// AUTH: Login route
// POST /login
// payload: { username, password }
// response: { success: true, role: 'admin'|'user' } or { success: false, error: '...' }
// -------------------------
app.post("/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.json({ success: false, error: "Username and password are required." });
  }

  const data = readData();
  const user = data.users.find(u => u.username === username);

  if (!user) {
    return res.json({ success: false, error: "Invalid username or password." });
  }

  // === Demo simplicity: plaintext comparison (NOT SAFE in production) ===
  if (user.password !== password) {
    return res.json({ success: false, error: "Invalid username or password." });
  }

  // create session
  req.session.user = {
    id: user.id,
    username: user.username,
    role: user.role,
    name: user.name,
    email: user.email
  };

  return res.json({ success: true, role: user.role });
});

// -------------------------
// SESSION: Check current session (used by admin.js and frontend)
// GET /session
// returns { user: {...} } or { user: null }
// -------------------------
app.get("/session", (req, res) => {
  if (req.session && req.session.user) {
    return res.json({ user: req.session.user });
  } else {
    return res.json({ user: null });
  }
});

// -------------------------
// LOGOUT
// GET /logout
// destroys session
// -------------------------
app.get("/logout", (req, res) => {
  req.session.destroy(err => {
    if (err) console.error("session destroy err:", err);
    res.json({ success: true });
  });
});

// -------------------------
// GET LOANS
// GET /loans
// - If admin: returns all loans
// - If regular user: returns only loans for that user
// -------------------------
app.get("/loans", (req, res) => {
  const data = readData();
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  if (req.session.user.role === "admin") {
    return res.json({ loans: data.loans });
  } else {
    // regular user
    const myLoans = data.loans.filter(l => l.userId === req.session.user.id);
    return res.json({ loans: myLoans });
  }
});

// -------------------------
// CREATE A LOAN (pawn transaction)
// POST /loans
// payload: { item, amount }
// requires authenticated user
// returns created loan
// -------------------------
app.post("/loans", (req, res) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const { item, amount } = req.body || {};
  if (!item || !amount) {
    return res.status(400).json({ error: "item and amount are required" });
  }

  const data = readData();
  const user = data.users.find(u => u.id === req.session.user.id);

  // create loan object
  const loanId = "t" + (Date.now());
  const newLoan = {
    id: loanId,
    userId: user.id,
    user: user.username,
    item,
    amount: Number(amount),
    status: "active",
    date: new Date().toISOString().slice(0, 10)
  };

  data.loans.push(newLoan);

  // also append to user's history (keeps profile.js in sync if you use localStorage update flow)
  user.history = user.history || [];
  user.history.push({
    id: loanId,
    date: newLoan.date,
    item: item,
    amount: Number(amount),
    status: "active"
  });

  writeData(data);

  return res.json({ success: true, loan: newLoan });
});

// -------------------------
// GET USER PROFILE (public for demo) - used to show profile details
// GET /user/:username
// -------------------------
app.get("/user/:username", (req, res) => {
  const username = req.params.username;
  const user = findUser(username);
  if (!user) return res.status(404).json({ error: "User not found" });

  // don't expose password
  const { password, ...safe } = user;
  res.json({ user: safe });
});

// -------------------------
// ADMIN: simple endpoint to update loan status
// POST /loans/:id/status
// payload: { status } — only admin allowed
// -------------------------
app.post("/loans/:id/status", (req, res) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  if (req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Admin only" });
  }

  const loanId = req.params.id;
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: "status is required" });

  const data = readData();
  const loan = data.loans.find(l => l.id === loanId);
  if (!loan) return res.status(404).json({ error: "Loan not found" });

  loan.status = status;

  // update user's history entry too
  const user = data.users.find(u => u.id === loan.userId);
  if (user && user.history) {
    const ent = user.history.find(h => h.id === loanId);
    if (ent) ent.status = status;
  }

  writeData(data);

  res.json({ success: true, loan });
});

// -------------------------
// Fallback - serve index.html for SPA-type navigation (optional)
// -------------------------


// Start server
app.listen(PORT, () => {
  console.log(`TreasureShop backend running on http://localhost:${PORT}`);
});
