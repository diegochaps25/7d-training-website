import { randomUUID } from "node:crypto";
import { sql } from "./db.mjs";
import { presentAthlete, presentInquiry, parseInquiry, parseUpdate } from "./validate.mjs";

const LIST_LIMIT = 200;

export async function createInquiry(input) {
  const record = parseInquiry(input);
  const id = randomUUID();
  await sql(
    `insert into assessment_inquiries (
      id, first_name, last_name, email, phone, experience, goals, weekly_hours, consent,
      summary_focus, summary_structure, summary_priorities, suggested_route
    ) values (
      $1, $2, $3, $4, $5, $6, $7::jsonb, $8, true, $9, $10, $11, $12
    )`,
    [
      id,
      record.firstName,
      record.lastName,
      record.email,
      record.phone,
      record.experience,
      JSON.stringify(record.goals),
      record.weeklyHours,
      record.focus,
      record.structure,
      record.priorities,
      record.suggestedRoute,
    ],
  );
  return presentAthlete(record);
}

export async function listInquiries() {
  const rows = await sql(
    `select id, created_at, updated_at, first_name, last_name, email, phone, experience,
            goals, weekly_hours, summary_focus, summary_structure, summary_priorities,
            suggested_route, route, coach_note
     from assessment_inquiries
     order by created_at desc
     limit $1`,
    [LIST_LIMIT],
  );
  return rows.map(presentInquiry);
}

export async function updateInquiry(id, input) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    const error = new Error("Assessment not found.");
    error.status = 404;
    throw error;
  }
  const patch = parseUpdate(input);
  const rows = await sql(
    `update assessment_inquiries
     set route = coalesce($2, route),
         coach_note = coalesce($3, coach_note),
         updated_at = now()
     where id = $1
     returning id, created_at, updated_at, first_name, last_name, email, phone, experience,
               goals, weekly_hours, summary_focus, summary_structure, summary_priorities,
               suggested_route, route, coach_note`,
    [id, patch.route ?? null, patch.coachNote ?? null],
  );
  if (!rows[0]) {
    const error = new Error("Assessment not found.");
    error.status = 404;
    throw error;
  }
  return presentInquiry(rows[0]);
}
