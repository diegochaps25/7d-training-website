import { EXPERIENCE, GOALS, ROUTES, WEEKLY_HOURS, buildSummary, experienceLabel, goalLabel, hoursLabel } from "./copy.mjs";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+().\-\s]{7,40}$/;

function cleanLine(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

export function parseInquiry(input) {
  const body = input && typeof input === "object" ? input : {};
  const firstName = cleanLine(body.firstName);
  const lastName = cleanLine(body.lastName);
  const email = cleanLine(body.email).toLowerCase();
  const phoneRaw = cleanLine(body.phone);
  const experience = cleanLine(body.experience);
  const weeklyHours = cleanLine(body.weeklyHours);
  const goals = Array.isArray(body.goals) ? body.goals : [];

  if (!firstName || firstName.length > 80 || /[<>]/.test(firstName)) throw invalid("Enter your first name.");
  if (!lastName || lastName.length > 80 || /[<>]/.test(lastName)) throw invalid("Enter your last name.");
  if (!EMAIL.test(email) || email.length > 254) throw invalid("Enter a valid email address.");
  if (phoneRaw && (phoneRaw.length > 40 || !PHONE.test(phoneRaw))) {
    throw invalid("Enter a phone number using digits, spaces, and + - ( ).");
  }
  if (!EXPERIENCE.includes(experience)) throw invalid("Choose your experience level.");
  if (!WEEKLY_HOURS.includes(weeklyHours)) throw invalid("Choose how many hours you can train.");
  if (goals.length > GOALS.length) throw invalid("Choose a training goal from the list.");
  const uniqueGoals = [];
  for (const goal of goals) {
    const value = cleanLine(goal);
    if (!GOALS.includes(value)) throw invalid("Choose a training goal from the list.");
    if (!uniqueGoals.includes(value)) uniqueGoals.push(value);
  }
  if (body.consent !== true) throw invalid("Consent is required before we can save your assessment.");

  const summary = buildSummary(experience, weeklyHours, uniqueGoals);
  return {
    firstName,
    lastName,
    email,
    phone: phoneRaw || null,
    experience,
    weeklyHours,
    goals: uniqueGoals,
    ...summary,
  };
}

export function parseUpdate(input) {
  const body = input && typeof input === "object" ? input : {};
  const hasRoute = Object.prototype.hasOwnProperty.call(body, "route");
  const hasNote = Object.prototype.hasOwnProperty.call(body, "coachNote");
  if (!hasRoute && !hasNote) throw invalid("Choose a follow-up or add a note.");

  const patch = {};
  if (hasRoute) {
    const route = cleanLine(body.route);
    if (!ROUTES.includes(route)) throw invalid("Choose a valid follow-up.");
    patch.route = route;
  }
  if (hasNote) {
    const coachNote = String(body.coachNote ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
    if (coachNote.length > 2000) throw invalid("Keep the note under 2000 characters.");
    patch.coachNote = coachNote;
  }
  return patch;
}

export function presentInquiry(row) {
  const goals = asGoals(row.goals);
  return {
    id: row.id,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone || "",
    experience: row.experience,
    experienceLabel: experienceLabel(row.experience),
    weeklyHours: row.weekly_hours,
    hoursLabel: hoursLabel(row.weekly_hours),
    goals,
    goalLabels: goals.map((goal) => goalLabel(goal)),
    focus: row.summary_focus,
    structure: row.summary_structure,
    priorities: row.summary_priorities,
    suggestedRoute: row.suggested_route,
    route: row.route,
    coachNote: row.coach_note || "",
  };
}

export function presentAthlete(record) {
  return {
    firstName: record.firstName,
    focus: record.focus,
    structure: record.structure,
    priorities: record.priorities,
    suggestedRoute: record.suggestedRoute,
    nextSteps: record.nextSteps,
    followUp: record.followUp,
  };
}

function asGoals(value) {
  if (Array.isArray(value)) return value.map((goal) => String(goal));
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((goal) => String(goal));
    } catch {
      return [];
    }
  }
  return [];
}

function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}
