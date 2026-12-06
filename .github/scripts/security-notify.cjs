// SPDX-License-Identifier: GPL-3.0-only
// The privileged workflow embeds this exact function so it needs no checkout.
module.exports = async function notify({github, context, core, results, testNotification}) {
  const repo = context.repo;
  const marker = '<!-- morsebridge-security-monitor:v1 -->';
  const runUrl = `${context.serverUrl}/${repo.owner}/${repo.repo}/actions/runs/${context.runId}`;
  const failed = Object.entries(results).filter(([, v]) => v.result === 'failure').map(([k]) => k);
  const clean = Object.values(results).length === 3 && Object.values(results).every(v => v.result === 'success');
  if (testNotification) {
    const {data} = await github.rest.issues.create({
      ...repo, title: '[TEST] GitHub-Security-Benachrichtigung', assignees: [repo.owner],
      body: `@${repo.owner}: Dies ist nur ein Benachrichtigungstest, kein Sicherheitsbefund.\n\n[Prüflauf](${runUrl})\n\nNach Empfang kann dieses Test-Issue geschlossen werden.`
    });
    core.notice(`Test-Issue: ${data.html_url}`);
  }
  // An older overlapping run must not close/create an issue for newer code.
  const {data: branch} = await github.rest.repos.getBranch({...repo, branch: context.payload.repository.default_branch});
  if (branch.commit.sha !== context.sha) {
    core.notice('Veralteter Prüflauf: Issue-Status bleibt unverändert.');
    return;
  }
  // Partial/cancelled runs must not resolve outstanding findings.
  if (!failed.length && !clean) return;
  const issues = await github.paginate(github.rest.issues.listForRepo, {...repo, state: 'open', per_page: 100});
  const existing = issues.find(i => !i.pull_request && i.user?.type === 'Bot' && i.body?.includes(marker));
  if (failed.length) {
    const body = `${marker}\n@${repo.owner}: Der Security-Prüflauf ist fehlgeschlagen.\n\nBetroffene Prüfungen: **${failed.join(', ')}**.\n\n[Details im GitHub-Actions-Prüflauf](${runUrl}). Ein Fehler kann ein Befund oder ein Tool-/Infrastrukturproblem sein; bitte die Logs prüfen.\n\nKeine Zugangsdaten oder detaillierten Exploit-Informationen in dieses Issue kopieren. Ein vollständig grüner Folgeprüflauf schließt es automatisch.`;
    if (existing) {
      await github.rest.issues.createComment({...repo, issue_number: existing.number, body});
    } else {
      await github.rest.issues.create({...repo, title: '[Security] Prüflauf benötigt Aufmerksamkeit', body, assignees: [repo.owner]});
    }
  } else if (existing) {
    await github.rest.issues.createComment({...repo, issue_number: existing.number, body: `Alle drei Prüfungen sind wieder erfolgreich: [Prüflauf](${runUrl}). Das ist keine Garantie für Fehlerfreiheit.`});
    await github.rest.issues.update({...repo, issue_number: existing.number, state: 'closed', state_reason: 'completed'});
  }
};
