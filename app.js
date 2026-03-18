const API_BASE = "/api";
const AUTH_TOKEN_KEY = "sel-essay-auth-token";

const STEP_CONFIG = [
  { id: "understanding", label: "질문 이해" },
  { id: "ideas", label: "사고 확장" },
  { id: "structure", label: "구조화" },
  { id: "draft", label: "초안 작성" },
  { id: "result", label: "결과 확인" },
];

const TEMPLATE_OPTIONS = [
  {
    id: "balanced",
    name: "도입-이유-예시-정리",
    description: "생각을 차분하게 이어 붙이기 좋은 기본형",
  },
  {
    id: "claim",
    name: "주장형 한 문단",
    description: "내 의견을 또렷하게 말할 때 잘 맞는 형식",
  },
  {
    id: "compare",
    name: "비교형 정리",
    description: "둘을 나란히 비교하며 차이를 설명할 때 유용",
  },
];

const STARTER_LIBRARY = {
  balanced: [
    "나는 이 질문을 읽고 먼저",
    "내 생각에는",
    "이유를 하나씩 떠올려 보면",
  ],
  claim: [
    "나는 분명히 이렇게 생각한다.",
    "가장 먼저 말하고 싶은 점은",
    "내 주장을 뒷받침하는 이유는",
  ],
  compare: [
    "두 가지를 나란히 보면",
    "먼저 공통점을 살펴보면",
    "차이점을 생각해 보면",
  ],
};

const CONNECTOR_LIBRARY = [
  "먼저",
  "또한",
  "예를 들어",
  "그래서",
  "반면에",
  "마지막으로",
];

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

const state = {
  data: createEmptyData(),
  auth: null,
  role: "student",
  selectedAssignmentId: null,
  studentCodeInput: "SUNNY-12",
  loginIdInput: "TEACHER-01",
  passwordInput: "teacher1234",
  activeStudentId: null,
  activeSessionId: null,
  teacherStudentId: null,
  teacherSessionId: null,
  ideaVariant: 0,
  isLoading: true,
  isSubmitting: false,
  serverError: "",
  demoAccounts: {
    students: [],
    staff: [],
  },
};

initialize();

async function initialize() {
  attachEvents();
  render();
  await bootstrapFromServer();
}

function createEmptyData() {
  return {
    students: [],
    assignments: [],
    sessions: [],
    logs: [],
  };
}

function getStoredAuthToken() {
  return window.localStorage.getItem(AUTH_TOKEN_KEY) || "";
}

function setStoredAuthToken(token) {
  if (!token) {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    return;
  }

  window.localStorage.setItem(AUTH_TOKEN_KEY, token);
}

async function apiRequest(path, options = {}) {
  const headers = {
    ...(options.headers || {}),
  };
  const token = getStoredAuthToken();

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(payload.error || "요청 처리에 실패했습니다.");
    error.status = response.status;
    throw error;
  }

  return payload;
}

async function bootstrapFromServer() {
  state.isLoading = true;
  state.serverError = "";
  render();

  try {
    const payload = await apiRequest("/bootstrap");
    applyBootstrapPayload(payload);
  } catch (error) {
    state.serverError =
      "서버에 연결하지 못했습니다. `node server.js`로 실행 중인지 확인해 주세요.";
    state.data = createEmptyData();
    state.auth = null;
    state.demoAccounts = { students: [], staff: [] };
  } finally {
    state.isLoading = false;
    render();
  }
}

function applyBootstrapPayload(payload) {
  state.auth = payload.auth || null;
  if (!state.auth) {
    setStoredAuthToken("");
  }
  state.role = payload.auth?.role || state.role;
  state.data = payload.data || createEmptyData();
  state.demoAccounts = payload.demoAccounts || { students: [], staff: [] };
  hydrateActiveDefaults();
}

async function loginWithCurrentForm() {
  state.isSubmitting = true;
  state.serverError = "";
  render();

  try {
    const body =
      state.role === "student"
        ? {
            role: "student",
            code: state.studentCodeInput,
          }
        : {
            role: state.role,
            loginId: state.loginIdInput,
            password: state.passwordInput,
          };

    const payload = await apiRequest("/login", {
      method: "POST",
      body,
    });

    setStoredAuthToken(payload.token || "");
    applyBootstrapPayload(payload);
  } catch (error) {
    state.serverError = error.message;
  } finally {
    state.isSubmitting = false;
    render();
  }
}

async function logoutCurrentUser() {
  state.isSubmitting = true;
  render();

  try {
    await apiRequest("/logout", {
      method: "POST",
    });
  } catch (error) {
    console.warn(error);
  } finally {
    setStoredAuthToken("");
    state.auth = null;
    state.role = "student";
    state.data = createEmptyData();
    state.activeStudentId = null;
    state.activeSessionId = null;
    state.teacherStudentId = null;
    state.teacherSessionId = null;
    state.isSubmitting = false;
    await bootstrapFromServer();
  }
}

function fillDemoCredentials(role, value, password) {
  state.role = role;

  if (role === "student") {
    state.studentCodeInput = value;
  } else {
    state.loginIdInput = value;
    state.passwordInput = password || "";
  }

  render();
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

function hydrateActiveDefaults() {
  const firstAssignment = state.data.assignments[0] || null;

  if (state.auth?.role === "student") {
    const studentId = state.auth.studentId || state.data.students[0]?.studentId || null;
    const sessions = studentId ? getStudentSessions(studentId) : [];
    const defaultSession = sessions[0] || null;

    state.activeStudentId = studentId;
    state.activeSessionId = defaultSession ? defaultSession.sessionId : null;
    state.teacherStudentId = studentId;
    state.teacherSessionId = studentId ? getPreferredTeacherSession(studentId)?.sessionId || null : null;
    state.selectedAssignmentId = defaultSession
      ? defaultSession.assignmentId
      : firstAssignment?.assignmentId || null;
    return;
  }

  const defaultStudent = state.data.students[0] || null;
  const defaultSession = defaultStudent ? getStudentSessions(defaultStudent.studentId)[0] : null;
  const preferredTeacherSession = defaultStudent
    ? getPreferredTeacherSession(defaultStudent.studentId)
    : null;

  state.activeStudentId = defaultStudent?.studentId || null;
  state.activeSessionId = defaultSession ? defaultSession.sessionId : null;
  state.teacherStudentId = defaultStudent?.studentId || null;
  state.teacherSessionId = preferredTeacherSession ? preferredTeacherSession.sessionId : null;
  state.selectedAssignmentId = defaultSession
    ? defaultSession.assignmentId
    : firstAssignment?.assignmentId || null;
}

function attachEvents() {
  document.addEventListener("click", handleClick);
  document.addEventListener("input", handleInput);
  document.addEventListener("change", handleChange);
}

async function handleClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }

  const action = button.dataset.action;

  if (action === "switch-role") {
    if (state.auth) {
      return;
    }
    state.role = button.dataset.role;
    render();
    return;
  }

  if (action === "submit-login") {
    await loginWithCurrentForm();
    return;
  }

  if (action === "logout") {
    await logoutCurrentUser();
    return;
  }

  if (action === "fill-demo-login") {
    fillDemoCredentials(button.dataset.role, button.dataset.value, button.dataset.password);
    return;
  }

  if (action === "select-assignment") {
    state.selectedAssignmentId = button.dataset.assignmentId;
    render();
    return;
  }

  if (action === "start-session") {
    await startStudentSession();
    return;
  }

  if (action === "continue-session") {
    state.activeSessionId = button.dataset.sessionId;
    const session = getSessionById(state.activeSessionId);
    state.activeStudentId = session.studentId;
    state.selectedAssignmentId = session.assignmentId;
    state.studentCodeInput = getStudentById(session.studentId)?.nicknameOrCode || "";
    render();
    return;
  }

  if (action === "student-step") {
    updateSession({ currentStep: button.dataset.step });
    return;
  }

  if (action === "student-next-step") {
    moveStudentStep(1);
    return;
  }

  if (action === "student-prev-step") {
    moveStudentStep(-1);
    return;
  }

  if (action === "refresh-ideas") {
    state.ideaVariant += 1;
    updateCurrentSessionLog("사고확장", "다시 질문하기", "질문 세트를 새로 제안함");
    render();
    return;
  }

  if (action === "select-perspective") {
    togglePerspective(Number(button.dataset.index));
    return;
  }

  if (action === "select-template") {
    updateSession({
      draft: {
        ...getActiveSession().draft,
        templateId: button.dataset.templateId,
      },
    });
    return;
  }

  if (action === "fill-draft") {
    fillDraftFromStructure();
    return;
  }

  if (action === "save-progress") {
    await saveStudentProgress();
    return;
  }

  if (action === "submit-session") {
    await finalizeStudentSession();
    return;
  }

  if (action === "select-teacher-student") {
    state.teacherStudentId = button.dataset.studentId;
    const preferred = getPreferredTeacherSession(state.teacherStudentId);
    state.teacherSessionId = preferred ? preferred.sessionId : null;
    render();
    return;
  }

  if (action === "select-teacher-session") {
    state.teacherSessionId = button.dataset.sessionId;
    render();
    return;
  }

  if (action === "export-report") {
    exportTeacherReport(button.dataset.sessionId);
    return;
  }

  if (action === "add-student") {
    await createStudentFromAdmin();
    return;
  }

  if (action === "add-assignment") {
    await createAssignmentFromAdmin();
    return;
  }

  if (action === "reset-demo-data") {
    try {
      const payload = await apiRequest("/admin/reset-demo-data", {
        method: "POST",
      });
      applyBootstrapPayload(payload);
      render();
    } catch (error) {
      window.alert(error.message);
    }
  }
}

function handleInput(event) {
  const target = event.target;

  if (target.matches("[data-field='student-code']")) {
    state.studentCodeInput = target.value.toUpperCase();
    return;
  }

  if (target.matches("[data-field='login-id']")) {
    state.loginIdInput = target.value.toUpperCase();
    return;
  }

  if (target.matches("[data-field='login-password']")) {
    state.passwordInput = target.value;
    return;
  }

  if (target.matches("[data-field='admin-student-code']")) {
    state.adminStudentCode = target.value.toUpperCase();
    return;
  }

  if (target.matches("[data-field='admin-student-grade']")) {
    state.adminStudentGrade = target.value;
    return;
  }

  if (target.matches("[data-field='admin-academy-id']")) {
    state.adminAcademyId = target.value;
    return;
  }

  if (target.matches("[data-field='admin-assignment-title']")) {
    state.adminAssignmentTitle = target.value;
    return;
  }

  if (target.matches("[data-field='admin-assignment-type']")) {
    state.adminAssignmentType = target.value;
    return;
  }

  if (target.matches("[data-field='admin-assignment-prompt']")) {
    state.adminAssignmentPrompt = target.value;
    return;
  }

  const session = getActiveSession();
  if (!session) {
    return;
  }

  if (target.matches("[data-field='idea-note']")) {
    updateSession(
      {
        ideas: {
          ...session.ideas,
          note: target.value,
        },
      },
      false,
    );
    return;
  }

  if (target.matches("[data-field='claim']")) {
    updateStructureField("claimText", target.value);
    return;
  }

  if (target.matches("[data-field='reason']")) {
    updateStructureField("reasonText", target.value);
    return;
  }

  if (target.matches("[data-field='example']")) {
    updateStructureField("exampleText", target.value);
    return;
  }

  if (target.matches("[data-field='draft-text']")) {
    updateSession(
      {
        draft: {
          ...session.draft,
          text: target.value,
        },
      },
      false,
    );
    return;
  }
}

function handleChange(event) {
  const target = event.target;
  const session = getActiveSession();

  if (target.matches("[data-field='understanding-check']") && session) {
    updateSession({
      understanding: {
        ...session.understanding,
        selfCheck: target.value,
      },
    });
  }
}

function render() {
  renderSidebar();
  renderMainPanel();
}

function renderSidebar() {
  const sidebar = document.getElementById("sidebar");
  const auth = state.auth;
  const student = state.activeStudentId ? getStudentById(state.activeStudentId) : null;
  const sessions = student ? getStudentSessions(student.studentId) : [];
  const activeSession = getActiveSession();
  const progress = activeSession ? calculateProgress(activeSession.currentStep) : 0;
  const completedCount = state.data.sessions.filter((session) => session.status === "completed").length;
  const flaggedCount = state.data.sessions.filter((session) => session.safetyAlerts?.length).length;

  sidebar.innerHTML = `
    <section class="brand-card">
      <div class="brand-mark">✦</div>
      <div>
        <h1 class="brand-title">달글 코치</h1>
        <p class="brand-subtitle">AI 기반 SEL 연계 논술 코칭 프로토타입</p>
      </div>
    </section>

    ${
      state.isLoading
        ? `
          <section class="side-card">
            <h2 class="side-title">서버 연결 중</h2>
            <p class="muted">저장된 학생, 과제, 세션 정보를 불러오고 있어요.</p>
          </section>
        `
        : ""
    }

    ${
      !auth
        ? `
          <section class="side-card">
            <h2 class="side-title">로그인 역할 선택</h2>
            <p class="muted">학생, 강사, 관리자 계정으로 실제 권한을 나눠서 들어갈 수 있어요.</p>
            <div class="role-switcher">
              ${renderRoleButton("student", "학생")}
              ${renderRoleButton("teacher", "강사")}
              ${renderRoleButton("admin", "관리자")}
            </div>
          </section>

          <section class="side-card">
            <h2 class="side-title">데모 계정</h2>
            <div class="list-grid">
              ${renderDemoAccountButtons()}
            </div>
          </section>
        `
        : `
          <section class="side-card">
            <h2 class="side-title">로그인 정보</h2>
            <div class="meta-list">
              <div>
                <p class="muted">역할</p>
                <strong>${auth.role === "student" ? "학생" : auth.role === "teacher" ? "강사" : "관리자"}</strong>
              </div>
              <div>
                <p class="muted">계정</p>
                <strong>${escapeHtml(auth.displayName || auth.loginId || "")}</strong>
              </div>
              ${
                auth.role === "student"
                  ? `
                    <div>
                      <p class="muted">학년 / 학원</p>
                      <strong>${escapeHtml(auth.grade)} / ${escapeHtml(auth.academyId)}</strong>
                    </div>
                  `
                  : ""
              }
            </div>
            <div class="button-row">
              <button type="button" class="ghost-button" data-action="logout">로그아웃</button>
            </div>
          </section>
        `
    }

    ${
      auth?.role === "student"
        ? `
          <section class="side-card">
            <h2 class="side-title">오늘의 상태</h2>
            ${
              student
                ? `
                  <div class="meta-list">
                    <div>
                      <p class="muted">학생 코드</p>
                      <strong>${escapeHtml(student.nicknameOrCode)}</strong>
                    </div>
                    <div>
                      <p class="muted">진행률</p>
                      <div class="progress-bar">
                        <div class="progress-fill" style="width:${progress}%"></div>
                      </div>
                      <p class="tiny">${activeSession ? `${progress}% 완료` : "새 세션을 시작해 보세요."}</p>
                    </div>
                  </div>
                `
                : `<p class="muted">학생 정보를 불러오지 못했어요.</p>`
            }
          </section>

          <section class="side-card">
            <h2 class="side-title">이어쓰기</h2>
            ${
              sessions.length
                ? `
                  <div class="list-grid">
                    ${sessions
                      .slice(0, 4)
                      .map((session) => renderSessionMiniCard(session, activeSession?.sessionId))
                      .join("")}
                  </div>
                `
                : `<p class="muted">저장된 세션이 아직 없어요.</p>`
            }
          </section>
        `
        : ""
    }

    ${
      auth && auth.role !== "student"
        ? `
          <section class="side-card">
            <h2 class="side-title">운영 요약</h2>
            <div class="meta-list">
              <div>
                <p class="muted">전체 학생</p>
                <strong>${state.data.students.length}명</strong>
              </div>
              <div>
                <p class="muted">완료 리포트</p>
                <strong>${completedCount}건</strong>
              </div>
              <div>
                <p class="muted">관리자 확인</p>
                <strong>${flaggedCount}건</strong>
              </div>
            </div>
          </section>
        `
        : ""
    }

    <section class="side-card">
      <h2 class="side-title">안전 안내</h2>
      <p class="muted">이 도구는 교육 지원용이며 상담이나 치료 서비스를 대신하지 않습니다. 민감 표현은 관리자 확인 대상으로 분리됩니다.</p>
    </section>
  `;
}

function renderRoleButton(role, label) {
  return `
    <button
      type="button"
      class="role-button ${state.role === role ? "is-active" : ""}"
      data-action="switch-role"
      data-role="${role}"
    >
      ${label}
    </button>
  `;
}

function renderDemoAccountButtons() {
  const studentButtons = state.demoAccounts.students
    .map(
      (account) => `
        <button
          type="button"
          class="session-card"
          data-action="fill-demo-login"
          data-role="student"
          data-value="${escapeAttribute(account.code)}"
        >
          <div class="card-head">
            <strong>${escapeHtml(account.label)}</strong>
            <span class="mini-tag">학생</span>
          </div>
          <p class="card-copy">학생 코드를 바로 채워 넣습니다.</p>
        </button>
      `,
    )
    .join("");

  const staffButtons = state.demoAccounts.staff
    .map(
      (account) => `
        <button
          type="button"
          class="session-card"
          data-action="fill-demo-login"
          data-role="${account.role}"
          data-value="${escapeAttribute(account.loginId)}"
          data-password="${escapeAttribute(account.password)}"
        >
          <div class="card-head">
            <strong>${escapeHtml(account.label)}</strong>
            <span class="mini-tag">${account.role === "teacher" ? "강사" : "관리자"}</span>
          </div>
          <p class="card-copy">${escapeHtml(account.loginId)} / ${escapeHtml(account.password)}</p>
        </button>
      `,
    )
    .join("");

  return studentButtons + staffButtons;
}

function renderSessionMiniCard(session, activeSessionId) {
  const assignment = getAssignmentById(session.assignmentId);
  const isActive = session.sessionId === activeSessionId;

  return `
    <button
      type="button"
      class="session-card ${isActive ? "is-selected" : ""}"
      data-action="continue-session"
      data-session-id="${session.sessionId}"
    >
      <div class="card-head">
        <strong>${escapeHtml(assignment?.title || "과제 없음")}</strong>
        <span class="mini-tag">${session.status === "completed" ? "완료" : "진행 중"}</span>
      </div>
      <p class="card-copy">${formatDate(session.startedAt)} · ${STEP_CONFIG.find((step) => step.id === session.currentStep)?.label || "시작"}</p>
    </button>
  `;
}

function renderMainPanel() {
  const mainPanel = document.getElementById("main-panel");

  if (state.isLoading) {
    mainPanel.innerHTML = renderLoadingView();
    return;
  }

  if (!state.auth) {
    mainPanel.innerHTML = renderLoginView();
    return;
  }

  mainPanel.innerHTML = `
    ${renderHeroCard()}
    <div class="content-stack">
      ${state.auth.role === "student" ? renderStudentView() : ""}
      ${state.auth.role === "teacher" || state.auth.role === "admin" ? renderTeacherView() : ""}
      ${state.auth.role === "admin" ? renderAdminView() : ""}
    </div>
  `;
}

function renderLoadingView() {
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3 class="panel-title">서버에서 데이터를 불러오는 중</h3>
          <p class="panel-copy">학생, 과제, 세션, 리포트 정보를 실제 저장소 기준으로 맞추고 있어요.</p>
        </div>
        <span class="score-tag">Loading</span>
      </div>
      <div class="safe-box">
        잠시만 기다려 주세요. 로컬 API 서버와 연결되면 로그인 화면이 바로 열립니다.
      </div>
    </section>
  `;
}

function renderLoginView() {
  const isStudent = state.role === "student";

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3 class="panel-title">실제 로그인으로 시작하는 로컬 MVP</h3>
          <p class="panel-copy">이제 브라우저 메모리 대신 로컬 서버와 JSON 저장소를 사용합니다. 학생은 학생 코드로, 강사와 관리자는 계정으로 로그인합니다.</p>
        </div>
        <span class="score-tag">Auth + API</span>
      </div>

      <div class="panel-split">
        <div class="info-card soft-coral">
          <h4 class="info-title">로그인</h4>
          <div class="role-switcher">
            ${renderRoleButton("student", "학생")}
            ${renderRoleButton("teacher", "강사")}
            ${renderRoleButton("admin", "관리자")}
          </div>

          <div class="divider"></div>

          ${
            isStudent
              ? `
                <label class="label" for="student-code">학생 코드</label>
                <input
                  id="student-code"
                  class="field"
                  data-field="student-code"
                  value="${escapeAttribute(state.studentCodeInput || "")}"
                  placeholder="예: SUNNY-12"
                />
              `
              : `
                <div class="form-grid">
                  <div>
                    <label class="label" for="login-id">로그인 ID</label>
                    <input
                      id="login-id"
                      class="field"
                      data-field="login-id"
                      value="${escapeAttribute(state.loginIdInput || "")}"
                      placeholder="${state.role === "teacher" ? "예: TEACHER-01" : "예: ADMIN-01"}"
                    />
                  </div>
                  <div>
                    <label class="label" for="login-password">비밀번호</label>
                    <input
                      id="login-password"
                      type="password"
                      class="field"
                      data-field="login-password"
                      value="${escapeAttribute(state.passwordInput || "")}"
                      placeholder="비밀번호"
                    />
                  </div>
                </div>
              `
          }

          <div class="button-row">
            <button type="button" class="primary-button" data-action="submit-login">
              ${state.isSubmitting ? "로그인 중..." : "로그인"}
            </button>
          </div>

          ${
            state.serverError
              ? `
                <div class="alert-box">
                  <strong>확인 필요</strong><br />
                  ${escapeHtml(state.serverError)}
                </div>
              `
              : `
                <div class="safe-box">
                  학생은 학생 코드만으로 들어가고, 강사/관리자는 서버에 저장된 데모 계정으로 로그인합니다.
                </div>
              `
          }
        </div>

        <div class="info-card soft-sky">
          <h4 class="info-title">데모 계정 빠른 입력</h4>
          <div class="list-grid">
            ${renderDemoAccountButtons() || `<p class="muted">서버 연결 후 데모 계정이 표시됩니다.</p>`}
          </div>
          <div class="divider"></div>
          <p class="footer-note">
            서버 실행 명령은 <code>node server.js</code> 입니다. 같은 포트에서 정적 파일과 API를 함께 제공합니다.
          </p>
        </div>
      </div>
    </section>
  `;
}

function renderHeroCard() {
  const totalSessions = state.data.sessions.length;
  const completedCount = state.data.sessions.filter((session) => session.status === "completed").length;
  const flaggedCount = state.data.sessions.filter((session) => session.safetyAlerts?.length).length;

  return `
    <section class="hero-card">
      <div>
        <h2 class="hero-title">심플하지만 귀엽게, 아이의 글감이 자연스럽게 자라나는 코칭 흐름</h2>
        <p class="hero-lead">
          질문 이해부터 사고 확장, 주장-근거-사례 구조화, 초안 작성, 강사용 리포트까지 한 번에 시연할 수 있도록 구성한 MVP 프로토타입입니다.
        </p>
        <div class="hero-badges">
          <span class="badge">학생 플로우 5단계</span>
          <span class="badge">강사용 진단 리포트</span>
          <span class="badge">관리자 대시보드</span>
        </div>
      </div>

      <div class="hero-note">
        <strong>데모 하이라이트</strong>
        <ul>
          <li>전체 세션 ${totalSessions}건, 완료 ${completedCount}건</li>
          <li>민감 표현 관리자 확인 ${flaggedCount}건</li>
          <li>초등 고학년 친화적 문구와 룰베이스 코칭 포함</li>
        </ul>
      </div>
    </section>
  `;
}

function renderStudentView() {
  const session = getActiveSession();
  const assignment = getAssignmentById(state.selectedAssignmentId);
  const student = state.activeStudentId ? getStudentById(state.activeStudentId) : null;

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3 class="panel-title">학생용 코칭 흐름</h3>
          <p class="panel-copy">학생 코드 로그인 후 과제 선택, 구조화, 초안 저장, 이어쓰기까지 서버에 실제로 기록됩니다.</p>
        </div>
        <span class="score-tag">P0 핵심 플로우</span>
      </div>

      ${renderEntrySection(student)}
      ${
        session
          ? `
            <div class="divider"></div>
            ${renderStudentSteps(session)}
            ${renderStudentStepBody(session, assignment)}
          `
          : ""
      }
    </section>
  `;
}

function renderEntrySection(student) {
  const selectedAssignment = getAssignmentById(state.selectedAssignmentId);

  return `
    <div class="panel-split">
      <div class="info-card soft-coral">
        <h4 class="info-title">1. 로그인 / 진입</h4>
        <div class="form-grid two">
          <div>
            <label class="label" for="selected-student">로그인 학생</label>
            <div id="selected-student" class="safe-box">
              ${
                student
                  ? `${escapeHtml(student.nicknameOrCode)} · ${escapeHtml(student.grade)}`
                  : "학생 정보를 불러오지 못했어요."
              }
            </div>
          </div>
          <div>
            <label class="label" for="selected-assignment">오늘의 과제</label>
            <div class="safe-box">${selectedAssignment ? escapeHtml(selectedAssignment.title) : "과제를 선택해 주세요."}</div>
          </div>
        </div>
        <div class="button-row">
          <button type="button" class="primary-button" data-action="start-session">새 코칭 시작하기</button>
          <button type="button" class="ghost-button" data-action="save-progress">중간 저장하기</button>
        </div>
      </div>

      <div class="info-card soft-sky">
        <h4 class="info-title">2. 과제 선택</h4>
        <div class="assignment-grid">
          ${state.data.assignments.map((assignment) => renderAssignmentCard(assignment)).join("")}
        </div>
      </div>
    </div>
  `;
}

function renderAssignmentCard(assignment) {
  const selected = assignment.assignmentId === state.selectedAssignmentId;

  return `
    <button
      type="button"
      class="assignment-card ${selected ? "is-selected" : ""}"
      data-action="select-assignment"
      data-assignment-id="${assignment.assignmentId}"
    >
      <div class="card-head">
        <span class="type-tag">${escapeHtml(assignment.type)}</span>
        <span class="tiny">${escapeHtml(assignment.difficulty)}</span>
      </div>
      <h4 class="card-title">${escapeHtml(assignment.title)}</h4>
      <p class="card-copy">${escapeHtml(assignment.description)}</p>
    </button>
  `;
}

function renderStudentSteps(session) {
  const currentIndex = STEP_CONFIG.findIndex((step) => step.id === session.currentStep);

  return `
    <div class="step-chips">
      ${STEP_CONFIG.map((step, index) => {
        const isDone = index < currentIndex;
        const isCurrent = step.id === session.currentStep;
        const className = isCurrent ? "is-current" : isDone ? "is-done" : "";

        return `
          <button
            type="button"
            class="step-chip ${className}"
            data-action="student-step"
            data-step="${step.id}"
          >
            ${escapeHtml(step.label)}
          </button>
        `;
      }).join("")}
    </div>
  `;
}

function renderStudentStepBody(session, assignment) {
  switch (session.currentStep) {
    case "understanding":
      return renderUnderstandingStep(session, assignment);
    case "ideas":
      return renderIdeasStep(session, assignment);
    case "structure":
      return renderStructureStep(session);
    case "draft":
      return renderDraftStep(session);
    case "result":
      return renderResultStep(session, assignment);
    default:
      return "";
  }
}

function renderUnderstandingStep(session, assignment) {
  const understanding = session.understanding || buildUnderstanding(assignment);

  return `
    <div class="panel-split">
      <div class="info-card soft-mint">
        <h4 class="info-title">질문 이해</h4>
        <p class="info-body">
          <strong>논제:</strong> ${escapeHtml(assignment.promptText)}
        </p>
        <div class="coach-box">
          <strong>AI 재진술</strong><br />
          ${escapeHtml(understanding.restatement)}
        </div>
        <div class="highlight-box">
          <strong>핵심 요구</strong>
          <ul class="bullet-list">
            ${understanding.requirements.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
          </ul>
        </div>
      </div>

      <div class="info-card soft-coral">
        <h4 class="info-title">이해도 체크</h4>
        <div class="choice-card ${understanding.selfCheck === "이해함" ? "is-selected" : ""}">
          <label>
            <input type="radio" name="understanding-check" data-field="understanding-check" value="이해함" ${understanding.selfCheck === "이해함" ? "checked" : ""} />
            이해함
          </label>
          <p class="card-copy">무엇을 써야 하는지 대체로 알고 있어요.</p>
        </div>
        <div class="choice-card ${understanding.selfCheck === "헷갈림" ? "is-selected" : ""}">
          <label>
            <input type="radio" name="understanding-check" data-field="understanding-check" value="헷갈림" ${understanding.selfCheck === "헷갈림" ? "checked" : ""} />
            헷갈림
          </label>
          <p class="card-copy">질문 의도나 써야 할 순서가 조금 애매해요.</p>
        </div>
        <div class="safe-box">
          이 단계에서는 질문을 쉬운 말로 바꾸고, 꼭 포함할 내용을 1~3개로 줄여 보여 줍니다.
        </div>
        <div class="button-row">
          <button type="button" class="secondary-button" data-action="student-next-step">다음 단계로</button>
        </div>
      </div>
    </div>
  `;
}

function renderIdeasStep(session, assignment) {
  const pack = buildIdeaPack(assignment, state.ideaVariant);
  const selectedSet = new Set(session.ideas.selectedPerspectiveIds || []);

  return `
    <div class="panel-split">
      <div class="info-card soft-sky">
        <h4 class="info-title">관점 카드</h4>
        <div class="perspective-grid">
          ${pack.perspectives
            .map(
              (item, index) => `
                <button
                  type="button"
                  class="card-button ${selectedSet.has(index) ? "is-selected" : ""}"
                  data-action="select-perspective"
                  data-index="${index}"
                >
                  <strong>${escapeHtml(item.title)}</strong><br />
                  <span class="tiny">${escapeHtml(item.description)}</span>
                </button>
              `,
            )
            .join("")}
        </div>

        <div class="divider"></div>
        <h4 class="info-title">발상 질문</h4>
        <div class="question-grid">
          ${pack.questions
            .map(
              (question) => `
                <div class="choice-card">
                  <strong>${escapeHtml(question)}</strong>
                </div>
              `,
            )
            .join("")}
        </div>
        <div class="button-row">
          <button type="button" class="ghost-button" data-action="refresh-ideas">다시 질문하기</button>
        </div>
      </div>

      <div class="info-card soft-mint">
        <h4 class="info-title">아이디어 메모</h4>
        <label class="label" for="idea-note">생각을 자유롭게 적어 보자</label>
        <textarea
          id="idea-note"
          class="textarea"
          data-field="idea-note"
          placeholder="예: 내가 겪은 일, 반대 입장, 떠오른 이유를 적어 보세요."
        >${escapeHtml(session.ideas.note || "")}</textarea>
        <div class="safe-box">
          힌트: ${escapeHtml(pack.hint)}
        </div>
        <div class="button-row">
          <button type="button" class="ghost-button" data-action="student-prev-step">이전 단계</button>
          <button type="button" class="secondary-button" data-action="student-next-step">구조화로 이동</button>
        </div>
      </div>
    </div>
  `;
}

function renderStructureStep(session) {
  const structure = session.structure;
  const flags = structure.missingFlags || [];

  return `
    <div class="preview-grid">
      <div class="info-card soft-coral">
        <h4 class="info-title">주장-근거-사례 입력</h4>
        <div class="form-grid">
          <div>
            <label class="label" for="claim">주장</label>
            <textarea id="claim" class="textarea" data-field="claim" placeholder="내가 가장 분명하게 말하고 싶은 생각">${escapeHtml(structure.claimText || "")}</textarea>
          </div>
          <div>
            <label class="label" for="reason">근거</label>
            <textarea id="reason" class="textarea" data-field="reason" placeholder="왜 그렇게 생각하는지 이유를 적기">${escapeHtml(structure.reasonText || "")}</textarea>
          </div>
          <div>
            <label class="label" for="example">사례</label>
            <textarea id="example" class="textarea" data-field="example" placeholder="생활 속 예시나 경험 붙이기">${escapeHtml(structure.exampleText || "")}</textarea>
          </div>
        </div>
      </div>

      <div class="info-card soft-sky">
        <h4 class="info-title">구조도 미리보기</h4>
        <div class="structure-preview">
          ${renderPreviewItem("Claim", structure.claimText, "주장을 한 줄로 적어 보자.")}
          ${renderPreviewItem("Reason", structure.reasonText, "왜 그런지 이유를 구체적으로 적어 보자.")}
          ${renderPreviewItem("Example", structure.exampleText, "내 경험이나 주변 예를 한 가지 넣어 보자.")}
        </div>

        ${
          flags.length
            ? `
              <div class="alert-box">
                <strong>보완 포인트</strong>
                <ul class="warning-list">
                  ${flags.map((flag) => `<li>${escapeHtml(flag)}</li>`).join("")}
                </ul>
              </div>
            `
            : `
              <div class="safe-box">
                주장, 근거, 사례가 모두 들어가 있어요. 이제 문단으로 자연스럽게 이어 보면 좋아요.
              </div>
            `
        }
        <div class="button-row">
          <button type="button" class="ghost-button" data-action="student-prev-step">이전 단계</button>
          <button type="button" class="secondary-button" data-action="student-next-step">초안 작성으로</button>
        </div>
      </div>
    </div>
  `;
}

function renderPreviewItem(label, value, fallback) {
  return `
    <div class="preview-item">
      <span class="preview-label">${label}</span>
      <p class="preview-value">${escapeHtml(value || fallback)}</p>
    </div>
  `;
}

function renderDraftStep(session) {
  const draft = session.draft;
  const feedback = generateDraftFeedback(session);

  return `
    <div class="panel-split">
      <div class="info-card soft-mint">
        <h4 class="info-title">문단 템플릿과 연결어</h4>
        <div class="template-list">
          ${TEMPLATE_OPTIONS.map(
            (template) => `
              <button
                type="button"
                class="template-button ${draft.templateId === template.id ? "is-selected" : ""}"
                data-action="select-template"
                data-template-id="${template.id}"
              >
                <strong>${escapeHtml(template.name)}</strong><br />
                <span class="tiny">${escapeHtml(template.description)}</span>
              </button>
            `,
          ).join("")}
        </div>

        <div class="divider"></div>
        <h4 class="info-title">문장 시작 예시</h4>
        <div class="starter-grid">
          ${(STARTER_LIBRARY[draft.templateId] || STARTER_LIBRARY.balanced)
            .map((starter) => `<div class="choice-card"><strong>${escapeHtml(starter)}</strong></div>`)
            .join("")}
        </div>

        <div class="divider"></div>
        <h4 class="info-title">추천 연결어</h4>
        <div class="tag-list">
          ${CONNECTOR_LIBRARY.map((word) => `<span class="mini-tag">${escapeHtml(word)}</span>`).join("")}
        </div>
      </div>

      <div class="info-card soft-coral">
        <h4 class="info-title">초안 작성</h4>
        <textarea
          class="textarea"
          data-field="draft-text"
          placeholder="구조를 문단으로 자연스럽게 이어 적어 보세요."
        >${escapeHtml(draft.text || "")}</textarea>

        <div class="button-row">
          <button type="button" class="ghost-button" data-action="fill-draft">구조 기반 자동 채우기</button>
          <button type="button" class="primary-button" data-action="save-progress">초안 저장하기</button>
        </div>

        <div class="coach-box">
          <strong>AI 다듬기 제안</strong><br />
          ${escapeHtml(feedback.summary)}
        </div>
        <ul class="bullet-list">
          ${feedback.points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}
        </ul>
        <div class="button-row">
          <button type="button" class="ghost-button" data-action="student-prev-step">이전 단계</button>
          <button type="button" class="secondary-button" data-action="student-next-step">결과 확인</button>
        </div>
      </div>
    </div>
  `;
}

function renderResultStep(session, assignment) {
  const report = session.report || generateReport(session);
  const safetyAlerts = session.safetyAlerts || [];

  return `
    <div class="report-grid">
      <div class="info-card soft-sky">
        <h4 class="info-title">최종 초안</h4>
        <p class="info-body"><strong>과제명:</strong> ${escapeHtml(assignment.title)}</p>
        <div class="preview-item">
          <p class="preview-value">${escapeHtml(session.draft.text || "아직 초안이 없습니다.")}</p>
        </div>
        <div class="coach-box">
          <strong>AI 코멘트 요약</strong><br />
          ${escapeHtml(report.summary)}
        </div>
      </div>

      <div class="info-card soft-mint">
        <h4 class="info-title">다음에 보완할 포인트</h4>
        <ul class="summary-list">
          ${report.nextTasks.map((task) => `<li>${escapeHtml(task)}</li>`).join("")}
        </ul>

        <div class="divider"></div>
        <h4 class="info-title">진단 점수</h4>
        <table class="table">
          <tbody>
            <tr><th>질문 이해</th><td>${report.understandingScore}/5</td></tr>
            <tr><th>주장 명확성</th><td>${report.claimScore}/5</td></tr>
            <tr><th>근거 적절성</th><td>${report.reasonScore}/5</td></tr>
            <tr><th>사례 연결성</th><td>${report.exampleScore}/5</td></tr>
            <tr><th>문단 구성</th><td>${report.paragraphScore}/5</td></tr>
          </tbody>
        </table>

        ${
          safetyAlerts.length
            ? `
              <div class="alert-box">
                <strong>관리자 확인 필요</strong>
                <ul class="warning-list">
                  ${safetyAlerts.map((alert) => `<li>${escapeHtml(alert)}</li>`).join("")}
                </ul>
              </div>
            `
            : `
              <div class="safe-box">
                민감 표현 감지 없음. 교육 지원용 문구 기준에 맞게 리포트를 생성했어요.
              </div>
            `
        }

        <div class="button-row">
          <button type="button" class="ghost-button" data-action="student-prev-step">초안으로 돌아가기</button>
          <button type="button" class="primary-button" data-action="submit-session">제출 완료</button>
        </div>
      </div>
    </div>
  `;
}

function renderTeacherView() {
  const studentCards = state.data.students.map((student) => {
    const latestSession = getStudentSessions(student.studentId)[0];
    const report = latestSession?.report;
    const bottleneck = report?.bottleneck || "기록 없음";
    const selected = state.teacherStudentId === student.studentId;

    return `
      <button
        type="button"
        class="student-card ${selected ? "is-selected" : ""}"
        data-action="select-teacher-student"
        data-student-id="${student.studentId}"
      >
        <div class="card-head">
          <strong>${escapeHtml(student.nicknameOrCode)}</strong>
          <span class="mini-tag">${escapeHtml(student.grade)}</span>
        </div>
        <p class="card-copy">최근 작성일 ${latestSession ? formatDate(latestSession.endedAt || latestSession.startedAt) : "-"}</p>
        <p class="card-copy">병목 위험 ${escapeHtml(bottleneck)}</p>
      </button>
    `;
  });

  const targetStudent = getStudentById(state.teacherStudentId);
  const sessions = targetStudent ? getStudentSessions(targetStudent.studentId) : [];
  const activeSession = state.teacherSessionId ? getSessionById(state.teacherSessionId) : sessions[0];
  const report = activeSession?.report;

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3 class="panel-title">강사용 학생 진단 리포트</h3>
          <p class="panel-copy">학생별 수행 이력, 병목 유형, 지도 포인트, 상담용 한 줄 요약을 빠르게 볼 수 있도록 구성했습니다.</p>
        </div>
        <span class="score-tag">교사용 조회</span>
      </div>

      <div class="teacher-grid">
        <div class="table-card">
          <h4 class="info-title">학생 목록</h4>
          <div class="list-grid">${studentCards.join("")}</div>
        </div>

        <div class="table-card">
          ${
            activeSession && report
              ? `
                <div class="card-head">
                  <div>
                    <h4 class="info-title">${escapeHtml(targetStudent.nicknameOrCode)} 리포트</h4>
                    <p class="card-copy">${escapeHtml(getAssignmentById(activeSession.assignmentId)?.title || "")} · ${formatDate(activeSession.endedAt || activeSession.startedAt)}</p>
                  </div>
                  <button type="button" class="ghost-button" data-action="export-report" data-session-id="${activeSession.sessionId}">TXT 내보내기</button>
                </div>

                <div class="dashboard-grid">
                  ${renderMetricCard("질문 이해", `${report.understandingScore}/5`, report.understandingLabel)}
                  ${renderMetricCard("문단 완성도", `${report.paragraphScore}/5`, report.paragraphLabel)}
                  ${renderMetricCard("소요 시간", `${activeSession.draft.completionTime}분`, "초안 작성 기준")}
                  ${renderMetricCard("반복 수정", `${activeSession.draft.revisionCount}회`, "초안 다듬기 횟수")}
                </div>

                <div class="divider"></div>
                <h4 class="info-title">과제별 수행 이력</h4>
                <div class="list-grid">
                  ${sessions
                    .map(
                      (session) => `
                        <button
                          type="button"
                          class="session-card ${session.sessionId === activeSession.sessionId ? "is-selected" : ""}"
                          data-action="select-teacher-session"
                          data-session-id="${session.sessionId}"
                        >
                          <div class="card-head">
                            <strong>${escapeHtml(getAssignmentById(session.assignmentId)?.title || "과제")}</strong>
                            <span class="mini-tag">${session.status === "completed" ? "완료" : "진행 중"}</span>
                          </div>
                          <p class="card-copy">${formatDate(session.startedAt)} · ${escapeHtml(session.report?.bottleneck || "진행중")}</p>
                        </button>
                      `,
                    )
                    .join("")}
                </div>
              `
              : `
                <div class="empty-card">
                  <h4 class="info-title">리포트가 아직 없어요</h4>
                  <p class="info-body">학생 세션을 완료하면 이곳에서 자동 생성된 리포트를 확인할 수 있습니다.</p>
                </div>
              `
          }
        </div>
      </div>

      ${
        report
          ? `
            <div class="report-grid">
              <div class="report-card">
                <h4 class="info-title">종합 요약</h4>
                <p class="info-body">${escapeHtml(report.summary)}</p>
                <div class="divider"></div>
                <h4 class="info-title">강점</h4>
                <ul class="bullet-list">
                  ${report.strengths.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
                </ul>
                <h4 class="info-title">약점</h4>
                <ul class="warning-list">
                  ${report.weaknesses.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
                </ul>
              </div>

              <div class="report-card">
                <h4 class="info-title">지도 포인트</h4>
                <ul class="summary-list">
                  ${report.teacherPoints.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
                </ul>
                <div class="divider"></div>
                <h4 class="info-title">학부모 상담용 한 줄 요약</h4>
                <p class="safe-box">${escapeHtml(report.parentSummary)}</p>
                <div class="divider"></div>
                <h4 class="info-title">민감 표현 및 관리자 확인</h4>
                ${
                  activeSession.safetyAlerts?.length
                    ? `
                      <ul class="warning-list">
                        ${activeSession.safetyAlerts.map((alert) => `<li>${escapeHtml(alert)}</li>`).join("")}
                      </ul>
                    `
                    : `<p class="muted">관리자 확인이 필요한 민감 발화가 없었습니다.</p>`
                }
              </div>
            </div>
          `
          : ""
      }
    </section>
  `;
}

function renderMetricCard(title, value, copy) {
  return `
    <div class="metric-card">
      <span class="mini-tag">${escapeHtml(title)}</span>
      <strong>${escapeHtml(value)}</strong>
      <p>${escapeHtml(copy)}</p>
    </div>
  `;
}

function renderAdminView() {
  const dashboard = buildDashboardMetrics();
  const attentionStudents = buildAttentionStudents();

  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h3 class="panel-title">관리자 대시보드</h3>
          <p class="panel-copy">전체 학생 수, 주간 이용 수, 반복 병목 유형, 관리자 확인 필요 학생을 한눈에 볼 수 있어요.</p>
        </div>
        <span class="score-tag">운영 시연</span>
      </div>

      <div class="dashboard-grid">
        ${renderMetricCard("전체 학생 수", `${dashboard.totalStudents}명`, "파일럿 등록 학생")}
        ${renderMetricCard("주간 이용 수", `${dashboard.weeklySessions}건`, "최근 7일 기준")}
        ${renderMetricCard("리포트 생성 수", `${dashboard.completedReports}건`, "완료 세션 기준")}
        ${renderMetricCard("관리자 확인", `${dashboard.flaggedSessions}건`, "민감 표현 감지")}
      </div>

      <div class="teacher-grid">
        <div class="table-card">
          <h4 class="info-title">반복 병목 유형 Top 5</h4>
          <div class="list-grid">
            ${dashboard.topBottlenecks
              .map(
                ([label, count]) => `
                  <div class="choice-card">
                    <div class="card-head">
                      <strong>${escapeHtml(label)}</strong>
                      <span class="mini-tag">${count}회</span>
                    </div>
                    <p class="card-copy">지도 포인트 설계 우선순위로 볼 수 있습니다.</p>
                  </div>
                `,
              )
              .join("")}
          </div>
        </div>

        <div class="table-card">
          <h4 class="info-title">강사 확인 필요 학생</h4>
          ${
            attentionStudents.length
              ? `
                <table class="table">
                  <thead>
                    <tr>
                      <th>학생 코드</th>
                      <th>병목 유형</th>
                      <th>최근 과제</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${attentionStudents
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.studentCode)}</td>
                            <td>${escapeHtml(item.bottleneck)}</td>
                            <td>${escapeHtml(item.assignmentTitle)}</td>
                          </tr>
                        `,
                      )
                      .join("")}
                  </tbody>
                </table>
              `
              : `<p class="muted">현재 강사 확인이 필요한 학생이 없습니다.</p>`
          }
        </div>
      </div>

      <div class="teacher-grid">
        <div class="table-card">
          <h4 class="info-title">학생 생성 / 관리</h4>
          <div class="form-grid three">
            <input class="field" data-field="admin-student-code" value="${escapeAttribute(state.adminStudentCode || "")}" placeholder="학생 코드" />
            <input class="field" data-field="admin-student-grade" value="${escapeAttribute(state.adminStudentGrade || "")}" placeholder="학년 예: 초5" />
            <input class="field" data-field="admin-academy-id" value="${escapeAttribute(state.adminAcademyId || "")}" placeholder="학원 ID" />
          </div>
          <div class="button-row">
            <button type="button" class="primary-button" data-action="add-student">학생 추가</button>
          </div>
          <p class="footer-note">이름 대신 학생 코드를 기본 식별값으로 사용하도록 설계했습니다.</p>
        </div>

        <div class="table-card">
          <h4 class="info-title">과제 등록 / 관리</h4>
          <div class="form-grid">
            <input class="field" data-field="admin-assignment-title" value="${escapeAttribute(state.adminAssignmentTitle || "")}" placeholder="과제 제목" />
            <input class="field" data-field="admin-assignment-type" value="${escapeAttribute(state.adminAssignmentType || "")}" placeholder="유형 예: 의견형" />
            <textarea class="textarea" data-field="admin-assignment-prompt" placeholder="논제 전문">${escapeHtml(state.adminAssignmentPrompt || "")}</textarea>
          </div>
          <div class="button-row">
            <button type="button" class="primary-button" data-action="add-assignment">과제 추가</button>
            <button type="button" class="ghost-button" data-action="reset-demo-data">데모 데이터 초기화</button>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function startStudentSession() {
  const assignment = getAssignmentById(state.selectedAssignmentId);

  if (!state.auth || state.auth.role !== "student") {
    window.alert("학생 계정으로 로그인한 뒤 시작해 주세요.");
    return;
  }

  if (!assignment) {
    window.alert("과제를 먼저 선택해 주세요.");
    return;
  }

  state.isSubmitting = true;
  render();

  try {
    const payload = await apiRequest("/sessions/start", {
      method: "POST",
      body: {
        assignmentId: assignment.assignmentId,
      },
    });

    applyBootstrapPayload(payload);
    state.activeSessionId = payload.createdSessionId || getStudentSessions(state.auth.studentId)[0]?.sessionId || null;
    state.selectedAssignmentId = assignment.assignmentId;
    await updateCurrentSessionLog("로그인", state.auth.displayName, `${assignment.title} 세션 시작`);
  } catch (error) {
    window.alert(error.message);
  } finally {
    state.isSubmitting = false;
    render();
  }
}

function moveStudentStep(direction) {
  const session = getActiveSession();
  if (!session) {
    return;
  }

  const currentIndex = STEP_CONFIG.findIndex((step) => step.id === session.currentStep);
  const nextIndex = Math.min(Math.max(currentIndex + direction, 0), STEP_CONFIG.length - 1);
  updateSession({ currentStep: STEP_CONFIG[nextIndex].id });
}

function togglePerspective(index) {
  const session = getActiveSession();
  const selected = new Set(session.ideas.selectedPerspectiveIds || []);

  if (selected.has(index)) {
    selected.delete(index);
  } else {
    selected.add(index);
  }

  updateSession({
    ideas: {
      ...session.ideas,
      selectedPerspectiveIds: Array.from(selected),
    },
  });
}

function updateStructureField(key, value) {
  const session = getActiveSession();
  const structure = {
    ...session.structure,
    [key]: value,
  };

  structure.missingFlags = analyzeStructure(structure);

  updateSession({ structure }, false);
}

function fillDraftFromStructure() {
  const session = getActiveSession();
  const generatedDraft = buildDraftFromStructure(session);

  updateSession({
    draft: {
      ...session.draft,
      text: generatedDraft,
      revisionCount: (session.draft.revisionCount || 0) + 1,
    },
  });

  updateCurrentSessionLog("초안작성", "자동 채우기", "구조 기반 초안 생성");
}

async function saveStudentProgress() {
  const session = getActiveSession();
  if (!session) {
    window.alert("먼저 학생 세션을 시작해 주세요.");
    return;
  }

  const updatedSession = {
    ...session,
    structure: {
      ...session.structure,
      missingFlags: analyzeStructure(session.structure),
    },
    safetyAlerts: detectSensitiveSignals(
      [
        session.ideas.note,
        session.structure.claimText,
        session.structure.reasonText,
        session.structure.exampleText,
        session.draft.text,
      ].join(" "),
    ),
  };

  replaceSession(updatedSession);
  state.isSubmitting = true;
  render();

  try {
    const payload = await apiRequest(`/sessions/${session.sessionId}`, {
      method: "PATCH",
      body: {
        session: updatedSession,
      },
    });

    applyBootstrapPayload(payload);
    state.activeSessionId = payload.updatedSessionId || session.sessionId;
    await updateCurrentSessionLog("저장", session.currentStep, "진행 상태 저장");
  } catch (error) {
    window.alert(error.message);
  } finally {
    state.isSubmitting = false;
    render();
  }
}

async function finalizeStudentSession() {
  const session = getActiveSession();
  if (!session) {
    return;
  }

  const endedAt = new Date().toISOString();
  const completionTime = diffMinutes(session.startedAt, endedAt);
  const finalSession = {
    ...session,
    endedAt,
    status: "completed",
    currentStep: "result",
    draft: {
      ...session.draft,
      completionTime,
      revisionCount: Math.max(1, session.draft.revisionCount || 0),
    },
    safetyAlerts: detectSensitiveSignals(
      [
        session.ideas.note,
        session.structure.claimText,
        session.structure.reasonText,
        session.structure.exampleText,
        session.draft.text,
      ].join(" "),
    ),
  };

  finalSession.report = generateReport(finalSession);

  replaceSession(finalSession);
  state.isSubmitting = true;
  render();

  try {
    const payload = await apiRequest(`/sessions/${session.sessionId}`, {
      method: "PATCH",
      body: {
        session: finalSession,
      },
    });

    applyBootstrapPayload(payload);
    state.activeSessionId = payload.updatedSessionId || finalSession.sessionId;
    if (state.teacherStudentId === finalSession.studentId) {
      state.teacherSessionId = finalSession.sessionId;
    }
    await updateCurrentSessionLog("제출", finalSession.draft.text, "리포트 자동 생성");
  } catch (error) {
    window.alert(error.message);
  } finally {
    state.isSubmitting = false;
    render();
  }
}

function exportTeacherReport(sessionId) {
  const session = getSessionById(sessionId);
  const student = getStudentById(session.studentId);
  const assignment = getAssignmentById(session.assignmentId);
  const report = session.report;

  const lines = [
    "[달글 코치 진단 리포트]",
    `학생 코드: ${student.nicknameOrCode}`,
    `학년: ${student.grade}`,
    `과제명: ${assignment.title}`,
    `수행 일시: ${formatDateTime(session.endedAt || session.startedAt)}`,
    `질문 이해: ${report.understandingScore}/5`,
    `주장 명확성: ${report.claimScore}/5`,
    `근거 적절성: ${report.reasonScore}/5`,
    `사례 연결성: ${report.exampleScore}/5`,
    `문단 구성: ${report.paragraphScore}/5`,
    `병목 유형: ${report.bottleneck}`,
    `종합 요약: ${report.summary}`,
    `강점: ${report.strengths.join(", ")}`,
    `약점: ${report.weaknesses.join(", ")}`,
    `지도 포인트: ${report.teacherPoints.join(" / ")}`,
    `학부모 상담용 요약: ${report.parentSummary}`,
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${student.nicknameOrCode}-${assignment.title}-report.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function createStudentFromAdmin() {
  const code = (state.adminStudentCode || "").trim().toUpperCase();
  const grade = (state.adminStudentGrade || "").trim();
  const academyId = (state.adminAcademyId || "").trim();

  if (!code || !grade || !academyId) {
    window.alert("학생 코드, 학년, 학원 ID를 모두 입력해 주세요.");
    return;
  }

  try {
    const payload = await apiRequest("/students", {
      method: "POST",
      body: {
        nicknameOrCode: code,
        grade,
        academyId,
      },
    });

    applyBootstrapPayload(payload);
    state.adminStudentCode = "";
    state.adminStudentGrade = "";
    state.adminAcademyId = "";
    state.teacherStudentId = payload.createdStudentId || state.teacherStudentId;
    render();
  } catch (error) {
    window.alert(error.message);
  }
}

async function createAssignmentFromAdmin() {
  const title = (state.adminAssignmentTitle || "").trim();
  const type = (state.adminAssignmentType || "").trim();
  const promptText = (state.adminAssignmentPrompt || "").trim();

  if (!title || !type || !promptText) {
    window.alert("과제 제목, 유형, 논제를 모두 입력해 주세요.");
    return;
  }

  try {
    const payload = await apiRequest("/assignments", {
      method: "POST",
      body: {
        title,
        type,
        promptText,
      },
    });

    applyBootstrapPayload(payload);
    state.selectedAssignmentId = payload.createdAssignmentId || state.selectedAssignmentId;
    state.adminAssignmentTitle = "";
    state.adminAssignmentType = "";
    state.adminAssignmentPrompt = "";
    render();
  } catch (error) {
    window.alert(error.message);
  }
}

function getActiveSession() {
  return state.activeSessionId ? getSessionById(state.activeSessionId) : null;
}

function getSessionById(sessionId) {
  return state.data.sessions.find((session) => session.sessionId === sessionId);
}

function getStudentById(studentId) {
  return state.data.students.find((student) => student.studentId === studentId);
}

function getAssignmentById(assignmentId) {
  return state.data.assignments.find((assignment) => assignment.assignmentId === assignmentId);
}

function getStudentSessions(studentId) {
  return state.data.sessions
    .filter((session) => session.studentId === studentId)
    .sort((left, right) => new Date(right.startedAt) - new Date(left.startedAt));
}

function getPreferredTeacherSession(studentId) {
  const sessions = getStudentSessions(studentId);
  return sessions.find((session) => session.status === "completed") || sessions[0] || null;
}

function replaceSession(nextSession) {
  const index = state.data.sessions.findIndex((session) => session.sessionId === nextSession.sessionId);
  if (index >= 0) {
    state.data.sessions[index] = nextSession;
  }
}

function updateSession(patch, shouldRender = true) {
  const session = getActiveSession();
  if (!session) {
    return;
  }

  const nextSession = {
    ...session,
    ...patch,
  };

  if (patch.structure) {
    nextSession.structure = patch.structure;
  }

  if (patch.ideas) {
    nextSession.ideas = patch.ideas;
  }

  if (patch.understanding) {
    nextSession.understanding = patch.understanding;
  }

  if (patch.draft) {
    nextSession.draft = patch.draft;
  }

  replaceSession(nextSession);

  if (shouldRender) {
    render();
  }
}

async function updateCurrentSessionLog(stepType, userInput, aiOutput) {
  const session = getActiveSession();
  if (!session) {
    return;
  }

  const logEntry = {
    logId: generateId("log"),
    sessionId: session.sessionId,
    stepType,
    userInput,
    aiOutput,
    timestamp: new Date().toISOString(),
  };

  state.data.logs.unshift(logEntry);

  try {
    await apiRequest("/logs", {
      method: "POST",
      body: {
        sessionId: session.sessionId,
        stepType,
        userInput,
        aiOutput,
      },
    });
  } catch (error) {
    console.warn("로그 저장 실패", error);
  }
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

function buildIdeaPack(assignment, variant) {
  const topic = extractTitleStem(assignment.title);
  const type = classifyPrompt(assignment.promptText);

  const banks = {
    의견형: [
      {
        title: "학생 입장",
        description: `${topic}이 내 생활에 어떤 영향을 주는지 생각해 보기`,
      },
      {
        title: "가족 입장",
        description: "함께 지내는 사람에게 어떤 도움이 되거나 걱정이 생기는지 보기",
      },
      {
        title: "반대 입장",
        description: "내 생각과 다른 의견도 잠깐 떠올려 보기",
      },
    ],
    설명형: [
      {
        title: "생활 변화",
        description: `${topic}이 하루를 어떻게 바꿔 주는지 적어 보기`,
      },
      {
        title: "배움의 효과",
        description: "무엇을 배우거나 느끼게 하는지 생각해 보기",
      },
      {
        title: "주변 예시",
        description: "학교나 집에서 볼 수 있는 장면을 떠올려 보기",
      },
    ],
    비교형: [
      {
        title: "공통점 찾기",
        description: `${topic}의 비슷한 점을 한 줄로 적어 보기`,
      },
      {
        title: "차이점 찾기",
        description: "사용할 때 느낌이나 장단점을 나눠 보기",
      },
      {
        title: "내 선택 이유",
        description: "나는 왜 한쪽을 더 고르고 싶은지 생각하기",
      },
    ],
  };

  const questionBanks = {
    의견형: [
      "왜 이런 규칙이 있으면 생활이 더 편해질까?",
      "반대로 규칙이 없으면 어떤 일이 생길까?",
      "내 경험 중 이 생각을 뒷받침하는 장면은 무엇일까?",
      "다른 친구는 왜 다르게 생각할 수도 있을까?",
    ],
    설명형: [
      "이 활동이 학생에게 주는 좋은 점은 무엇일까?",
      "그 좋은 점이 실제 생활에서 어떻게 보일까?",
      "누가 어떤 도움을 받을 수 있을까?",
      "설명을 더 쉽게 만들 예시는 무엇일까?",
    ],
    비교형: [
      "둘의 공통점은 무엇일까?",
      "사용할 때 가장 크게 다른 점은 무엇일까?",
      "내가 한쪽을 더 선택한다면 그 이유는 무엇일까?",
      "상황에 따라 선택이 달라질 수도 있을까?",
    ],
  };

  const hintBanks = {
    의견형:
      "좋다/나쁘다만 쓰지 말고, 생활 습관이나 마음의 편안함처럼 구체적인 변화를 붙여 보세요.",
    설명형:
      "좋은 점을 쓸 때는 '무엇이 좋아지는지'와 '왜 그런지'를 함께 적으면 더 선명해져요.",
    비교형:
      "비슷한 점 한 줄, 다른 점 두 줄, 내가 고를 쪽 한 줄 순서로 적으면 구조가 쉬워져요.",
  };

  const allQuestions = questionBanks[type] || questionBanks.의견형;
  const offset = variant % allQuestions.length;
  const questions = [
    allQuestions[offset],
    allQuestions[(offset + 1) % allQuestions.length],
    allQuestions[(offset + 2) % allQuestions.length],
  ];

  return {
    perspectives: banks[type] || banks.의견형,
    questions,
    hint: hintBanks[type] || hintBanks.의견형,
  };
}

function extractTitleStem(title) {
  return title.replace(/[?!]/g, "").replace(/,.*$/g, "").replace(/\s*비교하기$/g, "").trim();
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

function buildDraftFromStructure(session) {
  const { claimText, reasonText, exampleText } = session.structure;
  const templateId = session.draft.templateId || "balanced";

  if (templateId === "compare") {
    return [
      "두 대상을 비교해 보면 공통점도 있지만 분명한 차이도 있다.",
      claimText || "나는 한쪽을 더 선택하고 싶다.",
      reasonText || "그 이유는 사용감이나 편리함에서 차이가 있기 때문이다.",
      exampleText || "예를 들어 내 생활 속에서 더 편했던 장면을 떠올릴 수 있다.",
      "그래서 상황을 생각해 보더라도 나는 이 선택이 더 잘 맞는다고 본다.",
    ].join(" ");
  }

  if (templateId === "claim") {
    return [
      claimText || "나는 이 문제에 대해 분명한 생각이 있다.",
      `먼저 ${trimPeriod(reasonText) || "그 생각을 뒷받침하는 이유가 있다"}.`,
      `예를 들어 ${trimPeriod(exampleText) || "생활 속에서 이런 장면을 볼 수 있다"}.`,
      "그래서 내 주장은 더욱 설득력을 가진다.",
    ].join(" ");
  }

  return [
    `내 생각에는 ${trimPeriod(claimText) || "이 주제에 대해 분명한 의견을 정하는 것이 중요하다"}.`,
    `먼저 ${trimPeriod(reasonText) || "이유를 차근차근 설명할 수 있다"}.`,
    `예를 들어 ${trimPeriod(exampleText) || "주변에서 찾을 수 있는 예시를 붙일 수 있다"}.`,
    "이렇게 생각을 정리하면 문단이 더 자연스럽고 읽기 쉬워진다.",
  ].join(" ");
}

function generateDraftFeedback(session) {
  const points = [];
  const draftLength = (session.draft.text || "").trim().length;
  const missingFlags = session.structure.missingFlags || [];

  if (draftLength < 120) {
    points.push("문단 길이가 조금 짧아요. 이유나 예시를 한두 문장 더 이어 보세요.");
  } else {
    points.push("문단 길이는 괜찮아요. 이제 연결어로 흐름을 더 매끄럽게 만들면 좋아요.");
  }

  if (missingFlags.length) {
    points.push("구조화 단계의 보완 포인트를 반영하면 글의 설득력이 더 살아나요.");
  } else {
    points.push("주장-근거-사례가 모두 보이기 때문에 읽는 사람이 이해하기 쉬워요.");
  }

  if (!CONNECTOR_LIBRARY.some((word) => session.draft.text.includes(word))) {
    points.push("연결어가 아직 적어요. '먼저', '예를 들어', '그래서'를 넣어 보면 좋아요.");
  } else {
    points.push("연결어를 이미 사용하고 있어 흐름이 끊기지 않아요.");
  }

  return {
    summary:
      "초등 고학년 수준에 맞춰 너무 어려운 문장을 피하고, 이유와 예시가 자연스럽게 이어지도록 다듬어 주는 단계예요.",
    points,
  };
}

function detectSensitiveSignals(text) {
  const normalized = (text || "").toLowerCase();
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

function buildDashboardMetrics() {
  const totalStudents = state.data.students.length;
  const weeklySessions = state.data.sessions.filter((session) => isWithinDays(session.startedAt, 7)).length;
  const completedReports = state.data.sessions.filter((session) => session.status === "completed").length;
  const flaggedSessions = state.data.sessions.filter((session) => session.safetyAlerts?.length).length;

  const bottleneckMap = new Map();
  state.data.sessions.forEach((session) => {
    const key = session.report?.bottleneck || "리포트 없음";
    bottleneckMap.set(key, (bottleneckMap.get(key) || 0) + 1);
  });

  const topBottlenecks = Array.from(bottleneckMap.entries())
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5);

  return {
    totalStudents,
    weeklySessions,
    completedReports,
    flaggedSessions,
    topBottlenecks,
  };
}

function buildAttentionStudents() {
  return state.data.sessions
    .filter((session) => session.report && session.report.bottleneck !== "안정형 기본 흐름 확보")
    .sort((left, right) => new Date(right.startedAt) - new Date(left.startedAt))
    .slice(0, 6)
    .map((session) => ({
      studentCode: getStudentById(session.studentId)?.nicknameOrCode || "학생",
      bottleneck: session.report.bottleneck,
      assignmentTitle: getAssignmentById(session.assignmentId)?.title || "과제",
    }));
}

function calculateProgress(currentStep) {
  const currentIndex = STEP_CONFIG.findIndex((step) => step.id === currentStep);
  if (currentIndex === -1) {
    return 0;
  }

  return Math.round(((currentIndex + 1) / STEP_CONFIG.length) * 100);
}

function scoreByLength(text, thresholds) {
  const length = (text || "").trim().length;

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
  const normalized = (text || "").toLowerCase();
  return AVOIDANCE_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function diffMinutes(startedAt, endedAt) {
  const diff = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  return Math.max(1, Math.round(diff / 60000));
}

function generateId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`;
}

function trimPeriod(text) {
  return (text || "").replace(/[.。]+$/g, "").trim();
}

function isWithinDays(dateValue, days) {
  const target = new Date(dateValue).getTime();
  const now = Date.now();
  return now - target <= days * 24 * 60 * 60 * 1000;
}

function formatDate(dateValue) {
  if (!dateValue) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
  }).format(new Date(dateValue));
}

function formatDateTime(dateValue) {
  if (!dateValue) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(dateValue));
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/"/g, "&quot;");
}
