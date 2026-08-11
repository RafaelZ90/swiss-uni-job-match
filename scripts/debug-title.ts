import { matchAcademicTitle } from "../lib/academicTitleFilter";

const titles = [
  "Laboringenieur:in Leistungselektronik und Antriebssysteme (m/w/d) 80%-100%, Zürich, befristet 07.07.",
  "Postdoctoral and PhD Positions in Neurotechnology",
  "Doctoral Position at the Professorship of Marketing",
];
for (const t of titles) {
  console.log(JSON.stringify(matchAcademicTitle(t)), "|", t.slice(0, 80));
}
