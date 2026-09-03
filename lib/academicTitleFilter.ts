/**
 * Keep only academic / teaching / research-staff titles typical of Swiss HE careers.
 * Matching is multilingual (DE / EN / FR / IT) with gendered and inclusive orthography variants.
 */

export type AcademicTitleMatch = {
  matched: boolean;
  /** First pattern family that matched (for debugging / UI notes). */
  family?: string;
};

/** Strip common noise so gender markers and punctuation do not break keyword checks. */
export function normalizeAcademicTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(m\/w\/d\)|\(w\/m\/d\)|\(m\/w\)|\(w\/m\)|\(f\/m\/d\)|\(all genders\)|\(h\/f\/d\)|\(h\/f\)/gi, " ")
    .replace(/[*:·]/g, " ")
    .replace(/[_/|,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Family = { id: string; patterns: RegExp[] };

/**
 * Titles that mention a chair (“at the Professorship of …”) but are clearly doctoral / student roles.
 * Rejected unless a stronger positive family also matches (e.g. postdoc).
 */
const DOCTORAL_STUDENT_RE =
  /\b(?:doctoral|doktorats?|phd|ph\.?d\.?)\s+(?:student|students|position|positions|candidate|candidates|stelle|stellen)\b|\bdoktorand(?:in|en|innen)?\b|\bphd\s+opportunity\b/;

/**
 * Pattern families cover the user’s core roles plus orthographic / translation variants.
 * Order matters only for which `family` label is returned first.
 */
const FAMILIES: Family[] = [
  {
    id: "professor",
    patterns: [
      /\bprofessur(?:en|enstelle|sstelle)?\b/,
      /\b(?:assistant|associate|full|adjunct|visiting|open)\s+professors?(?:hip|ships)?\b/,
      /\bprofessors?(?:hip|ships)?\b(?!\s+of\b)/,
      /\bopen\s+professorships?\b/,
      /\bprofesseu(?:r|re|rs|res)\b/,
      /\bprofessor(?:e|i|essa|esse)?\b/,
      /\bgastprofessor(?:in)?\b/,
      /\btenure[-\s]?track\b/,
      /\bordinariat\b/,
      /\b(?:ausser|au[sß]er)ordentliche[nr]?\s+professor(?:in)?\b/,
      /\bordentliche[nr]?\s+professor(?:in)?\b/,
      /\bsnsf\s+professor(?:ship)?\b/,
      /\bsnf[-\s]?professur\b/,
      /\bma[iî]tre\s+d[e']?\s*enseignement\b/,
      /\bprivatdozent(?:in)?\b/,
      /\bprofessor(?:in)?\s+uas\b/,
      /\bprofesseur(?:e)?\s+hes\b/,
    ],
  },
  {
    id: "dozent_lecturer",
    patterns: [
      /\bdozent(?:in|en|innen)?\b/,
      /\bdozierende[rn]?\b/,
      /\bgastdozent(?:in)?\b/,
      /\blecturers?\b/,
      /\bsenior\s+lecturers?\b/,
      /\bprincipal\s+lecturers?\b/,
      /\bguest\s+lecturers?\b/,
      /\blektor(?:in|en|innen)?\b/,
      /\blehrauftrag(?:e|s)?\b/,
      /\blehrbeauftragte[rn]?\b/,
      /\bcharg[eé]e?\s+de\s+cours\b/,
      /\bma[iî]tre[s]?\s+(?:assistant|assistante|assistants)\b/,
      /\bdocente[si]?\b/,
      /\bdocenza\b/,
      /\blettore\b/,
      /\blettrice\b/,
      /\bteaching\s+(?:fellow|faculty|staff)\b/,
      /\binstructor\b/,
      /\bfaculty\s+(?:position|member|opening|role)\b/,
    ],
  },
  {
    id: "research_assistant",
    patterns: [
      /\bresearch\s+assistants?\b/,
      /\bresearch\s+associates?\b/,
      /\bscientific\s+(?:assistant|associate|collaborator|staff|employee)s?\b/,
      /\bwissenschaftliche[rn]?\s+mitarbeiter(?:in|innen)?\b/,
      /\bwissenschaftliche\s+assistenz\b/,
      /\bwissensch\.?\s*mitarbeitende[rn]?\b/,
      /\bwiss\.?\s*mitarbeiter(?:in)?\b/,
      /\bwiss\.?\s*mitarbeitende[rn]?\b/,
      /\bmitarbeiter(?:in)?\s+wissenschaft\b/,
      /\bcollaborat(?:eur|rice|eurs|rices)\s+scientifique[s]?\b/,
      /\bcollaborator(?:e|i)\s+scientific[oi]\b/,
      /\bassistent(?:in|en|innen)?\s+(?:forschung|wissenschaft|research)\b/,
      /\bdiplomassistent(?:in|en|innen)?\b/,
      /\bassistent[ei]?\s+(?:con\s+)?bachelor\b/,
      /\bassistants?\s+(?:e\s+)?hes\b/,
      /\bassistentes?\s+hes\b/,
      /\bresearch\s+scientist[s]?\b/,
      /\bwissenschaftliche[rn]?\s+angestellte[rn]?\b/,
      /\bricercator(?:e|i|rice)?\b/,
      /\bchercheurs?\b/,
      /\bchercheuses?\b/,
      /\bchercheure?s?\b/,
    ],
  },
  {
    id: "research_fellow",
    patterns: [
      /\bresearch\s+fellows?\b/,
      /\bsenior\s+research\s+fellows?\b/,
      /\bpost[-\s]?docs?\b/,
      /\bpostdoktorand(?:in|en|innen)?\b/,
      /\bpostdoctoral(?:\s+(?:fellow|researcher|scientist|associate|position|fellowship))?\b/,
      /\bpostdoktorat\b/,
      /\bforschungsstipendiat(?:in)?\b/,
      /\bresearch\s+fellowships?\b/,
    ],
  },
  {
    id: "projektleiter",
    patterns: [
      /\bprojektleiter(?:in|innen)?\b/,
      /\bprojektleitung\b/,
      /\bproject\s+leaders?\b/,
      /\bproject\s+leads?\b/,
      /\bresearch\s+project\s+(?:manager|leader|lead)s?\b/,
      /\bproject\s+manager[s]?\b/,
      /\bchef(?:fe)?[s]?\s+de\s+projet\b/,
      /\bresponsabile\s+(?:di\s+)?progetto\b/,
      /\bprincipal\s+investigators?\b/,
      /\bco[-\s]?principal\s+investigators?\b/,
      /\bprojektverantwortliche[rn]?\b/,
      /\bwork\s+package\s+leader\b/,
    ],
  },
];

function matchesProfessorChairAffiliationOnly(n: string): boolean {
  return (
    /\bat\s+(?:the\s+)?professorship\s+of\b/.test(n) ||
    /\ban\s+der\s+professur\b/.test(n) ||
    /\bbei\s+der\s+professur\b/.test(n) ||
    /\bat\s+the\s+chair\s+of\b/.test(n)
  );
}

/**
 * Returns whether a job title looks like a professorship-track / academic staff role.
 */
export function matchAcademicTitle(title: string): AcademicTitleMatch {
  const n = normalizeAcademicTitle(title);
  if (!n) return { matched: false };

  const isDoctoralStudent = DOCTORAL_STUDENT_RE.test(n);
  const chairOnly = matchesProfessorChairAffiliationOnly(n);

  for (const family of FAMILIES) {
    for (const re of family.patterns) {
      if (!re.test(n)) continue;

      if (isDoctoralStudent && family.id === "professor") continue;
      if (isDoctoralStudent && family.id === "projektleiter") continue;
      if (chairOnly && family.id === "professor") continue;

      return { matched: true, family: family.id };
    }
  }

  if (!isDoctoralStudent && /\b(?:open|ausgeschriebene[rn]?)\s+professur/.test(n)) {
    return { matched: true, family: "professor" };
  }

  return { matched: false };
}

export function isAcademicTitle(title: string): boolean {
  return matchAcademicTitle(title).matched;
}

export function filterJobsByAcademicTitle<T extends { title: string }>(
  jobs: T[],
): { kept: T[]; dropped: number; byFamily: Record<string, number> } {
  const kept: T[] = [];
  const byFamily: Record<string, number> = {};
  let dropped = 0;
  for (const job of jobs) {
    const m = matchAcademicTitle(job.title);
    if (!m.matched) {
      dropped++;
      continue;
    }
    kept.push(job);
    const key = m.family || "other";
    byFamily[key] = (byFamily[key] || 0) + 1;
  }
  return { kept, dropped, byFamily };
}

/** Human-readable summary of covered title families (for README / UI). */
export const ACADEMIC_TITLE_COVERAGE_NOTE =
  "Keeps titles matching professor / Professur, Dozent / lecturer / senior lecturer, " +
  "research assistant / Wiss. Mitarbeiter / collaborateur scientifique, " +
  "research fellow / postdoc, and Projektleiter / project leader (DE/EN/FR/IT variants).";
