import express from "express";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { getFirestoreUser, upsertFirestoreUser } from "../db/firestore.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev-only-change-me-in-production";
const JWT_EXPIRES_IN = "30d";

function getAllowedGoogleClientIds() {
  return [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_EXTENSION_CLIENT_ID]
    .map((v) => (v || "").trim())
    .filter(Boolean);
}

const oauthClient = new OAuth2Client();

export function signUserToken(user) {
  return jwt.sign(
    {
      sub: String(user.google_sub || user.id),
      email: user.email,
      name: user.name || "",
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function extractBearerToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) {
    return header.slice("Bearer ".length).trim();
  }
  return null;
}

export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: "Autentificare necesară (lipsește token-ul Bearer)." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await getFirestoreUser(String(payload.sub));
    if (!user) {
      return res.status(401).json({ error: "Utilizator inexistent." });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: "Token invalid sau expirat." });
  }
}

export async function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = await getFirestoreUser(String(payload.sub));
  } catch {
    req.user = null;
  }
  return next();
}

async function verifyGoogleIdToken(idToken) {
  const audiences = getAllowedGoogleClientIds();
  const verifyOptions = audiences.length > 0 ? { idToken, audience: audiences } : { idToken };
  const ticket = await oauthClient.verifyIdToken(verifyOptions);
  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new Error("Token Google invalid (lipsesc sub/email).");
  }
  return {
    googleSub: payload.sub,
    email: payload.email,
    name: payload.name || payload.email.split("@")[0],
    avatarUrl: payload.picture || null,
  };
}

async function verifyGoogleAccessToken(accessToken) {
  const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    throw new Error(`Google userinfo a răspuns cu ${resp.status}`);
  }
  const payload = await resp.json();
  if (!payload || !payload.sub || !payload.email) {
    throw new Error("Răspuns Google userinfo invalid.");
  }
  return {
    googleSub: payload.sub,
    email: payload.email,
    name: payload.name || payload.email.split("@")[0],
    avatarUrl: payload.picture || null,
  };
}

export function createAuthRouter() {
  const router = express.Router();

  router.get("/config", (_req, res) => {
    res.json({
      googleClientId: process.env.GOOGLE_CLIENT_ID || null,
    });
  });

  router.post("/google", async (req, res) => {
    const { idToken, accessToken } = req.body || {};
    if (!idToken && !accessToken) {
      return res.status(400).json({ error: "Trimite idToken sau accessToken Google." });
    }

    try {
      const profile = idToken
        ? await verifyGoogleIdToken(idToken)
        : await verifyGoogleAccessToken(accessToken);

      const user = await upsertFirestoreUser(profile);
      const token = signUserToken(user);
      return res.json({ token, user });
    } catch (err) {
      console.error("Google auth error:", err.message);
      return res.status(401).json({ error: "Autentificarea Google a eșuat." });
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
