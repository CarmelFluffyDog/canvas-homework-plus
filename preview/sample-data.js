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

export function buildHass({ studentCount = 3, overdueMode = "missing", daysAhead = 30, shared = true, legacy = false } = {}) {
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
    },
  };
}
