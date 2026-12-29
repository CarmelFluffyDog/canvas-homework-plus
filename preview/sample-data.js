/* Invented preview data. Names, courses, and assignments are fictional. */

export const PREVIEW_NOW = "2026-12-29T09:30:00";

const STUDENTS = [
  { id: 101, name: "Maya Chen", short_name: "Maya", sortable_name: "Chen, Maya" },
  { id: 102, name: "Jordan Hale", short_name: "Jordan", sortable_name: "Hale, Jordan" },
  { id: 103, name: "Samira Okonkwo", short_name: "Samira", sortable_name: "Okonkwo, Samira" },
];

const COURSES = [
  { id: 201, student: 101, name: "Algebra II" },
  { id: 202, student: 101, name: "English 10" },
  { id: 203, student: 101, name: "Biology" },
  { id: 204, student: 101, name: "World History" },
  { id: 205, student: 101, name: "Spanish II" },
  { id: 206, student: 101, name: "Studio Art" },
  { id: 301, student: 102, name: "Geometry" },
  { id: 302, student: 102, name: "English 9" },
  { id: 303, student: 102, name: "Earth Science" },
  { id: 304, student: 102, name: "Civics" },
  { id: 305, student: 102, name: "Concert Band" },
  { id: 401, student: 103, name: "Precalculus" },
  { id: 402, student: 103, name: "AP Literature" },
  { id: 403, student: 103, name: "Chemistry" },
  { id: 404, student: 103, name: "US History" },
  { id: 405, student: 103, name: "French III" },
  { id: 406, student: 103, name: "Computer Science" },
];

function due(dayOffset, hour, minute = 0) {
  const date = new Date(PREVIEW_NOW);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

const ASSIGNMENTS = [
  // Maya Chen
  { id: 1001, course_id: 201, name: "Quadratic graphs problem set", due_at: due(0, 15, 0), points_possible: 25, description: "<p>Graph each quadratic and label the vertex, axis of symmetry, and intercepts.</p>" },
  { id: 1002, course_id: 201, name: "Factoring warm-up", due_at: due(3, 8, 30), points_possible: 10, description: "Ten factoring problems. Show each step." },
  { id: 1003, course_id: 201, name: "Unit 5 review packet", due_at: due(6, 15, 0), points_possible: 40, description: "Complete the review packet before Friday's quiz." },
  { id: 1004, course_id: 202, name: "Poetry annotation", due_at: due(1, 9, 0), points_possible: 15, description: "Annotate the two poems and write a short comparison." },
  { id: 1005, course_id: 202, name: "Personal narrative draft", due_at: due(-1, 23, 59), points_possible: 50, missing: true, description: "Submit the full draft. Peer review is tomorrow." },
  { id: 1006, course_id: 203, name: "Cell lab conclusion", due_at: due(0, 11, 45), points_possible: 20, description: "Write the conclusion using claim, evidence, and reasoning." },
  { id: 1007, course_id: 203, name: "Microscope sketch", due_at: due(4, 14, 0), points_possible: null, description: "Ungraded practice sketch. Completion still counts." },
  { id: 1008, course_id: 204, name: "Silk Road map labels", due_at: due(2, 10, 0), points_possible: 12, description: "Label trade cities and two goods on the blank map." },
  { id: 1009, course_id: 205, name: "Oral practice recording", due_at: due(5, 16, 0), points_possible: 30, description: "Record a two-minute conversation using this week's verbs." },
  { id: 1010, course_id: 206, name: "Value scale studies", due_at: due(1, 13, 0), points_possible: 10, description: "Finish the five-step value scale in pencil." },
  { id: 1011, course_id: 206, name: "Sketchbook check-in", due_at: due(7, 9, 0), points_possible: 8, description: "Bring the sketchbook with three new studies." },
  { id: 1012, course_id: 201, name: "Systems of equations quiz", due_at: due(8, 15, 0), points_possible: 30, description: "Quiz on solving systems by graphing and substitution." },
  { id: 1013, course_id: 203, name: "Genetics Punnett squares", due_at: due(9, 11, 45), points_possible: 20, description: "Complete the Punnett square practice and answer the questions." },
  { id: 1014, course_id: 204, name: "Renaissance timeline", due_at: due(11, 10, 0), points_possible: 15, description: "Build a timeline of ten Renaissance events." },
  { id: 1015, course_id: 202, name: "Narrative final draft", due_at: due(21, 9, 0), points_possible: 50, description: "Submit the revised final draft." },
  { id: 1016, course_id: 205, name: "Culture presentation", due_at: due(22, 16, 0), points_possible: 40, description: "Present a five-minute talk about a Spanish-speaking country." },

  // Jordan Hale
  { id: 2001, course_id: 301, name: "Triangle congruence proofs", due_at: due(0, 14, 30), points_possible: 20, description: "Prove the three assigned congruence statements." },
  { id: 2002, course_id: 301, name: "Construction practice", due_at: due(4, 8, 0), points_possible: null, description: "Practice constructions. No points, but bring the work." },
  { id: 2003, course_id: 302, name: "Vocabulary in context", due_at: due(1, 10, 15), points_possible: 10, description: "Use each vocabulary word in an original sentence." },
  { id: 2004, course_id: 302, name: "Short story questions", due_at: due(3, 10, 15), points_possible: 18, description: "Answer the questions in complete sentences." },
  { id: 2005, course_id: 303, name: "Rock cycle diagram", due_at: due(0, 9, 0), points_possible: 15, description: "Draw and label the rock cycle with one example of each change." },
  { id: 2006, course_id: 303, name: "Weather station notes", due_at: due(2, 9, 0), points_possible: 12, description: "Record three days of observations." },
  { id: 2007, course_id: 304, name: "Bill-to-law flowchart", due_at: due(5, 11, 0), points_possible: 25, description: "Show each step and one place a bill can stall." },
  { id: 2008, course_id: 305, name: "Scale sheet", due_at: due(-2, 15, 0), points_possible: 5, description: "Concert B-flat scale, two octaves." },
  { id: 2009, course_id: 305, name: "Practice log", due_at: due(6, 18, 0), points_possible: 10, description: "Log 80 minutes of practice across the week." },
  { id: 2010, course_id: 301, name: "Quiz corrections", due_at: due(7, 8, 0), points_possible: 8, description: "Correct missed quiz items and explain the error." },
  { id: 2011, course_id: 302, name: "Book club discussion prep", due_at: due(8, 10, 15), points_possible: 12, description: "Prepare two discussion questions for book club." },
  { id: 2012, course_id: 303, name: "Plate tectonics poster", due_at: due(10, 9, 0), points_possible: 25, description: "Make a poster showing the three plate boundary types." },
  { id: 2013, course_id: 305, name: "Winter concert music check", due_at: due(12, 18, 0), points_possible: 20, description: "Play the concert pieces for a grade." },
  { id: 2014, course_id: 304, name: "Local government interview", due_at: due(23, 11, 0), points_possible: 30, description: "Interview a local official or summarize a council meeting." },

  // Samira Okonkwo
  { id: 3001, course_id: 401, name: "Limits worksheet", due_at: due(0, 16, 0), points_possible: 30, description: "Evaluate each limit algebraically and check two with a graph." },
  { id: 3002, course_id: 401, name: "Continuity check", due_at: due(2, 16, 0), points_possible: 16, description: "Decide whether each function is continuous and justify." },
  { id: 3003, course_id: 402, name: "Close reading response", due_at: due(1, 8, 0), points_possible: 40, description: "Write 400 words on the assigned passage. Cite two quotations." },
  { id: 3004, course_id: 402, name: "Seminar notes", due_at: due(4, 8, 0), points_possible: null, description: "Bring annotated seminar notes. Completion only." },
  { id: 3005, course_id: 403, name: "Stoichiometry set", due_at: due(0, 13, 20), points_possible: 22, description: "Balance the equations and solve for the unknown mass." },
  { id: 3006, course_id: 403, name: "Lab safety quiz", due_at: due(3, 13, 20), points_possible: 10, description: "Online quiz. One attempt." },
  { id: 3007, course_id: 404, name: "Primary source brief", due_at: due(5, 9, 30), points_possible: 28, description: "Summarize the source and name the author's purpose." },
  { id: 3008, course_id: 405, name: "Listening journal", due_at: due(2, 12, 0), points_possible: 12, description: "Listen to the clip twice and answer in French." },
  { id: 3009, course_id: 406, name: "Loop tracing exercise", due_at: due(1, 15, 45), points_possible: 18, description: "Trace each loop and write the final printed output." },
  { id: 3010, course_id: 406, name: "Mini project proposal", due_at: due(7, 15, 45), points_possible: 35, description: "One-page proposal: goal, inputs, and a sample output." },
  { id: 3011, course_id: 404, name: "Chapter outline", due_at: due(-1, 9, 30), points_possible: 14, description: "Outline chapter 12 before the discussion." },
  { id: 3012, course_id: 401, name: "Derivatives introduction", due_at: due(8, 16, 0), points_possible: 24, description: "Find each derivative using the limit definition." },
  { id: 3013, course_id: 403, name: "Mole conversions lab", due_at: due(9, 13, 20), points_possible: 26, description: "Write up the mole conversion lab." },
  { id: 3014, course_id: 406, name: "Mini project milestone", due_at: due(12, 15, 45), points_possible: 20, description: "Show a working draft of the mini project." },
  { id: 3015, course_id: 402, name: "Essay outline", due_at: due(20, 8, 0), points_possible: 15, description: "Outline the literary analysis essay." },
];

// A class Maya (101) and Jordan (102) share, like siblings in the same period.
// Published the way the integration does since 1.0.5: the course once with
// student_ids, each assignment once with student_ids, and one submission per
// student so each sibling keeps their own status.
const SHARED_COURSE = { id: 501, name: "Physical Education", students: [101, 102] };
const SHARED_ASSIGNMENTS = [
  { id: 5001, name: "Fitness log week 14", due_at: due(0, 14, 0), points_possible: 20, description: "Log three activities and your heart rate for each." },
  { id: 5002, name: "Nutrition label worksheet", due_at: due(1, 14, 0), points_possible: 15, description: "Compare the labels of two snacks." },
  { id: 5003, name: "Mile run reflection", due_at: due(3, 14, 0), points_possible: 10, description: "Write a short reflection on your mile time." },
  { id: 5004, name: "Team sports rules quiz", due_at: due(8, 14, 0), points_possible: 25, description: "Quiz on basketball and volleyball rules." },
];
// Maya: fitness log missing, worksheet turned in. Jordan: fitness log graded, worksheet not turned in.
const SHARED_SUBMISSIONS = [
  { student: 101, assignment_id: 5001, workflow_state: "unsubmitted", missing: true },
  { student: 101, assignment_id: 5002, workflow_state: "submitted", submitted_at: due(-1, 18, 0) },
  { student: 101, assignment_id: 5003, workflow_state: "unsubmitted" },
  { student: 101, assignment_id: 5004, workflow_state: "unsubmitted" },
  { student: 102, assignment_id: 5001, workflow_state: "graded", submitted_at: due(-1, 9, 0), score: 20, grade: "20" },
  { student: 102, assignment_id: 5002, workflow_state: "unsubmitted" },
  { student: 102, assignment_id: 5003, workflow_state: "submitted", submitted_at: due(2, 9, 0) },
  { student: 102, assignment_id: 5004, workflow_state: "unsubmitted" },
];

function courseById(courseId) {
  return COURSES.find((course) => course.id === courseId);
}


function buildGradeHistory(endScore, drift, seed, days = 60) {
  const pts = [];
  const base = new Date(PREVIEW_NOW);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(d.getDate() - i);
    const pad = (v) => String(v).padStart(2, "0");
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const progress = (days - 1 - i) / Math.max(1, days - 1);
    const wave = Math.sin((i + seed * 3) * 0.42) * 1.4 + Math.cos((i + seed) * 0.19) * 0.8;
    const raw = i === 0 ? endScore : endScore - drift * (1 - progress) + wave * (1 - progress * 0.5);
    const clamped = Math.round(Math.max(52, Math.min(100, raw)) * 10) / 10;
    pts.push({ date: dateStr, score: clamped });
  }
  return pts;
}

// 21-day rolling change from the sample history; one course per student has a short
// history so the "since <date>" hint is exercised in previews.
function trend21(history, sid, courseId) {
  if (!history.length) return { trend_21d: null, trend_21d_since: null };
  let pts = history;
  const shortCourse = { "101": 205, "102": 304, "103": 406 }[String(sid)];
  if (Number(courseId) === shortCourse) pts = history.slice(-9);
  if (pts.length < 2) return { trend_21d: null, trend_21d_since: null };
  const last = pts[pts.length - 1];
  const lastDate = new Date(last.date + "T00:00:00");
  const target = lastDate.getTime() - 21 * 86400000;
  let baseline = null;
  for (const pt of pts.slice(0, -1)) {
    if (new Date(pt.date + "T00:00:00").getTime() <= target) baseline = pt;
  }
  let since = null;
  if (!baseline) {
    baseline = pts[0];
    since = baseline.date;
  }
  const out = { trend_21d: Math.round((last.score - baseline.score) * 10) / 10, trend_21d_since: since };
  if (since) out.history = pts;
  return out;
}

function letterFor(score) {
  if (score == null) return null;
  if (score >= 93) return "A";
  if (score >= 90) return "A-";
  if (score >= 87) return "B+";
  if (score >= 83) return "B";
  if (score >= 80) return "B-";
  if (score >= 77) return "C+";
  if (score >= 73) return "C";
  if (score >= 70) return "C-";
  if (score >= 60) return "D";
  return "F";
}

function buildParentGradesData(students, courses, maxCoursesPerStudent) {
  const GRADE_SEEDS = {
    201: { score: 88.4, drift: -2.8, trend7: -2.4, color: "#0072B2" },
    202: { score: 93.2, drift: 2.6, trend7: 1.4, color: "#E69F00", noLetter: true },
    203: { score: 91.5, drift: 3.1, trend7: 2.1, color: "#009E73" },
    204: { score: 84.0, drift: -1.9, trend7: -0.9, color: "#CC79A7", noLetter: true },
    205: { score: 95.8, drift: 1.5, trend7: 0.6, color: "#D55E00" },
    206: { score: null, drift: 0, trend7: null, color: "#56B4E9" }, // No grade yet
    301: { score: 78.5, drift: -4.2, trend7: -3.1, color: "#0072B2" },
    302: { score: 86.2, drift: 1.8, trend7: 1.2, color: "#E69F00" },
    303: { score: 89.0, drift: 2.4, trend7: 0.8, color: "#009E73" },
    304: { score: 82.4, drift: -1.1, trend7: 0.0, color: "#CC79A7" },
    305: { score: 96.5, drift: 1.0, trend7: 0.4, color: "#D55E00" },
    401: { score: 94.6, drift: 2.0, trend7: 1.1, color: "#0072B2" },
    402: { score: 91.8, drift: -0.8, trend7: -0.4, color: "#E69F00" },
    403: { score: 87.3, drift: -3.5, trend7: -1.8, color: "#009E73" },
    404: { score: 92.0, drift: 1.7, trend7: 0.9, color: "#CC79A7" },
    405: { score: 89.4, drift: 1.2, trend7: 0.5, color: "#D55E00" },
    406: { score: 97.2, drift: 2.8, trend7: 1.5, color: "#56B4E9" },
    501: { score: 94.0, drift: 1.4, trend7: 0.8, color: "#7B68EE" },
  };

  const studentIds = new Set(students.map((s) => String(s.id)));
  const courseGrades = [];
  const countPerStudent = {};
  courses.forEach((course, idx) => {
    const owners = Array.isArray(course.student_ids) && course.student_ids.length
      ? course.student_ids.map(String)
      : [String(course.student_id)];
    owners.forEach((sid) => {
      if (!studentIds.has(sid)) return;
      countPerStudent[sid] = (countPerStudent[sid] || 0) + 1;
      if (maxCoursesPerStudent && countPerStudent[sid] > maxCoursesPerStudent) return;
      const seed = GRADE_SEEDS[course.id] || { score: 88.0, drift: 1.0, trend7: 0.5, color: "#0072B2" };
      const score = seed.score == null ? null : (course.id === 501 && sid === "102" ? 83.5 : seed.score);
      const history = score == null ? [] : buildGradeHistory(score, seed.drift, idx + Number(sid), 60);
      // Some classes are percentage-only in Canvas (no letter grade), so the preview shows both.
      const letter = seed.noLetter ? null : letterFor(score);
      const studentObj = students.find((s) => String(s.id) === sid);
      courseGrades.push({
        student_id: sid,
        student_name: studentObj?.short_name || studentObj?.name || sid,
        course_id: String(course.id),
        course_name: course.name,
        color: seed.color,
        current_score: score,
        current_grade: letter,
        has_grade: score != null,
        grade_display: score != null ? (letter ? `${letter} (${score.toFixed(1)}%)` : `${score.toFixed(1)}%`) : "No grade yet",
        trend_7d: score == null ? null : seed.trend7,
        trend_30d: score == null ? null : Math.round(seed.drift * 10) / 10,
        history,
        ...trend21(history, sid, course.id),
      });
    });
  });

  const recentlyGraded = [
    // Maya (101)
    {
      student_id: "101", course_id: "201", course_name: "Algebra II", color: "#0072B2",
      assignment_id: "9001", assignment_name: "Chapter 4 Factoring Quiz",
      score: 33, points_possible: 50, percent: 66.0, grade: "D",
      graded_at: due(0, 7, 15), course_average: 88.4,
      comments: [
        { id: "c1", author: "Ms. Morales", comment: "Strong setup on the first half, but sign errors on the last three quadratics cost points. Retake review is Thursday after school.", created_at: due(0, 7, 16) },
      ],
    },
    {
      student_id: "101", course_id: "203", course_name: "Biology", color: "#009E73",
      assignment_id: "9002", assignment_name: "Mitosis Microscope Lab",
      score: 48, points_possible: 50, percent: 96.0, grade: "A",
      graded_at: due(-1, 16, 20), course_average: 91.5,
      comments: [
        { id: "c2", author: "Mr. Alvarez", comment: "Clear diagrams and well-supported conclusion.", created_at: due(-1, 16, 22) },
      ],
    },
    {
      student_id: "101", course_id: "202", course_name: "English 10", color: "#E69F00",
      assignment_id: "9003", assignment_name: "Argument Essay Outline",
      score: 28, points_possible: 30, percent: 93.3, grade: "A",
      graded_at: due(-2, 14, 10), course_average: 93.2,
      comments: [],
    },
    {
      student_id: "101", course_id: "204", course_name: "World History", color: "#CC79A7",
      assignment_id: "9004", assignment_name: "Trade Routes Document Analysis",
      score: 27, points_possible: 40, percent: 67.5, grade: "D+",
      graded_at: due(-3, 15, 45), course_average: 84.0,
      comments: [
        { id: "c3", author: "Mr. Kim", comment: "Needs direct quotes from at least two primary sources to earn full credit.", created_at: due(-3, 15, 48) },
      ],
    },
    {
      student_id: "101", course_id: "205", course_name: "Spanish II", color: "#D55E00",
      assignment_id: "9005", assignment_name: "Preterite Speaking Check",
      score: 20, points_possible: 20, percent: 100.0, grade: "A",
      graded_at: due(-4, 11, 0), course_average: 95.8,
      comments: [],
    },
    // Jordan (102)
    {
      student_id: "102", course_id: "301", course_name: "Geometry", color: "#0072B2",
      assignment_id: "9101", assignment_name: "Triangle Proofs Quiz",
      score: 29, points_possible: 45, percent: 64.4, grade: "D",
      graded_at: due(0, 8, 0), course_average: 78.5,
      comments: [
        { id: "c4", author: "Ms. Patel", comment: "Review SAS vs ASA postulates before Friday's unit test.", created_at: due(0, 8, 5) },
      ],
    },
    {
      student_id: "102", course_id: "303", course_name: "Earth Science", color: "#009E73",
      assignment_id: "9102", assignment_name: "Plate Tectonics Model",
      score: 36, points_possible: 40, percent: 90.0, grade: "A-",
      graded_at: due(-2, 11, 30), course_average: 89.0,
      comments: [],
    },
    // Samira (103)
    {
      student_id: "103", course_id: "403", course_name: "Chemistry", color: "#009E73",
      assignment_id: "9201", assignment_name: "Stoichiometry Practice Quiz",
      score: 36, points_possible: 50, percent: 72.0, grade: "C-",
      graded_at: due(-1, 14, 0), course_average: 87.3,
      comments: [
        { id: "c5", author: "Dr. Osei", comment: "Watch limiting-reactant unit conversions.", created_at: due(-1, 14, 1) },
      ],
    },
    {
      student_id: "103", course_id: "406", course_name: "Computer Science", color: "#56B4E9",
      assignment_id: "9202", assignment_name: "Recursion Lab",
      score: 50, points_possible: 50, percent: 100.0, grade: "A",
      graded_at: due(-2, 10, 15), course_average: 97.2,
      comments: [],
    },
  ].filter((r) => studentIds.has(r.student_id));

  const missingWork = [
    { student_id: "101", course_id: "202", course_name: "English 10", color: "#E69F00", assignment_id: "1005", assignment_name: "Personal narrative draft", due_at: due(-1, 23, 59), days_late: 1, points_possible: 50 },
    { student_id: "101", course_id: "204", course_name: "World History", color: "#CC79A7", assignment_id: "1009", assignment_name: "Chapter 7 reading reflection", due_at: due(-4, 15, 0), days_late: 4, points_possible: 25, score: 0 },
    { student_id: "102", course_id: "301", course_name: "Geometry", color: "#0072B2", assignment_id: "2002", assignment_name: "Parallel lines packet", due_at: due(-3, 15, 0), days_late: 3, points_possible: 40 },
    { student_id: "102", course_id: "304", course_name: "Civics", color: "#CC79A7", assignment_id: "2008", assignment_name: "Bill of Rights summary", due_at: due(-2, 15, 0), days_late: 2, points_possible: 20 },
  ].filter((m) => studentIds.has(m.student_id));

  const upcomingBig = [
    { student_id: "101", course_id: "201", course_name: "Algebra II", color: "#0072B2", assignment_id: "9501", assignment_name: "Unit 5 Quadratics Exam", due_at: due(6, 15, 0), points_possible: 100, is_major: true, major_tag: "Exam" },
    { student_id: "101", course_id: "203", course_name: "Biology", color: "#009E73", assignment_id: "9502", assignment_name: "Genetics Research Project", due_at: due(10, 15, 0), points_possible: 80, is_major: true, major_tag: "Project" },
    { student_id: "101", course_id: "204", course_name: "World History", color: "#CC79A7", assignment_id: "9503", assignment_name: "Silk Road Unit Test", due_at: due(8, 14, 0), points_possible: 75, is_major: true, major_tag: "Test" },
    { student_id: "101", course_id: "202", course_name: "English 10", color: "#E69F00", assignment_id: "9504", assignment_name: "Poetry Comparative Essay", due_at: due(12, 23, 59), points_possible: 60, is_major: false, major_tag: null },
    { student_id: "102", course_id: "301", course_name: "Geometry", color: "#0072B2", assignment_id: "9601", assignment_name: "Congruence Unit Test", due_at: due(5, 14, 0), points_possible: 100, is_major: true, major_tag: "Test" },
    { student_id: "102", course_id: "303", course_name: "Earth Science", color: "#009E73", assignment_id: "9602", assignment_name: "Volcanoes Group Project", due_at: due(9, 15, 0), points_possible: 60, is_major: true, major_tag: "Project" },
    { student_id: "103", course_id: "401", course_name: "Precalculus", color: "#0072B2", assignment_id: "9701", assignment_name: "Trigonometry Midterm Exam", due_at: due(7, 10, 0), points_possible: 120, is_major: true, major_tag: "Exam" },
    { student_id: "103", course_id: "403", course_name: "Chemistry", color: "#009E73", assignment_id: "9702", assignment_name: "Reaction Rates Lab Quiz", due_at: due(4, 13, 0), points_possible: 50, is_major: true, major_tag: "Quiz" },
  ].filter((u) => studentIds.has(u.student_id));

  const studentSummaries = students.map((s) => {
    const sid = String(s.id);
    const sg = courseGrades.filter((g) => g.student_id === sid && g.current_score != null);
    const avg = sg.length ? Math.round((sg.reduce((a, b) => a + b.current_score, 0) / sg.length) * 10) / 10 : null;
    const sm = missingWork.filter((m) => m.student_id === sid);
    const sr = recentlyGraded.filter((r) => r.student_id === sid);
    const su = upcomingBig.filter((u) => u.student_id === sid);
    return {
      student_id: sid,
      student_name: s.short_name || s.name,
      overall_average: avg,
      graded_course_count: sg.length,
      total_course_count: courseGrades.filter((g) => g.student_id === sid).length,
      missing_count: sm.length,
      missing_points: sm.reduce((a, b) => a + b.points_possible, 0),
      recently_graded_count: sr.length,
      recently_graded_7d_count: sr.length,
      upcoming_big_count: su.length,
    };
  });

  return { courseGrades, recentlyGraded, missingWork, upcomingBig, studentSummaries };
}

export function buildHass({ studentCount = 3, overdueMode = "missing", daysAhead = 30, legacy = false, shared = true, maxCoursesPerStudent = null } = {}) {
  const students = STUDENTS.slice(0, studentCount);
  const studentIds = new Set(students.map((student) => student.id));
  const courses = COURSES.filter((course) => studentIds.has(course.student)).map((course) => ({
    id: course.id,
    name: course.name,
    student_id: String(course.student),
    enrollments: [{ user_id: course.student }],
    term: { start_at: "2026-08-15T00:00:00Z", end_at: "2027-06-10T00:00:00Z" },
  }));

  const includeShared = shared && studentIds.has(101) && studentIds.has(102);
  const sharedStudents = SHARED_COURSE.students.map(String);
  if (includeShared) {
    // Legacy (1.0.4) data repeated the shared course and its assignments once
    // per observed student, each copy tagged with that student.
    // In legacy data the shared course came back once per observed student in
    // each student's course list, so each student got it twice.
    const copies = legacy
      ? [...SHARED_COURSE.students, ...SHARED_COURSE.students]
      : [SHARED_COURSE.students[0]];
    copies.forEach((student) => {
      courses.push({
        id: SHARED_COURSE.id,
        name: SHARED_COURSE.name,
        student_id: String(student),
        ...(legacy ? {} : { student_ids: sharedStudents }),
        enrollments: [{ user_id: student }],
      });
    });
  }

  const assignments = ASSIGNMENTS.filter((assignment) => {
    const course = courseById(assignment.course_id);
    return course && studentIds.has(course.student);
  }).map((assignment) => {
    const course = courseById(assignment.course_id);
    const student = STUDENTS.find((item) => item.id === course.student);
    return {
      id: assignment.id,
      name: assignment.name,
      description: assignment.description,
      course_id: assignment.course_id,
      course_name: course.name,
      student_id: String(student.id),
      student_name: student.name,
      due_at: assignment.due_at,
      points_possible: assignment.points_possible,
      missing: Boolean(assignment.missing),
      html_url: `https://canvas.example.edu/courses/${assignment.course_id}/assignments/${assignment.id}`,
      submission_status: assignment.missing ? "missing" : "unsubmitted",
      has_submitted_submissions: false,
    };
  });

  const submissions = assignments
    .filter((assignment) => assignment.missing)
    .map((assignment) => ({
      assignment_id: assignment.id,
      student_id: assignment.student_id,
      workflow_state: "unsubmitted",
      missing: true,
      late: false,
      submitted_at: null,
      score: null,
      grade: null,
    }));

  if (includeShared) {
    const copies = legacy
      ? [...SHARED_COURSE.students, ...SHARED_COURSE.students].map(String)
      : [null];
    copies.forEach((owner) => {
      SHARED_ASSIGNMENTS.forEach((assignment) => {
        assignments.push({
          id: assignment.id,
          name: assignment.name,
          description: assignment.description,
          course_id: SHARED_COURSE.id,
          course_name: SHARED_COURSE.name,
          ...(owner ? { student_id: owner } : { student_ids: sharedStudents }),
          due_at: assignment.due_at,
          points_possible: assignment.points_possible,
          missing: false,
          html_url: `https://canvas.example.edu/courses/${SHARED_COURSE.id}/assignments/${assignment.id}`,
          has_submitted_submissions: false,
        });
      });
    });
    SHARED_SUBMISSIONS.forEach((submission) => {
      submissions.push({
        assignment_id: submission.assignment_id,
        course_id: SHARED_COURSE.id,
        student_id: String(submission.student),
        user_id: submission.student,
        workflow_state: submission.workflow_state,
        missing: Boolean(submission.missing),
        late: false,
        submitted_at: submission.submitted_at || null,
        score: submission.score ?? null,
        grade: submission.grade ?? null,
      });
    });
  }

  const parentGrades = buildParentGradesData(students, courses, maxCoursesPerStudent);

  return {
    canvasPreviewNow: PREVIEW_NOW,
    states: {
      "sensor.canvas_students": {
        state: students.length,
        attributes: { student: students, student_count: students.length, overdue_mode: overdueMode, days_ahead: daysAhead },
      },
      "sensor.canvas_courses": {
        state: courses.length,
        attributes: { course: courses, course_count: courses.length, overdue_mode: overdueMode, days_ahead: daysAhead },
      },
      "sensor.canvas_assignments": {
        state: assignments.length,
        attributes: {
          assignment: assignments,
          assignments,
          assignment_count: assignments.length,
          overdue_mode: overdueMode,
          days_ahead: daysAhead,
        },
      },
      "sensor.canvas_submissions": {
        state: submissions.length,
        attributes: { submission: submissions, submission_count: submissions.length, overdue_mode: overdueMode, days_ahead: daysAhead },
      },
      "sensor.canvas_grades": {
        state: parentGrades.courseGrades.length,
        attributes: {
          course_grades: parentGrades.courseGrades,
          recently_graded: parentGrades.recentlyGraded,
          missing_work: parentGrades.missingWork,
          upcoming_big: parentGrades.upcomingBig,
          student_summaries: parentGrades.studentSummaries,
          school_url: "https://canvas.example.edu",
        },
      },
    },
  };
}
