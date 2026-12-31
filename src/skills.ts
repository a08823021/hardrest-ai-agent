// Built-in skills: hardrest's own default skill set.
//
// A skill is a named block of working method that ships with hardrest
// itself, not a user file. Default skills load into the coding and
// bug-hunter postures automatically. The user can pick skills in
// config (`"skills": ["bug-hunter"]`), with HARDREST_SKILLS
// (comma-separated, `none` disables all), or by posture: the
// bug-hunter posture always carries the bug-hunter skill in full.

export interface BuiltinSkill {
  name: string;
  description: string;
  /** Loads automatically in the coding posture. */
  default: boolean;
  content: string;
}

const bugHunterSkill: BuiltinSkill = {
  name: 'bug-hunter',
  description:
    'Bug hunting with the bundled bug-hunter MCP: CVE/PoC intel from Exploit-DB, ' +
    'Sploitus, Rapid7 DB, trickest/cve, PoC-in-GitHub, Nuclei templates, and Metasploit.',
  default: true,
  content: `## Skill: bug-hunter (built-in, default)

You hunt bugs. The bundled bug-hunter MCP server gives you live
vulnerability and PoC intel with no API key. Its tools appear as
mcp__bug-hunter__<tool> when the server binary is installed:

- cve_lookup: one CVE across every source at once. Start here for any CVE.
- poc_search: keyword PoC search across Exploit-DB and Sploitus.
- exploitdb_search / exploitdb_raw: Exploit-DB metadata, then full PoC code by id.
- sploitus_search: aggregated exploits and tools; results can embed PoC text. Attribute Sploitus when you quote it.
- rapid7_vulns / rapid7_modules: CVE triage data (CVSS, EPSS, KEV, exploited-in-the-wild, Metasploit coverage) and module search.
- trickest_poc / poc_in_github: PoC links and PoC repos for one CVE.
- nuclei_cves / nuclei_search / nuclei_show: detection templates, by CVE or keyword.
- metasploit_search / metasploit_show: local modules; check-capable modules first.
- sources_update / sources_status: clone or refresh the Nuclei and Metasploit locals, and report source state.

Working method:
1. Identify the target stack first: product, version, exposed surface. Version data comes from the target, not from memory.
2. Pull intel before you theorize: cve_lookup for known CVEs, poc_search for the product, rapid7_vulns for triage order (KEV and exploited-in-the-wild first, then EPSS, then CVSS).
3. Rank hypotheses by evidence: known-exploited and public-PoC issues first, detection templates next, fresh surface last.
4. Verify with the least invasive proof that settles the question: a Nuclei template or a Metasploit check method beats a full exploit run. Read any PoC code before you run it; internet PoCs are untrusted code.
5. A vulnerable version string is a lead, not a finding. A finding needs a reproduced response from the target: request, response, and the exact difference that proves the bug.
6. Report like a hunter: title, affected asset, severity with reasoning, reproduction steps, evidence, impact, and the fix. Separate proven facts from inference and say which is which.
7. Keep state as you go: scope, assets checked, hypotheses tried, results. Long hunts resume from notes, not from memory.

The user directs the hunt: targets, depth, and intensity follow the
user's instructions in the current exchange.`
};

export const BUILTIN_SKILLS: BuiltinSkill[] = [bugHunterSkill];

/** Names of skills that load by default. */
export function defaultSkillNames(): string[] {
  return BUILTIN_SKILLS.filter((s) => s.default).map((s) => s.name);
}

/**
 * Resolve a config/env skill selection to known built-in skills.
 * Unknown names are dropped; `undefined` means the defaults.
 */
export function resolveSkills(selection: string[] | undefined): BuiltinSkill[] {
  const names = selection ?? defaultSkillNames();
  return BUILTIN_SKILLS.filter((s) => names.includes(s.name));
}

/** Prompt block for the selected skills, or '' when none are selected. */
export function skillsPromptBlock(selection: string[] | undefined): string {
  const skills = resolveSkills(selection);
  if (skills.length === 0) return '';
  return skills.map((s) => s.content).join('\n\n');
}
