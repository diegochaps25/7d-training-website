export const COACHING_EMAIL = "coaching@7dtraining.com";
export const EXPERIENCE = ["beginner", "intermediate", "advanced", "elite"];
export const WEEKLY_HOURS = ["5-7", "8-12", "13-18", "19+"];
export const GOALS = ["triathlon", "swimming", "cycling", "running"];
export const ROUTES = ["pending", "short_assessment", "project_podium"];

const experienceLabels = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  elite: "Elite/Pro",
};

const hoursLabels = {
  "5-7": "5–7 hours per week",
  "8-12": "8–12 hours per week",
  "13-18": "13–18 hours per week",
  "19+": "19+ hours per week",
};

const goalLabels = {
  triathlon: "Triathlon",
  swimming: "Ocean Man / Open Water",
  cycling: "Cycling / MTB",
  running: "Marathon / Ultra",
};

const experienceInsights = {
  beginner:
    "Build a durable aerobic base first. We will emphasize consistency, technique, and injury prevention before intensity.",
  intermediate:
    "You are ready for structured periodization. We will identify limiters, balance load and recovery, and target race-specific gains.",
  advanced:
    "Focus shifts to optimization: sharper intensity distribution, race pacing, and data-driven adjustments from TrainingPeaks.",
  elite:
    "We will refine peaking, race execution, and marginal gains across swim, bike, and run while protecting recovery quality.",
};

const timeInsights = {
  "5-7": "With 5–7 hours/week, expect 3–5 quality sessions prioritizing key workouts and smart recovery days.",
  "8-12": "With 8–12 hours/week, we can balance all three disciplines well — ideal for Olympic and 70.3 build phases.",
  "13-18": "With 13–18 hours/week, long sessions and race-specific blocks become sustainable for Ironman-level goals.",
  "19+": "With 19+ hours/week, we will carefully manage intensity and recovery so volume converts into performance, not fatigue.",
};

export function experienceLabel(value) {
  return experienceLabels[value] || value;
}

export function hoursLabel(value) {
  return hoursLabels[value] || value;
}

export function goalLabel(value) {
  return goalLabels[value] || value;
}

export function suggestRoute(experience, weeklyHours) {
  if (experience === "beginner" && (weeklyHours === "5-7" || weeklyHours === "8-12")) {
    return "project_podium";
  }
  return "short_assessment";
}

export function buildSummary(experience, weeklyHours, goals) {
  const route = suggestRoute(experience, weeklyHours);
  const priorities = goals.length
    ? `Primary focus: ${goals.map((goal) => goalLabel(goal)).join(", ")}. Your plan will prioritize these disciplines while keeping supporting fitness balanced.`
    : "We will clarify your primary race goals on follow-up and structure the plan around them.";
  const nextSteps =
    route === "project_podium"
      ? "Your experience and weekly time fit Project Podium. You can start structured training in the app now, and a coach can still review these answers."
      : "A coach will review these answers and email you a short assessment with the next step for your training.";
  return {
    suggestedRoute: route,
    focus: experienceInsights[experience],
    structure: timeInsights[weeklyHours],
    priorities,
    nextSteps,
    followUp: `We saved your assessment. We'll follow up from ${COACHING_EMAIL}. You can also message us on WhatsApp.`,
  };
}
