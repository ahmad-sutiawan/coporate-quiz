#!/usr/bin/env node
/**
 * BPS QUIZ — 2,000-Participant Concurrent HTTP Load Test (with Admin Auth & Validator Code Gate)
 * Usage:
 *   1. Start server: npm run build && npm run start
 *   2. Run test:     node scripts/load-test.mjs --url http://localhost:3000 --players 2000
 */

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const BASE_URL = getArg("--url", "http://localhost:3000");
const PLAYERS = Number(getArg("--players", "2000"));
const CONCURRENCY = Number(getArg("--concurrency", "100"));
const ADMIN_USER = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASS = process.env.ADMIN_PASSWORD || "BPSQuiz2026!";

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: concurrency }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  console.log(`\n🚀 BPS QUIZ Load Test — Target: ${BASE_URL} | Players: ${PLAYERS} | Concurrency: ${CONCURRENCY}\n`);

  // 0. Login as Admin to get HttpOnly session cookie
  const loginRes = await fetch(`${BASE_URL}/api/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
  });
  if (!loginRes.ok) {
    console.error("Admin login failed:", await loginRes.text());
    process.exit(1);
  }
  const setCookie = loginRes.headers.get("set-cookie");
  const adminCookie = setCookie ? setCookie.split(";")[0] : "";
  console.log(`🔐 Admin authenticated (${ADMIN_USER})`);

  // 1. Create Room as Admin
  const createRes = await fetch(`${BASE_URL}/api/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: adminCookie,
    },
    body: JSON.stringify({
      quiz: {
        version: "1.0",
        title: "BPS QUIZ 2000-Player Stress Test",
        organization: "BPS QUIZ",
        settings: {
          mode: "LIVE",
          theme: "OBSIDIAN_GOLD",
          accessPolicy: "OPEN",
          requireUnit: true,
          shuffleQuestions: false,
          shuffleOptions: false,
          showScoreImmediately: true,
          whitelist: [],
        },
        questions: [
          {
            id: "lt1",
            type: "MULTIPLE_CHOICE",
            prompt: "Hari Statistik Nasional diperingati setiap tanggal?",
            options: [
              { id: "A", text: "17 Agustus" },
              { id: "B", text: "26 September" },
              { id: "C", text: "20 Oktober" },
              { id: "D", text: "10 November" },
            ],
            correctOptionIds: ["B"],
            timeLimitSec: 60,
            points: 1000,
          },
        ],
      },
    }),
  });

  if (!createRes.ok) {
    console.error("Failed to create room:", await createRes.text());
    process.exit(1);
  }

  const { pin, hostToken, accessCode, accessGrantKey, adapter } = await createRes.json();
  console.log(`✅ Room created: PIN=${pin} | Validator=${accessCode} (adapter=${adapter})`);

  // Verify unauthorized visitor WITHOUT validator key gets 403
  const unauthStateRes = await fetch(`${BASE_URL}/api/rooms/${pin}/state`);
  if (unauthStateRes.status !== 403) {
    console.error(`Expected 403 without validator key, got ${unauthStateRes.status}`);
    process.exit(1);
  }
  console.log("🛡️  Security Check: Unauthorized /state without Validator Key blocked (403)");

  // Verify /verify-code endpoint returns matching accessGrantKey
  const verifyRes = await fetch(`${BASE_URL}/api/rooms/${pin}/verify-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessCode }),
  });
  if (!verifyRes.ok) {
    console.error("Validator verification failed:", await verifyRes.text());
    process.exit(1);
  }

  // 2. Join PLAYERS concurrently (with verified accessGrantKey)
  const tJoin0 = performance.now();
  const joinLatencies = [];
  let joinErrors = 0;
  const indices = Array.from({ length: PLAYERS }, (_, i) => i);

  const tokens = await runPool(indices, CONCURRENCY, async (i) => {
    const t0 = performance.now();
    try {
      const res = await fetch(`${BASE_URL}/api/rooms/${pin}/join`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `10.0.${Math.floor(i / 250)}.${(i % 250) + 1}`,
        },
        body: JSON.stringify({
          name: `Peserta ${i + 1}`,
          email: `peserta${i + 1}@bps.go.id`,
          unit: `BPS Provinsi ${(i % 38) + 1}`,
          accessGrantKey,
        }),
      });
      joinLatencies.push(performance.now() - t0);
      if (!res.ok) {
        joinErrors++;
        return null;
      }
      const data = await res.json();
      return data.playerToken;
    } catch {
      joinErrors++;
      return null;
    }
  });
  const tJoinTotal = performance.now() - tJoin0;
  joinLatencies.sort((a, b) => a - b);
  console.log(
    `👥 Join ${PLAYERS} players: ${Math.round(tJoinTotal)}ms total | errors=${joinErrors} | p50=${Math.round(
      percentile(joinLatencies, 50)
    )}ms | p95=${Math.round(percentile(joinLatencies, 95))}ms`
  );

  // 3. Host Starts Quiz
  const startRes = await fetch(`${BASE_URL}/api/rooms/${pin}/host`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hostToken}`,
    },
    body: JSON.stringify({ action: "START_QUIZ" }),
  });
  if (!startRes.ok) {
    console.error("Failed to start quiz:", await startRes.text());
    process.exit(1);
  }
  console.log("▶️  Quiz started by Host");

  // 4. All players submit answers concurrently
  const tAns0 = performance.now();
  const ansLatencies = [];
  let ansErrors = 0;
  const validTokens = tokens.filter(Boolean);
  const opts = ["A", "B", "C", "D"];

  await runPool(validTokens, CONCURRENCY, async (tok, i) => {
    const t0 = performance.now();
    try {
      const res = await fetch(`${BASE_URL}/api/rooms/${pin}/answer`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({
          questionIndex: 0,
          selectedOptionIds: [opts[i % 4]],
        }),
      });
      ansLatencies.push(performance.now() - t0);
      if (!res.ok) ansErrors++;
    } catch {
      ansErrors++;
    }
  });
  const tAnsTotal = performance.now() - tAns0;
  ansLatencies.sort((a, b) => a - b);
  console.log(
    `⚡ Submit ${validTokens.length} answers: ${Math.round(tAnsTotal)}ms total | errors=${ansErrors} | p50=${Math.round(
      percentile(ansLatencies, 50)
    )}ms | p95=${Math.round(percentile(ansLatencies, 95))}ms`
  );

  // 5. Verify final reveal counts
  await fetch(`${BASE_URL}/api/rooms/${pin}/host`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hostToken}`,
    },
    body: JSON.stringify({ action: "NEXT_PHASE" }),
  });
  const stateRes = await fetch(`${BASE_URL}/api/rooms/${pin}/state?k=${encodeURIComponent(accessGrantKey)}`);
  const finalState = await stateRes.json();
  console.log(
    `\n🏆 Verification: playerCount=${finalState.playerCount}, totalAnswered=${finalState.reveal?.totalAnswered}, correctCount=${finalState.reveal?.correctCount}\n`
  );

  if (joinErrors > 0 || ansErrors > 0 || finalState.reveal?.totalAnswered !== PLAYERS) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
