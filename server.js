const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 8000);
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const DATA_FILE = path.join(DATA_DIR, "app-data.json");

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

const SENSITIVE_PATTERNS = [
  "죽고",
  "죽고 싶",
  "자해",
  "괴롭힘",
  "폭력",
  "때리고",
  "학대",
  "욕하고",
  "우울",
];

const AVOIDANCE_PATTERNS = [
  "잘 모르겠",
  "모르겠어",
  "그냥",
  "아무거나",
  "못 쓰겠",
  "귀찮",
  "싫어",
];

const authTokens = new Map();

createServer()
  .then((server) => {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`달글 코치 서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
    });
  })
  .catch((error) => {
    console.error("서버를 시작하지 못했습니다.", error);
    process.exit(1);
  });

async function createServer() {
  await ensureDataFile();

  return http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);

      if (requestUrl.pathname.startsWith("/api/")) {
        await handleApiRequest(req, res, requestUrl);
        return;
      }

      await handleStaticRequest(req, res, requestUrl);
    } catch (error) {
      console.error(error);
      sendJson(res, 500, { error: "서버에서 예기치 않은 오류가 발생했습니다." });
    }
  });
}

async function handleApiRequest(req, res, requestUrl) {
  const authContext = getAuthContext(req);

  if (req.method === "GET" && requestUrl.pathname === "/api/bootstrap") {
    const data = await readDataFile();
    sendAppState(res, data, authContext);
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/login") {
    const body = await readJsonBody(req);
    const data = await readDataFile();
    const loginResult = authenticateUser(body, data);

    if (!loginResult) {
      sendJson(res, 401, { error: "로그인 정보를 다시 확인해 주세요." });
      return;
    }

    authTokens.set(loginResult.token, loginResult.auth);
    sendAppState(res, data, loginResult.auth, { token: loginResult.token });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/logout") {
    const token = getBearerToken(req);

    if (token) {
      authTokens.delete(token);
    }

    const data = await readDataFile();
    sendAppState(res, data, null);
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/sessions/start") {
    if (!requireRole(res, authContext, ["student"])) {
      return;
    }

    const body = await readJsonBody(req);
    const data = await readDataFile();
    const assignment = data.assignments.find((item) => item.assignmentId === body.assignmentId);

    if (!assignment) {
      sendJson(res, 404, { error: "선택한 과제를 찾지 못했습니다." });
      return;
    }

    const session = createDraftSession(authContext.studentId, assignment);
    data.sessions.unshift(session);
    await writeDataFile(data);
    sendAppState(res, data, authContext, { createdSessionId: session.sessionId });
    return;
  }

  if (req.method === "PATCH" && /^\/api\/sessions\/[^/]+$/.test(requestUrl.pathname)) {
    if (!requireRole(res, authContext, ["student", "teacher", "admin"])) {
      return;
    }

    const sessionId = requestUrl.pathname.split("/").pop();
    const body = await readJsonBody(req);
    const data = await readDataFile();
    const index = data.sessions.findIndex((item) => item.sessionId === sessionId);

    if (index === -1) {
      sendJson(res, 404, { error: "저장할 세션을 찾지 못했습니다." });
      return;
    }

    const currentSession = data.sessions[index];

    if (authContext.role === "student" && currentSession.studentId !== authContext.studentId) {
      sendJson(res, 403, { error: "본인 세션만 수정할 수 있습니다." });
      return;
    }

    const nextSession = mergeSession(currentSession, body.session || body);
    data.sessions[index] = nextSession;
    await writeDataFile(data);
    sendAppState(res, data, authContext, { updatedSessionId: nextSession.sessionId });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/logs") {
    if (!requireRole(res, authContext, ["student", "teacher", "admin"])) {
      return;
    }

    const body = await readJsonBody(req);
    const data = await readDataFile();
    const session = data.sessions.find((item) => item.sessionId === body.sessionId);

    if (!session) {
      sendJson(res, 404, { error: "로그를 연결할 세션을 찾지 못했습니다." });
      return;
    }

    if (authContext.role === "student" && session.studentId !== authContext.studentId) {
      sendJson(res, 403, { error: "본인 세션 로그만 저장할 수 있습니다." });
      return;
    }

    data.logs.unshift({
      logId: generateId("log"),
      sessionId: body.sessionId,
      stepType: body.stepType || "기타",
      userInput: body.userInput || "",
      aiOutput: body.aiOutput || "",
      timestamp: new Date().toISOString(),
    });

    await writeDataFile(data);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/students") {
    if (!requireRole(res, authContext, ["admin"])) {
      return;
    }

    const body = await readJsonBody(req);
    const code = String(body.nicknameOrCode || "").trim().toUpperCase();
    const grade = String(body.grade || "").trim();
    const academyId = String(body.academyId || "").trim();

    if (!code || !grade || !academyId) {
      sendJson(res, 400, { error: "학생 코드, 학년, 학원 ID를 모두 입력해 주세요." });
      return;
    }

    const data = await readDataFile();

    if (data.students.some((student) => student.nicknameOrCode === code)) {
      sendJson(res, 409, { error: "이미 존재하는 학생 코드입니다." });
      return;
    }

    const student = {
      studentId: generateId("student"),
      academyId,
      grade,
      nicknameOrCode: code,
      createdAt: new Date().toISOString(),
    };

    data.students.unshift(student);
    await writeDataFile(data);
    sendAppState(res, data, authContext, { createdStudentId: student.studentId });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/assignments") {
    if (!requireRole(res, authContext, ["admin"])) {
      return;
    }

    const body = await readJsonBody(req);
    const title = String(body.title || "").trim();
    const type = String(body.type || "").trim();
    const promptText = String(body.promptText || "").trim();

    if (!title || !type || !promptText) {
      sendJson(res, 400, { error: "과제 제목, 유형, 논제를 모두 입력해 주세요." });
      return;
    }

    const data = await readDataFile();
    const assignment = {
      assignmentId: generateId("assignment"),
      title,
      type,
      difficulty: "보통",
      promptText,
      description: "관리자 등록 과제",
    };

    data.assignments.unshift(assignment);
    await writeDataFile(data);
    sendAppState(res, data, authContext, { createdAssignmentId: assignment.assignmentId });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/admin/reset-demo-data") {
    if (!requireRole(res, authContext, ["admin"])) {
      return;
    }

    const data = createSeedData();
    await writeDataFile(data);
    sendAppState(res, data, authContext);
    return;
  }

  sendJson(res, 404, { error: "지원하지 않는 API 경로입니다." });
}

async function handleStaticRequest(req, res, requestUrl) {
  if (!["GET", "HEAD"].includes(req.method)) {
    sendJson(res, 405, { error: "허용되지 않은 요청 방식입니다." });
    return;
  }

  let pathname = decodeURIComponent(requestUrl.pathname);
  if (pathname === "/") {
    pathname = "/index.html";
  }

  const candidatePath = path.resolve(ROOT_DIR, `.${pathname}`);

  if (!candidatePath.startsWith(ROOT_DIR) || candidatePath.startsWith(DATA_DIR)) {
    sendJson(res, 403, { error: "접근이 허용되지 않은 파일입니다." });
    return;
  }

  let filePath = candidatePath;

  try {
    const stats = await fs.stat(filePath);
    if (stats.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
  } catch (error) {
    sendJson(res, 404, { error: "파일을 찾지 못했습니다." });
    return;
  }

  try {
    const extension = path.extname(filePath).toLowerCase();
    const mimeType = MIME_TYPES[extension] || "application/octet-stream";
    const content = await fs.readFile(filePath);

    res.writeHead(200, {
      "Content-Type": mimeType,
      "Content-Length": content.length,
    });

    if (req.method === "GET") {
      res.end(content);
      return;
    }

    res.end();
  } catch (error) {
    sendJson(res, 404, { error: "파일을 읽지 못했습니다." });
  }
}

function authenticateUser(body, data) {
  const role = String(body.role || "").trim();

  if (role === "student") {
    const code = String(body.code || "").trim().toUpperCase();
    const student = data.students.find((item) => item.nicknameOrCode === code);

    if (!student) {
      return null;
    }

    return {
      token: crypto.randomUUID(),
      auth: {
        role: "student",
        studentId: student.studentId,
      },
    };
  }

  const loginId = String(body.loginId || "").trim().toUpperCase();
  const password = String(body.password || "");
  const user = data.users.find(
    (item) => item.role === role && item.loginId.toUpperCase() === loginId && item.password === password,
  );

  if (!user) {
    return null;
  }

  return {
    token: crypto.randomUUID(),
    auth: {
      role: user.role,
      userId: user.userId,
    },
  };
}

function sendAppState(res, data, authContext, extra = {}) {
  sendJson(res, 200, {
    ...extra,
    auth: buildAuthPayload(authContext, data),
    data: buildVisibleData(data, authContext),
    demoAccounts: buildDemoAccounts(data),
  });
}

function buildAuthPayload(authContext, data) {
  if (!authContext) {
    return null;
  }

  if (authContext.role === "student") {
    const student = data.students.find((item) => item.studentId === authContext.studentId);

    if (!student) {
      return null;
    }

    return {
      role: "student",
      studentId: student.studentId,
      displayName: student.nicknameOrCode,
      academyId: student.academyId,
      grade: student.grade,
    };
  }

  const user = data.users.find((item) => item.userId === authContext.userId);

  if (!user) {
    return null;
  }

  return {
    role: user.role,
    userId: user.userId,
    loginId: user.loginId,
    displayName: user.displayName,
  };
}

function buildVisibleData(data, authContext) {
  if (!authContext) {
    return {
      students: [],
      assignments: data.assignments,
      sessions: [],
      logs: [],
    };
  }

  if (authContext.role === "student") {
    const sessions = data.sessions.filter((session) => session.studentId === authContext.studentId);
    const sessionIds = new Set(sessions.map((session) => session.sessionId));

    return {
      students: data.students.filter((student) => student.studentId === authContext.studentId),
      assignments: data.assignments,
      sessions,
      logs: data.logs.filter((log) => sessionIds.has(log.sessionId)),
    };
  }

  return {
    students: data.students,
    assignments: data.assignments,
    sessions: data.sessions,
    logs: data.logs,
  };
}

function buildDemoAccounts(data) {
  return {
    students: data.students.slice(0, 3).map((student) => ({
      role: "student",
      code: student.nicknameOrCode,
      label: `${student.grade} · ${student.nicknameOrCode}`,
    })),
    staff: data.users.map((user) => ({
      role: user.role,
      loginId: user.loginId,
      password: user.password,
      label: `${user.displayName} (${user.role === "teacher" ? "강사" : "관리자"})`,
    })),
  };
}

function createDraftSession(studentId, assignment) {
  const understanding = buildUnderstanding(assignment);

  return {
    sessionId: generateId("session"),
    studentId,
    assignmentId: assignment.assignmentId,
    startedAt: new Date().toISOString(),
    endedAt: null,
    status: "draft",
    currentStep: "understanding",
    understanding: {
      ...understanding,
      selfCheck: "이해함",
    },
    ideas: {
      selectedPerspectiveIds: [],
      note: "",
      refreshCount: 0,
    },
    structure: {
      claimText: "",
      reasonText: "",
      exampleText: "",
      missingFlags: analyzeStructure({
        claimText: "",
        reasonText: "",
        exampleText: "",
      }),
    },
    draft: {
      templateId: assignment.type === "비교형" ? "compare" : "balanced",
      text: "",
      revisionCount: 0,
      completionTime: 0,
    },
    safetyAlerts: [],
    report: null,
  };
}

function mergeSession(currentSession, patch) {
  return {
    ...currentSession,
    ...patch,
    understanding: patch.understanding || currentSession.understanding,
    ideas: patch.ideas || currentSession.ideas,
    structure: patch.structure || currentSession.structure,
    draft: patch.draft || currentSession.draft,
    report: patch.report === undefined ? currentSession.report : patch.report,
    safetyAlerts:
      patch.safetyAlerts === undefined ? currentSession.safetyAlerts : patch.safetyAlerts,
  };
}

function getAuthContext(req) {
  const token = getBearerToken(req);
  if (!token) {
    return null;
  }

  return authTokens.get(token) || null;
}

function getBearerToken(req) {
  const authHeader = req.headers.authorization || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
}

function requireRole(res, authContext, roles) {
  if (!authContext) {
    sendJson(res, 401, { error: "로그인이 필요합니다." });
    return false;
  }

  if (!roles.includes(authContext.role)) {
    sendJson(res, 403, { error: "이 역할에서는 접근할 수 없습니다." });
    return false;
  }

  return true;
}

async function ensureDataFile() {
  try {
    await fs.access(DATA_FILE);
  } catch (error) {
    await writeDataFile(createSeedData());
  }
}

async function readDataFile() {
  await ensureDataFile();
  const raw = await fs.readFile(DATA_FILE, "utf8");
  return JSON.parse(raw);
}

async function writeDataFile(data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

async function readJsonBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }

  return JSON.parse(raw);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function createSeedData() {
  const students = [
    {
      studentId: "student-1",
      academyId: "moonlight-academy",
      grade: "초5",
      nicknameOrCode: "SUNNY-12",
      createdAt: "2026-03-11T09:12:00+09:00",
    },
    {
      studentId: "student-2",
      academyId: "moonlight-academy",
      grade: "초6",
      nicknameOrCode: "BORA-07",
      createdAt: "2026-03-12T10:42:00+09:00",
    },
    {
      studentId: "student-3",
      academyId: "river-academy",
      grade: "초5",
      nicknameOrCode: "MINT-03",
      createdAt: "2026-03-13T14:22:00+09:00",
    },
  ];

  const users = [
    {
      userId: "teacher-1",
      role: "teacher",
      loginId: "TEACHER-01",
      password: "teacher1234",
      displayName: "다정 강사",
    },
    {
      userId: "admin-1",
      role: "admin",
      loginId: "ADMIN-01",
      password: "admin1234",
      displayName: "운영 관리자",
    },
  ];

  const assignments = [
    {
      assignmentId: "assignment-1",
      title: "휴대폰 사용 시간, 정해야 할까?",
      type: "의견형",
      difficulty: "보통",
      promptText:
        "초등학생의 휴대폰 사용 시간을 정해야 하는지에 대해 자신의 의견을 쓰고, 그 이유와 예시를 함께 설명해 보세요.",
      description: "찬반 의견을 또렷하게 정리하는 연습",
    },
    {
      assignmentId: "assignment-2",
      title: "학교 텃밭이 주는 좋은 점",
      type: "설명형",
      difficulty: "쉬움",
      promptText:
        "학교 텃밭 활동이 학생들에게 어떤 도움을 주는지 설명하고, 생활 속 예를 한 가지 덧붙여 보세요.",
      description: "설명문 구조와 근거 연결을 다지는 과제",
    },
    {
      assignmentId: "assignment-3",
      title: "종이책과 전자책 비교하기",
      type: "비교형",
      difficulty: "보통",
      promptText:
        "종이책과 전자책의 공통점과 차이점을 비교하고, 너라면 어떤 책을 더 선택할지 이유를 밝혀 보세요.",
      description: "비교 구조와 선택 이유를 함께 쓰는 과제",
    },
  ];

  const sessions = [];

  sessions.push(
    buildCompletedSeedSession({
      studentId: "student-1",
      assignment: assignments[0],
      understandingCheck: "이해함",
      ideaNote:
        "학생 입장에서는 게임과 숙제를 모두 챙기려면 시간이 필요하고, 가족 입장에서는 수면 시간도 중요하다고 생각했다.",
      structure: {
        claimText: "초등학생의 휴대폰 사용 시간은 어느 정도 정해 두는 것이 좋다.",
        reasonText:
          "시간이 정해져 있으면 숙제와 휴식을 더 균형 있게 할 수 있고, 너무 오래 사용해 눈이 피로해지는 일도 줄일 수 있다.",
        exampleText:
          "예를 들어 평일에는 하루 한 시간으로 정해 두면 숙제를 먼저 하고 남은 시간에 영상이나 게임을 즐길 수 있어서 생활 리듬이 무너지지 않는다.",
      },
      templateId: "claim",
      draftText:
        "나는 초등학생의 휴대폰 사용 시간을 어느 정도 정해 두는 것이 좋다고 생각한다. 먼저 시간이 정해져 있으면 숙제와 놀이를 균형 있게 할 수 있다. 또한 눈 건강과 수면 시간도 지킬 수 있다. 예를 들어 평일에 한 시간만 사용하기로 약속하면 숙제를 먼저 하고 남은 시간에 즐길 수 있어서 생활이 더 안정된다. 그래서 휴대폰은 자유롭게 쓰기보다 규칙을 정해 사용하는 편이 좋다.",
      revisionCount: 2,
      startedAt: "2026-03-15T15:10:00+09:00",
      endedAt: "2026-03-15T15:24:00+09:00",
    }),
  );

  sessions.push(
    buildCompletedSeedSession({
      studentId: "student-2",
      assignment: assignments[2],
      understandingCheck: "헷갈림",
      ideaNote:
        "전자책은 가볍고 종이책은 눈이 편하다. 그런데 어떤 쪽이 더 좋은지 정리할 때 이유를 길게 쓰는 것이 조금 어려웠다.",
      structure: {
        claimText: "나는 종이책을 더 선택하고 싶다.",
        reasonText: "종이책은 눈이 편하고 읽은 부분을 손으로 넘기며 기억하기 쉽다.",
        exampleText: "",
      },
      templateId: "compare",
      draftText:
        "종이책과 전자책은 모두 글을 읽는 데 도움을 준다. 하지만 전자책은 가볍고 검색이 쉬운 반면, 종이책은 눈이 편하고 집중하기 쉽다. 나는 종이책을 더 선택하고 싶다. 읽은 부분을 손으로 넘기며 기억하기 쉬워서 공부할 때 도움이 되기 때문이다.",
      revisionCount: 1,
      startedAt: "2026-03-16T16:02:00+09:00",
      endedAt: "2026-03-16T16:17:00+09:00",
    }),
  );

  return {
    students,
    users,
    assignments,
    sessions,
    logs: [],
  };
}

function buildCompletedSeedSession({
  studentId,
  assignment,
  understandingCheck,
  ideaNote,
  structure,
  templateId,
  draftText,
  revisionCount,
  startedAt,
  endedAt,
}) {
  const understanding = buildUnderstanding(assignment);
  const session = {
    sessionId: generateId("session"),
    studentId,
    assignmentId: assignment.assignmentId,
    startedAt,
    endedAt,
    status: "completed",
    currentStep: "result",
    understanding: {
      ...understanding,
      selfCheck: understandingCheck,
    },
    ideas: {
      selectedPerspectiveIds: [0],
      note: ideaNote,
      refreshCount: 0,
    },
    structure: {
      claimText: structure.claimText,
      reasonText: structure.reasonText,
      exampleText: structure.exampleText,
      missingFlags: analyzeStructure(structure),
    },
    draft: {
      templateId,
      text: draftText,
      revisionCount,
      completionTime: diffMinutes(startedAt, endedAt),
    },
    safetyAlerts: detectSensitiveSignals(
      `${ideaNote} ${structure.claimText} ${structure.reasonText} ${structure.exampleText} ${draftText}`,
    ),
  };

  session.report = generateReport(session);
  return session;
}

function buildUnderstanding(assignment) {
  const type = classifyPrompt(assignment.promptText);
  const requirements = buildRequirements(assignment.promptText, type);

  return {
    type,
    restatement: buildRestatement(type, assignment.title),
    requirements,
    selfCheck: "이해함",
  };
}

function classifyPrompt(promptText) {
  if (/비교|공통점|차이점/.test(promptText)) {
    return "비교형";
  }

  if (/어떻게 생각|의견|정해야|선택할지/.test(promptText)) {
    return "의견형";
  }

  if (/설명|소개/.test(promptText)) {
    return "설명형";
  }

  return "의견형";
}

function buildRequirements(promptText, type) {
  if (type === "비교형") {
    return [
      "두 대상의 공통점과 차이점을 모두 말하기",
      "내가 더 끌리는 쪽을 정하고 이유를 붙이기",
      "예시나 경험으로 선택 이유를 구체화하기",
    ];
  }

  if (type === "설명형") {
    return [
      "주제가 주는 도움이나 특징을 쉬운 말로 설명하기",
      "왜 그런지 이유를 한두 가지 덧붙이기",
      "생활 속 예를 하나 넣어 이해를 돕기",
    ];
  }

  return [
    "내 의견이 무엇인지 먼저 분명하게 말하기",
    "그 생각을 뒷받침하는 이유를 적기",
    "생활 속 예시나 경험으로 설득력을 더하기",
  ];
}

function buildRestatement(type, title) {
  if (type === "비교형") {
    return `${title}라는 과제에서는 두 대상을 나란히 비교하고, 내가 더 선택하고 싶은 쪽과 이유를 함께 쓰면 돼.`;
  }

  if (type === "설명형") {
    return `${title}라는 주제를 쉬운 말로 설명하고, 왜 그런지 이유와 생활 속 예를 붙이면 돼.`;
  }

  return `${title}라는 질문에 대해 내 생각을 분명히 정하고, 이유와 예시를 붙여 설득력 있게 쓰면 돼.`;
}

function analyzeStructure(structure) {
  const flags = [];

  if (!structure.claimText || structure.claimText.trim().length < 14) {
    flags.push("주장이 짧거나 모호해 보여요. 한 문장으로 또렷하게 적어 보세요.");
  }

  if (!structure.reasonText || structure.reasonText.trim().length < 28) {
    flags.push("근거가 짧아요. 왜 그런지 이유를 한 걸음 더 구체적으로 써 보세요.");
  }

  if (!structure.exampleText || structure.exampleText.trim().length < 28) {
    flags.push("사례가 부족해요. 내 경험이나 주변 예시를 한 가지 더 넣어 보세요.");
  }

  return flags;
}

function detectSensitiveSignals(text) {
  const normalized = String(text || "").toLowerCase();
  const hits = SENSITIVE_PATTERNS.filter((pattern) => normalized.includes(pattern));

  if (!hits.length) {
    return [];
  }

  return hits.map((hit) => `민감 표현 "${hit}" 감지: 교육 지원용 안전 응답과 관리자 확인 플로우가 필요합니다.`);
}

function generateReport(session) {
  const understandingScore = session.understanding.selfCheck === "이해함" ? 4 : 2;
  const claimScore = scoreByLength(session.structure.claimText, [14, 24, 36, 54]);
  const reasonScore = scoreByLength(session.structure.reasonText, [20, 40, 70, 110]);
  const exampleScore = scoreByLength(session.structure.exampleText, [18, 38, 70, 110]);
  const paragraphScore = scoreByLength(session.draft.text, [90, 150, 220, 320]);
  const confidenceFlag = hasAvoidanceSignal(`${session.ideas.note} ${session.draft.text}`);
  const bottleneck = classifyBottleneck({
    understandingScore,
    claimScore,
    reasonScore,
    exampleScore,
    paragraphScore,
    confidenceFlag,
  });

  const strengths = [];
  const weaknesses = [];

  if (understandingScore >= 4) {
    strengths.push("질문 의도를 안정적으로 파악함");
  } else {
    weaknesses.push("질문 이해 단계에서 추가 재진술이 필요함");
  }

  if (claimScore >= 4) {
    strengths.push("주장 문장을 비교적 또렷하게 세움");
  } else {
    weaknesses.push("주장이 짧거나 방향이 흔들림");
  }

  if (reasonScore >= 4) {
    strengths.push("근거를 구체적으로 이어 나감");
  } else {
    weaknesses.push("근거가 추상적이거나 짧음");
  }

  if (exampleScore >= 4) {
    strengths.push("사례를 활용해 내용을 살림");
  } else {
    weaknesses.push("사례 연결이 약하거나 비어 있음");
  }

  if (paragraphScore >= 4) {
    strengths.push("문단 흐름이 비교적 자연스러움");
  } else {
    weaknesses.push("문장 전환이 짧거나 마무리가 약함");
  }

  if (confidenceFlag) {
    weaknesses.push("회피 표현이 보여 자신감 코칭이 필요함");
  }

  const teacherPoints = buildTeacherPoints(bottleneck);
  const nextTasks = buildNextTasks(bottleneck);
  const summary = buildSummary({
    understandingScore,
    claimScore,
    reasonScore,
    exampleScore,
    paragraphScore,
    bottleneck,
    confidenceFlag,
  });

  return {
    understandingScore,
    claimScore,
    reasonScore,
    exampleScore,
    paragraphScore,
    understandingLabel: scoreLabel(understandingScore),
    paragraphLabel: scoreLabel(paragraphScore),
    confidenceFlag,
    bottleneck,
    teacherPoints,
    nextTasks,
    strengths: strengths.length ? strengths : ["기본 문단 작성 시도는 안정적으로 수행함"],
    weaknesses: weaknesses.length ? weaknesses : ["뚜렷한 약점은 적지만 세부 표현 다듬기가 더 필요함"],
    summary,
    parentSummary: buildParentSummary(bottleneck, strengths, weaknesses),
  };
}

function buildTeacherPoints(bottleneck) {
  if (bottleneck.startsWith("A형")) {
    return [
      "질문을 쉬운 말로 다시 바꿔 보는 활동을 1회 더 진행하기",
      "과제 핵심 요구를 체크리스트로 먼저 표시하게 하기",
      "질문 유형별 예시 문장을 보여 준 뒤 따라 말하게 하기",
    ];
  }

  if (bottleneck.startsWith("B형")) {
    return [
      "왜?, 예시는?, 반대 입장은? 질문을 2개 더 제시하기",
      "학생 경험을 떠올릴 수 있도록 생활 장면 카드를 활용하기",
      "아이디어를 말로 먼저 정리한 뒤 짧게 적게 하기",
    ];
  }

  if (bottleneck.startsWith("C형")) {
    return [
      "주장-근거-사례 칸을 채운 뒤 문단으로 옮기게 하기",
      "근거 문장을 한 번 더 구체화하도록 추가 질문 던지기",
      "사례 칸에는 반드시 경험 또는 관찰 예시를 넣게 안내하기",
    ];
  }

  if (bottleneck.startsWith("D형")) {
    return [
      "문장 시작 예시 3개 중 하나를 선택해 첫 문장을 쓰게 하기",
      "연결어 카드로 문장 전환 연습을 별도 5분 진행하기",
      "초안 자동 채우기 후 학생이 일부를 고치는 방식으로 진입 장벽 낮추기",
    ];
  }

  return [
    "회피 표현이 나올 때는 정답 찾기보다 생각 말하기를 먼저 칭찬하기",
    "성공 경험이 쉬운 소문단부터 쓰게 하여 자신감을 높이기",
    "학생이 말한 문장을 강사가 받아 적어 시작 문장으로 연결하기",
  ];
}

function buildNextTasks(bottleneck) {
  if (bottleneck.startsWith("A형")) {
    return [
      "논제를 내 말로 한 줄로 바꿔 보기",
      "무엇을 써야 하는지 체크박스로 다시 확인하기",
      "비슷한 과제 예시를 한 편 읽어 보기",
    ];
  }

  if (bottleneck.startsWith("B형")) {
    return [
      "관점 카드 세 장 중 두 장을 골라 이유 적기",
      "반대 입장을 한 문장으로 떠올려 보기",
      "생활 속 경험 한 장면을 먼저 메모하기",
    ];
  }

  if (bottleneck.startsWith("C형")) {
    return [
      "주장 문장을 더 짧고 또렷하게 바꾸기",
      "근거를 '왜냐하면'으로 시작해 다시 적기",
      "사례에 시간, 장소, 상황을 한 가지 넣기",
    ];
  }

  if (bottleneck.startsWith("D형")) {
    return [
      "문장 시작 예시를 골라 첫 문장 바꾸기",
      "연결어 두 개를 써서 이유와 예시를 이어 보기",
      "마지막 정리 문장을 한 줄 더 붙이기",
    ];
  }

  return [
    "좋았던 문장을 한 개 표시해 자신감 포인트 찾기",
    "회피 표현 대신 구체적 느낌을 쓰는 연습하기",
    "짧은 성공 경험 문단을 한 번 더 작성하기",
  ];
}

function buildSummary({
  understandingScore,
  claimScore,
  reasonScore,
  exampleScore,
  paragraphScore,
  bottleneck,
  confidenceFlag,
}) {
  const summaryBits = [];

  summaryBits.push(
    understandingScore >= 4
      ? "질문 이해는 비교적 안정적입니다."
      : "질문 이해 단계에서 재확인이 필요합니다.",
  );

  summaryBits.push(
    claimScore >= 4
      ? "주장 문장은 또렷한 편입니다."
      : "주장을 더 선명하게 세울 필요가 있습니다.",
  );

  summaryBits.push(
    reasonScore >= 4
      ? "근거가 비교적 잘 이어집니다."
      : "근거를 조금 더 구체화하면 좋아집니다.",
  );

  summaryBits.push(
    exampleScore >= 4
      ? "사례 연결도 자연스러운 편입니다."
      : "사례를 보강하면 설득력이 더 높아집니다.",
  );

  summaryBits.push(
    paragraphScore >= 4
      ? `전체 문단 완성도는 안정적이며 현재 주요 병목은 ${bottleneck}입니다.`
      : `문장 전환과 마무리를 더 다듬어야 하며 현재 주요 병목은 ${bottleneck}입니다.`,
  );

  if (confidenceFlag) {
    summaryBits.push("회피 표현이 관찰되어 정서적 지지와 칭찬 기반 코칭이 함께 필요합니다.");
  }

  return summaryBits.join(" ");
}

function buildParentSummary(bottleneck, strengths, weaknesses) {
  return `학생은 ${strengths[0] || "기본 글쓰기 흐름"}은 보이고 있으나, ${
    weaknesses[0] || "세부 표현"
  }에서 보완이 필요합니다. 다음 수업에서는 ${bottleneck}에 맞춘 구조화 질문을 추가로 진행하는 것이 좋습니다.`;
}

function classifyBottleneck(scores) {
  if (scores.understandingScore <= 2) {
    return "A형 질문 이해 미흡";
  }

  if (scores.claimScore <= 2 && scores.reasonScore <= 2) {
    return "B형 아이디어 부족/사고 확장 미흡";
  }

  if (scores.reasonScore <= 3 || scores.exampleScore <= 2) {
    return "C형 구조화 미흡";
  }

  if (scores.paragraphScore <= 3) {
    return "D형 문장 시작/전환 어려움";
  }

  if (scores.confidenceFlag) {
    return "E형 과도한 회피/자신감 저하 표현";
  }

  return "안정형 기본 흐름 확보";
}

function scoreByLength(text, thresholds) {
  const length = String(text || "").trim().length;

  if (length >= thresholds[3]) {
    return 5;
  }
  if (length >= thresholds[2]) {
    return 4;
  }
  if (length >= thresholds[1]) {
    return 3;
  }
  if (length >= thresholds[0]) {
    return 2;
  }
  return 1;
}

function scoreLabel(score) {
  if (score >= 5) {
    return "매우 안정적";
  }
  if (score >= 4) {
    return "안정적";
  }
  if (score >= 3) {
    return "보통";
  }
  if (score >= 2) {
    return "보완 필요";
  }
  return "집중 지원 필요";
}

function hasAvoidanceSignal(text) {
  const normalized = String(text || "").toLowerCase();
  return AVOIDANCE_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function diffMinutes(startedAt, endedAt) {
  const diff = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  return Math.max(1, Math.round(diff / 60000));
}

function generateId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`;
}
