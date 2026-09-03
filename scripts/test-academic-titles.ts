import assert from "node:assert/strict";
import { isAcademicTitle, matchAcademicTitle } from "../lib/academicTitleFilter.ts";

const cases: [string, boolean, string | null][] = [
  ["Professor of Computer Science", true, "professor"],
  ["Doctoral Position at the Professorship of Marketing & Technology (TUM)", false, null],
  ["PhD Student in Condensed Matter Physics", false, null],
  ["Open Professorship in Artificial Intelligence", true, "professor"],
  ["Assistenzprofessur Tenure Track Informatik", true, "professor"],
  ["Wissenschaftliche Mitarbeiterin (80%)", true, "research_assistant"],
  ["Research Assistant in Machine Learning", true, "research_assistant"],
  ["Postdoctoral Fellow in Physics", true, "research_fellow"],
  ["Senior Lecturer in Economics", true, "dozent_lecturer"],
  ["Dozent:in für Informatik", true, "dozent_lecturer"],
  ["Projektleiter Forschung", true, "projektleiter"],
  ["Collaborateur scientifique", true, "research_assistant"],
  ["Maître d'enseignement et de recherche", true, "professor"],
  ["Chargé de cours en droit", true, "dozent_lecturer"],
  ["Docente di informatica", true, "dozent_lecturer"],
  ["Bando di concorso per una docenza a contratto in Diritto tributario", true, "dozent_lecturer"],
  ["Ricercatrice / Ricercatore in Metodi Digitali", true, "research_assistant"],
  ["Chercheur en biologie", true, "research_assistant"],
  ["Diplomassistent/in Zeitgeschichte", true, "research_assistant"],
  ["Assistente con Bachelor per il corso di laurea in Ingegneria civile", true, "research_assistant"],
  ["Assistant HES - BA Contemporary Dance", true, "research_assistant"],
  ["Professor UAS in Food Chemistry", true, "professor"],
  ["SNSF Professor", true, "professor"],
  ["Wiss. Mitarbeiter", true, "research_assistant"],
  ["IT Support Specialist", false, null],
  ["Gebäudetechniker HLKKSE", false, null],
  ["Praktikant:in Marketing", false, null],
  ["Lehrstelle Informatiker:in EFZ", false, null],
  ["Administrative Assistant", false, null],
  ["Jurist:in (Legal Counsel)", false, null],
];

let fail = 0;
for (const [title, expect, family] of cases) {
  const m = matchAcademicTitle(title);
  const okMatch = m.matched === expect;
  const okFamily = !expect || !family || m.family === family;
  if (!okMatch || !okFamily) {
    fail++;
    console.error("FAIL", { title, expect, family, got: m });
  } else {
    assert.equal(isAcademicTitle(title), expect);
  }
}

if (fail) {
  console.error(`${fail} failures`);
  process.exit(1);
}
console.log(`ok — ${cases.length} title cases`);
